import { describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import { botAction } from './bots';
import { applyAction, type GameState, isGameOver, legalActions, newGame, potTotal, startHand } from './holdem';

function seeded(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000);
}

function game(n: number, stack = 1000) {
  return newGame({
    players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true, difficulty: (['easy', 'medium', 'hard'] as const)[i % 3] })),
    startingStack: stack,
    smallBlind: 5,
    bigBlind: 10,
  });
}

const chips = (s: GameState) => s.players.reduce((a, p) => a + p.stack, 0) + (s.handOver ? 0 : potTotal(s));

/** Rig the deck so specific hole cards and board come out (deck pops from the end). */
function rig(s: GameState, holes: string[], board: string): GameState {
  const live = s.players.map((p, i) => [p, i] as const).filter(([p]) => !p.out);
  const b = parseCards(board);
  for (const [p, i] of live) p.hole = parseCards(holes[i]);
  const used = new Set([...b, ...s.players.flatMap((p) => p.hole)]);
  const rest = Array.from({ length: 52 }, (_, i) => i).filter((c) => !used.has(c));
  // Order: ... river, burn, turn, burn, flop3, flop2, flop1, burn  (popped from the end)
  s.deck = [...rest.slice(8), b[4], rest[0], b[3], rest[1], b[2], b[1], b[0], rest[2]];
  return s;
}

describe('blinds and turn order', () => {
  it('heads up: dealer posts the small blind and acts first preflop, last after', () => {
    let s = startHand(game(2), seeded(1));
    const d = s.dealer;
    expect(s.players[d].bet).toBe(5);
    expect(s.players[1 - d].bet).toBe(10);
    expect(s.toAct).toBe(d);
    s = applyAction(s, { type: 'call' });
    // Big blind gets the option
    expect(s.toAct).toBe(1 - d);
    expect(legalActions(s)!.canCheck).toBe(true);
    s = applyAction(s, { type: 'check' });
    expect(s.street).toBe('flop');
    expect(s.board).toHaveLength(3);
    expect(s.toAct).toBe(1 - d);
  });

  it('3+ players: first to act is left of the big blind', () => {
    const s = startHand(game(4), seeded(2));
    expect(s.dealer).toBe(0);
    expect(s.players[1].bet).toBe(5);
    expect(s.players[2].bet).toBe(10);
    expect(s.toAct).toBe(3);
  });

  it('a raise reopens action and enforces the minimum raise', () => {
    let s = startHand(game(3), seeded(3)); // dealer 0, sb 1, bb 2, utg 0
    s = applyAction(s, { type: 'raise', to: 30 });
    expect(s.currentBet).toBe(30);
    expect(legalActions(s)!.minRaiseTo).toBe(50);
    s = applyAction(s, { type: 'raise', to: 20 }); // below min, clamped up to 50
    expect(s.currentBet).toBe(50);
    s = applyAction(s, { type: 'call' }); // bb calls
    expect(s.toAct).toBe(0);
    s = applyAction(s, { type: 'call' });
    expect(s.street).toBe('flop');
    expect(potTotal(s)).toBe(150);
  });
});

describe('pots', () => {
  it('everyone folding to a raise wins the pot', () => {
    let s = startHand(game(3), seeded(4));
    s = applyAction(s, { type: 'raise', to: 40 });
    s = applyAction(s, { type: 'fold' });
    s = applyAction(s, { type: 'fold' });
    expect(s.handOver).toBe(true);
    expect(s.players[0].stack).toBe(1015);
    expect(chips(s)).toBe(3000);
  });

  it('builds side pots correctly when a short stack is all-in', () => {
    let s = game(3);
    s.players[0].stack = 100; // short
    s.players[1].stack = 500;
    s.players[2].stack = 500;
    s = startHand(s, seeded(5)); // dealer 0, sb 1, bb 2
    // P0 has the best hand, P1 second, P2 worst
    s = rig(s, ['As Ah', 'Ks Kh', '2c 7d'], 'Ad Kd 9c 4s 3h');
    s = applyAction(s, { type: 'raise', to: 100 }); // P0 all-in
    s = applyAction(s, { type: 'raise', to: 300 }); // P1
    s = applyAction(s, { type: 'call' }); // P2
    // flop: P1 and P2 check it down
    while (!s.handOver) s = applyAction(s, { type: 'check' });
    // main pot 300 to P0, side pot 400 to P1
    expect(s.players[0].stack).toBe(300);
    expect(s.players[1].stack).toBe(200 + 400);
    expect(s.players[2].stack).toBe(200);
    expect(s.results.map((r) => r.amount)).toEqual([300, 400]);
  });

  it('returns an uncalled all-in excess and splits ties', () => {
    let s = game(2);
    s.players[0].stack = 1000;
    s.players[1].stack = 200;
    s = startHand(s, seeded(6));
    const d = s.dealer;
    const holes = d === 0 ? ['2c 3d', '2d 3c'] : ['2d 3c', '2c 3d'];
    s = rig(s, holes, 'As Ks Qs Js 9h'); // board plays: split
    s = applyAction(s, { type: 'raise', to: 1000 });
    s = applyAction(s, { type: 'call' });
    expect(s.handOver).toBe(true);
    expect(s.players[0].stack).toBe(1000);
    expect(s.players[1].stack).toBe(200);
  });
});

describe('full bot games', () => {
  it('conserve chips and always finish', () => {
    for (let g = 0; g < 12; g++) {
      const rng = seeded(100 + g);
      const n = 2 + (g % 5);
      let s = game(n, 300);
      let hands = 0;
      while (!isGameOver(s) && hands < 400) {
        s = startHand(s, rng);
        hands++;
        let steps = 0;
        while (!s.handOver) {
          s = applyAction(s, botAction(s, rng));
          expect(chips(s)).toBe(300 * n);
          expect(++steps).toBeLessThan(200);
        }
        expect(s.players.every((p) => p.stack >= 0)).toBe(true);
        expect(chips(s)).toBe(300 * n);
      }
    }
  }, 60000);
});
