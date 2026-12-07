import { equityVsRandom, handOdds } from './odds';

export interface OddsRequest {
  id: number;
  hole: number[];
  board: number[];
  opponents: number;
}

self.onmessage = (e: MessageEvent<OddsRequest>) => {
  const { id, hole, board, opponents } = e.data;
  const odds = handOdds(hole, board);
  const equity = opponents > 0 ? equityVsRandom(hole, board, opponents, 30000) : null;
  self.postMessage({ id, odds, equity });
};
