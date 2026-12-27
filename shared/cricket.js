// Pure cricket rules, shared by the server and the web app.
export const MAX_OVERS = 20;
export const BUCKETS = ['0-5', '6-10', '11+'];

export const isLegal = (b) => b.extraType !== 'wide' && b.extraType !== 'noball';
export const oversText = (legal) => `${Math.floor(legal / 6)}.${legal % 6}`;
export const rate = (runs, legal) => (legal ? Math.round((runs * 600) / legal) / 100 : 0);
export const bucketOf = (runs) => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');

export function scorePrediction(predicted, runs) {
  const diff = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(bucketOf(runs)));
  return diff === 0 ? 10 : diff === 1 ? 3 : 0;
}

const newInnings = (n, battingTeam) => ({
  innings: n, battingTeam, runs: 0, wickets: 0, legalBalls: 0, fours: 0, sixes: 0,
  extras: 0, batters: {}, bowlers: {}, overRuns: {}, lastWicket: null,
});
const batter = (inn, name) => (inn.batters[name] ??= { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false });
const bowler = (inn, name) => (inn.bowlers[name] ??= { name, runs: 0, legalBalls: 0, wickets: 0 });

// Builds the scorecard from the balls of ONE match cycle, given in order.
export function buildScorecard(balls) {
  const innings = [];
  for (const b of balls) {
    const inn = (innings[b.innings - 1] ??= newInnings(b.innings, b.battingTeam));
    const total = b.runs + b.extras;
    inn.runs += total;
    inn.extras += b.extras;
    inn.overRuns[b.over] = (inn.overRuns[b.over] || 0) + total;
    const bat = batter(inn, b.striker);
    batter(inn, b.nonStriker);
    const bowl = bowler(inn, b.bowler);
    bat.runs += b.runs;
    if (b.extraType !== 'wide') bat.balls += 1;
    if (b.runs === 4) { bat.fours += 1; inn.fours += 1; }
    if (b.runs === 6) { bat.sixes += 1; inn.sixes += 1; }
    // Byes and leg byes are not charged to the bowler.
    bowl.runs += b.runs + (b.extraType === 'wide' || b.extraType === 'noball' ? b.extras : 0);
    if (isLegal(b)) { inn.legalBalls += 1; bowl.legalBalls += 1; }
    if (b.wicket) {
      inn.wickets += 1;
      batter(inn, b.wicket.player).out = true;
      if (b.wicket.kind !== 'run out') bowl.wickets += 1;
      inn.lastWicket = { ...b.wicket, bowler: b.bowler, score: inn.runs, over: oversText(inn.legalBalls) };
    }
  }
  for (const inn of innings.filter(Boolean)) {
    inn.overs = oversText(inn.legalBalls);
    inn.runRate = rate(inn.runs, inn.legalBalls);
  }
  const current = innings[innings.length - 1] || null;
  const target = innings.length > 1 ? innings[0].runs + 1 : null;
  return { innings, current, target };
}
