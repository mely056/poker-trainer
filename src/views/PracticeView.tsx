import { useMemo, useState } from 'react';
import { fullDeck, shuffle, type Card } from '../engine/cards';
import { PlayingCard } from '../components/PlayingCard';
import { OddsPanel } from '../components/OddsPanel';
import { CardPicker } from '../components/CardPicker';
import { useOdds } from '../useOdds';
import { suggestMove } from '../engine/advice';

type Slot = Card | null;
type Target = { kind: 'hole' | 'board'; index: number } | null;

const STAGES = ['Preflop', '', '', 'Flop', 'Turn', 'River'];

export function PracticeView() {
  const [hole, setHole] = useState<Slot[]>([null, null]);
  const [board, setBoard] = useState<Slot[]>([null, null, null, null, null]);
  const [opponents, setOpponents] = useState(1);
  const [picking, setPicking] = useState<Target>(null);

  const used = useMemo(() => new Set([...hole, ...board].filter((c): c is Card => c !== null)), [hole, board]);
  const holeCards = hole.filter((c): c is Card => c !== null);
  const boardFilled = board.filter((c): c is Card => c !== null);
  // Odds need 0, 3, 4 or 5 board cards. With 1-2 picked, fall back to preflop odds.
  const effectiveBoard = boardFilled.length >= 3 ? boardFilled : [];
  const histories = useMemo(() => Array.from({ length: opponents }, () => ({ raises: 0, calls: 0 })), [opponents]);
  const { odds, equity, loading } = useOdds(holeCards.length === 2 ? holeCards : [], effectiveBoard, histories);

  const drawRandom = (exclude: Set<Card>, n: number) => shuffle(fullDeck().filter((c) => !exclude.has(c))).slice(0, n);

  const newHand = () => {
    const [a, b] = drawRandom(new Set(), 2);
    setHole([a, b]);
    setBoard([null, null, null, null, null]);
  };

  const nextStreet = () => {
    if (holeCards.length < 2) return newHand();
    const filled = boardFilled.length;
    const target = filled < 3 ? 3 : filled + 1;
    if (target > 5) return;
    const extra = drawRandom(used, target - filled);
    const nb = [...board];
    let k = 0;
    for (let i = 0; i < 5 && k < extra.length; i++) if (nb[i] === null) nb[i] = extra[k++];
    setBoard(nb);
  };

  const clearAll = () => {
    setHole([null, null]);
    setBoard([null, null, null, null, null]);
  };

  const pick = (c: Card) => {
    if (!picking) return;
    if (picking.kind === 'hole') setHole((h) => h.map((x, i) => (i === picking.index ? c : x)));
    else setBoard((b) => b.map((x, i) => (i === picking.index ? c : x)));
    setPicking(null);
  };

  const pickerUsed = useMemo(() => {
    const s = new Set(used);
    if (picking) {
      const current = picking.kind === 'hole' ? hole[picking.index] : board[picking.index];
      if (current !== null) s.delete(current);
    }
    return s;
  }, [used, picking, hole, board]);

  const stage = holeCards.length < 2 ? 'Waiting for cards' : STAGES[effectiveBoard.length];
  const nextLabel =
    holeCards.length < 2 ? 'Deal hand' : boardFilled.length < 3 ? 'Deal flop' : boardFilled.length === 3 ? 'Deal turn' : boardFilled.length === 4 ? 'Deal river' : 'Hand complete';

  return (
    <main className="layout">
      <section className="table-area">
        <div className="felt">
          <div className="opponents">
            {Array.from({ length: opponents }, (_, i) => (
              <div className="opp" key={i}>
                <PlayingCard faceDown small />
                <PlayingCard faceDown small />
              </div>
            ))}
          </div>

          <div className="board">
            {board.map((c, i) => (
              <PlayingCard key={i} card={c} label={i < 3 ? 'Flop' : i === 3 ? 'Turn' : 'River'} onClick={() => setPicking({ kind: 'board', index: i })} />
            ))}
          </div>
          {boardFilled.length > 0 && boardFilled.length < 3 && <p className="hint">Pick at least 3 board cards (the flop) to update the odds.</p>}

          <div className="hero">
            <div className="hole">
              {hole.map((c, i) => (
                <PlayingCard key={i} card={c} label="You" onClick={() => setPicking({ kind: 'hole', index: i })} />
              ))}
            </div>
            <p className="subtle">Tap any card or empty slot to choose a specific card.</p>
          </div>
        </div>

        <div className="controls">
          <button type="button" className="btn primary" onClick={nextStreet} disabled={boardFilled.length === 5 && holeCards.length === 2}>
            {nextLabel}
          </button>
          <button type="button" className="btn" onClick={newHand}>New hand</button>
          <button type="button" className="btn ghost" onClick={clearAll}>Clear</button>
          <label className="opp-select">
            Opponents
            <select value={opponents} onChange={(e) => setOpponents(Number(e.target.value))}>
              {Array.from({ length: 9 }, (_, i) => (
                <option key={i} value={i}>{i}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <OddsPanel
        odds={odds}
        equity={equity}
        loading={loading}
        opponents={opponents}
        stage={stage}
        advice={odds && equity ? suggestMove({ equity: equity.equity, margin: equity.margin, opponents, toCall: 0, pot: 0 }) : null}
      />

      {picking && (
        <CardPicker
          used={pickerUsed}
          onPick={pick}
          onClose={() => setPicking(null)}
          title={picking.kind === 'hole' ? `Choose your hole card ${picking.index + 1}` : `Choose board card ${picking.index + 1}`}
        />
      )}
    </main>
  );
}
