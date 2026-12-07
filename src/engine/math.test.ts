/**
 * Extensive checks of the odds math against an independent, deliberately simple
 * reference implementation and against closed-form probabilities.
 */
import { describe, expect, it } from 'vitest';
import { type Card, fullDeck, parseCards, shuffle } from './cards';
import { categoryOf, evaluate, handFlags } from './evaluator';
import { equityVsRandom, handOdds } from './odds';
import { suggestMove } from './advice';

// ---------- Reference implementation (slow, written separately on purpose) ----------

function combos<T>(arr: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [first, ...rest] = arr;
  return [...combos(rest, k - 1).map((c) => [first, ...c]), ...combos(rest, k)];
}

/** Classify exactly 5 cards. Returns [category, ...tiebreak ranks]. */
function refFive(cards: Card[]): number[] {
  const ranks = cards.map((c) => Math.floor(c / 4)).sort((a, b) => b - a);
  const suits = cards.map((c) => c % 4);
  const flush = suits.every((s) => s === suits[0]);
  const uniq = [...new Set(ranks)];
  let straightHi = -1;
  if (uniq.length === 5) {
    if (ranks[0] - ranks[4] === 4) straightHi = ranks[0];
    else if (ranks.join() === '12,3,2,1,0') straightHi = 3;
  }
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  // Group ranks by count desc, then rank desc
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const shape = groups.map((g) => g[1]).join('');
  const byGroup = groups.map((g) => g[0]);
  if (straightHi >= 0 && flush) return straightHi === 12 ? [9, 12] : [8, straightHi];
  if (shape === '41') return [7, ...byGroup];
  if (shape === '32') return [6, ...byGroup];
  if (flush) return [5, ...ranks];
  if (straightHi >= 0) return [4, straightHi];
  if (shape === '311') return [3, ...byGroup];
  if (shape === '221') return [2, ...byGroup];
  if (shape === '2111') return [1, ...byGroup];
  return [0, ...ranks];
}

const cmp = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? -1) - (b[i] ?? -1);
    if (d) return d;
  }
  return 0;
};

/** Best 5 of 7 by trying all 21 combinations. */
function refBest(cards: Card[]): number[] {
  let best: number[] = [-1];
  for (const c of combos(cards, 5)) {
    const v = refFive(c);
    if (cmp(v, best) > 0) best = v;
  }
  return best;
}

/** Which hand types are present, written from scratch with simple counting. */
function refFlags(cards: Card[]): boolean[] {
  const byRank: Record<number, number> = {};
  const bySuit: Record<number, number[]> = {};
  for (const c of cards) {
    const r = Math.floor(c / 4);
    const s = c % 4;
    byRank[r] = (byRank[r] ?? 0) + 1;
    (bySuit[s] ??= []).push(r);
  }
  const cnt = Object.values(byRank);
  const hasRun = (rs: number[]) => {
    const set = new Set(rs);
    const seq = [12, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]; // ace low and high
    for (let i = 0; i + 5 <= seq.length; i++) if (seq.slice(i, i + 5).every((r) => set.has(r))) return true;
    return false;
  };
  const flushSuits = Object.values(bySuit).filter((rs) => rs.length >= 5);
  return [
    true,
    cnt.some((n) => n >= 2),
    cnt.filter((n) => n >= 2).length >= 2,
    cnt.some((n) => n >= 3),
    hasRun(Object.keys(byRank).map(Number)),
    flushSuits.length > 0,
    cnt.some((n) => n >= 3) && cnt.filter((n) => n >= 2).length >= 2,
    cnt.some((n) => n === 4),
    flushSuits.some((rs) => hasRun(rs)),
    flushSuits.some((rs) => [8, 9, 10, 11, 12].every((r) => rs.includes(r))),
  ];
}

function seeded(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000);
}

const C = (n: number, k: number): number => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
};

/** Reference odds by brute-force enumeration with the reference code. */
function refOdds(hole: Card[], board: Card[]) {
  const used = new Set([...hole, ...board]);
  const rest = fullDeck().filter((c) => !used.has(c));
  const makes = new Array(10).fill(0);
  const exact = new Array(10).fill(0);
  const runs = combos(rest, 5 - board.length);
  for (const add of runs) {
    const seven = [...hole, ...board, ...add];
    refFlags(seven).forEach((f, i) => f && makes[i]++);
    exact[refBest(seven)[0]]++;
  }
  return { makes: makes.map((m) => m / runs.length), exact: exact.map((e) => e / runs.length), runs: runs.length };
}

// ---------- Tests ----------

