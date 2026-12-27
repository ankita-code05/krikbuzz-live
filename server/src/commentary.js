import crypto from 'node:crypto';
import { complete, parseJson, llmEnabled } from './llm.js';

// Only facts about the delivery itself are used, never the match score.
export const ballFacts = (b) => ({
  over: b.over, ball: b.ball, striker: b.striker, bowler: b.bowler, runs: b.runs,
  extras: b.extras, extraType: b.extraType, wicket: b.wicket,
});
export const factKey = (b) => crypto.createHash('sha1').update(JSON.stringify(ballFacts(b))).digest('hex');

export function templateLine(b) {
  const who = `${b.bowler} to ${b.striker}`;
  if (b.wicket) return `${who}: OUT! ${b.wicket.player} is ${b.wicket.kind}.`;
  if (b.extraType === 'wide') return `${who}: wide, an extra run.`;
  if (b.extraType === 'noball') return `${who}: no ball, ${b.runs} off the bat plus the extra.`;
  if (b.extraType === 'legbye') return `${who}: leg bye, they scamper through.`;
  if (b.runs === 6) return `${who}: SIX! That has cleared the rope.`;
  if (b.runs === 4) return `${who}: FOUR! Races away to the boundary.`;
  if (b.runs === 0) return `${who}: dot ball.`;
  return `${who}: ${b.runs} run${b.runs > 1 ? 's' : ''} taken.`;
}

// Rejects lines that state numbers or events the delivery does not contain.
export function isGrounded(line, b) {
  if (typeof line !== 'string' || !line.trim() || line.length > 200) return false;
  const allowed = new Set([b.over, b.ball, b.runs, b.extras, b.runs + b.extras].map(String));
  if ((line.match(/\d+/g) || []).some((n) => !allowed.has(n))) return false;
  const text = line.toLowerCase();
  if (/\b(century|hundred|fifty|half[- ]century|hat[- ]?trick|record|maiden|partnership|target|required|win|wins|won)\b/.test(text)) return false;
  if (!b.wicket && /\b(out|wicket|bowled him|caught|lbw|dismissed)\b/.test(text)) return false;
  if (b.runs !== 6 && /\b(six|sixer|maximum)\b/.test(text)) return false;
  if (b.runs !== 4 && /\b(four|boundary)\b/.test(text)) return false;
  return true;
}

export function createCommentary(db) {
  const cache = new Map();
  return {
    async load() {
      const { rows } = await db.query('SELECT key, line FROM commentary_cache');
      for (const r of rows) cache.set(r.key, r.line);
    },
    // Synchronous on purpose: the live feed never waits for the AI.
    lineFor(b) {
      const ai = cache.get(factKey(b));
      return ai ? { commentary: ai, commentarySource: 'ai' } : { commentary: templateLine(b), commentarySource: 'template' };
    },
    // Background job: writes lines for the whole script in small batches.
    async prefill(script, { pauseMs = 25000, signal } = {}) {
      if (!llmEnabled()) return;
      let failures = 0;
      let todo = script.filter((b) => !cache.has(factKey(b)));
      while (todo.length && failures < 5 && !signal?.aborted) {
        const batch = todo.slice(0, 15);
        try {
          const out = await complete(
            'You are a lively cricket commentator. For each delivery in the JSON array write ONE short line (max 20 words) using only that delivery\'s facts. Never mention scores, totals, milestones or anything not given. Reply with only a JSON array of strings, same order and length.',
            JSON.stringify(batch.map(ballFacts)), { maxTokens: 2500, timeoutMs: 30000 });
          const lines = parseJson(out);
          if (!Array.isArray(lines) || lines.length !== batch.length) throw new Error('bad batch');
          for (let i = 0; i < batch.length; i++) {
            if (!isGrounded(lines[i], batch[i])) continue; // keeps the template line
            const line = lines[i].trim();
            const key = factKey(batch[i]);
            cache.set(key, line);
            await db.query('INSERT INTO commentary_cache(key, line) VALUES($1,$2) ON CONFLICT DO NOTHING', [key, line]);
          }
          todo = todo.slice(batch.length);
          failures = 0;
        } catch (e) {
          failures++;
          console.warn('commentary batch failed:', e.message);
        }
        if (todo.length) await new Promise((r) => setTimeout(r, pauseMs * (failures + 1)).unref?.());
      }
    },
  };
}
