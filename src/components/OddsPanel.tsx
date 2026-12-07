import { HAND_CATEGORIES } from '../engine/evaluator';
import type { HandOdds } from '../engine/odds';
import type { EquityResult } from '../engine/equity';
import type { SizedAdvice } from '../engine/advice';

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
  equity: EquityResult | null;
  loading: boolean;
  opponents: number;
  stage: string;
  advice?: SizedAdvice | null;
  /** How opponents' cards were estimated, e.g. "Bruno: top 18% of hands". */
  rangeNotes?: string[];
}

// Royal Flush down to One Pair. High Card is left out: you always have it.
const ORDER = [9, 8, 7, 6, 5, 4, 3, 2, 1];

export function OddsPanel({ odds, equity, loading, opponents, stage, advice, rangeNotes }: Props) {
  return (
    <section className={`odds-panel ${loading ? 'loading' : ''}`} aria-live="polite">
      {advice && (
        <div className={`advice move-${advice.move.toLowerCase()}`}>
          <div className="advice-label">Suggested move</div>
          <div className="advice-move">
            {advice.label ?? advice.move}
            {advice.close && <span className="close-tag">Close call</span>}
          </div>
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
              <h3>Chance to win vs {opponents} {opponents === 1 ? 'opponent' : 'opponents'}</h3>
              <div className="equity-bar">
                <div className="win" style={{ width: `${equity.win * 100}%` }} />
                <div className="tie" style={{ width: `${equity.tie * 100}%` }} />
              </div>
              <p>
                <strong>{(equity.equity * 100).toFixed(1)}%</strong>
                {equity.tie > 0.0005 && <span className="subtle"> (includes {(equity.tie * 100).toFixed(1)}% from split pots)</span>}
              </p>
              <p className="subtle method">
                {equity.method === 'exact' && 'Exact: every possible opponent hand and every remaining card was checked.'}
                {equity.method === 'table' &&
                  `From a precomputed table of ${(equity.samples / 1e6).toFixed(0)} million deals per starting hand (±${(equity.margin * 100).toFixed(2)}%).`}
                {equity.method === 'simulation' &&
                  `Simulated ${equity.samples.toLocaleString()} deals, accurate to ±${(equity.margin * 100).toFixed(2)}%.`}
              </p>
              {rangeNotes && rangeNotes.length > 0 && <p className="subtle method">Opponents' likely cards, from their betting: {rangeNotes.join(' · ')}</p>}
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
