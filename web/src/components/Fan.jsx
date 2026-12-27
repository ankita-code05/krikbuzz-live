import { useEffect, useRef, useState } from 'react';
import { BUCKETS } from '../../../shared/cricket.js';
import { api } from '../api.js';

// Shared request state: busy flag, error message, logout on expired token.
function useAction(onExpired) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => {
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) {
      if (e.status === 401) onExpired?.();
      setError(e.message);
    } finally { setBusy(false); }
  };
  return { busy, error, run };
}
const Problem = ({ text }) => <p className="error" role="alert">{text}</p>;

export function AuthForm({ onAuth }) {
  const [mode, setMode] = useState('login');
  const { busy, error, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    run(async () => onAuth(await api(`/auth/${mode}`, { body })));
  };
  return (
    <form className="card" onSubmit={submit}>
      <h2>{mode === 'login' ? 'Log in to join in' : 'Create your account'}</h2>
      {mode === 'signup' && <label>Name<input name="name" required maxLength={40} autoComplete="nickname" /></label>}
      <label>Email<input name="email" type="email" required autoComplete="email" /></label>
      <label>Password<input name="password" type="password" required minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
      {error && <Problem text={error} />}
      <button disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Sign up'}</button>
      <button type="button" className="link" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
        {mode === 'login' ? 'New here? Sign up' : 'Have an account? Log in'}
      </button>
    </form>
  );
}

export function Predict({ token, onExpired, next, leaderboard, userId }) {
  const [mine, setMine] = useState([]);
  const { busy, error, run } = useAction(onExpired);
  const load = () => api('/matches/demo/predictions/me', { token }).then((d) => setMine(d.predictions)).catch(() => {});
  useEffect(() => { load(); }, [token, next?.over, next?.innings, leaderboard]);
  const current = next && mine.find((p) => p.cycle === next.cycle && p.innings === next.innings && p.over === next.over);
  const choose = (bucket) => run(async () => {
    await api('/matches/demo/predictions', { token, body: { innings: next.innings, over: next.over, bucket } });
    await load();
  });
  return (
    <>
      <section className="card">
        <h2>{next ? `Runs in over ${next.over} (innings ${next.innings})?` : 'Waiting for the next over…'}</h2>
        <p className="muted">Locks when the over starts. Right bucket 10 points, one away 3.</p>
        <div className="row">{BUCKETS.map((b) => (
          <button key={b} disabled={!next || busy || !!current} aria-pressed={current?.bucket === b} onClick={() => choose(b)}>{b}</button>
        ))}</div>
        {current && <p role="status">Saved: {current.bucket} runs.</p>}
        {error && <Problem text={error} />}
        {mine.length > 0 && (
          <ul>{mine.slice(0, 5).map((p) => (
            <li key={`${p.cycle}-${p.innings}-${p.over}`}>Innings {p.innings}, over {p.over}: {p.bucket} · {p.points === null ? 'pending' : `${p.points} points`}</li>
          ))}</ul>
        )}
      </section>
      <section className="card">
        <h2>Leaderboard</h2>
        {!leaderboard.length ? <p className="muted">No points yet. Make the first prediction.</p> : (
          <ol>{leaderboard.map((r) => <li key={r.userId} className={r.userId === userId ? 'me' : ''}>{r.name}: {r.points}</li>)}</ol>
        )}
      </section>
    </>
  );
}

export function Chat({ token, onExpired, messages }) {
  const [text, setText] = useState('');
  const list = useRef(null);
  const { busy, error, run } = useAction(onExpired);
  useEffect(() => { list.current?.scrollTo(0, list.current.scrollHeight); }, [messages]);
  const send = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    run(async () => { await api('/matches/demo/chat', { token, body: { text } }); setText(''); });
  };
  return (
    <section className="card">
      <h2>Fan chat</h2>
      <ul className="chat" ref={list} role="log" aria-live="polite">
        {!messages.length && <li className="muted">No messages yet. Say hello.</li>}
        {messages.map((m) => <li key={m.id}><strong>{m.name}</strong> {m.text}</li>)}
      </ul>
      <form onSubmit={send} className="row">
        <input aria-label="Message" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} />
        <button disabled={busy}>Send</button>
      </form>
      {error && <Problem text={error} />}
    </section>
  );
}

const Speech = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

export function Ask({ token, onExpired }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [listening, setListening] = useState(false);
  const { busy, error, run } = useAction(onExpired);
  const submit = (q) => {
    if (!q.trim()) return;
    run(async () => {
      const { answer } = await api('/matches/demo/ask', { token, body: { question: q } });
      setHistory((h) => [{ q, answer, id: Date.now() }, ...h]);
      setQuestion('');
    });
  };
  const listen = () => {
    const rec = new Speech();
    rec.lang = 'en-IN';
    rec.onresult = (e) => { const q = e.results[0][0].transcript; setQuestion(q); submit(q); };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };
  return (
    <section className="card">
      <h2>Ask the match</h2>
      <form className="row" onSubmit={(e) => { e.preventDefault(); submit(question); }}>
        <input aria-label="Your question" placeholder="Who is the top scorer?" value={question} maxLength={200} onChange={(e) => setQuestion(e.target.value)} />
        <button disabled={busy}>{busy ? 'Checking…' : 'Ask'}</button>
        {Speech && <button type="button" onClick={listen} disabled={listening || busy}>{listening ? 'Listening…' : 'Speak'}</button>}
      </form>
      {error && <Problem text={error} />}
      <div aria-live="polite">
        {!history.length && <p className="muted">Try the score, run rate, target, wickets or a player's runs.</p>}
        {history.map((h) => <div key={h.id}><p><strong>{h.q}</strong></p><p>{h.answer}</p></div>)}
      </div>
    </section>
  );
}
