// Deterministic scripted match: the same seed always produces the same deliveries.
// This lets AI commentary be generated once and reused on every loop.
import { MAX_OVERS } from '../../shared/cricket.js';

export const TEAMS = [
  { name: 'Mumbai Monsoon', players: ['Aarav Mehta', 'Vihaan Rao', 'Kabir Shah', 'Ishaan Nair', 'Reyansh Iyer', 'Arjun Desai', 'Dhruv Patil', 'Neil Kulkarni', 'Rudra Joshi', 'Yash Pillai', 'Om Sawant'] },
  { name: 'Chennai Cyclones', players: ['Karthik Raman', 'Surya Menon', 'Vikram Das', 'Anirudh Bose', 'Pranav Reddy', 'Harish Kumar', 'Manoj Varma', 'Naveen Sethi', 'Ashwin Gopal', 'Deepak Jain', 'Sanjay Babu'] },
];

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateScript(seed = 7) {
  const rand = rng(seed);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const script = [];
  let target = null;
  for (let innings = 1; innings <= 2; innings++) {
    const batting = TEAMS[innings - 1];
    const bowlers = TEAMS[2 - innings].players.slice(6);
    let striker = 0, non = 1, next = 2, runs = 0, wickets = 0;
    const done = () => wickets >= 10 || (target !== null && runs >= target);
    for (let over = 1; over <= MAX_OVERS && !done(); over++) {
      const bowler = bowlers[(over - 1) % bowlers.length];
      let legal = 0;
      while (legal < 6 && !done()) {
        const d = {
          innings, over, ball: legal + 1, battingTeam: batting.name,
          striker: batting.players[striker], nonStriker: batting.players[non], bowler,
          runs: 0, extras: 0, extraType: null, wicket: null,
        };
        const r = rand();
        if (r < 0.035) { d.extras = 1; d.extraType = 'wide'; }
        else if (r < 0.045) { d.extras = 1; d.extraType = 'noball'; d.runs = pick([0, 1, 4]); }
        else if (r < 0.06) { d.extras = 1; d.extraType = 'legbye'; }
        else if (r < 0.11) {
          const kind = pick(['bowled', 'caught', 'caught', 'lbw', 'run out']);
          d.wicket = { kind, player: d.striker };
        } else {
          const s = rand();
          d.runs = s < 0.34 ? 0 : s < 0.70 ? 1 : s < 0.79 ? 2 : s < 0.80 ? 3 : s < 0.93 ? 4 : 6;
        }
        script.push(d);
        runs += d.runs + d.extras;
        if (d.extraType !== 'wide' && d.extraType !== 'noball') legal++;
        if (d.wicket) { wickets++; if (wickets < 10) striker = next++; }
        else {
          const ran = d.extraType === 'legbye' ? d.extras : d.runs;
          if (ran % 2 === 1) [striker, non] = [non, striker];
        }
      }
      [striker, non] = [non, striker];
    }
    if (innings === 1) target = runs + 1;
  }
  return script;
}
