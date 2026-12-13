import { useCallback, useEffect, useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/authContext';
import { BEFORE_SITE_NAVIGATION } from '../layout/navigation';
import { supabase } from '../../lib/supabase';
import { validUsername } from '../../auth/authUtils';
import { useRedbullAccess } from './useRedbullAccess';
import { DRINK_COLUMNS, normalizeRating, readDrink, redbullLimitError, catalogBrands, matchesDrink } from './redbullData';
import type { CreatedDrink, RedbullDrink, SavedEntry } from './redbullData';
import AddDrinkForm from './AddDrinkForm';
import DrinkCard from './DrinkCard';
import DrinkDetails from './DrinkDetails';
import './Redbull.css';

type RatingRow = { user_id: string; redbull_id: string; rating: number; opinion: string; users: { username: string } | null };
type ExistingResultsByDrink = Record<string, Record<string, SavedEntry & { username: string }>>;
const ratingColumns = 'user_id, redbull_id, rating, opinion, users(username)';
const draftKey = (id: string) => `redbull:draft:v1:${id}`;
function readDraft(id?: string): Record<string, SavedEntry> {
  if (!id) return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(draftKey(id)) ?? '{}');
    return Object.fromEntries(Object.entries(parsed).flatMap(([key, raw]) => {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key) || !raw || typeof raw !== 'object') return [];
      const value = raw as SavedEntry;
      if (typeof value.opinion !== 'string' || value.opinion.length > 2000 || (value.rating !== '' && normalizeRating(value.rating) === '')) return [];
      return [[key, { rating: normalizeRating(value.rating), opinion: value.opinion }]];
    }));
  } catch { return {}; }
}

// Remount rating state when the account changes, so drafts never cross accounts.
export default function Redbull() {
  const { user } = useAuth();
  return <RedbullAccess key={user?.id ?? 'guest'} />;
}
function RedbullAccess() {
  const { user, loading } = useAuth();
  const access = useRedbullAccess(user?.id);
  const checking = loading || Boolean(user && access.allowed === null && supabase);
  const accessMessage = access.error || 'Verify your email to rate and add drinks. If you already have, your account may be restricted; contact the site owner.';
  if (supabase) return <RatingCatalog canParticipate={Boolean(user && !loading && access.allowed === true)}
    checkingAccess={checking} accessMessage={accessMessage} onCheckAccess={() => void access.check()} />;
  return <main className="redbull-page redbull-gate-page"><section className="redbull-access-card">
    <p className="redbull-add-eyebrow">Community taste test</p><h1>Energy Drink Rater</h1>
    <p role="alert">Energy Drink Rater is not configured yet. Please try again later.</p>
  </section></main>;
}

