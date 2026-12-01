import { MUSICAL_KEYS, validTimeSignature, validBpm, validTempoBeat, validateTriplets, MAX_PART_EVENTS } from './musicGame';
import type { MelodyStep, MusicalKey, TimeSignature, TempoBeat } from './musicGame';
import { restoreVictoryNotes, restoreExtraParts, isClef } from './victoryMusic';
import type { VictoryStep, Clef, VictoryPart } from './victoryMusic';
import { victorySettings } from '../creator/melodyComposer';
import type { ComposerDraft } from '../creator/melodyComposer';

export type StudioScoreDocument = {
  score: string; codeDraft: string | null;
  notation?: { authored: boolean; pitches: { letter: 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B'; octave: number; accidental: -1 | 0 | 1 }[] }[][];
};
export type StudioDocument = { version: 1; main: StudioScoreDocument; final: StudioScoreDocument };
export type MelodyStatus = 'draft' | 'submitted' | 'approved' | 'rejected';
export type MelodyRecord = {
  tempo_beat?: TempoBeat | null; final_tempo_beat?: TempoBeat | null; final_time_signature?: TimeSignature | null; final_extra_parts?: {clef:Clef;notes:StoredVictoryNote[]}[] | null;
  id: string; created_by: string; author_username: string; title: string; source: string; hint: string;
  bpm: number; key_signature: MusicalKey; time_signature: TimeSignature;
  final_bpm?: number | null; final_key_signature?: MusicalKey | null;
  notes: StoredNote[]; final_notes: StoredVictoryNote[] | null; final_bass_notes?: StoredVictoryNote[] | null; final_clef?: Clef; final_bass_clef?: Clef; status: MelodyStatus; review_note: string;
  studio_document?: StudioDocument | null;
  created_at: string; updated_at: string;
};
export type StoredNote = Pick<MelodyStep, 'midi' | 'beats' | 'triplet' | 'tuplet' | 'swing' | 'staccato' | 'arpeggio' | 'tieToNext'>;
export type StoredVictoryNote = StoredNote & { pitches?: number[] };
export type ChallengeSnapshot = {
  tempoBeat?: TempoBeat; finalTempoBeat?: TempoBeat; finalTimeSignature?: TimeSignature; finalExtraParts?: {clef:Clef;notes:StoredVictoryNote[]}[];
  title: string; source: string; hint: string; bpm: number; key: MusicalKey; timeSignature: TimeSignature;
  finalBpm?: number; finalKey?: MusicalKey;
  melody: StoredNote[]; finalMelody: StoredVictoryNote[]; finalBass?: StoredVictoryNote[]; finalClef?: Clef; finalBassClef?: Clef; author: string;
};
export type ScheduledChallenge = { id: string; play_date: string; melody_id: string | null; snapshot: ChallengeSnapshot };
export type GameChallenge = Omit<ChallengeSnapshot, 'melody' | 'finalMelody' | 'finalBass' | 'finalExtraParts'> & {
  finalExtraParts?: VictoryPart[];
  id: string; date?: string; melody: MelodyStep[]; finalMelody: VictoryStep[]; finalBass?: VictoryStep[];
};
export const MAX_MELODY_STEPS = MAX_PART_EVENTS;
export const MAX_FINAL_STEPS = MAX_PART_EVENTS;
export const MELODY_COLUMNS = 'id,created_by,author_username,title,source,hint,bpm,key_signature,final_bpm,final_key_signature,time_signature,notes,final_notes,final_bass_notes,final_clef,final_bass_clef,status,review_note,created_at,updated_at,studio_document,tempo_beat,final_tempo_beat,final_time_signature,final_extra_parts';

export function restoreNotes(raw: unknown, limit = MAX_MELODY_STEPS): MelodyStep[] {
  if (!Array.isArray(raw) || raw.length > limit) throw new Error('Invalid melody');
  if (raw.some((step) => step && 'pitches' in step)) throw new Error('Invalid pitch');
  return restoreVictoryNotes(raw, limit);
}
export const storeNotes = (notes: readonly MelodyStep[]): StoredNote[] => notes.map(({ midi, beats, triplet, tuplet, swing, staccato, arpeggio, tieToNext }) => ({ midi, beats, ...(triplet ? { triplet } : {}), ...(tuplet ? {tuplet:{...tuplet}} : {}), ...(swing !== undefined ? {swing} : {}), ...(staccato !== undefined ? {staccato} : {}), ...(arpeggio ? {arpeggio} : {}), ...(tieToNext ? {tieToNext:[...tieToNext]} : {}) }));
export function recordDraft(row: Pick<MelodyRecord, 'title' | 'source' | 'hint' | 'bpm' | 'key_signature' | 'final_bpm' | 'final_key_signature' | 'time_signature' | 'notes' | 'final_notes' | 'final_bass_notes' | 'final_clef' | 'final_bass_clef' | 'tempo_beat' | 'final_tempo_beat' | 'final_time_signature' | 'final_extra_parts'>): ComposerDraft {
  if (!MUSICAL_KEYS.includes(row.key_signature) || !validTimeSignature(row.time_signature)
    || !validBpm(row.bpm)) throw new Error('Invalid melody settings');
  if (row.final_bpm != null && (!validBpm(row.final_bpm))) throw new Error('Invalid victory tempo');
  if (row.final_key_signature != null && !MUSICAL_KEYS.includes(row.final_key_signature)) throw new Error('Invalid victory key');
  if (row.final_time_signature != null && !validTimeSignature(row.final_time_signature)) throw new Error('Invalid Victory meter');
  for (const value of [row.tempo_beat,row.final_tempo_beat]) if (value != null && !validTempoBeat(value)) throw new Error('Invalid tempo beat');
  for (const value of [row.final_clef,row.final_bass_clef]) if (value != null && !isClef(value)) throw new Error('Invalid clef');
  return { ...(row.tempo_beat ? {tempoBeat:row.tempo_beat} : {}), ...(row.final_tempo_beat ? {finalTempoBeat:row.final_tempo_beat} : {}),
    ...(row.final_time_signature ? {finalTimeSignature:row.final_time_signature} : {}), ...(row.final_extra_parts?.length ? {finalExtraParts:restoreExtraParts(row.final_extra_parts)} : {}), title: row.title, source: row.source, hint: row.hint, bpm: row.bpm, key: row.key_signature,
    ...(row.final_bpm != null ? { finalBpm: row.final_bpm } : {}), ...(row.final_key_signature != null ? { finalKey: row.final_key_signature } : {}),
    timeSignature: row.time_signature, melody: restoreNotes(row.notes), finalMelody: restoreVictoryNotes(row.final_notes ?? []), finalBass: restoreVictoryNotes(row.final_bass_notes ?? []), finalClef: row.final_clef ?? 'treble', finalBassClef: row.final_bass_clef ?? 'bass' };
}
export function melodyPayload(draft: ComposerDraft) {
  const final = victorySettings(draft);
  if (!validBpm(final.bpm) || !MUSICAL_KEYS.includes(final.key)) throw new Error('Invalid victory settings');
  if (!validBpm(draft.bpm) || !validTimeSignature(draft.timeSignature) || (draft.finalTimeSignature !== undefined && !validTimeSignature(draft.finalTimeSignature))) throw new Error('Invalid music settings');
  for (const value of [draft.tempoBeat,draft.finalTempoBeat]) if (value !== undefined && !validTempoBeat(value)) throw new Error('Invalid tempo beat');
  const extra = restoreExtraParts(draft.finalExtraParts ?? []);
  extra.forEach(part=>validateTriplets(part.notes,true));
  restoreNotes(draft.melody);
  restoreVictoryNotes(draft.finalMelody ?? []);
  restoreVictoryNotes(draft.finalBass ?? []);
  [draft.melody, draft.finalMelody ?? [], draft.finalBass ?? []].forEach((part) => validateTriplets(part, true));
  return { title: (draft.title ?? '').trim(), source: (draft.source ?? '').trim(), hint: (draft.hint ?? '').trim(),
    ...(draft.tempoBeat ? {tempo_beat:draft.tempoBeat}:{}), ...(draft.finalTempoBeat ? {final_tempo_beat:draft.finalTempoBeat}:{}),
    ...(draft.finalTimeSignature ? {final_time_signature:draft.finalTimeSignature}:{}),
    ...(extra.length ? {final_extra_parts:extra.map(part=>({clef:part.clef,notes:storeVictoryNotes(part.notes)}))}:{}),
    bpm: draft.bpm, key_signature: draft.key, time_signature: draft.timeSignature,
    final_bpm: final.bpm, final_key_signature: final.key,
    notes: storeNotes(draft.melody), final_notes: draft.finalMelody?.length ? storeVictoryNotes(draft.finalMelody) : null,
    final_bass_notes: draft.finalBass?.length ? storeVictoryNotes(draft.finalBass) : null, final_clef: draft.finalClef ?? 'treble', final_bass_clef: draft.finalBassClef ?? 'bass' };
}
export function publishedChallenge(id: string, date: string, snapshot: ChallengeSnapshot): GameChallenge {
  if (!snapshot || typeof id !== 'string' || !id || ['title','source','hint','author'].some((field) => typeof snapshot[field as keyof ChallengeSnapshot] !== 'string')) throw new Error('Invalid challenge metadata');
  const draft = recordDraft({ ...snapshot, key_signature: snapshot.key, time_signature: snapshot.timeSignature,
    final_bpm: snapshot.finalBpm, final_key_signature: snapshot.finalKey,
    tempo_beat:snapshot.tempoBeat,final_tempo_beat:snapshot.finalTempoBeat,final_time_signature:snapshot.finalTimeSignature,final_extra_parts:snapshot.finalExtraParts,
    notes: snapshot.melody, final_notes: snapshot.finalMelody, final_bass_notes: snapshot.finalBass, final_clef: snapshot.finalClef, final_bass_clef: snapshot.finalBassClef });
  if (!draft.melody.some((step) => step.midi !== null) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid challenge');
  const final = victorySettings(draft);
  return { ...snapshot, finalExtraParts:draft.finalExtraParts, id, date, finalBpm: final.bpm, finalKey: final.key, melody: draft.melody, finalMelody: draft.finalMelody?.length ? draft.finalMelody : draft.melody, finalBass: draft.finalBass, finalClef: draft.finalClef, finalBassClef: draft.finalBassClef };
}
export function lisbonDate(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = (type: string) => parts.find((value) => value.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export const displayDate = (date: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'));

export const storeVictoryNotes = (notes: readonly VictoryStep[]): StoredVictoryNote[] => notes.map(({ midi, beats, pitches, triplet,tuplet,swing,staccato,arpeggio,tieToNext }) => ({ midi, beats, ...(pitches ? { pitches: [...pitches] } : {}), ...(triplet ? { triplet } : {}), ...(tuplet ? {tuplet:{...tuplet}} : {}), ...(swing !== undefined ? {swing} : {}), ...(staccato !== undefined ? {staccato} : {}), ...(arpeggio ? {arpeggio} : {}), ...(tieToNext ? {tieToNext:[...tieToNext]} : {}) }));

export const melodyEditorPath = (row: Pick<MelodyRecord, 'studio_document'>, action: 'id' | 'copy', id: string) => (row.studio_document ? '/brodle/create' : '/brodle/create/classic') + '?' + action + '=' + encodeURIComponent(id);
