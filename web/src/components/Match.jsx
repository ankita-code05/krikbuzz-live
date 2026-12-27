const ballLabel = (b) => (b.wicket ? 'W' : b.extraType === 'wide' ? 'wd' : b.extraType === 'noball' ? 'nb' : b.extraType === 'legbye' ? `${b.extras}lb` : String(b.runs));
const ballClass = (b) => (b.wicket ? 'w' : b.runs === 6 ? 'six' : b.runs === 4 ? 'four' : '');

export function Scoreboard({ card, name, rate }) {
  const inn = card.current;
  const need = card.target ? card.target - inn.runs : null;
  const ballsLeft = 120 - inn.legalBalls;
  return (
    <section className="board" aria-label="Scoreboard">
      <p className="muted">{name || 'Live match'} · Innings {inn.innings}</p>
      <p className="score"><strong>{inn.battingTeam}</strong> <span>{inn.runs}/{inn.wickets}</span></p>
      <p>Overs {inn.overs} · Run rate {inn.runRate}</p>
      {card.target && (
        <p>Target {card.target}. {need > 0 ? `Need ${need} from ${ballsLeft} balls (required rate ${rate(need, ballsLeft)})` : 'Target reached'}</p>
      )}
      {/* Announced to screen readers only for wickets and boundaries. */}
      <p className="sr-only" aria-live="polite">{inn.lastWicket ? `Wicket: ${inn.lastWicket.player}. ` : ''}Fours {inn.fours}, sixes {inn.sixes}.</p>
    </section>
  );
}

export function Feed({ balls, summary }) {
  return (
    <>
      {summary && (
        <section className="card" aria-label="Innings summary">
          <p className="muted">Last completed innings: {summary.battingTeam}</p>
          <h2>{summary.headline}</h2>
          <ul>{summary.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
        </section>
      )}
      <ol className="feed" aria-label="Ball by ball, newest first">
        {balls.slice(-60).reverse().map((b) => (
          <li key={b.seq}>
            <span className="over">{b.over - 1}.{b.ball}</span>
            <span className={`ball ${ballClass(b)}`}>{ballLabel(b)}</span>
            <span>{b.commentary}{b.commentarySource === 'ai' && <small className="muted"> · AI</small>}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

export function Scorecard({ card }) {
  return card.innings.filter(Boolean).map((inn) => (
    <section className="card" key={inn.innings}>
      <h2>{inn.battingTeam} {inn.runs}/{inn.wickets} ({inn.overs})</h2>
      <table>
        <caption className="sr-only">Batting</caption>
        <thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th></tr></thead>
        <tbody>{Object.values(inn.batters).map((b) => (
          <tr key={b.name}><th scope="row">{b.name}{b.out ? '' : ' *'}</th><td>{b.runs}</td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td></tr>
        ))}</tbody>
      </table>
      <p className="muted">Extras {inn.extras}. * means not out.</p>
      <table>
        <caption className="sr-only">Bowling</caption>
        <thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">R</th><th scope="col">W</th></tr></thead>
        <tbody>{Object.values(inn.bowlers).map((b) => (
          <tr key={b.name}><th scope="row">{b.name}</th><td>{Math.floor(b.legalBalls / 6)}.{b.legalBalls % 6}</td><td>{b.runs}</td><td>{b.wickets}</td></tr>
        ))}</tbody>
      </table>
    </section>
  ));
}
