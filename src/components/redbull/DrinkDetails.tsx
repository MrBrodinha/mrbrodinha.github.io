import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import DrinkImage from './DrinkImage';
import { MAX_RATING, RATING_VALUES } from './redbullData';
import type { RedbullDrink, SavedEntry } from './redbullData';

type Props = {
  drink: RedbullDrink; average: number | null; entry: SavedEntry; results: Record<string, SavedEntry & { username: string }>;
  saved: boolean; dirty: boolean; disabled: boolean; saving: boolean; loading: boolean; error: string; message: string; storageError: boolean;
  reviewAccess?: ReactNode;
  onClose: () => void; onRating: (score: number) => void; onOpinion: (opinion: string) => void;
  onClear: () => void; onSave: () => void; onDelete: () => void; onRetry: () => void;
};
export default function DrinkDetails(props: Props) {
  const { drink, average, entry, results, dirty, disabled, saving } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const opinionId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => { dialog.close(); document.body.style.overflow = previousOverflow; };
  }, []);
  return <dialog ref={ref} className="drink-detail" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); if (!saving) props.onClose(); }}
    onClick={event => { if (event.target === event.currentTarget && !saving) props.onClose(); }}>
    <div className="drink-detail-shell">
      <header className="drink-detail-header">
        <div><p className="drink-brand">{drink.brand}</p><h2 id={titleId}>{drink.name}</h2><p className="drink-detail-flavour">{drink.flavor || 'Unknown flavour'}</p></div>
        <button className="drink-detail-close" type="button" onClick={props.onClose} disabled={saving} aria-label="Close drink details">Close</button>
      </header>
      <div className="drink-detail-layout">
        <aside className="drink-detail-summary">
          <DrinkImage drink={drink} />
          <div className="drink-detail-score">
            <p className="drink-detail-average">{props.loading ? 'Loading reviews…' : props.error ? 'Reviews unavailable' : average === null ? 'No reviews yet' : <><strong>{average.toFixed(1)}</strong> / {MAX_RATING}<span>Average score</span></>}</p>
            {drink.url && <a className="drink-link" href={drink.url} target="_blank" rel="noopener noreferrer">Visit source</a>}
          </div>
        </aside>
        <section className="drink-detail-reviews" aria-label="Drink reviews"><h3>Reviews</h3>
          <ul tabIndex={0} className="existing-results-list" aria-label={`Reviews for ${drink.name}`}>
            {Object.entries(results).map(([id, result]) => <li key={id}>
              <div className="drink-review-heading"><strong>{result.username}</strong><span>{result.rating === '' ? '—' : result.rating} / {MAX_RATING}</span></div>
              <p>{result.opinion || 'No opinion yet.'}</p>
            </li>)}
            {!Object.keys(results).length && <li>{props.loading ? 'Loading reviews…' : props.error ? 'Reviews are temporarily unavailable.' : 'No reviews yet. Be the first to rate this drink.'}</li>}
          </ul>
        </section>
        <section className="drink-detail-editor" aria-label="Your review">
          {props.reviewAccess ?? <>
          <div className="rating-heading"><h3>Your rating</h3>{entry.rating !== '' && <button className="clear-rating-button" type="button" onClick={props.onClear} disabled={disabled}>Clear</button>}</div>
          <div className="rating-row" role="group" aria-label={`Rating for ${drink.name}`}>
            {RATING_VALUES.map(score => <button key={score} className={`rating-button${entry.rating === score ? ' active' : ''}`} type="button"
              aria-label={`Rate ${drink.name} ${score} out of ${MAX_RATING}`} aria-pressed={entry.rating === score} disabled={disabled} onClick={() => props.onRating(score)}>{score}</button>)}
          </div>
          <label className="field-label" htmlFor={opinionId}>Your opinion</label>
          <textarea id={opinionId} className="opinion-input" rows={3} maxLength={2000} value={entry.opinion} onChange={event => props.onOpinion(event.target.value)} placeholder="What did you think?" disabled={disabled} />
          <div className="drink-detail-actions">
            <button className="save-button" type="button" disabled={disabled || !dirty} onClick={props.onSave}>{saving ? 'Saving…' : 'Save review'}</button>
            {props.saved && <button className="clear-rating-button delete-own-rating" type="button" disabled={disabled} onClick={props.onDelete}>Delete my rating</button>}
          </div>
          {dirty && <p className="drink-detail-hint">{props.storageError ? 'Your draft could not be saved in this browser. Keep this tab open.' : 'Unsaved changes stay in your draft when you close this panel.'}</p>}
          </>}
          {props.loading && <p className="drink-detail-hint" role="status">Loading ratings…</p>}
          {props.error && <div role="alert" className="redbull-form-error">{props.error} <button type="button" className="clear-rating-button" onClick={props.onRetry} disabled={props.loading}>Try again</button></div>}
          {props.message && <p className="drink-detail-message" role="status">{props.message}</p>}
        </section>

      </div>
    </div>
  </dialog>;
}
