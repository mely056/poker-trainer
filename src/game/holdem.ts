import { type Card, fullDeck, shuffle } from '../engine/cards';
import { categoryOf, evaluate, HAND_CATEGORIES } from '../engine/evaluator';

/**
 * Pure No-Limit Texas Hold'em game engine. Every function returns a new state,
 * so the same code can later run on a server for multiplayer.
 */

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
export type Difficulty = 'easy' | 'medium' | 'hard';

export interface Player {
  id: string;
  name: string;
  stack: number;
  hole: Card[];
  /** Chips put in on the current street. */
  bet: number;
  /** Chips put in over the whole hand (for side pots). */
  totalBet: number;
  folded: boolean;
  allIn: boolean;
  /** Has acted since the last full bet or raise this street. */
  acted: boolean;
  /** Out of the game (no chips at the start of a hand). */
  out: boolean;
  isBot: boolean;
  difficulty?: Difficulty;
  /** Bets/raises and calls made this hand (blinds excluded), used to estimate their range. */
  handRaises: number;
  handCalls: number;
  lastAction?: string;
}

export interface PotResult {
  amount: number;
  winners: string[];
  handName?: string;
}

export interface GameState {
  players: Player[];
  dealer: number;
  smallBlind: number;
  bigBlind: number;
  deck: Card[];
  board: Card[];
  street: Street;
  /** Index of the player to act, or -1 when nobody can act. */
  toAct: number;
  currentBet: number;
  minRaise: number;
  handNumber: number;
  handOver: boolean;
  results: PotResult[];
  log: string[];
}

export type Action =
  | { type: 'fold' }
  | { type: 'check' }
  | { type: 'call' }
  /** Bet or raise so your total bet this street becomes `to`. */
  | { type: 'raise'; to: number };

export interface NewGameOptions {
  players: Pick<Player, 'id' | 'name' | 'isBot' | 'difficulty'>[];
  startingStack: number;
  smallBlind: number;
  bigBlind: number;
}

export function newGame(opts: NewGameOptions): GameState {
  return {
    players: opts.players.map((p) => ({
      ...p,
      stack: opts.startingStack,
      hole: [],
      bet: 0,
      totalBet: 0,
      folded: false,
      allIn: false,
      acted: false,
      out: false,
      handRaises: 0,
      handCalls: 0,
    })),
    dealer: -1,
    smallBlind: opts.smallBlind,
    bigBlind: opts.bigBlind,
    deck: [],
    board: [],
    street: 'preflop',
    toAct: -1,
    currentBet: 0,
    minRaise: opts.bigBlind,
    handNumber: 0,
    handOver: true,
    results: [],
    log: [],
  };
}

const clone = (s: GameState): GameState => structuredClone(s);

function nextSeat(s: GameState, from: number, pred: (p: Player) => boolean): number {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    if (pred(s.players[i])) return i;
  }
  return -1;
}

const inHand = (p: Player) => !p.out && !p.folded;
const canAct = (p: Player) => inHand(p) && !p.allIn;

export const potTotal = (s: GameState) => s.players.reduce((a, p) => a + p.totalBet, 0);
export const isGameOver = (s: GameState) => s.handOver && s.players.filter((p) => p.stack > 0).length <= 1;

function putIn(p: Player, amount: number): number {
  const a = Math.min(amount, p.stack);
  p.stack -= a;
  p.bet += a;
  p.totalBet += a;
  if (p.stack === 0) p.allIn = true;
  return a;
}

