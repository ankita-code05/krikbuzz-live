// The live match. All writes go through one queue, so a prediction can never
// slip in while the first ball of its over is being saved.
import { buildScorecard, scorePrediction } from '../../shared/cricket.js';
import { TEAMS } from './simulator.js';
import { summarise } from './summary.js';

export const MATCH_ID = 'demo';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function createMatch({ db, script, commentary, publish }) {
  let chain = Promise.resolve();
  const exclusive = (fn) => {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  };

  const lastRow = (await db.query('SELECT seq, cycle, script_index, data FROM balls WHERE match_id=$1 ORDER BY seq DESC LIMIT 1', [MATCH_ID])).rows[0];
  let seq = lastRow?.seq || 0;
  let cycle = lastRow?.cycle || 1;
  let index = lastRow ? lastRow.script_index : -1;
  let cycleBalls = lastRow
    ? (await db.query('SELECT data FROM balls WHERE match_id=$1 AND cycle=$2 ORDER BY seq', [MATCH_ID, cycle])).rows.map((r) => r.data)
    : [];

  // The over fans may currently predict: always the one after the latest over.
  function nextOver() {
    const last = cycleBalls[cycleBalls.length - 1];
    if (!last) return { cycle, innings: 1, over: 1 };
    const following = script[index + 1];
    if (!following) return { cycle: cycle + 1, innings: 1, over: 1 };
    const inningsEnds = following.innings !== last.innings || last.over >= 20;
    if (!inningsEnds) return { cycle, innings: last.innings, over: last.over + 1 };
    return last.innings === 1 ? { cycle, innings: 2, over: 1 } : { cycle: cycle + 1, innings: 1, over: 1 };
  }

  async function leaderboard(limit = 50) {
    const { rows } = await db.query(
      `SELECT u.id AS "userId", u.name, COALESCE(SUM(p.points),0)::int AS points
       FROM predictions p JOIN users u ON u.id=p.user_id WHERE p.match_id=$1
       GROUP BY u.id, u.name ORDER BY points DESC, u.id LIMIT $2`, [MATCH_ID, limit]);
    return rows.map((r, i) => ({ rank: i + 1, ...r }));
  }

  // Scores every unscored prediction whose over is finished. Safe to run again.
  async function settle(ball) {
    const following = script[index + 1];
    const inningsOver = !following || following.innings !== ball.innings;
    const inn = buildScorecard(cycleBalls).current;
    const legalInOver = cycleBalls.filter((b) => b.innings === ball.innings && b.over === ball.over && b.extraType !== 'wide' && b.extraType !== 'noball').length;
    if (legalInOver < 6 && !inningsOver) return;
    const runs = inn.overRuns[ball.over];
    const { rows } = await db.query(
      'SELECT id, bucket FROM predictions WHERE match_id=$1 AND cycle=$2 AND innings=$3 AND over_no=$4 AND points IS NULL',
      [MATCH_ID, cycle, ball.innings, ball.over]);
    for (const p of rows) await db.query('UPDATE predictions SET points=$1 WHERE id=$2', [scorePrediction(p.bucket, runs), p.id]);
    // Overs that will never be bowled because the innings ended early are void.
    if (inningsOver) await db.query(
      'UPDATE predictions SET points=0 WHERE match_id=$1 AND cycle=$2 AND innings=$3 AND points IS NULL', [MATCH_ID, cycle, ball.innings]);
    publish({ type: 'leaderboard', leaderboard: await leaderboard() });

    if (inningsOver) {
      const done = { cycle, innings: ball.innings };
      summarise(inn).then(async (data) => {
        const summary = { ...done, battingTeam: inn.battingTeam, ...data };
        await db.query('INSERT INTO summaries VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', [MATCH_ID, done.cycle, done.innings, summary]);
        publish({ type: 'summary', summary });
      }).catch((e) => console.warn('summary failed:', e.message));
    }
  }

  async function bowl() {
    let nextIndex = index + 1;
    let nextCycle = cycle;
    if (nextIndex >= script.length) { nextIndex = 0; nextCycle += 1; }
    const delivery = script[nextIndex];
    const ball = {
      type: 'ball', matchId: MATCH_ID, seq: seq + 1, cycle: nextCycle, ...delivery,
      ...commentary.lineFor(delivery), ts: Date.now(),
    };
    // Save first, then update memory, then broadcast.
    await db.query('INSERT INTO balls VALUES($1,$2,$3,$4,$5,$6,$7)',
      [MATCH_ID, ball.seq, ball.cycle, ball.innings, ball.over, nextIndex, ball]);
    if (nextCycle !== cycle) cycleBalls = [];
    seq = ball.seq; cycle = nextCycle; index = nextIndex;
    cycleBalls.push(ball);
    publish(ball);
    await settle(ball).catch((e) => console.error('settle failed:', e.message));
    publish({ type: 'next', next: nextOver() });
    return ball;
  }

  return {
    info: () => ({
      id: MATCH_ID, name: `${TEAMS[0].name} vs ${TEAMS[1].name}`, teams: TEAMS.map((t) => t.name), status: 'live',
    }),
    state: () => ({ cycle, lastSeq: seq, cycleStartSeq: cycleBalls[0]?.seq || seq + 1, next: nextOver() }),
    scorecard: () => buildScorecard(cycleBalls),
    bowl: (count = 1) => exclusive(async () => {
      const out = [];
      for (let i = 0; i < count; i++) out.push(await bowl());
      return out;
    }),
    async ballsSince(since) {
      const { rows } = await db.query('SELECT data FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq', [MATCH_ID, since]);
      return rows.map((r) => r.data);
    },
    predict: (userId, { innings, over, bucket }) => exclusive(async () => {
      const open = nextOver();
      if (innings !== open.innings || over !== open.over) {
        const started = cycleBalls.some((b) => b.innings === innings && b.over === over);
        throw new HttpError(409, started ? 'That over has already started, so predictions are locked.' : `Predictions are open only for innings ${open.innings}, over ${open.over}.`);
      }
      const res = await db.query(
        `INSERT INTO predictions(match_id,user_id,cycle,innings,over_no,bucket) VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT DO NOTHING RETURNING id`, [MATCH_ID, userId, open.cycle, innings, over, bucket]);
      if (!res.rowCount) throw new HttpError(409, 'You have already predicted this over.');
      return { id: res.rows[0].id, innings, over, bucket, cycle: open.cycle };
    }),
    async myPredictions(userId) {
      const { rows } = await db.query(
        `SELECT cycle, innings, over_no AS over, bucket, points FROM predictions
         WHERE match_id=$1 AND user_id=$2 ORDER BY id DESC LIMIT 10`, [MATCH_ID, userId]);
      return rows;
    },
    leaderboard,
    async latestSummary() {
      const { rows } = await db.query('SELECT data FROM summaries WHERE match_id=$1 ORDER BY cycle DESC, innings DESC LIMIT 1', [MATCH_ID]);
      return rows[0]?.data || null;
    },
  };
}
