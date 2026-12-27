// Innings summary: the three highlights are computed by code; the AI only words the headline.
import { complete, llmEnabled } from './llm.js';

export function highlights(inn) {
  const bat = Object.values(inn.batters).sort((a, b) => b.runs - a.runs)[0];
  const bowl = Object.values(inn.bowlers).sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const [over, runs] = Object.entries(inn.overRuns).sort((a, b) => b[1] - a[1])[0];
  return [
    `${bat.name} top-scored with ${bat.runs} off ${bat.balls}.`,
    `${bowl.name} took ${bowl.wickets} for ${bowl.runs}.`,
    `Over ${over} was the biggest, with ${runs} runs.`,
  ];
}

export async function summarise(inn) {
  const points = highlights(inn);
  const fallback = `${inn.battingTeam} finished on ${inn.runs}/${inn.wickets} in ${inn.overs} overs.`;
  if (!llmEnabled()) return { headline: fallback, highlights: points };
  try {
    const facts = `${fallback} ${points.join(' ')}`;
    const line = (await complete('Write one lively headline sentence (max 25 words) for this cricket innings. Use only these facts and no other numbers.', facts)).trim();
    const known = new Set(facts.match(/\d+/g));
    const ok = line.length < 220 && (line.match(/\d+/g) || []).every((n) => known.has(n));
    return { headline: ok ? line : fallback, highlights: points };
  } catch {
    return { headline: fallback, highlights: points };
  }
}