export function startHand(prev: GameState, rng: () => number = Math.random): GameState {
  const s = clone(prev);
  for (const p of s.players) {
    p.out = p.stack <= 0;
    p.hole = [];
    p.bet = 0;
    p.totalBet = 0;
    p.folded = false;
    p.allIn = false;
    p.acted = false;
    p.lastAction = undefined;
    p.handRaises = 0;
    p.handCalls = 0;
  }
  const live = s.players.filter((p) => !p.out);
  if (live.length < 2) throw new Error('Need at least 2 players with chips');

  s.handNumber++;
  s.handOver = false;
  s.results = [];
  s.board = [];
  s.street = 'preflop';
  s.deck = shuffle(fullDeck(), rng);
  s.dealer = nextSeat(s, s.dealer < 0 ? s.players.length - 1 : s.dealer, (p) => !p.out);
  s.log = [`Hand #${s.handNumber}. ${s.players[s.dealer].name} has the dealer button.`];

  for (let r = 0; r < 2; r++) for (const p of s.players) if (!p.out) p.hole.push(s.deck.pop()!);

  const headsUp = live.length === 2;
  const sb = headsUp ? s.dealer : nextSeat(s, s.dealer, (p) => !p.out);
  const bb = nextSeat(s, sb, (p) => !p.out);
  const sbAmt = putIn(s.players[sb], s.smallBlind);
  const bbAmt = putIn(s.players[bb], s.bigBlind);
  s.players[sb].lastAction = `SB ${sbAmt}`;
  s.players[bb].lastAction = `BB ${bbAmt}`;
  s.log.push(`${s.players[sb].name} posts small blind ${sbAmt}.`, `${s.players[bb].name} posts big blind ${bbAmt}.`);
  s.currentBet = s.bigBlind;
  s.minRaise = s.bigBlind;
  s.toAct = nextSeat(s, bb, canAct);
  return settle(s);
}

export interface LegalActions {
  canFold: boolean;
  canCheck: boolean;
  callAmount: number; // 0 when nothing to call
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number; // all-in total
}

export function legalActions(s: GameState): LegalActions | null {
  if (s.handOver || s.toAct < 0) return null;
  const p = s.players[s.toAct];
  const toCall = Math.max(0, s.currentBet - p.bet);
  const maxTo = p.bet + p.stack;
  const othersCanAct = s.players.some((o, i) => i !== s.toAct && canAct(o));
  const minTo = Math.min(s.currentBet + s.minRaise, maxTo);
  return {
    canFold: toCall > 0,
    canCheck: toCall === 0,
    callAmount: Math.min(toCall, p.stack),
    // Raising only makes sense if you have chips beyond a call and someone can respond.
    canRaise: maxTo > s.currentBet && othersCanAct,
    minRaiseTo: minTo,
    maxRaiseTo: maxTo,
  };
}

export function applyAction(prev: GameState, action: Action): GameState {
  const legal = legalActions(prev);
  if (!legal) throw new Error('No action expected');
  const s = clone(prev);
  const p = s.players[s.toAct];
  const toCall = s.currentBet - p.bet;

  switch (action.type) {
    case 'fold':
      p.folded = true;
      p.lastAction = 'Fold';
      s.log.push(`${p.name} folds.`);
      break;
    case 'check':
      if (toCall > 0) throw new Error('Cannot check facing a bet');
      p.lastAction = 'Check';
      s.log.push(`${p.name} checks.`);
      break;
    case 'call': {
      if (toCall <= 0) throw new Error('Nothing to call');
      const a = putIn(p, toCall);
      p.handCalls++;
      p.lastAction = p.allIn ? `All-in ${p.bet}` : `Call ${a}`;
      s.log.push(`${p.name} calls ${a}${p.allIn ? ' and is all-in' : ''}.`);
      break;
    }
    case 'raise': {
      if (!legal.canRaise) throw new Error('Cannot raise');
      const to = Math.min(Math.max(Math.floor(action.to), legal.minRaiseTo), legal.maxRaiseTo);
      const raiseBy = to - s.currentBet;
      const wasBet = s.currentBet === 0;
      p.handRaises++;
      putIn(p, to - p.bet);
      if (raiseBy >= s.minRaise) {
        // A full raise reopens the betting for everyone.
        s.minRaise = raiseBy;
        for (const o of s.players) if (o !== p) o.acted = false;
      } else {
        // An all-in for less than a full raise: players still owe the extra, so they act again.
        for (const o of s.players) if (o !== p && o.bet < to) o.acted = false;
      }
      s.currentBet = to;
      const verb = wasBet ? 'bets' : 'raises to';
      p.lastAction = p.allIn ? `All-in ${to}` : `${wasBet ? 'Bet' : 'Raise'} ${to}`;
      s.log.push(`${p.name} ${verb} ${to}${p.allIn ? ' (all-in)' : ''}.`);
      break;
    }
  }
  p.acted = true;
  s.toAct = nextSeat(s, s.toAct, canAct);
  return settle(s);
}

