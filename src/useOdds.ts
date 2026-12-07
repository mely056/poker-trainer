import { useEffect, useRef, useState } from 'react';
import type { HandOdds } from './engine/odds';
import type { EquityResult } from './engine/equity';
import type { BettingHistory } from './engine/ranges';
import type { Card } from './engine/cards';

interface Result {
  odds: HandOdds | null;
  equity: EquityResult | null;
  loading: boolean;
}

/** Runs the odds calculation in a Web Worker so the page never freezes. */
export function useOdds(hole: Card[], board: Card[], opponents: BettingHistory[]): Result {
  const workerRef = useRef<Worker | null>(null);
  const reqId = useRef(0);
  const [result, setResult] = useState<Result>({ odds: null, equity: null, loading: false });

  useEffect(() => {
    const w = new Worker(new URL('./engine/odds.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    w.onmessage = (e) => {
      if (e.data.id !== reqId.current) return; // stale
      setResult({ odds: e.data.odds, equity: e.data.equity, loading: false });
    };
    return () => w.terminate();
  }, []);

  const valid = hole.length === 2 && board.length !== 1 && board.length !== 2;
  const key = `${hole.join(',')}|${board.join(',')}|${opponents.map((o) => `${o.raises}.${o.calls}`).join(',')}`;

  useEffect(() => {
    if (!valid) {
      reqId.current++;
      setResult({ odds: null, equity: null, loading: false });
      return;
    }
    const id = ++reqId.current;
    setResult((r) => ({ ...r, loading: true }));
    workerRef.current?.postMessage({ id, hole, board, opponents });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, valid]);

  return result;
}
