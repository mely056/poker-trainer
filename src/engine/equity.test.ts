import { describe, expect, it } from 'vitest';
import { type Card, fullDeck, parseCards, shuffle } from './cards';
import { evaluate } from './evaluator';
import { equity, exactHeadsUp, simulate } from './equity';
import { HAND_CLASSES, classCombos, handClassIndex } from './handClass';
import { PREFLOP_EQUITY } from './preflopEquity';
import { CLASSES_BY_STRENGTH, rangeFor, topRange } from './ranges';
import { suggestMove } from './advice';

/** mulberry32: a small, good-quality seeded random number generator. */
function seeded(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pairs(cards: Card[]): Card[][] {
  const out: Card[][] = [];
  for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) out.push([cards[i], cards[j]]);
  return out;
}

/** Plain brute force: every opponent hand x every run-out, written without shared code paths. */
function bruteHeadsUp(hole: Card[], board: Card[], weight: (a: Card, b: Card) => number = () => 1): number {
  const used = new Set([...hole, ...board]);
  const rest = fullDeck().filter((c) => !used.has(c));
  let got = 0;
  let total = 0;
  for (const opp of pairs(rest)) {
    const w = weight(opp[0], opp[1]);
    if (!w) continue;
    const left = rest.filter((c) => c !== opp[0] && c !== opp[1]);
    const runs = board.length === 5 ? [[]] : board.length === 4 ? left.map((c) => [c]) : pairs(left);
    for (const run of runs) {
      const b = [...board, ...run];
      const me = evaluate([...hole, ...b]);
      const them = evaluate([...opp, ...b]);
      got += w * (me > them ? 1 : me === them ? 0.5 : 0);
      total += w;
    }
  }
  return got / total;
}

describe('exact heads-up equity', () => {
  it('matches plain brute force on 20 random rivers, 10 turns and 3 flops', () => {
    const rng = seeded(21);
    const deck = fullDeck();
    for (const [n, boardLen] of [[20, 5], [10, 4], [3, 3]] as const) {
      for (let t = 0; t < n; t++) {
        shuffle(deck, rng);
        const hole = deck.slice(0, 2);
        const board = deck.slice(2, 2 + boardLen);
        const e = exactHeadsUp(hole, board);
        expect(e.exact).toBe(true);
        expect(e.equity).toBeCloseTo(bruteHeadsUp(hole, board), 12);
      }
    }
  }, 120000);

  it('weights opponent hands by range exactly (KK vs only-aces on the flop)', () => {
    const hole = parseCards('Ks Kd');
    const board = parseCards('2c 7d 9h');
    const onlyAces = new Float64Array(169);
    onlyAces[HAND_CLASSES.indexOf('AA')] = 1;
    const e = exactHeadsUp(hole, board, onlyAces);
    const isAA = (a: Card, b: Card) => (a >> 2 === 12 && b >> 2 === 12 ? 1 : 0);
    expect(e.equity).toBeCloseTo(bruteHeadsUp(hole, board, isAA), 12);
    // KK needs one of the two remaining kings: about 8.4%
    expect(e.equity).toBeGreaterThan(0.08);
    expect(e.equity).toBeLessThan(0.1);
  });
});

describe('preflop table', () => {
  it('has all 169 starting hands, and matches published equities vs a random hand', () => {
    expect(Object.keys(PREFLOP_EQUITY)).toHaveLength(169);
    const published: Record<string, number> = { AA: 0.8520, KK: 0.8240, QQ: 0.7993, AKs: 0.6704, AKo: 0.6538, '72o': 0.3458, '32o': 0.3230, JTs: 0.5753, '22': 0.5033 };
    for (const [h, v] of Object.entries(published)) expect(Math.abs(PREFLOP_EQUITY[h] - v)).toBeLessThan(0.002);
  });

  it('is used for heads-up preflop vs a random hand', () => {
    const e = equity(parseCards('Ah Ad'), [], [undefined]);
    expect(e.method).toBe('table');
    expect(e.equity).toBeCloseTo(PREFLOP_EQUITY.AA, 10);
  });

  it('agrees with a fresh simulation for 12 random starting hands', () => {
    const rng = seeded(22);
    const deck = fullDeck();
    for (let t = 0; t < 12; t++) {
      shuffle(deck, rng);
      const hole = deck.slice(0, 2);
      const sim = simulate(hole, [], [undefined], 200_000, rng);
      const table = equity(hole, [], [undefined]);
      expect(Math.abs(sim.equity - table.equity)).toBeLessThan(sim.margin * 1.5 + table.margin);
    }
  }, 60000);
});

