import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScorecard, scorePrediction, oversText, bucketOf } from '../../shared/cricket.js';
import { generateScript } from '../src/simulator.js';
import { createLimiter } from '../src/ratelimit.js';
import { locallyAbusive } from '../src/moderation.js';
import { ruleIntent, ask } from '../src/ask.js';
import { isGrounded, templateLine } from '../src/commentary.js';

const script = generateScript(7);

test('simulator is deterministic and obeys over and wicket limits', () => {
  assert.deepEqual(script, generateScript(7));
  const card = buildScorecard(script);
  assert.equal(card.innings.length, 2);
  for (const inn of card.innings) {
    assert.ok(inn.legalBalls <= 120 && inn.wickets <= 10);
  }
});

test('wides and no-balls are not legal balls', () => {
  const base = { innings: 1, over: 1, battingTeam: 'A', striker: 's', nonStriker: 'n', bowler: 'b', runs: 0, extras: 0, extraType: null, wicket: null };
  const card = buildScorecard([{ ...base, extras: 1, extraType: 'wide' }, { ...base, runs: 4, extras: 1, extraType: 'noball' }, { ...base, runs: 2 }]);
  assert.equal(card.current.runs, 8);
  assert.equal(card.current.overs, '0.1');
  assert.equal(card.current.batters.s.balls, 2);
  assert.equal(card.current.bowlers.b.runs, 8);
  assert.equal(oversText(13), '2.1');
});

test('prediction scoring', () => {
  assert.equal(bucketOf(5), '0-5');
  assert.equal(bucketOf(11), '11+');
  assert.equal(scorePrediction('6-10', 7), 10);
  assert.equal(scorePrediction('6-10', 12), 3);
  assert.equal(scorePrediction('0-5', 12), 0);
});

test('rate limiter allows 5 per 10 seconds', () => {
  const allow = createLimiter(5, 10000);
  for (let i = 0; i < 5; i++) assert.equal(allow('u', 1000), true);
  assert.equal(allow('u', 1000), false);
  assert.equal(allow('u', 11001), true);
});

test('local moderation', () => {
  for (const bad of ['you are an idiot', 'F.U.C.K off', 'f u c k you', 'ch00tiya', 'kill yourself']) assert.equal(locallyAbusive(bad), true, bad);
  for (const ok of ['what a shot!', 'classic cover drive', 'Scunthorpe fans', 'go India']) assert.equal(locallyAbusive(ok), false, ok);
});

test('ask answers from data and refuses the rest', async () => {
  const card = buildScorecard(script.slice(0, 60));
  const top = Object.values(card.current.batters).sort((a, b) => b.runs - a.runs)[0];
  const res = await ask('Who is the top scorer?', card);
  assert.ok(res.answer.includes(top.name) && res.answer.includes(String(top.runs)));
  assert.equal(ruleIntent('How many runs has Aarav Mehta scored?').intent, 'player_runs');
  for (const q of ['Who will win?', "What's the weather?", 'How many runs has Virat Kohli scored?', 'What was the score in the powerplay?', 'How many runs has Aarav Mehta scored in his career?']) {
    assert.equal((await ask(q, card)).intent, 'unsupported', q);
  }
});

test('commentary guard rejects invented facts', () => {
  const dot = { over: 2, ball: 3, runs: 0, extras: 0, wicket: null, extraType: null, bowler: 'B', striker: 'S' };
  assert.equal(isGrounded('Tidy delivery, no run.', dot), true);
  assert.equal(isGrounded('That takes him to 50!', dot), false);
  assert.equal(isGrounded('SIX into the stands!', dot), false);
  assert.equal(isGrounded('He is out!', dot), false);
  for (const b of script) assert.ok(templateLine(b).length > 0);
});
