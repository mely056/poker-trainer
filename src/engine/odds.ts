import { type Card, fullDeck } from './cards';
import { categoryOf, evaluate, handFlags, HAND_CATEGORIES } from './evaluator';

export interface HandOdds {
  /** Probability (0..1) that each category is your best hand once all 5 board cards are out. */
  exact: number[];
  /** Probability that you finish with this category or better. */
  orBetter: number[];
  /**
   * Probability (0..1) that you will HAVE each hand type by the river (counting hands you
   * already have as 100%), whether or not you also end up with something better.
   */
  makes: number[];
  /** Hand types you already have with the cards showing now. */
  made: boolean[];
  /** Your best hand category right now (null before the flop). */
  current: number | null;
  /** Number of run-outs enumerated. */
  runouts: number;
}

/**
 * Exact odds for every hand category, by enumerating every possible remaining board.
 * Preflop this is C(50,5) = 2,118,760 boards; flop 1,081; turn 46; river 1.
 */
export function handOdds(hole: Card[], board: Card[]): HandOdds {
  if (hole.length !== 2) throw new Error('Need exactly 2 hole cards');
  if (board.length > 5 || board.length === 1 || board.length === 2) throw new Error('Board must have 0, 3, 4 or 5 cards');
  const used = new Set([...hole, ...board]);
  if (used.size !== hole.length + board.length) throw new Error('Duplicate cards');
  const remaining = fullDeck().filter((c) => !used.has(c));
  const need = 5 - board.length;

  const hand = new Int32Array(7);
  hand.set(hole, 0);
  hand.set(board, 2);
  const counts = new Float64Array(10);
  const makeCounts = new Float64Array(10);
  const n = remaining.length;
  let runouts = 0;

  const idx = new Int32Array(need);
  for (let i = 0; i < need; i++) idx[i] = i;
  // Iterate all combinations of `need` cards from `remaining`.
  while (true) {
    for (let i = 0; i < need; i++) hand[2 + board.length + i] = remaining[idx[i]];
    counts[categoryOf(evaluate(hand, 7))]++;
    const f = handFlags(hand, 7);
    for (let c = 0; c < 10; c++) if (f & (1 << c)) makeCounts[c]++;
    runouts++;
    let i = need - 1;
    while (i >= 0 && idx[i] === n - need + i) i--;
    if (i < 0) break;
    idx[i]++;
    for (let j = i + 1; j < need; j++) idx[j] = idx[j - 1] + 1;
    if (need === 0) break;
  }

  const exact = Array.from(counts, (c) => c / runouts);
  const orBetter = new Array(10).fill(0);
  let acc = 0;
  for (let c = 9; c >= 0; c--) {
    acc += exact[c];
    orBetter[c] = Math.min(1, acc);
  }
  const current = board.length >= 3 ? categoryOf(evaluate([...hole, ...board])) : null;
  const nowFlags = handFlags([...hole, ...board]);
  const made = Array.from({ length: 10 }, (_, c) => (nowFlags & (1 << c)) !== 0);
  const makes = Array.from(makeCounts, (c) => c / runouts);
  return { exact, orBetter, makes, made, current, runouts };
}

export interface Equity {
  win: number;
  tie: number;
  lose: number;
  samples: number;
}

/** Monte Carlo chance of winning at showdown against `opponents` random hands. */
export function equityVsRandom(
  hole: Card[],
  board: Card[],
  opponents: number,
  samples = 20000,
  rng: () => number = Math.random,
): Equity {
  const used = new Set([...hole, ...board]);
  const remaining = fullDeck().filter((c) => !used.has(c));
  const needBoard = 5 - board.length;
  const draw = needBoard + opponents * 2;
  const deck = remaining.slice();
  const fullBoard = new Int32Array(5);
  const me = new Int32Array(7);
  const opp = new Int32Array(7);
  let win = 0;
  let tie = 0;

  for (let s = 0; s < samples; s++) {
    // Partial Fisher-Yates: draw only the cards we need.
    for (let i = 0; i < draw; i++) {
      const j = i + Math.floor(rng() * (deck.length - i));
      const t = deck[i];
      deck[i] = deck[j];
      deck[j] = t;
    }
    for (let i = 0; i < board.length; i++) fullBoard[i] = board[i];
    for (let i = 0; i < needBoard; i++) fullBoard[board.length + i] = deck[i];
    me[0] = hole[0];
    me[1] = hole[1];
    me.set(fullBoard, 2);
    const myScore = evaluate(me, 7);
    let best = 0;
    let bestCount = 0;
    for (let o = 0; o < opponents; o++) {
      opp[0] = deck[needBoard + o * 2];
      opp[1] = deck[needBoard + o * 2 + 1];
      opp.set(fullBoard, 2);
      const sc = evaluate(opp, 7);
      if (sc > best) {
        best = sc;
        bestCount = 1;
      } else if (sc === best) bestCount++;
    }
    if (myScore > best) win++;
    else if (myScore === best) tie += 1 / (bestCount + 1);
  }
  return { win: win / samples, tie: tie / samples, lose: 1 - (win + tie) / samples, samples };
}

export { HAND_CATEGORIES };
