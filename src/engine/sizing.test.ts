import { describe, expect, it } from 'vitest';
import { fullDeck, parseCards, shuffle } from './cards';
import { evaluate } from './evaluator';
import { exactHeadsUp } from './equity';
import { HAND_CLASSES } from './handClass';
import { topRange } from './ranges';
import { bestRaise, candidateSizes, equityVsEachHand, preflopRaiseTo, raiseEV, type Spot } from './sizing';
import { adviseWithSize } from './advice';

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const spot = (o: Partial<Spot> = {}): Spot => ({ pot: 100, myBet: 0, currentBet: 0, minRaiseTo: 10, maxRaiseTo: 1000, bigBlind: 10, ...o });

describe('equity vs each hand', () => {
  it('averages back to the exact overall equity (10 random flops, with and without a range)', () => {
    const rng = seeded(31);
    const deck = fullDeck();
    for (let t = 0; t < 10; t++) {
      shuffle(deck, rng);
      const hole = deck.slice(0, 2);
      const board = deck.slice(2, 5 + (t % 3));
      const range = t % 2 ? topRange(0.3) : undefined;
      const d = equityVsEachHand(hole, board, range);
      let s = 0;
      let w = 0;
      for (let k = 0; k < 1326; k++) {
        s += d.weight[k] * d.eq[k];
        w += d.weight[k];
      }
      expect(s / w).toBeCloseTo(exactHeadsUp(hole, board, range).equity, 9);
    }
  }, 60000);

  it('gives the right equity against one specific hand on the river', () => {
    const hole = parseCards('Ah Kh');
    const board = parseCards('Ad 7c 2s 9d 4h');
    const d = equityVsEachHand(hole, board, undefined);
    // vs every hand: compare with direct evaluation
    const used = new Set([...hole, ...board]);
    const rest = fullDeck().filter((c) => !used.has(c));
    let checked = 0;
    let k = 0;
    for (let a = 0; a < 52; a++)
      for (let b = a + 1; b < 52; b++, k++) {
        if (!rest.includes(a) || !rest.includes(b)) {
          expect(d.weight[k]).toBe(0);
          continue;
        }
        const me = evaluate([...hole, ...board]);
        const them = evaluate([a, b, ...board]);
        expect(d.eq[k]).toBe(me > them ? 1 : me === them ? 0.5 : 0);
        checked++;
      }
    expect(checked).toBe(990);
  });
});

describe('raise EV', () => {
  it('matches a hand calculation: river, opponent holds one of two hands', () => {
    // We hold top pair. Opponent has either a set of 7s (beats us) or a weak queen (we beat).
    const hole = parseCards('Ah Kh');
    const board = parseCards('Ad 7c 2s 9d 4h');
    const r = new Float64Array(169);
    r[HAND_CLASSES.indexOf('77')] = 1; // 3 combos left (7c on board)
    r[HAND_CLASSES.indexOf('QJo')] = 1; // 12 combos
    const d = equityVsEachHand(hole, board, r);
    // Bet 50 into 100: opponent needs 50/200 = 25% against our range to call.
    const ev = raiseEV(d, spot(), 50);
    let fold = 0;
    let total = 0;
    let expected = 0;
    for (let k = 0; k < 1326; k++) {
      const w = d.weight[k];
      if (!w) continue;
      total += w;
      if (d.oppStrength[k] >= 0.25) expected += w * (d.eq[k] * 200 - 50);
      else {
        fold += w;
        expected += w * 100;
      }
    }
    expect(ev.foldChance).toBeCloseTo(fold / total, 12);
    expect(ev.ev).toBeCloseTo(expected / total, 12);
    // A set of 7s is strong against any range and always calls; we always lose to it.
    const k77 = [...d.weight].findIndex((w, k) => w > 0 && d.eq[k] === 0);
    expect(d.oppStrength[k77]).toBeGreaterThan(0.9);
  });

  it('opponent strength is their chance to beat a random hand (river check vs brute force)', () => {
    const hole = parseCards('Ah Kh');
    const board = parseCards('Ad 7c 2s 9d 4h');
    const d = equityVsEachHand(hole, board, undefined);
    const used = new Set([...hole, ...board]);
    const rest = fullDeck().filter((c) => !used.has(c));
    // Check 30 opponent hands: fraction of other (non-identical) hands they beat, ignoring card overlap
    const all: number[][] = [];
    for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) all.push([rest[i], rest[j]]);
    const sc = all.map((h) => evaluate([...h, ...board]));
    let k = 0;
    let checked = 0;
    for (let a = 0; a < 52; a++)
      for (let b = a + 1; b < 52; b++, k++) {
        if (!d.weight[k] || checked >= 30 || k % 37) continue;
        const mine = evaluate([a, b, ...board]);
        let s = 0;
        let cnt = 0;
        all.forEach((h, i) => {
          if (h[0] === a && h[1] === b) return;
          cnt++;
          s += mine > sc[i] ? 1 : mine === sc[i] ? 0.5 : 0;
        });
        expect(d.oppStrength[k]).toBeCloseTo(s / cnt, 12);
        checked++;
      }
    expect(checked).toBeGreaterThanOrEqual(20);
  });

  it('only offers legal sizes', () => {
    const s = spot({ currentBet: 40, myBet: 0, minRaiseTo: 80, maxRaiseTo: 300 });
    for (const to of candidateSizes(s)) {
      expect(to).toBeGreaterThanOrEqual(80);
      expect(to).toBeLessThanOrEqual(300);
    }
    expect(Math.max(...candidateSizes(s))).toBeLessThanOrEqual(40 + 140); // never more than the pot
    // all-in is offered when it fits within a pot-sized raise
    expect(candidateSizes(spot({ currentBet: 40, myBet: 0, minRaiseTo: 80, maxRaiseTo: 150 }))).toContain(150);
  });

  it('picks the size with the highest EV among all candidates', () => {
    const d = equityVsEachHand(parseCards('Jh Jd'), parseCards('Js 8c 3d'), topRange(0.5));
    const b = bestRaise(d, spot());
    for (const o of b.all) expect(b.ev).toBeGreaterThanOrEqual(o.ev);
  });
});

