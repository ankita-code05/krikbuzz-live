import { WebSocketServer } from 'ws';
import { MATCH_ID } from './match.js';

const MAX_BUFFERED = 1_000_000; // drop very slow clients; they reconnect with ?since=

export function createHub(server, getMatch) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
  const clients = new Set();

  const send = (ws, text) => {
    if (ws.readyState !== ws.OPEN) return;
    if (ws.bufferedAmount > MAX_BUFFERED) return ws.terminate();
    ws.send(text);
  };

  wss.on('connection', async (ws, req) => {
    const params = new URL(req.url, 'http://x').searchParams;
    if (params.get('matchId') !== MATCH_ID) return ws.close(1008, 'unknown match');
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('close', () => clients.delete(ws));

    const since = params.get('since');
    // Hold live messages back while the missed balls are being loaded.
    if (since !== null) ws.queue = [];
    clients.add(ws);
    if (since === null) return;
    try {
      let last = Math.max(0, parseInt(since, 10) || 0);
      for (const ball of await getMatch().ballsSince(last)) { send(ws, JSON.stringify(ball)); last = ball.seq; }
      for (const msg of ws.queue) if (msg.type !== 'ball' || msg.seq > last) send(ws, JSON.stringify(msg));
      ws.queue = null;
    } catch (e) {
      console.error('replay failed:', e.message);
      ws.close(1011, 'replay failed');
    }
  });

  const heartbeat = setInterval(() => {
    for (const ws of clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, 30000);

  return {
    publish(msg) {
      const text = JSON.stringify(msg); // serialise once for everyone
      for (const ws of clients) {
        if (ws.queue) ws.queue.push(msg);
        else send(ws, text);
      }
    },
    close() {
      clearInterval(heartbeat);
      for (const ws of clients) ws.terminate();
      wss.close();
    },
  };
}
