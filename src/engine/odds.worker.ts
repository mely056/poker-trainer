import { handOdds } from './odds';
import { equity } from './equity';
import { rangeFor, type BettingHistory } from './ranges';
import { adviseWithSize, PRACTICE_SPOT } from './advice';
import type { Spot } from './sizing';

export interface OddsRequest {
  id: number;
  hole: number[];
  board: number[];
  /** One entry per opponent still in the hand. */
  opponents: BettingHistory[];
  /** Betting situation when it's your turn in a real game; null in practice mode; undefined = no advice. */
  spot?: Spot | null;
  /** Your own betting this hand, used to estimate how strong opponents think you are. */
  hero?: BettingHistory;
}

self.onmessage = (e: MessageEvent<OddsRequest>) => {
  const { id, hole, board, opponents, spot, hero } = e.data;
  const odds = handOdds(hole, board);
  const ranges = opponents.map(rangeFor);
  const eq = opponents.length > 0 ? equity(hole, board, ranges) : null;
  const advice = eq && spot !== undefined ? adviseWithSize(hole, board, ranges, eq, spot ?? PRACTICE_SPOT, spot === null, hero ? rangeFor(hero) : undefined) : null;
  self.postMessage({ id, odds, equity: eq, advice });
};
