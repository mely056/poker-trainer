import { equityVsRandom } from '../engine/odds';
import { type Action, type GameState, legalActions, potTotal } from './holdem';

/**
 * Computer opponents.
 * - easy: loose and passive. Calls too much, rarely raises, ignores pot odds.
 * - medium: plays by hand strength vs pot odds, with occasional bluffs.
 * - hard: adjusts for aggression and position, sizes bets to the pot, semi-bluffs draws, mixes up its play.
 */
export function botAction(s: GameState, rng: () => number = Math.random): Action {
  const legal = legalActions(s);
  if (!legal) throw new Error('Bot asked to act when no action is possible');
  const me = s.players[s.toAct];
  const difficulty = me.difficulty ?? 'medium';
  const opponents = s.players.filter((p, i) => i !== s.toAct && !p.out && !p.folded).length;
  const samples = difficulty === 'easy' ? 400 : difficulty === 'medium' ? 1200 : 2500;
  const eq = equityVsRandom(me.hole, s.board, opponents, samples, rng);
  let equity = eq.win + eq.tie;

  const pot = potTotal(s);
  const toCall = legal.callAmount;
  const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;

  const check = (): Action => (legal.canCheck ? { type: 'check' } : { type: 'fold' });
  const call = (): Action => (toCall > 0 ? { type: 'call' } : { type: 'check' });
  const raiseTo = (fractionOfPot: number): Action => {
    if (!legal.canRaise) return call();
    const target = s.currentBet + Math.max(s.bigBlind, Math.round((pot + toCall) * fractionOfPot));
    return { type: 'raise', to: Math.min(Math.max(target, legal.minRaiseTo), legal.maxRaiseTo) };
  };

  if (difficulty === 'easy') {
    const r = rng();
    if (equity > 0.75 && r < 0.4) return raiseTo(0.5);
    if (toCall === 0) return r < 0.1 ? raiseTo(0.5) : check();
    // Calls anything reasonable, regardless of price.
    if (equity > 0.25 || r < 0.35) return toCall >= me.stack && equity < 0.5 && r > 0.3 ? check() : call();
    return check();
  }

  if (difficulty === 'medium') {
    const r = rng();
    if (toCall === 0) {
      if (equity > 0.6) return r < 0.75 ? raiseTo(0.6) : check();
      if (equity > 0.45 && r < 0.25) return raiseTo(0.5);
      return r < 0.08 ? raiseTo(0.5) : check(); // occasional bluff
    }
    if (equity > 0.72 && r < 0.6) return raiseTo(0.75);
    if (equity > potOdds + 0.05) return call();
    return r < 0.06 && toCall <= s.bigBlind * 2 ? call() : check();
  }

  // hard
  // Equity vs random hands overrates us when someone has shown strength: discount for aggression.
  const raises = s.currentBet > (s.street === 'preflop' ? s.bigBlind : 0);
  if (raises) equity *= s.currentBet > pot * 0.5 ? 0.88 : 0.94;
  // Late position (acting near the button) can play a bit wider.
  const n = s.players.length;
  const seatsAfterDealer = (s.toAct - s.dealer + n) % n;
  const latePos = seatsAfterDealer === 0 || seatsAfterDealer >= n - 1;
  if (latePos) equity += 0.03;
  const r = rng();
  const drawStreet = s.street === 'flop' || s.street === 'turn';
  const fairShare = 1 / (opponents + 1);
  // Thresholds scale with the number of opponents: 62% heads up, ~50% three-way, ~40% five-way.
  const valueLine = fairShare + (1 - fairShare) * 0.25;
  const raiseLine = fairShare + (1 - fairShare) * 0.42;

  if (toCall === 0) {
    if (equity > valueLine) return r < 0.85 ? raiseTo(0.66 + r * 0.3) : check(); // value bet, sometimes slow-play
    if (equity > fairShare * 1.15 && r < 0.4) return raiseTo(0.5);
    if (drawStreet && equity > fairShare && r < 0.35) return raiseTo(0.55); // semi-bluff
    if (latePos && opponents <= 2 && r < 0.18) return raiseTo(0.5); // positional bluff
    return check();
  }
  // Implied odds: on the flop and turn, chips behind make drawing a bit more attractive.
  const implied = drawStreet ? 0.04 : 0;
  if (equity > raiseLine && r < 0.75) return raiseTo(0.7 + r * 0.4);
  if (equity + implied > potOdds + 0.02) {
    if (drawStreet && equity > fairShare * 1.2 && r < 0.12) return raiseTo(0.75); // semi-bluff raise
    return call();
  }
  return check();
}
