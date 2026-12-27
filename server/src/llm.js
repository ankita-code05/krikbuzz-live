// Minimal client for OpenAI-compatible providers, with fallback from one to the next.
const providers = () => [
  process.env.GROQ_API_KEY && {
    name: 'groq', url: 'https://api.groq.com/openai/v1/chat/completions',
    key: process.env.GROQ_API_KEY, model: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
  },
  process.env.GEMINI_API_KEY && {
    name: 'gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    key: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
  },
].filter(Boolean);

export const llmEnabled = () => providers().length > 0;

export async function complete(system, user, { maxTokens = 800, timeoutMs = 6000 } = {}) {
  let lastError = new Error('no LLM configured');
  for (const p of providers()) {
    try {
      const res = await fetch(p.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.key}` },
        body: JSON.stringify({
          model: p.model, temperature: 0.4, max_tokens: maxTokens,
          ...(p.model.includes('gpt-oss') && { reasoning_effort: 'low' }),
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`${p.name} HTTP ${res.status}`);
      const data = await res.json();
      const text = data.choices?.[0]?.message?.content;
      if (!text) throw new Error(`${p.name} empty reply`);
      return text;
    } catch (e) {
      lastError = e;
      console.warn('LLM error:', e.message);
    }
  }
  throw lastError;
}

export function parseJson(text) {
  const match = text.match(/[[{][\s\S]*[\]}]/);
  if (!match) throw new Error('no JSON in reply');
  return JSON.parse(match[0]);
}
