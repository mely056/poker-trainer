import { handOdds } from './odds';
import { equity } from './equity';
import { rangeFor, type BettingHistory } from './ranges';

export interface OddsRequest {
  id: number;
  hole: number[];
  board: number[];
  /** One entry per opponent still in the hand. */
  opponents: BettingHistory[];
}

self.onmessage = (e: MessageEvent<OddsRequest>) => {
  const { id, hole, board, opponents } = e.data;
  const odds = handOdds(hole, board);
  const eq = opponents.length > 0 ? equity(hole, board, opponents.map(rangeFor)) : null;
  self.postMessage({ id, odds, equity: eq });
};
