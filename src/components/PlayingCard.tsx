import { RANKS, SUIT_SYMBOLS, rankOf, suitOf, type Card } from '../engine/cards';

interface Props {
  card?: Card | null;
  faceDown?: boolean;
  onClick?: () => void;
  selected?: boolean;
  small?: boolean;
  disabled?: boolean;
  label?: string;
}

export function PlayingCard({ card, faceDown, onClick, selected, small, disabled, label }: Props) {
  const classes = ['card'];
  if (small) classes.push('small');
  if (selected) classes.push('selected');
  if (disabled) classes.push('disabled');
  if (onClick && !disabled) classes.push('clickable');

  if (card == null) {
    classes.push(faceDown ? 'back' : 'empty');
    return (
      <button type="button" className={classes.join(' ')} onClick={onClick} disabled={!onClick || disabled} aria-label={label ?? 'Empty card slot'}>
        {!faceDown && <span className="slot-label">{label}</span>}
      </button>
    );
  }
  const suit = suitOf(card);
  if (suit === 1 || suit === 2) classes.push('red');
  const rank = RANKS[rankOf(card)] === 'T' ? '10' : RANKS[rankOf(card)];
  return (
    <button type="button" className={classes.join(' ')} onClick={onClick} disabled={!onClick || disabled} aria-label={`${rank}${SUIT_SYMBOLS[suit]}`}>
      <span className="rank">{rank}</span>
      <span className="suit">{SUIT_SYMBOLS[suit]}</span>
    </button>
  );
}
