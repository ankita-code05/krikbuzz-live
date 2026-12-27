// Exercises the AI paths with a stand-in provider, so no key or network is needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommentary } from '../src/commentary.js';
import { isAbusive } from '../src/moderation.js';
import { ask } from '../src/ask.js';
import { generateScript } from '../src/simulator.js';
import { buildScorecard } from '../../shared/cricket.js';

const script = generateScript(7);
const reply = (content) => async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }));
process.env.GROQ_API_KEY = 'fake';

test('cached AI commentary is used, ungrounded lines are dropped', async () => {
  globalThis.fetch = reply(JSON.stringify(['A crisp delivery.', 'That brings up 100!']));
  const c = createCommentary({ query: async () => ({ rows: [] }) });
  await c.prefill(script.slice(0, 2), { pauseMs: 0 });
  assert.equal(c.lineFor(script[0]).commentary, 'A crisp delivery.');
  assert.equal(c.lineFor(script[1]).commentarySource, 'template');
});

test('AI moderation blocks, and fails open when the provider is down', async () => {
  globalThis.fetch = reply('{"abusive":true}');
  assert.equal(await isAbusive('subtle insult'), true);
  globalThis.fetch = async () => new Response('', { status: 429 });
  assert.equal(await isAbusive('nice shot'), false);
});

test('AI cannot swap in a different player or invent an answer', async () => {
  globalThis.fetch = reply('{"intent":"player_runs","player":"Aarav Mehta"}');
  const card = buildScorecard(script.slice(0, 30));
  assert.equal((await ask('runs by Virat Kohli please', card)).intent, 'unsupported');
  globalThis.fetch = reply('The score is 500');
  assert.equal((await ask('tell me something', card)).intent, 'unsupported');
});
