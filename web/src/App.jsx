import { useCallback, useMemo, useState } from 'react';
import { buildScorecard, rate } from '../../shared/cricket.js';
import { useLiveMatch } from './useLiveMatch.js';
import { Scoreboard, Feed, Scorecard } from './components/Match.jsx';
import { AuthForm, Predict, Chat, Ask } from './components/Fan.jsx';

const TABS = ['Live', 'Scorecard', 'Predict', 'Chat', 'Ask'];
const readSession = () => { try { return JSON.parse(localStorage.getItem('session')); } catch { return null; } };

export default function App() {
  const live = useLiveMatch();
  const [tab, setTab] = useState('Live');
  const [session, setSession] = useState(readSession);
  const save = useCallback((value) => {
    setSession(value);
    try { value ? localStorage.setItem('session', JSON.stringify(value)) : localStorage.removeItem('session'); } catch { /* storage blocked */ }
  }, []);
  const card = useMemo(() => buildScorecard(live.balls), [live.balls]);
  const logout = useCallback(() => save(null), [save]);

  // Left and right arrows move between tabs.
  const onKey = (e) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const name = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length];
    setTab(name);
    document.getElementById(`tab-${name}`).focus();
  };

  const gate = (node) => (session ? node : <AuthForm onAuth={save} />);
  const shared = { token: session?.token, onExpired: logout };

  return (
    <div className="app">
      <header>
        <h1>Krikbuzz Live</h1>
        <span className={`status ${live.status}`} role="status">{live.status}</span>
        {session && <button className="link" onClick={logout}>Log out {session.user.name}</button>}
      </header>

      {live.error ? (
        <div className="card" role="alert"><p>{live.error}</p><button onClick={live.retry}>Try again</button></div>
      ) : !live.balls.length ? (
        <p className="card" aria-busy="true">Loading the match…</p>
      ) : (
        <>
          <Scoreboard card={card} name={live.info?.name} rate={rate} />
          <div role="tablist" aria-label="Match sections" onKeyDown={onKey}>
            {TABS.map((t) => (
              <button key={t} id={`tab-${t}`} role="tab" aria-selected={tab === t} aria-controls="panel"
                tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)}>{t}</button>
            ))}
          </div>
          <main id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === 'Live' && <Feed balls={live.balls} summary={live.summary} />}
            {tab === 'Scorecard' && <Scorecard card={card} />}
            {tab === 'Predict' && <>{gate(<Predict {...shared} next={live.next} leaderboard={live.leaderboard} userId={session?.user.id} />)}</>}
            {tab === 'Chat' && gate(<Chat {...shared} messages={live.chat} />)}
            {tab === 'Ask' && gate(<Ask {...shared} />)}
          </main>
        </>
      )}
    </div>
  );
}
