import assert from 'node:assert/strict';
import test from 'node:test';
import abcjs from 'abcjs';
import { studio, libraryUrl } from './studioModules.mjs';
import { model, scoreModel, musicUrl, victoryUrl, composerUrl, sourceUrl, playback } from './sheetEditorModules.mjs';
import { parityDraft } from './studioParityFixtures.mjs';
const library=await import(libraryUrl),music=await import(musicUrl),victory=await import(victoryUrl),composer=await import(composerUrl);
const {parseMelodyCode}=await import(await sourceUrl('src/components/brodle/creator/melodyCode.ts',{'../lib/musicGame':musicUrl,'../lib/victoryMusic':victoryUrl}));
const tones=timeline=>timeline.events.flatMap(event=>(event.pitches??[event.midi]).map(midi=>({midi,time:event.time,duration:event.duration}))).sort((a,b)=>a.time-b.time||a.midi-b.midi);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
test('all Studio musical controls survive submission, storage, classic code and published playback',()=>{
 const draft=parityDraft();assert.equal(studio.studioSubmissionIssue(draft),'');
 const payload=studio.studioPayload(draft);
 assert.equal(payload.bpm,7.5);assert.equal(payload.final_bpm,2400);assert.equal(payload.time_signature,'9/4');assert.equal(payload.final_time_signature,'5/8');
 assert.equal(payload.final_extra_parts.length,2);assert.deepEqual([payload.final_clef,payload.final_bass_clef,...payload.final_extra_parts.map(part=>part.clef)],['treble','bass','alto','tenor']);
 assert.deepEqual(studio.studioFromRecord(payload),draft);
 const decoded=library.recordDraft(payload),code=composer.exportMelodyCode(decoded),restored=parseMelodyCode(code);
 assert.deepEqual(restored.melody,decoded.melody);assert.deepEqual(restored.finalExtraParts,decoded.finalExtraParts);assert.equal(restored.finalTimeSignature,'5/8');
 const parts=composer.victoryParts(decoded);assert.equal(parts.length,4);
 for(const [track,notes,bpm] of [['main',[decoded.melody],decoded.bpm],['final',parts.map(part=>part.notes),decoded.finalBpm]]) {
  const score=studio.studioSession(draft.document[track]).state.score;
  const expected=playback.performanceTimeline(score),actual=victory.arrangementTimeline(notes,bpm);
  close(actual.totalDuration,expected.totalDuration);
  const e=tones(expected),a=tones(actual);assert.equal(a.length,e.length);
  a.forEach((note,index)=>{assert.equal(note.midi,e[index].midi);close(note.time,e[index].time);close(note.duration,e[index].duration);});
 }
 const notation=victory.arrangementNotation(parts,'letters',decoded.finalKey,decoded.finalBpm,decoded.finalTimeSignature,decoded.finalTempoBeat);
 assert.match(notation.abc,/clef=alto/);assert.match(notation.abc,/clef=tenor/);assert.match(notation.abc,/Q:3\/2=400/);
 const parsed=abcjs.parseOnly(notation.abc)[0];assert.ok(!parsed.warnings?.length,parsed.warnings?.join('\n'));assert.equal(parsed.lines[0].staff.length,4);
 const gameAbc=music.melodyNotation(decoded.melody,'letters','C',decoded.bpm,decoded.timeSignature,true,'treble',decoded.tempoBeat).abc;
 assert.ok(!abcjs.parseOnly(gameAbc)[0].warnings?.length);assert.match(gameAbc,/\(5:4:/);assert.match(gameAbc,/\(7:4:/);
 assert.equal(model.TICKS_PER_BEAT,1680);
});
test('unusual meters, every tempo beat and one through four Victory staffs retain timing and notation',()=>{
 const meters=['1/32','3/16','11/8','13/4','17/2','32/1'];
 const units=['sixteenth','eighth','quarter','half','whole'];
 for(let index=0;index<30;index++){
  const draft=studio.emptyStudioDraft();draft.title='Meter and tempo coverage';
  const meter=meters[index%meters.length],tempoBeat={duration:units[index%units.length],dotted:Boolean(index%2)};
  const count=index%4+1;
  const bar=music.beatsPerBar(meter),padding=[];let remaining=Math.ceil(1.5/bar)*bar-1.5;
  while(remaining){const beats=[4,2,1,.5,.25,.125].find(beats=>beats<=remaining);padding.push({midi:null,beats});remaining-=beats;}
  const score=scoreModel.importScore(scoreModel.initialScore(),{bpm:index%2?400:20,tempoBeat,key:'C',meter:{numerator:Number(meter.split('/')[0]),denominator:Number(meter.split('/')[1])},staffs:Array.from({length:count},(_,part)=>({id:'part'+part,clef:['treble','bass','alto','tenor'][part],steps:[{midi:60+part,duration:'quarter',dotted:true},...padding]}))},'matrix');
  assert.ok(score,`${meter} ${JSON.stringify(tempoBeat)}`);
  draft.document.main=parityDraft().document.main;draft.document.final=studio.studioScoreDocument(score,null);
  assert.equal(studio.studioSubmissionIssue(draft),'');
  const restored=library.recordDraft(studio.studioPayload(draft)),parts=composer.victoryParts(restored).filter(part=>part.notes.length);
  assert.equal(parts.length,count);
  const expected=playback.performanceTimeline(score),actual=victory.arrangementTimeline(parts.map(part=>part.notes),restored.finalBpm);
  close(actual.totalDuration,expected.totalDuration);assert.deepEqual(tones(actual),tones(expected));
  const abc=victory.arrangementNotation(parts,'letters',restored.finalKey,restored.finalBpm,restored.finalTimeSignature??restored.timeSignature,restored.finalTempoBeat).abc;
  assert.ok(!abcjs.parseOnly(abc)[0].warnings?.length,abc);
 }
});
test('authored Victory rests remain a silent arrangement while an untouched Victory reuses Game',()=>{
 const draft=parityDraft();draft.document.final=studio.emptyStudioDraft().document.final;
 assert.equal(studio.studioComposer(draft).finalMelody,undefined);
 const score=studio.studioSession(draft.document.final).state.score;
 score.staffs[0].events[0].authored=true;
 draft.document.final=studio.studioScoreDocument(score,null);
 const restored=library.recordDraft(studio.studioPayload(draft));
 assert.ok(restored.finalMelody.length);assert.ok(restored.finalMelody.every(step=>step.midi===null));
 assert.equal(victory.arrangementTimeline(composer.victoryParts(restored).map(part=>part.notes),restored.finalBpm).events.length,0);
});
test('incomplete or unsupported tuplet metadata cannot enter a published melody',()=>{
 for(const [count,inTimeOf] of [[9,undefined],[3,3],[2,2]]){
  const notes=Array.from({length:count},(_,index)=>({midi:60,beats:.5,tuplet:{id:'invalid',count,inTimeOf,index:index+1}}));
  assert.throws(()=>victory.restoreVictoryNotes(notes),/tuplet/);
 }
 const notes=Array.from({length:4},(_,index)=>({midi:60,beats:.5,tuplet:{id:'incomplete',count:5,inTimeOf:4,index:index+1}}));
 assert.throws(()=>music.validateTriplets(notes,true),/Complete/);
});
