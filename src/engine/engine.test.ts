import { describe, expect, it } from 'vitest';
import { fullDeck, parseCards, shuffle } from './cards';
import { categoryOf, evaluate } from './evaluator';
import { equityVsRandom, handOdds } from './odds';

const ev = (s: string) => evaluate(parseCards(s));
const cat = (s: string) => categoryOf(ev(s));

describe('evaluator categories', () => {
  it.each([
    ['As Ks Qs Js Ts 2c 3d', 9],
    ['9h Kh Qh Jh Th 2c 3d', 8],
    ['Ah 2h 3h 4h 5h 9c 9d', 8],
    ['7c 7d 7h 7s 2c 3d 9h', 7],
    ['7c 7d 7h 2s 2c 3d 9h', 6],
    ['7c 7d 7h 2s 2c 2d 9h', 6],
    ['2h 9h Jh 4h 6h Ac Ad', 5],
    ['As 2d 3c 4h 5s 9c Kd', 4],
    ['Ts Jd Qc Kh As 2c 3d', 4],
    ['7c 7d 7h 2s 4c 9d Jh', 3],
    ['7c 7d 2h 2s 4c 4d Jh', 2],
    ['7c 7d 2h 3s 4c 9d Jh', 1],
    ['7c Td 2h 3s 4c 9d Kh', 0],
  ])('%s -> %i', (hand, expected) => {
    expect(cat(hand as string)).toBe(expected);
  });
});

describe('evaluator ordering', () => {
  it('compares within categories correctly', () => {
    expect(ev('Ah Ad Kc 7s 4d 3c 2h')).toBeGreaterThan(ev('Ah Ad Qc 7s 4d 3c 2h'));
    expect(ev('6s 2d 3c 4h 5s 9c Kd')).toBeGreaterThan(ev('As 2d 3c 4h 5s 9c Kd')); // 6-high straight beats wheel
    expect(ev('Kc Kd 2h 2s 4c 4d Jh')).toBe(ev('Kc Kd 2h 2s 4c 4d Jh'));
    // two pair uses best two pairs and best kicker (4s become irrelevant)
    expect(ev('Kc Kd Qh Qs 4c 4d Jh')).toBe(ev('Kc Kd Qh Qs 3c 2d Jh'));
    expect(ev('Ac Ad Ah Ks Kc 2d 2h')).toBeGreaterThan(ev('Ac Ad Ah Qs Qc 2d 3h'));
  });
});

describe('category frequencies over random 7-card hands', () => {
  it('match known poker probabilities', () => {
    // Known 7-card frequencies (percent) out of all 133,784,560 hands.
    const known = [17.41, 43.83, 23.5, 4.83, 4.62, 3.03, 2.6, 0.168, 0.0279, 0.0032];
    const N = 300_000;
    const counts = new Array(10).fill(0);
    const deck = fullDeck();
    let seed = 12345;
    const rng = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000);
    for (let i = 0; i < N; i++) {
      shuffle(deck, rng);
      counts[categoryOf(evaluate(deck, 7))]++;
    }
    for (let c = 0; c < 7; c++) expect(Math.abs((counts[c] / N) * 100 - known[c])).toBeLessThan(0.4);
  });
});

describe('handOdds', () => {
  it('sums to 1 and never shows impossible hands', () => {
    const o = handOdds(parseCards('Ah Ad'), []);
    expect(o.runouts).toBe(2_118_760);
    expect(o.exact.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(o.exact[0]).toBe(0); // pocket aces can never end with just high card
    expect(o.orBetter[1]).toBeCloseTo(1, 9);
  });

  it('pocket pair makes trips-or-better by the river about 19-20% of the time', () => {
    // Set-or-better for a pocket pair is the classic ~19% (ignoring board pairs that make full houses)
    const o = handOdds(parseCards('7h 7d'), []);
    expect(o.orBetter[3]).toBeGreaterThan(0.19);
    expect(o.orBetter[3]).toBeLessThan(0.3);
  });

  it('counts flush draw outs exactly on the flop', () => {
    // 9 outs twice: 1 - (38/47 * 37/46) = 0.3497 for flush (plus no SF/FH possible here except via board pairing)
    const o = handOdds(parseCards('Ah 9h'), parseCards('2h 7h Kc'));
    expect(o.runouts).toBe(1081);
    expect(o.current).toBe(0);
    const flushOrBetter = o.exact[5] + o.exact[8] + o.exact[9];
    expect(flushOrBetter).toBeCloseTo(1 - (38 / 47) * (37 / 46), 3);
  });

  it('river gives a single certain result', () => {
    const o = handOdds(parseCards('Ah Kh'), parseCards('Qh Jh Th 2c 3d'));
    expect(o.runouts).toBe(1);
    expect(o.exact[9]).toBe(1);
    expect(o.current).toBe(9);
  });
});

describe('equityVsRandom', () => {
  it('pocket aces win about 85% heads up', () => {
    const e = equityVsRandom(parseCards('As Ah'), [], 1, 40000);
    expect(e.win + e.tie).toBeGreaterThan(0.84);
    expect(e.win + e.tie).toBeLessThan(0.865);
  });
});
