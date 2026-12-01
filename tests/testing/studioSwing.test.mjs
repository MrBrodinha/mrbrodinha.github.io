import assert from 'node:assert/strict';
import test from 'node:test';
import { studio, libraryUrl } from './studioModules.mjs';
import { scoreModel as s, model as m, playback, codeUrl, parseSheetCode, musicUrl, victoryUrl, composerUrl, sourceUrl } from './sheetEditorModules.mjs';
import { swingDraft, invalidSwing } from './studioSwingFixtures.mjs';
const { scoreCodeSnapshot } = await import(codeUrl);
const music = await import(musicUrl), victory = await import(victoryUrl), library = await import(libraryUrl), composer = await import(composerUrl);
const { parseMelodyCode } = await import(await sourceUrl('src/components/brodle/creator/melodyCode.ts', { '../lib/musicGame': musicUrl, '../lib/victoryMusic': victoryUrl }));
const close = (actual,expected) => assert.ok(Math.abs(actual-expected)<1e-10, `${actual} != ${expected}`);
const tones = timeline => timeline.events.flatMap(event => (event.pitches ?? [event.midi]).map(midi => ({ midi,time:event.time,duration:event.duration }))).sort((a,b) => a.time-b.time || a.midi-b.midi);

test('Swing is an undoable score setting with lossless code and browser/account recovery', () => {
  let state = s.emptyScore(); const original = state.score;
  state = s.scoreReducer(state, { type: 'swing', value: true });
  assert.equal(state.score.swing, true); assert.equal(state.past.length,1);
  assert.equal(state.score.staffs, original.staffs);
  assert.equal(s.scoreReducer(state,{type:'undo'}).score, original);
  assert.equal(s.scoreReducer(state,{type:'swing',value:true}),state);
  assert.equal(s.isDefaultScore(state.score),false);
  assert.equal(s.scoreReducer(state,{type:'reset'}).score.swing,undefined);
  const code = scoreCodeSnapshot(state.score).code;
  assert.match(code,/SWING = true/); assert.equal(parseSheetCode(code).swing,true);
  assert.equal(parseSheetCode(code.replace('SWING = true','SWING = false')).swing,undefined);
  for (const invalid of ['1',"'true'",'null','{}']) assert.throws(() => parseSheetCode(code.replace('SWING = true','SWING = '+invalid)));
  const draft = swingDraft(), payload = studio.studioPayload(draft);
  assert.equal(studio.studioSubmissionIssue(draft),'');
  assert.deepEqual(studio.parseStudioDraft(JSON.parse(JSON.stringify(draft))),draft);
  assert.deepEqual(studio.studioFromRecord(payload),draft);
  const classic = { ...payload }; delete classic.studio_document;
  assert.deepEqual(studio.studioPayload(studio.studioFromRecord(classic)).notes,payload.notes);
  const selective = structuredClone(classic);delete selective.notes[0].swing;delete selective.notes[1].swing;
  assert.throws(()=>studio.studioFromRecord(selective),/losslessly/);
  assert.deepEqual(payload.notes.map(note=>note.swing),['long','short','long','short','long','short','long','short']);
  assert.ok(payload.notes.every(note=>note.beats===.5));
  const final = studio.studioSession(draft.document.final).state;
  draft.document.final = studio.studioScoreDocument(s.scoreReducer(final,{type:'swing',value:false}).score,null);
  assert.ok(studio.studioPayload(draft).final_notes.every(note=>note.swing===undefined));
  assert.equal(studio.studioPayload(draft).notes[0].swing,'long','Game and Victory settings are independent');
});

test('2:1 performance timing agrees through Studio, cloud/code boundaries, guesses and publication', () => {
  const draft = swingDraft(), payload = studio.studioPayload(draft);
  const source = playback.performanceTimeline(studio.studioSession(draft.document.main).state.score);
  close(source.events[0].duration,1/3);close(source.events[1].time,1/3);close(source.events[1].duration,1/6);
  close(source.events[2].duration,1/6); // staccato halves the long eighth
  close(source.events.find(event=>event.midi===67).duration,.5); // tied pair sustains across the offbeat
  close(source.totalDuration,2);
  const tempoScore={...studio.studioSession(draft.document.main).state.score,bpm:60,tempoBeat:{duration:'half',dotted:true}};
  close(playback.performanceTimeline(tempoScore).events[1].time,2/9);
  for (const [track,parts] of [['main',[payload.notes]],['final',[payload.final_notes,payload.final_bass_notes]]]) {
    const expected = tones(playback.performanceTimeline(studio.studioSession(draft.document[track]).state.score));
    const actual = tones(victory.arrangementTimeline(parts,120));
    assert.equal(actual.length,expected.length);
    actual.forEach((note,index) => {assert.equal(note.midi,expected[index].midi);close(note.time,expected[index].time);close(note.duration,expected[index].duration);});
  }
  const restored = library.recordDraft(payload), roundTrip = parseMelodyCode(composer.exportMelodyCode(restored));
  assert.deepEqual(roundTrip.melody,restored.melody);assert.deepEqual(roundTrip.finalMelody,restored.finalMelody);
  const challenge = library.publishedChallenge('swing','2026-11-27',{title:'Swing',source:'',hint:'',author:'Alice',bpm:120,key:'C',timeSignature:'4/4',melody:payload.notes,finalMelody:payload.final_notes});
  assert.equal(challenge.melody[0].swing,'long');
  const partial = music.melodyForGuess([61],challenge.melody);
  assert.equal(partial[0].swing,'long');close(victory.arrangementTimeline([partial],120).totalDuration,1/3);
});

test('tuplets, dotted values, isolated eighths and pairs crossing a bar retain written timing', () => {
  const steps = [...[1,2,3].map(index=>({midi:60,duration:'eighth',tuplet:{id:'t',count:3,inTimeOf:2,index}})),{midi:62,duration:'eighth',dotted:true},{midi:64,duration:'sixteenth'},{midi:67,duration:'half'}];
  const score = s.importScore(s.initialScore(),{bpm:120,key:'C',staffs:[{id:'a',clef:'treble',steps}]},'t');assert.ok(score);
  assert.deepEqual(playback.performanceTimeline({...score,swing:true}),playback.performanceTimeline(score));
  const crossing = s.importScore(s.initialScore(),{bpm:120,key:'C',swing:true,meter:{numerator:3,denominator:8},staffs:[{id:'a',clef:'treble',steps:Array.from({length:6},()=>({midi:60,duration:'eighth'}))}]},'bars');
  assert.ok(crossing);const timeline=playback.performanceTimeline(crossing);
  close(timeline.events[2].duration,.25);close(timeline.events[3].time,.75);close(timeline.totalDuration,1.5);
  assert.equal(m.totalTicks(crossing.staffs[0].events),3*m.TICKS_PER_BEAT);
});

test('invalid swing metadata cannot silently become straight playback on restoration', () => {
  for (const notes of invalidSwing) assert.throws(()=>victory.restoreVictoryNotes(notes));
});
