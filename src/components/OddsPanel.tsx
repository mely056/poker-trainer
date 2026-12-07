import { HAND_CATEGORIES } from '../engine/evaluator';
import type { Equity, HandOdds } from '../engine/odds';
import type { Advice } from '../engine/advice';

function pct(p: number): string {
  if (p <= 0) return '0%';
  if (p >= 1) return '100%';
  if (p < 0.0001) return '<0.01%';
  if (p < 0.01) return `${(p * 100).toFixed(2)}%`;
  if (p > 0.995) return `${(p * 100).toFixed(1)}%`;
  return `${(p * 100).toFixed(1)}%`;
}

interface Props {
  odds: HandOdds | null;
  equity: Equity | null;
  loading: boolean;
  opponents: number;
  stage: string;
  advice?: Advice | null;
}

// Royal Flush down to One Pair. High Card is left out: you always have it.
const ORDER = [9, 8, 7, 6, 5, 4, 3, 2, 1];

export function OddsPanel({ odds, equity, loading, opponents, stage, advice }: Props) {
  return (
    <section className={`odds-panel ${loading ? 'loading' : ''}`} aria-live="polite">
      {advice && (
        <div className={`advice move-${advice.move.toLowerCase()}`}>
          <div className="advice-label">Suggested move</div>
          <div className="advice-move">{advice.move}</div>
          <p className="advice-reason">{advice.reason}</p>
        </div>
      )}
      <header>
        <h2>Your hand odds</h2>
        <p className="subtle">Chance you'll have each hand by the river · {stage}</p>
      </header>
      {!odds ? (
        <p className="subtle empty-msg">Deal or pick your two hole cards to see the odds.</p>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th>Hand</th>
                <th className="num">Chance</th>
              </tr>
            </thead>
            <tbody>
              {ORDER.map((c) => {
                const p = odds.makes[c];
                const made = odds.made[c];
                const isBest = odds.current === c || (odds.current === null && made && !odds.made[c + 1]);
                return (
                  <tr key={c} className={`${p === 0 ? 'impossible' : ''} ${made ? 'made' : ''} ${isBest ? 'current' : ''}`}>
                    <td>
                      <div className="bar" style={{ width: `${Math.max(p * 100, p > 0 ? 0.5 : 0)}%` }} />
                      <span className="hand-name">
                        {HAND_CATEGORIES[c]}
                        {made && <span className="badge">{isBest ? 'Your hand' : 'Made'}</span>}
                      </span>
                    </td>
                    <td className="num strong">{pct(p)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {equity && (
            <div className="equity">
              <h3>Chance to win vs {opponents} random {opponents === 1 ? 'hand' : 'hands'}</h3>
              <div className="equity-bar">
                <div className="win" style={{ width: `${equity.win * 100}%` }} />
                <div className="tie" style={{ width: `${equity.tie * 100}%` }} />
              </div>
              <p>
                <strong>{pct(equity.win)}</strong> win · {pct(equity.tie)} tie · {pct(equity.lose)} lose
                <span className="subtle"> (simulated {equity.samples.toLocaleString()} times)</span>
              </p>
            </div>
          )}
          <p className="subtle footnote">
            Hands you already have show 100%. Each chance counts every possible remaining board ({odds.runouts.toLocaleString()}),
            so it's exact, and a hand still counts if you also make something better.
          </p>
        </>
      )}
    </section>
  );
}
