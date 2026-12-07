import type { Card } from './cards';

export const HAND_CATEGORIES = [
  'High Card',
  'One Pair',
  'Two Pair',
  'Three of a Kind',
  'Straight',
  'Flush',
  'Full House',
  'Four of a Kind',
  'Straight Flush',
  'Royal Flush',
] as const;

export type HandCategory = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

const BASE = 16;
const CAT_MULT = BASE ** 5;

/** Highest straight in a 13-bit rank mask, or -1. Wheel (A-5) returns 3. */
function straightHigh(mask: number): number {
  for (let hi = 12; hi >= 4; hi--) {
    const need = 0b11111 << (hi - 4);
    if ((mask & need) === need) return hi;
  }
  if ((mask & 0b1000000001111) === 0b1000000001111) return 3;
  return -1;
}

/** Append the `n` highest ranks in `mask` to `out`. */
function topRanks(mask: number, n: number, out: number[]): void {
  const target = out.length + n;
  for (let r = 12; r >= 0 && out.length < target; r--) if (mask & (1 << r)) out.push(r);
}

function encode(cat: number, ranks: number[]): number {
  let s = cat * CAT_MULT;
  let m = BASE ** 4;
  for (const r of ranks) {
    s += r * m;
    m /= BASE;
  }
  return s;
}

export const categoryOf = (score: number): HandCategory => Math.floor(score / CAT_MULT) as HandCategory;

// Scratch buffers reused across calls (evaluation is hot in the odds loops).
const rankCounts = new Int8Array(13);
const suitCounts = new Int8Array(4);
const suitMasks = new Int32Array(4);

/**
 * Evaluate the best 5-card hand from 5-7 cards. Returns a score where a higher
 * score always beats a lower one; categoryOf(score) gives the hand type.
 */
export function evaluate(cards: ArrayLike<Card>, len = cards.length): number {
  rankCounts.fill(0);
  suitCounts.fill(0);
  suitMasks.fill(0);
  let rankMask = 0;
  for (let i = 0; i < len; i++) {
    const c = cards[i];
    const r = c >> 2;
    const s = c & 3;
    rankCounts[r]++;
    suitCounts[s]++;
    suitMasks[s] |= 1 << r;
    rankMask |= 1 << r;
  }

  let flushSuit = -1;
  for (let s = 0; s < 4; s++) if (suitCounts[s] >= 5) flushSuit = s;

  if (flushSuit >= 0) {
    const sf = straightHigh(suitMasks[flushSuit]);
    if (sf === 12) return encode(9, [12]);
    if (sf >= 0) return encode(8, [sf]);
  }

  let quad = -1;
  let trip1 = -1;
  let trip2 = -1;
  let pair1 = -1;
  let pair2 = -1;
  for (let r = 12; r >= 0; r--) {
    const n = rankCounts[r];
    if (n === 4) quad = r;
    else if (n === 3) {
      if (trip1 < 0) trip1 = r;
      else if (trip2 < 0) trip2 = r;
    } else if (n === 2) {
      if (pair1 < 0) pair1 = r;
      else if (pair2 < 0) pair2 = r;
    }
  }

  const out: number[] = [];
  if (quad >= 0) {
    out.push(quad);
    topRanks(rankMask & ~(1 << quad), 1, out);
    return encode(7, out);
  }
  if (trip1 >= 0 && (trip2 >= 0 || pair1 >= 0)) {
    return encode(6, [trip1, Math.max(trip2, pair1)]);
  }
  if (flushSuit >= 0) {
    topRanks(suitMasks[flushSuit], 5, out);
    return encode(5, out);
  }
  const st = straightHigh(rankMask);
  if (st >= 0) return encode(4, [st]);
  if (trip1 >= 0) {
    out.push(trip1);
    topRanks(rankMask & ~(1 << trip1), 2, out);
    return encode(3, out);
  }
  if (pair2 >= 0) {
    out.push(pair1, pair2);
    topRanks(rankMask & ~(1 << pair1) & ~(1 << pair2), 1, out);
    return encode(2, out);
  }
  if (pair1 >= 0) {
    out.push(pair1);
    topRanks(rankMask & ~(1 << pair1), 3, out);
    return encode(1, out);
  }
  topRanks(rankMask, 5, out);
  return encode(0, out);
}

const fRank = new Int8Array(13);
const fSuit = new Int8Array(4);
const fSuitMask = new Int32Array(4);

/**
 * Bitmask of every hand type present in these cards (bit c set = category c is present),
 * regardless of whether a better hand also exists. E.g. a full house also has bits for
 * one pair, two pair and three of a kind. Bit 0 (high card) is always set.
 */
export function handFlags(cards: ArrayLike<Card>, len = cards.length): number {
  fRank.fill(0);
  fSuit.fill(0);
  fSuitMask.fill(0);
  let rankMask = 0;
  for (let i = 0; i < len; i++) {
    const c = cards[i];
    const r = c >> 2;
    const s = c & 3;
    fRank[r]++;
    fSuit[s]++;
    fSuitMask[s] |= 1 << r;
    rankMask |= 1 << r;
  }
  let pairs = 0; // ranks with 2+ cards
  let trips = 0; // ranks with 3+ cards
  let quads = false;
  for (let r = 0; r < 13; r++) {
    if (fRank[r] >= 2) pairs++;
    if (fRank[r] >= 3) trips++;
    if (fRank[r] === 4) quads = true;
  }
  let f = 1;
  if (pairs >= 1) f |= 1 << 1;
  if (pairs >= 2) f |= 1 << 2;
  if (trips >= 1) f |= 1 << 3;
  if (straightHigh(rankMask) >= 0) f |= 1 << 4;
  if (trips >= 1 && pairs >= 2) f |= 1 << 6;
  if (quads) f |= 1 << 7;
  for (let s = 0; s < 4; s++) {
    if (fSuit[s] < 5) continue;
    f |= 1 << 5;
    const sf = straightHigh(fSuitMask[s]);
    if (sf >= 0) f |= 1 << 8;
    if ((fSuitMask[s] & 0b1111100000000) === 0b1111100000000) f |= 1 << 9;
  }
  return f;
}
