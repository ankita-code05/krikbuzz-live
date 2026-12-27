import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { scorePrediction } from '../../shared/cricket.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const skip = !databaseUrl && 'set TEST_DATABASE_URL to a disposable database';
let app, base, fan, admin;

const call = async (path, { token, body } = {}) => {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};
const collect = (since, count) => new Promise((resolve, reject) => {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?matchId=demo&since=${since}`);
  const balls = [];
  const timer = setTimeout(() => reject(new Error('timeout')), 5000);
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw);
    if (msg.type !== 'ball') return;
    balls.push(msg);
    if (balls.length === count) { clearTimeout(timer); ws.close(); resolve(balls); }
  });
  ws.on('error', reject);
});

before(async () => {
  if (skip) return;
  app = await createApp({ databaseUrl, jwtSecret: 'test', tickMs: 0, adminEmail: 'admin@test.dev', adminPassword: 'admin-pass' });
  await app.db.query('TRUNCATE balls, predictions, chat, summaries, commentary_cache; DELETE FROM users WHERE role=\'fan\'');
  await app.close();
  app = await createApp({ databaseUrl, jwtSecret: 'test', tickMs: 0, adminEmail: 'admin@test.dev', adminPassword: 'admin-pass' });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
  fan = (await call('/api/auth/signup', { body: { email: 'fan@test.dev', password: 'secret1', name: 'Fan', role: 'admin' } })).body;
  admin = (await call('/api/auth/login', { body: { email: 'admin@test.dev', password: 'admin-pass' } })).body;
});
after(async () => { if (app) await app.close(); });

test('health', { skip }, async () => {
  assert.deepEqual((await call('/api/health')).body, { status: 'ok' });
});

test('auth and roles', { skip }, async () => {
  assert.equal(fan.user.role, 'fan');
  assert.ok(fan.token);
  assert.equal((await call('/api/auth/login', { body: { email: 'fan@test.dev', password: 'nope12' } })).status, 401);
  assert.equal((await call('/api/matches/demo/simulate', { body: {} })).status, 401);
  assert.equal((await call('/api/matches/demo/simulate', { token: fan.token, body: {} })).status, 403);
});

test('predictions lock, reject doubles and are scored', { skip }, async () => {
  const predict = (body) => call('/api/matches/demo/predictions', { token: fan.token, body });
  assert.equal((await predict({ innings: 1, over: 1, bucket: '6-10' })).status, 201);
  assert.equal((await predict({ innings: 1, over: 1, bucket: '0-5' })).status, 409);
  await call('/api/matches/demo/simulate', { token: admin.token, body: { balls: 1 } });
  assert.equal((await predict({ innings: 1, over: 1, bucket: '0-5' })).status, 409);
  assert.equal((await predict({ innings: 1, over: 5, bucket: '0-5' })).status, 409);
  assert.equal((await predict({ innings: 1, over: 2, bucket: 'lots' })).status, 400);
  await call('/api/matches/demo/simulate', { token: admin.token, body: { balls: 12 } });
  const { balls } = (await call('/api/matches/demo/balls?since=0')).body;
  const runs = balls.filter((b) => b.over === 1).reduce((s, b) => s + b.runs + b.extras, 0);
  const board = (await call('/api/matches/demo/leaderboard')).body.leaderboard;
  assert.equal(board[0].points, scorePrediction('6-10', runs));
});

test('balls are sequenced and replay returns every missed ball in order', { skip }, async () => {
  const { balls } = (await call('/api/matches/demo/balls?since=5')).body;
  assert.deepEqual(balls.map((b) => b.seq), balls.map((_, i) => 6 + i));
  const last = balls.at(-1).seq;
  const pending = collect(3, last - 3 + 5);
  await call('/api/matches/demo/simulate', { token: admin.token, body: { balls: 5 } });
  const got = await pending;
  assert.deepEqual(got.map((b) => b.seq), got.map((_, i) => 4 + i));
  assert.ok(got.every((b) => b.type === 'ball' && b.commentary));
});

test('chat: rate limit and moderation', { skip }, async () => {
  const say = (text) => call('/api/matches/demo/chat', { token: fan.token, body: { text } });
  assert.equal((await say('you idiot')).status, 422);
  for (let i = 0; i < 4; i++) assert.equal((await say(`great shot ${i}`)).status, 201);
  assert.equal((await say('one more')).status, 429);
});

test('ask', { skip }, async () => {
  const res = await call('/api/matches/demo/ask', { token: fan.token, body: { question: 'who is the top scorer?' } });
  assert.equal(res.status, 200);
  assert.match(res.body.answer, /top scorer/);
});

test('loops to a new cycle with seq still increasing', { skip }, async () => {
  for (let i = 0; i < 10; i++) await call('/api/matches/demo/simulate', { token: admin.token, body: { balls: 30 } });
  const { balls } = (await call('/api/matches/demo/balls?since=0')).body;
  assert.ok(balls.some((b) => b.cycle === 2));
  assert.ok(balls.every((b, i) => b.seq === i + 1));
  assert.ok((await call('/api/matches/demo/summary')).body.summary.highlights.length === 3);
});
