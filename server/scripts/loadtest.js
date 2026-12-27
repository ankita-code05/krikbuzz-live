// Usage: node server/scripts/loadtest.js https://your-app.onrender.com 50 10
import WebSocket from 'ws';

const [url = 'http://localhost:3000', clients = '50', wanted = '10'] = process.argv.slice(2);
const wsUrl = `${url.replace(/^http/, 'ws').replace(/\/$/, '')}/ws?matchId=demo`;
const arrivals = new Map();
const sockets = Array.from({ length: Number(clients) }, () => new WebSocket(wsUrl));
sockets.forEach((ws) => {
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw);
    if (msg.type !== 'ball') return;
    const list = arrivals.get(msg.seq) || [];
    list.push({ at: Date.now(), sent: msg.ts });
    arrivals.set(msg.seq, list);
  });
  ws.on('error', (e) => console.error(e.message));
});
await Promise.all(sockets.map((ws) => new Promise((r) => ws.once('open', r))));
const first = Math.max(0, ...arrivals.keys()) + 1; // skip any ball already in flight
const measured = () => [...arrivals.keys()].filter((s) => s > first).sort((a, b) => a - b).slice(0, Number(wanted));
while (measured().length < Number(wanted)) await new Promise((r) => setTimeout(r, 500));
await new Promise((r) => setTimeout(r, 1500));
let worstSpread = 0, worstDelay = 0, missing = 0;
for (const seq of measured()) {
  const list = arrivals.get(seq);
  const times = list.map((x) => x.at);
  missing += sockets.length - list.length;
  worstSpread = Math.max(worstSpread, Math.max(...times) - Math.min(...times));
  worstDelay = Math.max(worstDelay, Math.max(...list.map((x) => x.at - x.sent)));
}
console.log({ clients: sockets.length, balls: Number(wanted), missing, worstSpreadMs: worstSpread, worstDelayMs: worstDelay });
console.log('Note: worstDelayMs compares server and local clocks, so it is only exact on one machine.');
process.exit(missing || worstSpread > 1000 ? 1 : 0);
