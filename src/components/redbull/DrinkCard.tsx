import DrinkImage from './DrinkImage';
import { MAX_RATING } from './redbullData';
import type { RedbullDrink } from './redbullData';

type Props = { drink: RedbullDrink; average: number | null; ratingState?: 'loading' | 'unavailable'; onOpen: () => void };
export default function DrinkCard({ drink, average, ratingState, onOpen }: Props) {
  const scoreLabel = ratingState === 'loading' ? 'Loading reviews' : ratingState === 'unavailable' ? 'Reviews unavailable' : average === null ? 'No reviews yet' : `Average ${average.toFixed(1)} out of ${MAX_RATING}`;
  return <article className="drink-card">
    <DrinkImage drink={drink} />
    <div className="drink-tile-body">
      <div className="drink-tile-heading">
        <h2><button className="drink-tile-open" type="button" title={drink.name} aria-label={`Open details for ${drink.name}`} aria-haspopup="dialog" onClick={onOpen}>{drink.name}</button></h2>
        <span className="drink-tile-score" aria-label={scoreLabel} title={scoreLabel}>
          <strong>{ratingState === 'loading' ? '…' : average === null ? '—' : average.toFixed(1)}</strong><small> / {MAX_RATING}</small>
        </span>
      </div>
      <p className="drink-tile-flavour" title={drink.flavor ?? 'Unknown flavour'}>{drink.flavor || 'Unknown flavour'}</p>
      <div className="drink-tile-footer"><span className="drink-tile-brand" title={drink.brand}>{drink.brand}</span></div>
    </div>
  </article>;
}