describe('full advice', () => {
  it('a set on a dry flop raises for value and names the amount', () => {
    const hole = parseCards('8h 8d');
    const board = parseCards('8s Kc 3d');
    const ranges = [topRange(0.45)];
    const eq = exactHeadsUp(hole, board, ranges[0]);
    const a = adviseWithSize(hole, board, ranges, eq, spot());
    expect(a.move).toBe('Raise');
    expect(a.raiseTo).toBeGreaterThanOrEqual(10);
    expect(a.label).toMatch(/^Bet \d+$/);
  });

  it('pure air facing a big river bet folds', () => {
    const hole = parseCards('5c 4c');
    const board = parseCards('As Kd Qh 9s 2d');
    const ranges = [topRange(0.18)];
    const eq = exactHeadsUp(hole, board, ranges[0]);
    const a = adviseWithSize(hole, board, ranges, eq, spot({ pot: 200, currentBet: 100, myBet: 0, minRaiseTo: 200, maxRaiseTo: 900 }));
    expect(a.move).toBe('Fold');
  });

  it('preflop uses standard sizes: open to 2.5 BB (+1 per caller), re-raise to 3x', () => {
    expect(preflopRaiseTo(spot({ currentBet: 10, minRaiseTo: 20 }))).toBe(25);
    expect(preflopRaiseTo(spot({ currentBet: 10, minRaiseTo: 20, callers: 2 }))).toBe(45);
    expect(preflopRaiseTo(spot({ currentBet: 30, minRaiseTo: 50 }))).toBe(90);
    expect(preflopRaiseTo(spot({ currentBet: 30, minRaiseTo: 50, maxRaiseTo: 60 }))).toBe(60);
  });

  it('chosen move always has the best EV of the options it compared', () => {
    const rng = seeded(32);
    const deck = fullDeck();
    for (let t = 0; t < 8; t++) {
      shuffle(deck, rng);
      const hole = deck.slice(0, 2);
      const board = deck.slice(2, 5);
      const ranges = [topRange(0.4)];
      const eq = exactHeadsUp(hole, board, ranges[0]);
      const s = spot({ pot: 60, currentBet: 20, myBet: 0, minRaiseTo: 40, maxRaiseTo: 500 });
      const a = adviseWithSize(hole, board, ranges, eq, s);
      const callEV = eq.equity * 80 - 20;
      const raise = bestRaise(equityVsEachHand(hole, board, ranges[0]), s).ev;
      const best = Math.max(0, callEV, raise);
      expect(a.moveEV).toBeCloseTo(best, 9);
    }
  }, 60000);
});
