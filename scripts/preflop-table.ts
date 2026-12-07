// Precompute each starting hand's chance to win vs one random hand.
// Usage: npx tsx scripts/preflop-table.ts <shard> <shards> <samples>
import { makeCard } from '../src/engine/cards';
import { HAND_CLASSES } from '../src/engine/handClass';
import { equityVsRandom } from '../src/engine/odds';
import { RANKS } from '../src/engine/cards';

const [shard, shards, samples] = process.argv.slice(2).map(Number);
const out: Record<string, number> = {};
HAND_CLASSES.forEach((cls, i) => {
  if (i % shards !== shard) return;
  const r1 = RANKS.indexOf(cls[0] as never);
  const r2 = RANKS.indexOf(cls[1] as never);
  const hole = cls.length === 2 || cls[2] === 'o' ? [makeCard(r1, 0), makeCard(r2, 1)] : [makeCard(r1, 0), makeCard(r2, 0)];
  const e = equityVsRandom(hole, [], 1, samples);
  out[cls] = e.win + e.tie;
});
console.log(JSON.stringify(out));
