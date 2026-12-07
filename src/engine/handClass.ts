import { RANKS, type Card } from './cards';

/** The 169 starting-hand classes, e.g. "AA", "AKs", "AKo", strongest ranks first. */
export const HAND_CLASSES: string[] = (() => {
  const out: string[] = [];
  for (let i = 12; i >= 0; i--)
    for (let j = 12; j >= 0; j--) {
      if (i === j) out.push(RANKS[i] + RANKS[j]);
      else if (j < i) out.push(RANKS[i] + RANKS[j] + 's', RANKS[i] + RANKS[j] + 'o');
    }
  return out;
})();

const INDEX = new Map(HAND_CLASSES.map((c, i) => [c, i]));

export function handClass(a: Card, b: Card): string {
  let r1 = a >> 2;
  let r2 = b >> 2;
  if (r2 > r1) [r1, r2] = [r2, r1];
  if (r1 === r2) return RANKS[r1] + RANKS[r2];
  return RANKS[r1] + RANKS[r2] + ((a & 3) === (b & 3) ? 's' : 'o');
}

export const handClassIndex = (a: Card, b: Card) => INDEX.get(handClass(a, b))!;

/** Number of card combinations in a class: pairs 6, suited 4, offsuit 12. */
export const classCombos = (cls: string) => (cls.length === 2 ? 6 : cls.endsWith('s') ? 4 : 12);