/** Advance streets / finish the hand when the current betting round is complete. */
function settle(s: GameState): GameState {
  const remaining = s.players.filter(inHand);
  if (remaining.length === 1) return awardUncontested(s, remaining[0]);

  const roundDone = s.players.every((p) => !canAct(p) || (p.acted && p.bet === s.currentBet));
  if (!roundDone) {
    // Make sure toAct points at someone who still needs to act.
    const needs = (p: Player) => canAct(p) && (!p.acted || p.bet < s.currentBet);
    if (s.toAct < 0 || !needs(s.players[s.toAct])) s.toAct = nextSeat(s, s.toAct < 0 ? s.dealer : s.toAct - 1 + s.players.length, needs);
    return s;
  }

  // Betting round complete. If fewer than two players can still bet, run the board out.
  const actors = s.players.filter(canAct).length;
  while (true) {
    if (s.street === 'river') return showdown(s);
    nextStreet(s);
    if (actors >= 2) break;
  }
  return s;
}

function nextStreet(s: GameState): void {
  for (const p of s.players) {
    p.bet = 0;
    p.acted = false;
    if (!p.folded && !p.allIn) p.lastAction = undefined;
  }
  s.currentBet = 0;
  s.minRaise = s.bigBlind;
  s.deck.pop(); // burn
  if (s.street === 'preflop') {
    s.board.push(s.deck.pop()!, s.deck.pop()!, s.deck.pop()!);
    s.street = 'flop';
  } else if (s.street === 'flop') {
    s.board.push(s.deck.pop()!);
    s.street = 'turn';
  } else {
    s.board.push(s.deck.pop()!);
    s.street = 'river';
  }
  s.log.push(`${s.street[0].toUpperCase() + s.street.slice(1)} dealt.`);
  s.toAct = nextSeat(s, s.dealer, canAct);
}

function awardUncontested(s: GameState, winner: Player): GameState {
  const pot = potTotal(s);
  winner.stack += pot;
  s.results = [{ amount: pot, winners: [winner.id] }];
  s.log.push(`${winner.name} wins ${pot}.`);
  return finish(s);
}

function finish(s: GameState): GameState {
  s.handOver = true;
  s.toAct = -1;
  return s;
}

/** Split the pot into main and side pots and pay the best hand in each. */
function showdown(s: GameState): GameState {
  s.street = 'showdown';
  const scores = new Map<string, number>();
  for (const p of s.players) if (inHand(p)) scores.set(p.id, evaluate([...p.hole, ...s.board]));

  const levels = [...new Set(s.players.filter((p) => p.totalBet > 0).map((p) => p.totalBet))].sort((a, b) => a - b);
  let prevLevel = 0;
  const results: PotResult[] = [];
  for (const level of levels) {
    let amount = 0;
    for (const p of s.players) amount += Math.max(0, Math.min(p.totalBet, level) - prevLevel);
    const eligible = s.players.filter((p) => inHand(p) && p.totalBet >= level);
    prevLevel = level;
    if (amount === 0) continue;
    const contributors = s.players.filter((p) => p.totalBet >= level);
    if (contributors.length === 1 || eligible.length === 0) {
      // Uncalled chips go back to the player who bet them.
      contributors[0].stack += amount;
      continue;
    }
    const best = Math.max(...eligible.map((p) => scores.get(p.id)!));
    // Order winners from the first seat left of the dealer, who gets any odd chips.
    const winners: Player[] = [];
    for (let k = 1; k <= s.players.length; k++) {
      const p = s.players[(s.dealer + k) % s.players.length];
      if (eligible.includes(p) && scores.get(p.id) === best) winners.push(p);
    }
    const share = Math.floor(amount / winners.length);
    let odd = amount - share * winners.length;
    for (const w of winners) {
      w.stack += share + (odd > 0 ? 1 : 0);
      odd--;
    }
    const handName = HAND_CATEGORIES[categoryOf(best)];
    // Merge with the previous pot when the same players win it.
    const last = results[results.length - 1];
    const ids = winners.map((w) => w.id);
    if (last && last.winners.join() === ids.join()) last.amount += amount;
    else results.push({ amount, winners: ids, handName });
  }
  s.results = results;
  for (const r of results) {
    const names = r.winners.map((id) => s.players.find((p) => p.id === id)!.name).join(' and ');
    s.log.push(`${names} ${r.winners.length > 1 ? 'split' : 'wins'} ${r.amount} with ${r.handName}.`);
  }
  return finish(s);
}

export function bestHandName(p: Player, board: Card[]): string | null {
  if (p.hole.length < 2 || board.length < 3) return null;
  return HAND_CATEGORIES[categoryOf(evaluate([...p.hole, ...board]))];
}