describe('evaluator vs brute-force reference', () => {
  it('matches the reference category on 20,000 random 7-card hands', () => {
    const rng = seeded(7);
    const deck = fullDeck();
    for (let i = 0; i < 20000; i++) {
      shuffle(deck, rng);
      const seven = deck.slice(0, 7);
      expect(categoryOf(evaluate(seven))).toBe(refBest(seven)[0]);
    }
  });

  it('ranks hands in the same order as the reference (20,000 random showdowns)', () => {
    const rng = seeded(8);
    const deck = fullDeck();
    for (let i = 0; i < 20000; i++) {
      shuffle(deck, rng);
      const board = deck.slice(4, 9);
      const a = [deck[0], deck[1], ...board];
      const b = [deck[2], deck[3], ...board];
      const got = Math.sign(evaluate(a) - evaluate(b));
      const want = Math.sign(cmp(refBest(a), refBest(b)));
      expect(got).toBe(want);
    }
  });

  it('finds the same hand types present as the reference on 50,000 random hands of 2-7 cards', () => {
    const rng = seeded(9);
    const deck = fullDeck();
    for (let i = 0; i < 50000; i++) {
      shuffle(deck, rng);
      const n = [2, 5, 6, 7][i % 4];
      const cards = deck.slice(0, n);
      const f = handFlags(cards);
      const ref = refFlags(cards);
      for (let c = 0; c < 10; c++) expect(((f >> c) & 1) === 1).toBe(ref[c]);
    }
  });
});

describe('handOdds vs brute-force reference', () => {
  it('matches exactly on 25 random flops and 25 random turns', () => {
    const rng = seeded(10);
    const deck = fullDeck();
    for (let i = 0; i < 50; i++) {
      shuffle(deck, rng);
      const hole = deck.slice(0, 2);
      const board = deck.slice(2, i < 25 ? 5 : 6);
      const mine = handOdds(hole, board);
      const ref = refOdds(hole, board);
      expect(mine.runouts).toBe(ref.runs);
      for (let c = 0; c < 10; c++) {
        expect(mine.makes[c]).toBeCloseTo(ref.makes[c], 12);
        expect(mine.exact[c]).toBeCloseTo(ref.exact[c], 12);
      }
    }
  }, 60000);
});

describe('hands you already have show 100%', () => {
  it('pocket pair preflop: One Pair is 100% and marked made', () => {
    const o = handOdds(parseCards('8h 8d'), []);
    expect(o.makes[1]).toBe(1);
    expect(o.made[1]).toBe(true);
    expect(o.made[2]).toBe(false);
  });

  it('pair on the flop stays 100%, and two pair on the flop makes pair and two pair 100%', () => {
    let o = handOdds(parseCards('Ah 7d'), parseCards('As 2c 9h'));
    expect(o.makes[1]).toBe(1);
    expect(o.current).toBe(1);
    o = handOdds(parseCards('Ah 7d'), parseCards('As 7c 9h'));
    expect(o.makes[1]).toBe(1);
    expect(o.makes[2]).toBe(1);
    expect(o.makes[3]).toBeLessThan(1);
  });

  it('a made flush is 100% and a made royal flush lights up everything it contains', () => {
    let o = handOdds(parseCards('2h 7h'), parseCards('9h Jh Kh'));
    expect(o.makes[5]).toBe(1);
    o = handOdds(parseCards('As Ks'), parseCards('Qs Js Ts'));
    expect(o.makes[9]).toBe(1);
    expect(o.makes[8]).toBe(1);
    expect(o.makes[5]).toBe(1);
    expect(o.makes[4]).toBe(1);
  });

  it('chances never go down for hands already made, on 200 random spots', () => {
    const rng = seeded(11);
    const deck = fullDeck();
    for (let i = 0; i < 200; i++) {
      shuffle(deck, rng);
      const o = handOdds(deck.slice(0, 2), deck.slice(2, 2 + [3, 4, 5][i % 3]));
      for (let c = 0; c < 10; c++) if (o.made[c]) expect(o.makes[c]).toBe(1);
      for (let c = 0; c < 10; c++) expect(o.makes[c]).toBeGreaterThanOrEqual(o.exact[c] - 1e-12);
    }
  });
});

