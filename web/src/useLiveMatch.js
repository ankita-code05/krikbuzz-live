import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

// Loads the current match cycle, then follows the WebSocket.
// On every reconnect it asks for everything after the last seq it has.
export function useLiveMatch() {
  const [balls, setBalls] = useState([]);
  const [info, setInfo] = useState(null);
  const [next, setNext] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chat, setChat] = useState([]);
  const [summary, setSummary] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const lastSeq = useRef(0);

  useEffect(() => {
    let ws, retry, stopped = false, delay = 500;

    const add = (incoming) => {
      const fresh = incoming.filter((b) => b.seq > lastSeq.current);
      if (!fresh.length) return;
      lastSeq.current = fresh[fresh.length - 1].seq;
      setBalls((old) => {
        const all = [...old, ...fresh];
        const cycle = all[all.length - 1].cycle;
        return all.filter((b) => b.cycle === cycle);
      });
    };
    const refreshExtras = () => {
      api('/matches/demo/leaderboard').then((d) => setLeaderboard(d.leaderboard)).catch(() => {});
      api('/matches/demo/chat').then((d) => setChat(d.messages)).catch(() => {});
      api('/matches/demo/summary').then((d) => setSummary(d.summary)).catch(() => {});
    };
    const connect = () => {
      if (stopped) return;
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}/ws?matchId=demo&since=${lastSeq.current}`);
      ws.onopen = () => { delay = 500; setStatus('live'); refreshExtras(); };
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === 'ball') add([msg]);
        if (msg.type === 'next') setNext(msg.next);
        if (msg.type === 'leaderboard') setLeaderboard(msg.leaderboard);
        if (msg.type === 'summary') setSummary(msg.summary);
        if (msg.type === 'chat') setChat((old) => (old.some((c) => c.id === msg.message.id) ? old : [...old.slice(-99), msg.message]));
      };
      ws.onclose = () => {
        if (stopped) return;
        setStatus('reconnecting');
        // Random jitter avoids every fan reconnecting at the same instant.
        retry = setTimeout(connect, delay + Math.random() * 500);
        delay = Math.min(delay * 2, 8000);
      };
    };
    const load = async () => {
      try {
        setError('');
        const data = await api('/matches/demo');
        setInfo(data);
        setNext(data.next);
        add((await api(`/matches/demo/balls?since=${data.cycleStartSeq - 1}`)).balls);
        connect();
      } catch (e) {
        // Offline: show the scorecard saved by the service worker.
        try {
          add((await api('/matches/demo/balls?since=0')).balls);
          setStatus('offline');
          retry = setTimeout(load, 5000);
        } catch {
          setError(e.message);
        }
      }
    };
    load();
    return () => { stopped = true; clearTimeout(retry); ws?.close(); };
  }, [attempt]);

  return { balls, info, next, leaderboard, chat, summary, status, error, retry: () => setAttempt((a) => a + 1) };
}
