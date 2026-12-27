import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import express from 'express';
import { createDb } from './db.js';
import { createAuth } from './auth.js';
import { createHub } from './hub.js';
import { createMatch, HttpError, MATCH_ID } from './match.js';
import { generateScript } from './simulator.js';
import { createCommentary } from './commentary.js';
import { createLimiter } from './ratelimit.js';
import { isAbusive } from './moderation.js';
import { ask } from './ask.js';
import { BUCKETS } from '../../shared/cricket.js';

export async function createApp({ databaseUrl, jwtSecret, tickMs = 2500, adminEmail, adminPassword, seed = 7 } = {}) {
  if (!jwtSecret) {
    if (process.env.NODE_ENV === 'production') throw new Error('JWT_SECRET is required');
    jwtSecret = crypto.randomBytes(32).toString('hex');
  }
  const db = await createDb(databaseUrl);
  const auth = createAuth(db, jwtSecret);
  await auth.seedAdmin(adminEmail, adminPassword);
  const script = generateScript(seed);
  const commentary = createCommentary(db);
  await commentary.load();

  const app = express();
  const server = http.createServer(app);
  let match;
  const hub = createHub(server, () => match);
  match = await createMatch({ db, script, commentary, publish: hub.publish });

  const chatLimit = createLimiter(5, 10000);
  const askLimit = createLimiter(10, 60000);
  const loginLimit = createLimiter(120, 60000);
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  const throttleLogin = (req, _res, next) => next(loginLimit(req.ip) ? undefined : new HttpError(429, 'Too many attempts. Wait a minute.'));
  const onlyDemo = (req, _res, next) => next(req.params.id === MATCH_ID ? undefined : new HttpError(404, 'Match not found.'));

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.post('/api/auth/signup', throttleLogin, wrap(async (req, res) => res.status(201).json(await auth.signup(req.body))));
  app.post('/api/auth/login', throttleLogin, wrap(async (req, res) => res.json(await auth.login(req.body))));
  app.get('/api/auth/me', auth.require(), (req, res) => res.json({ user: req.user }));
  app.get('/api/matches', (_req, res) => res.json({ matches: [match.info()] }));

  const m = express.Router({ mergeParams: true });
  app.use('/api/matches/:id', onlyDemo, m);
  m.get('/', (_req, res) => res.json({ ...match.info(), ...match.state() }));
  m.get('/balls', wrap(async (req, res) => res.json({ balls: await match.ballsSince(Math.max(0, parseInt(req.query.since, 10) || 0)) })));
  m.get('/scorecard', (_req, res) => res.json(match.scorecard()));
  m.get('/summary', wrap(async (_req, res) => res.json({ summary: await match.latestSummary() })));
  m.get('/leaderboard', wrap(async (_req, res) => res.json({ leaderboard: await match.leaderboard() })));

  m.get('/predictions/me', auth.require(), wrap(async (req, res) => res.json({ predictions: await match.myPredictions(req.user.id) })));
  m.post('/predictions', auth.require(), wrap(async (req, res) => {
    const { innings, over, bucket } = req.body || {};
    if (![1, 2].includes(innings) || !Number.isInteger(over) || over < 1 || over > 20 || !BUCKETS.includes(bucket)) {
      throw new HttpError(400, 'Send innings (1 or 2), over (1-20) and bucket (0-5, 6-10 or 11+).');
    }
    res.status(201).json(await match.predict(req.user.id, { innings, over, bucket }));
  }));

  m.get('/chat', wrap(async (_req, res) => {
    const { rows } = await db.query(
      `SELECT c.id, c.text, u.name, c.created_at AS "createdAt" FROM chat c JOIN users u ON u.id=c.user_id
       WHERE c.match_id=$1 ORDER BY c.id DESC LIMIT 50`, [MATCH_ID]);
    res.json({ messages: rows.reverse() });
  }));
  m.post('/chat', auth.require(), wrap(async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 300) throw new HttpError(400, 'Messages must be 1 to 300 characters.');
    if (!chatLimit(req.user.id)) throw new HttpError(429, 'Slow down: 5 messages per 10 seconds.');
    if (await isAbusive(text)) throw new HttpError(422, 'Message blocked by moderation.');
    const { rows } = await db.query('INSERT INTO chat(match_id,user_id,text) VALUES($1,$2,$3) RETURNING id, created_at AS "createdAt"', [MATCH_ID, req.user.id, text]);
    const message = { ...rows[0], text, name: req.user.name };
    hub.publish({ type: 'chat', message });
    res.status(201).json(message);
  }));

  m.post('/ask', auth.require(), wrap(async (req, res) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question || question.length > 200) throw new HttpError(400, 'Ask a question of up to 200 characters.');
    if (!askLimit(req.user.id)) throw new HttpError(429, 'Too many questions. Wait a minute.');
    res.json(await ask(question, match.scorecard()));
  }));

  m.post('/simulate', auth.require('admin'), wrap(async (req, res) => {
    const count = Math.min(30, Math.max(1, parseInt(req.body?.balls, 10) || 1));
    res.json({ balls: await match.bowl(count) });
  }));

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')));
  const dist = path.resolve(import.meta.dirname, '../../web/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong.' : err.message });
  });

  const stop = new AbortController();
  let timer;
  const tick = async () => {
    const started = Date.now();
    await match.bowl().catch((e) => console.error('simulator:', e.message));
    if (!stop.signal.aborted) timer = setTimeout(tick, Math.max(0, tickMs - (Date.now() - started)));
  };

  return {
    server, db, match, commentary,
    startSimulator() {
      if (tickMs > 0) tick();
      commentary.prefill(script, { signal: stop.signal }).catch((e) => console.warn('prefill:', e.message));
    },
    async close() {
      stop.abort();
      clearTimeout(timer);
      hub.close();
      await new Promise((r) => (server.listening ? server.close(r) : r()));
      await match.bowl(0); // wait for any ball in flight
      await db.end();
    },
  };
}