function RatingCatalog({ canParticipate, checkingAccess, accessMessage, onCheckAccess }: {
  canParticipate: boolean; checkingAccess: boolean; accessMessage: string; onCheckAccess: () => void;
}) {
  const { user, username, loading: authLoading } = useAuth();
  const [drinks, setDrinks] = useState<RedbullDrink[]>([]);
  const [drinksLoading, setDrinksLoading] = useState(true);
  const [drinksError, setDrinksError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [params, setParams] = useSearchParams();
  const availableBrands = catalogBrands(drinks);
  const requestedBrand = params.get('brand')?.trim().toLowerCase() ?? '';
  const brandFilter = drinksLoading || availableBrands.some(brand => brand.toLowerCase() === requestedBrand) ? requestedBrand : '';
  function setBrandFilter(brand: string) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (brand) next.set('brand', brand); else next.delete('brand');
      return next;
    }, { replace: true, preventScrollReset: true });
  }
  const [selectedDrinkId, setSelectedDrinkId] = useState<string | null>(null);
  const [entries, setEntries] = useState<Record<string, SavedEntry>>({});
  const [savedState, setSavedState] = useState<Record<string, SavedEntry>>({});
  const [existingResultsByDrink, setExistingResultsByDrink] = useState<ExistingResultsByDrink>({});
  const [savingState, setSavingState] = useState('IDLE');
  const [isLoadingResults, setIsLoadingResults] = useState(false);
  const [resultsError, setResultsError] = useState('');
  const [resultsLoaded, setResultsLoaded] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newEntryDirty, setNewEntryDirty] = useState(false);
  const initialDraft = useRef(readDraft(user?.id));
  const alive = useRef(true);
  const loadingRequest = useRef(0);
  const catalogRequest = useRef<AbortController | null>(null);
  const isAuthorized = Boolean(canParticipate && user && !authLoading && resultsLoaded);
  const getDrinkKey = (drink: RedbullDrink) => String(drink.id);

  useEffect(() => {
    const pending = loadingRequest;
    alive.current = true;
    return () => { alive.current = false; pending.current++; };
  }, []);
  const loadCatalog = useCallback(async () => {
    catalogRequest.current?.abort();
    const controller = new AbortController();
    catalogRequest.current = controller;
    setDrinksLoading(true);
    setDrinksError(null);
    try {
      const catalog: RedbullDrink[] = [];
      for (let start = 0; ; start += 500) {
        const { data, error } = await supabase!.from('redbull').select(DRINK_COLUMNS).order('name').order('id').range(start, start + 499).abortSignal(controller.signal);
        if (error) throw new Error('catalog');
        catalog.push(...data.map(readDrink));
        if (data.length < 500) break;
      }
      if (!controller.signal.aborted && alive.current) setDrinks(catalog);
    } catch {
      if (!controller.signal.aborted && alive.current) setDrinksError('We couldn’t load the drinks. Please try again.');
    } finally {
      if (!controller.signal.aborted && alive.current) setDrinksLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadCatalog();
    return () => catalogRequest.current?.abort();
  }, [loadCatalog]);

  const changed = useCallback((key: string) => {
    const entry = entries[key] ?? { rating: '', opinion: '' };
    const baseline = savedState[key] ?? { rating: '', opinion: '' };
    return entry.rating !== baseline.rating || entry.opinion.trim() !== baseline.opinion;
  }, [entries, savedState]);
  const hasUnsavedChanges = Boolean(user) && (newEntryDirty || Object.keys(entries).some(changed));
  useEffect(() => {
    const beforeNavigation = (event: Event) => {
      if (hasUnsavedChanges && !window.confirm('You have unsaved changes. Leave this page anyway?')) event.preventDefault();
    };
    window.addEventListener(BEFORE_SITE_NAVIGATION, beforeNavigation);
    return () => window.removeEventListener(BEFORE_SITE_NAVIGATION, beforeNavigation);
  }, [hasUnsavedChanges]);
  const userId = user?.id;
  useEffect(() => {
    if (!userId || !resultsLoaded) return;
    const draft = Object.fromEntries(Object.entries(entries).filter(([key]) => changed(key)));
    try { localStorage.setItem(draftKey(userId), JSON.stringify(draft)); setStorageError(false); }
    catch { setStorageError(true); }
  }, [entries, savedState, resultsLoaded, userId, changed]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (hasUnsavedChanges) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedChanges]);

  const loadResults = useCallback(async () => {
    if (!supabase) return;
    const request = ++loadingRequest.current;
    setIsLoadingResults(true);
    setResultsError('');
    try {
      const rows: RatingRow[] = [];
      for (let start = 0; ; start += 500) {
        const { data, error } = await supabase.from('redbull_rating').select(ratingColumns).order('user_id').order('redbull_id').range(start, start + 499);
        if (error) throw new Error('ratings');
        if (!alive.current || request !== loadingRequest.current) return;
        rows.push(...(data as unknown as RatingRow[]));
        if (data.length < 500) break;
      }
      const next: ExistingResultsByDrink = {};
      const baseline: Record<string, SavedEntry> = {};
      for (const row of rows) {
        const key = row.redbull_id;
        const entry = { rating: normalizeRating(row.rating), opinion: row.opinion ?? '' };
        (next[key] ??= {})[row.user_id] = { ...entry, username: validUsername(row.users?.username) ? row.users.username : 'Member' };
        if (row.user_id === userId) baseline[key] = entry;
      }
      setExistingResultsByDrink(next); setSavedState(baseline);
      setEntries(userId ? { ...baseline, ...initialDraft.current } : {});
      setResultsLoaded(true);
    } catch { if (alive.current && request === loadingRequest.current) setResultsError('Reviews are temporarily unavailable.'); }
    finally { if (alive.current && request === loadingRequest.current) setIsLoadingResults(false); }
  }, [userId]);
  useEffect(() => {
    if (!authLoading) void loadResults();
  }, [authLoading, loadResults]);

  function updateEntry(drink: RedbullDrink, update: Partial<SavedEntry>) {
    if (!isAuthorized || savingState !== 'IDLE' || isLoadingResults) return;
    const key = getDrinkKey(drink);
    setEntries((current) => ({ ...current, [key]: { ...(current[key] ?? { rating: '', opinion: '' }), ...update } }));
  }
  const updateRating = (drink: RedbullDrink, score: number) => updateEntry(drink, { rating: normalizeRating(score) });
  const clearRating = (drink: RedbullDrink) => updateEntry(drink, { rating: '' });
  const updateOpinion = (drink: RedbullDrink, opinion: string) => updateEntry(drink, { opinion });

  function applySaved(key: string, entry: SavedEntry | null) {
    setSavedState((current) => {
      const next = { ...current }; if (entry) next[key] = entry; else delete next[key]; return next;
    });
    setExistingResultsByDrink((current) => {
      const next = { ...current, [key]: { ...current[key] } };
      if (entry) next[key][user!.id] = { ...entry, username: username ?? 'Member' }; else delete next[key][user!.id];
      return next;
    });
  }
  function created(result: CreatedDrink) {
    setDrinks((previous) => [...previous.filter((drink) => drink.id !== result.drink.id), result.drink]);
    setEntries((previous) => ({ ...previous, [result.drink.id]: result.rating }));
    applySaved(result.drink.id, result.rating);
    setAdding(false); setNewEntryDirty(false); setSearchQuery(''); setBrandFilter('');
    setSaveMessage(`${result.drink.name} added. Your rating is saved.`);
  }
  async function deleteOwnRow(key: string) {
    const { data, error } = await supabase!.from('redbull_rating').delete().eq('user_id', user!.id).eq('redbull_id', key).select('redbull_id');
    if (error) throw error;
    if (data.length !== 1) throw new Error('delete');
    if (alive.current) applySaved(key, null);
  }
  async function saveRating(key: string) {
    if (!isAuthorized || !user || !supabase || savingState !== 'IDLE' || isLoadingResults) return;
    if (!changed(key)) { setSaveMessage('No changes to save.'); return; }
    const entry = { rating: entries[key]?.rating ?? '', opinion: (entries[key]?.opinion ?? '').trim() };
    if (entry.rating === '' && entry.opinion) {
      setSaveMessage('Choose a score from 0 to 10 before saving your opinion.'); return;
    }
    setSavingState(key); setSaveMessage('Saving…');
    try {
      if (entry.rating === '' && !entry.opinion) {
        if (savedState[key]) await deleteOwnRow(key);
      } else {
        const { data, error } = await supabase.from('redbull_rating').upsert({ user_id: user.id, redbull_id: key, rating: entry.rating, opinion: entry.opinion }, { onConflict: 'user_id,redbull_id' }).select('redbull_id');
        if (error) throw error;
        if (data.length !== 1) throw new Error('save');
        if (!alive.current) return;
        applySaved(key, entry);
      }
      if (alive.current) setSaveMessage('Drink saved!');
    } catch (error) { if (alive.current) setSaveMessage(redbullLimitError(error) ?? 'Unable to save this rating. Your changes are kept; please try again.'); }
    finally { if (alive.current) setSavingState('IDLE'); }
  }
  async function deleteRating(key: string) {
    if (!isAuthorized || !user || !savedState[key] || savingState !== 'IDLE' || isLoadingResults) return;
    setSavingState(key); setSaveMessage('Deleting your rating…');
    try {
      await deleteOwnRow(key);
      if (alive.current) { setEntries((current) => { const next = { ...current }; delete next[key]; return next; }); setSaveMessage('Your rating was deleted.'); }
    } catch (error) { if (alive.current) setSaveMessage(redbullLimitError(error) ?? 'Unable to delete your rating. Please try again.'); }
    finally { if (alive.current) setSavingState('IDLE'); }
  }

  const processedDrinks = drinks.map((drink, originalIndex) => {
    const key = getDrinkKey(drink);
    const values = Object.values(existingResultsByDrink[key] ?? {}).map((entry) => entry.rating).filter((rating): rating is number => rating !== '');
    return { drink, originalIndex, key, averageRating: values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : null };
  }).filter(({ drink }) => matchesDrink(drink, searchQuery, brandFilter))
    .sort((a, b) => (b.averageRating ?? -1) - (a.averageRating ?? -1) || a.originalIndex - b.originalIndex);

  const selectedDrink = drinks.find(drink => drink.id === selectedDrinkId);
  const selectedRatings = Object.values(existingResultsByDrink[selectedDrinkId ?? ''] ?? {}).map(result => result.rating).filter((rating): rating is number => rating !== '');
  const selectedAverage = selectedRatings.length ? selectedRatings.reduce((sum, score) => sum + score, 0) / selectedRatings.length : null;
  const reviewAccess = !user ? <p className="drink-detail-hint">Only logged-in users can rate drinks or add opinions. Everyone can browse the reviews.</p>
    : !canParticipate ? <p className="drink-detail-hint" role="status">{checkingAccess ? 'Checking your account…' : accessMessage}</p> : undefined;

  return (
    <main className={`redbull-page${!user ? ' redbull-guest-page' : ''}`}>
      <h1 className="energy-rater-page-title">Energy Drink Rater</h1>
      <section className="catalog-toolbar" aria-label="Drink filters">
        <div className={'catalog-filters' + (user ? ' has-action' : '')}>
          <div className="search-panel">
            <label htmlFor="search-drinks">Find a drink</label>
            <input id="search-drinks" type="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search by name, flavour or brand..." autoComplete="off" />
          </div>
          <div className="search-panel drink-brand-filter">
            <label htmlFor="filter-drink-brand">Drink brand</label>
            <select id="filter-drink-brand" value={brandFilter} onChange={(event) => setBrandFilter(event.target.value)}>
              <option value="">All brands</option>
              {availableBrands.map(brand => <option key={brand.toLowerCase()} value={brand.toLowerCase()}>{brand}</option>)}
            </select>
          </div>
          {user && <button className="save-button redbull-add-toggle" type="button" disabled={adding || !isAuthorized || savingState !== 'IDLE'} onClick={() => setAdding(true)}>Add a drink</button>}
        </div>
        {!user && <p className="drink-detail-hint">Only logged-in users can rate drinks, add opinions or add drinks.</p>}
        {user && !canParticipate && <div className="save-status" role="status">{checkingAccess ? 'Checking your account…' : <>{accessMessage} <button className="save-button secondary" type="button" onClick={onCheckAccess}>Check access</button></>}</div>}
        {saveMessage && <p className="save-status" role="status">{saveMessage}</p>}
        {hasUnsavedChanges && <p className="save-status unsaved-status">You have unsaved changes.</p>}
        {storageError && <p className="save-status" role="status">Draft could not be saved in this browser. Keep this tab open.</p>}
      </section>

      {adding && isAuthorized && user && <AddDrinkForm userId={user.id} onCreated={created} onClose={() => { setAdding(false); setNewEntryDirty(false); }} onDirty={setNewEntryDirty} />}

        <section className="catalog" aria-label="Energy drinks" aria-busy={drinksLoading}>
          <div className="catalog-heading"><h2>Explore drinks</h2>{!drinksLoading && !drinksError && <p role="status">{processedDrinks.length} {processedDrinks.length === 1 ? 'drink' : 'drinks'}{processedDrinks.length !== drinks.length ? ` of ${drinks.length}` : ''}</p>}</div>
          {resultsError && <div className="redbull-results-error catalog-review-notice" role="alert"><p>{resultsError}</p><button className="save-button secondary" type="button" onClick={() => void loadResults()} disabled={isLoadingResults}>Retry reviews</button></div>}
          {isLoadingResults && <p className="catalog-loading" role="status">Loading reviews…</p>}
          {drinksLoading ? <p className="catalog-loading" role="status">Loading drinks…</p>
            : drinksError ? <div className="catalog-error" role="alert"><p>{drinksError}</p><button type="button" className="save-button" onClick={() => void loadCatalog()}>Try again</button></div>
              : <>
          <div className="drinks-grid">
          {processedDrinks.map(({ drink, key, averageRating }) => <DrinkCard key={key} drink={drink} average={averageRating}
            ratingState={!resultsLoaded ? resultsError ? 'unavailable' : 'loading' : undefined}
            onOpen={() => { setSaveMessage(''); setSelectedDrinkId(key); }} />)}
          {processedDrinks.length === 0 && <div className="empty-state"><p>{drinks.length ? 'No drinks match your search and brand filter.' : 'No drinks have been added yet.'}</p>{drinks.length > 0 && <button className="save-button secondary" type="button" onClick={() => { setSearchQuery(''); setBrandFilter(''); }}>Clear filters</button>}</div>}
          </div>
          </>}
        </section>
      {selectedDrink && <DrinkDetails key={selectedDrink.id} drink={selectedDrink} average={selectedAverage}
        entry={entries[selectedDrink.id] ?? { rating: '', opinion: '' }} results={existingResultsByDrink[selectedDrink.id] ?? {}}
        saved={Boolean(savedState[selectedDrink.id])} dirty={changed(selectedDrink.id)}
        disabled={!isAuthorized || savingState !== 'IDLE' || isLoadingResults} saving={savingState !== 'IDLE'} loading={isLoadingResults}
        error={resultsError} message={saveMessage} storageError={storageError}
        reviewAccess={reviewAccess}
        onClose={() => setSelectedDrinkId(null)} onRating={score => updateRating(selectedDrink, score)} onOpinion={opinion => updateOpinion(selectedDrink, opinion)}
        onClear={() => clearRating(selectedDrink)} onSave={() => void saveRating(selectedDrink.id)} onDelete={() => void deleteRating(selectedDrink.id)} onRetry={() => void loadResults()} />}
    </main>
  );
}
