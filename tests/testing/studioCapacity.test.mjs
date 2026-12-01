import assert from 'node:assert/strict';
import test from 'node:test';
import { studio, libraryUrl } from './studioModules.mjs';
import { model as m, scoreModel as s, codeUrl, parseSheetCode, sourceUrl, musicUrl, victoryUrl } from './sheetEditorModules.mjs';
import { largeStudioDraft } from './studioCapacityFixtures.mjs';
const { scoreCodeSnapshot } = await import(codeUrl);
const library = await import(libraryUrl);
const { parseMelodyCode } = await import(await sourceUrl('src/components/brodle/creator/melodyCode.ts', {
  '../lib/musicGame': musicUrl, '../lib/victoryMusic': victoryUrl,
}));

test('the former 64-event limit allows duration carry and measure growth in every part, with one Undo', () => {
  let state = s.scoreReducer(s.emptyScore(), { type: 'apply', seed: 'long', value: {
    bpm: 120, key: 'C', staffs: ['a', 'b'].map(id => ({
      id, clef: 'treble', steps: Array.from({ length: 64 }, () => ({ midi: 60, duration: 'whole' })),
    })),
  } });
  assert.equal(state.score.staffs.length, 2);
  state = s.scoreReducer(state, { type: 'mode', mode: 'edit' });
  state = s.scoreReducer(state, { type: 'select', staffId: 'a', eventId: state.score.staffs[0].events[0].id });
  const next = s.scoreReducer(state, { type: 'dot', value: true });
  assert.notEqual(next.score, state.score);
  assert.ok(next.score.staffs.every(staff => staff.events.length > 64));
  assert.equal(next.past.length, state.past.length + 1);
  assert.equal(s.scoreReducer(next, { type: 'undo' }).score, state.score);
  const extended = s.scoreReducer(state, { type: 'add-measure' });
  assert.ok(extended.score.staffs.every(staff => staff.events.length === 68));
});

test('1024-event Game and two Victory parts round-trip through source, browser recovery and published decoding', () => {
  assert.equal(m.MAX_EVENTS, 1024);
  const draft = largeStudioDraft();
  assert.ok(draft.document.final.score.length > 100000, 'large source needs the increased document bound');
  assert.deepEqual(studio.parseStudioDraft(JSON.parse(JSON.stringify(draft))), draft);
  assert.equal(studio.studioSubmissionIssue(draft), '');
  const payload = studio.studioPayload(draft);
  for (const notes of [payload.notes, payload.final_notes, payload.final_bass_notes]) assert.equal(notes.length, 1024);
  assert.deepEqual(studio.studioFromRecord(payload), draft);
  const challenge = library.publishedChallenge('long', '2026-11-27', {
    title: payload.title, source: '', hint: '', author: 'Alice', bpm: 120, key: 'C', timeSignature: '4/4',
    melody: payload.notes, finalMelody: payload.final_notes, finalBass: payload.final_bass_notes,
  });
  assert.equal(challenge.melody.length, 1024);
  assert.equal(challenge.finalMelody.length, 1024);
  assert.equal(challenge.finalBass.length, 1024);
  const legacy = parseMelodyCode(`const BPM=120; const KEY='C'; const TIME_SIGNATURE='4/4';
    const MELODY=${JSON.stringify(payload.notes)};
    const MELODY_FINAL=${JSON.stringify(payload.final_notes)};
    const MELODY_FINAL_BASS=${JSON.stringify(payload.final_bass_notes)};`);
  assert.equal(legacy.melody.length, 1024);
  assert.equal(legacy.finalMelody.length, 1024);
  const score = studio.studioSession(draft.document.main).state.score;
  assert.equal(parseSheetCode(scoreCodeSnapshot(score).code).staffs[0].steps.length, 1024);
  assert.equal(s.importScore(s.initialScore(), { bpm: 120, key: 'C', staffs: [{
    id: 'over', clef: 'treble', steps: Array.from({ length: 1025 }, () => ({ midi: 60, duration: 'whole' })),
  }] }, 'over'), null);
});
