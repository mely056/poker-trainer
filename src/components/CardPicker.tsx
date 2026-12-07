import { makeCard, type Card } from '../engine/cards';
import { PlayingCard } from './PlayingCard';

interface Props {
  used: Set<Card>;
  onPick: (c: Card) => void;
  onClose: () => void;
  title: string;
}

export function CardPicker({ used, onPick, onClose, title }: Props) {
  return (
    <div className="picker-backdrop" onClick={onClose}>
      <div className="picker" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <header>
          <h3>{title}</h3>
          <button type="button" className="btn ghost" onClick={onClose}>Close</button>
        </header>
        <div className="picker-grid">
          {[0, 1, 2, 3].map((suit) => (
            <div className="picker-row" key={suit}>
              {Array.from({ length: 13 }, (_, i) => 12 - i).map((rank) => {
                const c = makeCard(rank, suit);
                return <PlayingCard key={c} card={c} small disabled={used.has(c)} onClick={() => onPick(c)} />;
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