describe('closed-form probabilities', () => {
  const total = C(50, 5);

  it('unpaired hole cards make at least a pair 77.7% of the time by the river', () => {
    // No pair means all 7 ranks differ: pick 5 of the other 11 ranks, any suit each.
    const noPair = (C(11, 5) * 4 ** 5) / total;
    const o = handOdds(parseCards('Ah Kd'), []);
    expect(o.makes[1]).toBeCloseTo(1 - noPair, 10);
    expect(o.makes[1]).toBeCloseTo(0.7767, 3);
  });

  it('suited hole cards make a flush 6.6% of the time (own suit or a five-card board flush)', () => {
    const ownSuit = (C(11, 3) * C(39, 2) + C(11, 4) * C(39, 1) + C(11, 5)) / total;
    const boardFlush = (3 * C(13, 5)) / total;
    const o = handOdds(parseCards('Ah Kh'), []);
    expect(o.makes[5]).toBeCloseTo(ownSuit + boardFlush, 10);
  });

  it('pocket pair hits four of a kind at least 0.82% of the time', () => {
    const o = handOdds(parseCards('8h 8d'), []);
    // Both remaining 8s come: C(48,3) boards. Board quads in another rank add a little.
    const both8s = C(48, 3) / total;
    const boardQuads = (12 * 46 - 0) / total; // 4 of another rank + 1 other card (not double counted with both 8s since 5 cards)
    expect(o.makes[7]).toBeCloseTo(both8s + boardQuads, 10);
  });

  it('flush draw on the flop: 9 outs twice = 34.97%', () => {
    const o = handOdds(parseCards('Ah 9h'), parseCards('2h 7h Kc'));
    expect(o.makes[5]).toBeCloseTo(1 - (38 / 47) * (37 / 46), 12);
  });

  it('open-ended straight draw on the flop: 8 outs twice = 31.45%', () => {
    const o = handOdds(parseCards('8c 9d'), parseCards('7h Ts 2c'));
    expect(o.makes[4]).toBeCloseTo(1 - (39 / 47) * (38 / 46), 12);
  });

  it('gutshot on the turn: 4 outs in 46 = 8.70%', () => {
    const o = handOdds(parseCards('8c 9d'), parseCards('Jh Qs 2c 2d'));
    expect(o.makes[4]).toBeCloseTo(4 / 46, 12);
  });

  it('set on the river can only be counted once (single run-out)', () => {
    const o = handOdds(parseCards('8c 8d'), parseCards('8h Ts 2c 3d Kc'));
    expect(o.runouts).toBe(1);
    expect(o.makes.slice(0, 4)).toEqual([1, 1, 0, 1]);
  });
});

describe('suggested move', () => {
  it('raises with a strong hand, checks a weak one when free', () => {
    expect(suggestMove({ equity: 0.8, opponents: 1, toCall: 0, pot: 30 }).move).toBe('Raise');
    expect(suggestMove({ equity: 0.3, opponents: 1, toCall: 0, pot: 30 }).move).toBe('Check');
  });

  it('calls when equity beats pot odds and folds when it does not', () => {
    // Call 50 into 100: need 50 / 150 = 33%
    expect(suggestMove({ equity: 0.4, opponents: 1, toCall: 50, pot: 100 }).move).toBe('Call');
    expect(suggestMove({ equity: 0.25, opponents: 1, toCall: 50, pot: 100 })).toMatchObject({ move: 'Fold' });
    expect(suggestMove({ equity: 0.25, opponents: 1, toCall: 50, pot: 100 }).needed).toBeCloseTo(1 / 3, 10);
  });

  it('needs less equity to be "strong" against more opponents', () => {
    expect(suggestMove({ equity: 0.45, opponents: 3, toCall: 0, pot: 40 }).move).toBe('Raise');
    expect(suggestMove({ equity: 0.45, opponents: 1, toCall: 0, pot: 40 }).move).toBe('Check');
  });
});


describe('kicker regressions (bug found by the reference check)', () => {
  const ev = (s: string) => evaluate(parseCards(s));
  it('compares every kicker', () => {
    expect(ev('2c 2d Qh Ts 9c 4d 3h')).toBeGreaterThan(ev('2c 2d Qh Ts 8c 4d 3h')); // third pair kicker
    expect(ev('Kc Kd 5h 5s Ac 3d 2h')).toBeGreaterThan(ev('Kc Kd 5h 5s Qc 3d 2h')); // two pair kicker
    expect(ev('7c 7d 7h 7s Ac 3d 2h')).toBeGreaterThan(ev('7c 7d 7h 7s Kc 3d 2h')); // quads kicker
    expect(ev('9c 9d 9h As Qc 3d 2h')).toBeGreaterThan(ev('9c 9d 9h As Jc 3d 2h')); // trips second kicker
  });
});

describe('win chance', () => {
  it('matches exact enumeration on the river vs one opponent (all 990 opponent hands)', () => {
    const rng = seeded(12);
    const deck = fullDeck();
    for (let t = 0; t < 10; t++) {
      shuffle(deck, rng);
      const hole = deck.slice(0, 2);
      const board = deck.slice(2, 7);
      const rest = deck.slice(7);
      const me = evaluate([...hole, ...board]);
      let eq = 0;
      const opps = combos(rest, 2);
      for (const o of opps) {
        const them = evaluate([...o, ...board]);
        eq += me > them ? 1 : me === them ? 0.5 : 0;
      }
      eq /= opps.length;
      const mc = equityVsRandom(hole, board, 1, 40000, rng);
      expect(Math.abs(mc.win + mc.tie - eq)).toBeLessThan(0.012);
    }
  });

  it('matches published preflop equities vs one random hand', () => {
    const rng = seeded(13);
    const check = (h: string, expected: number) => {
      const e = equityVsRandom(parseCards(h), [], 1, 80000, rng);
      expect(Math.abs(e.win + e.tie - expected)).toBeLessThan(0.008);
    };
    check('As Ad', 0.852);
    check('Ks Kd', 0.824);
    check('As Ks', 0.670);
    check('7s 2d', 0.346);
  });
});