describe('simulation', () => {
  it('agrees with exact heads-up math within its stated margin', () => {
    const rng = seeded(23);
    const deck = fullDeck();
    let inside = 0;
    for (let t = 0; t < 20; t++) {
      shuffle(deck, rng);
      const hole = deck.slice(0, 2);
      const board = deck.slice(2, 5);
      const ex = exactHeadsUp(hole, board);
      const sim = simulate(hole, board, [undefined], 100_000, rng);
      if (Math.abs(sim.equity - ex.equity) <= sim.margin) inside++;
      expect(Math.abs(sim.equity - ex.equity)).toBeLessThan(sim.margin * 2);
    }
    expect(inside).toBeGreaterThanOrEqual(16); // a 95% margin should cover ~19 of 20
  }, 60000);

  it('deals from ranges correctly: KK vs AA preflop is about 18%', () => {
    const onlyAces = new Float64Array(169);
    onlyAces[HAND_CLASSES.indexOf('AA')] = 1;
    const e = simulate(parseCards('Ks Kd'), [], [onlyAces], 300_000, seeded(24));
    expect(Math.abs(e.equity - 0.1795)).toBeLessThan(0.004);
  });

  it('3-way all-in AA vs KK vs QQ matches the published split', () => {
    const only = (c: string) => {
      const r = new Float64Array(169);
      r[HAND_CLASSES.indexOf(c)] = 1;
      return r;
    };
    const e = simulate(parseCards('As Ah'), [], [only('KK'), only('QQ')], 300_000, seeded(25));
    // AA wins about 66.7% three ways vs KK and QQ
    expect(Math.abs(e.equity - 0.667)).toBeLessThan(0.008);
  });
});

describe('ranges from betting', () => {
  it('topRange covers the right share of the 1,326 hands, strongest first', () => {
    const r = topRange(0.18, 0);
    let combos = 0;
    HAND_CLASSES.forEach((c, i) => (combos += r[i] * classCombos(c)));
    expect(combos / 1326).toBeGreaterThan(0.17);
    expect(combos / 1326).toBeLessThan(0.2);
    expect(r[HAND_CLASSES.indexOf('AA')]).toBe(1);
    expect(r[HAND_CLASSES.indexOf('72o')]).toBe(0);
    expect(CLASSES_BY_STRENGTH[0]).toBe('AA');
  });

  it('a raiser is given a stronger range than a caller, and passive players any two cards', () => {
    expect(rangeFor({ raises: 0, calls: 0 })).toBeUndefined();
    const caller = rangeFor({ raises: 0, calls: 1 })!;
    const raiser = rangeFor({ raises: 1, calls: 0 })!;
    const sum = (r: Float64Array) => r.reduce((a, w, i) => a + w * classCombos(HAND_CLASSES[i]), 0);
    expect(sum(raiser)).toBeLessThan(sum(caller));
    // Facing a raiser lowers a medium hand's chances
    const hole = parseCards('Jh Td');
    const board = parseCards('Jc 6s 2d');
    expect(exactHeadsUp(hole, board, raiser).equity).toBeLessThan(exactHeadsUp(hole, board).equity);
  });

  it('class index lookups are consistent', () => {
    expect(HAND_CLASSES[handClassIndex(parseCards('Ah')[0], parseCards('Kh')[0])]).toBe('AKs');
    expect(HAND_CLASSES[handClassIndex(parseCards('2c')[0], parseCards('7d')[0])]).toBe('72o');
  });
});

describe('suggested move: expected value', () => {
  it('EV(call) = equity x (pot + call) - call, and the call/fold line is exactly the pot odds', () => {
    const a = suggestMove({ equity: 0.4, opponents: 1, toCall: 50, pot: 100 });
    expect(a.callEV).toBeCloseTo(0.4 * 150 - 50, 10);
    expect(a.move).toBe('Call');
    const b = suggestMove({ equity: 1 / 3 - 1e-9, opponents: 1, toCall: 50, pot: 100 });
    expect(b.move).toBe('Fold');
    const c = suggestMove({ equity: 1 / 3, opponents: 1, toCall: 50, pot: 100 });
    expect(c.callEV).toBeCloseTo(0, 9);
    expect(c.move).toBe('Call');
  });

  it('flags close calls inside the margin of error', () => {
    expect(suggestMove({ equity: 0.335, margin: 0.005, opponents: 2, toCall: 50, pot: 100 }).close).toBe(true);
    expect(suggestMove({ equity: 0.45, margin: 0.005, opponents: 2, toCall: 50, pot: 100 }).close).toBe(false);
  });
});
