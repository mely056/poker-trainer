import { HAND_CATEGORIES } from '../engine/evaluator';
import type { Equity, HandOdds } from '../engine/odds';

function pct(p: number): string {
  if (p <= 0) return '0%';
  if (p >= 1) return '100%';
  if (p < 0.0001) return '<0.01%';
  if (p < 0.01) return `${(p * 100).toFixed(2)}%`;
  return `${(p * 100).toFixed(1)}%`;
}

interface Props {
  odds: HandOdds | null;
  equity: Equity | null;
  loading: boolean;
  opponents: number;
  stage: string;
}

export function OddsPanel({ odds, equity, loading, opponents, stage }: Props) {
  const order = [9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
  return (
    <section className={`odds-panel ${loading ? 'loading' : ''}`} aria-live="polite">
      <header>
        <h2>Your hand odds</h2>
        <p className="subtle">Chance each hand is your best hand by the river · {stage}</p>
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
                <th className="num" title="Chance of finishing with this hand or anything better">Or better</th>
              </tr>
            </thead>
            <tbody>
              {order.map((c) => {
                const p = odds.exact[c];
                const isCurrent = odds.current === c;
                return (
                  <tr key={c} className={`${p === 0 ? 'impossible' : ''} ${isCurrent ? 'current' : ''} ${p === 1 ? 'locked' : ''}`}>
                    <td>
                      <div className="bar" style={{ width: `${Math.max(p * 100, p > 0 ? 0.5 : 0)}%` }} />
                      <span className="hand-name">
                        {HAND_CATEGORIES[c]}
                        {isCurrent && <span className="badge">You have this</span>}
                      </span>
                    </td>
                    <td className="num strong">{pct(p)}</td>
                    <td className="num subtle">{pct(odds.orBetter[c])}</td>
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
            Hand chances are exact: every possible remaining board ({odds.runouts.toLocaleString()}) was checked.
          </p>
        </>
      )}
    </section>
  );
}
