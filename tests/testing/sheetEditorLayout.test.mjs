import assert from 'node:assert/strict';
import test from 'node:test';
import abcjs from 'abcjs';
import AbstractEngraver from 'abcjs/src/write/creation/abstract-engraver.js';
import performLayout from 'abcjs/src/write/layout/layout.js';
import {model as m,layout,notation,parseSheetCode,sheetEditorCode,victoryUrl} from './sheetEditorModules.mjs';
const {restoreVictoryNotes}=await import(victoryUrl);
const imported=steps=>m.editorReducer(m.emptyEditor(),{type:'replace-score',steps,seed:'wide'});
const codeFor=steps=>`const BPM=120;const KEY='C';const TIME_SIGNATURE='4/4';const MELODY=${JSON.stringify(steps)};`;

function engravedBounds(events,padding,grid=false){
 const built=notation.sheetNotation(events),tune=built.afterParsing(abcjs.parseOnly(built.abc)[0]);
 const text={updateFonts(){},baselineToCenter(){return 0;},calc(){return {width:8,height:12};},attr(){return {};}};
 const engraver=new AbstractEngraver(text,0,{});engraver.setStemHeight(36);
 const group=engraver.createABCLine(tune.lines.find(line=>line.staff).staff,null,0);
 tune.lines.find(line=>line.staff).staffGroup=group;
 const width=m.totalTicks(events)/m.MEASURE_TICKS*140;
 performLayout({padding:{left:16,right:16},minPadding:padding,spacing:{systemStaffSeparation:64,staffTopMargin:10,vocal:10}},
  tune,width,30,false,grid?{minPadding:padding,minWidth:width,align:'left'}:undefined);
 const notes=group.voices[0].children.filter(note=>note.type==='note'||note.type==='rest');
 return {group,notes,bounds:notes.map((note,index)=>({row:0,start:index,left:note.x+note.extraw,right:note.x+note.w,rest:note.type==='rest'}))};
}

test('real engraving keeps accidental-heavy tuplets separated and their stems attached',()=>{
 for(const [countText,inTimeOf] of Object.entries(m.TUPLET_RATIOS)){
  const count=Number(countText),steps=Array.from({length:count},(_,index)=>({midi:[61,60,62,63,64,65,66,67][index],duration:'sixteenth',
   tuplet:{id:'collision-'+count,count,inTimeOf,index:index+1}}));
  const rests=[];let remaining=4-inTimeOf/4;
  while(remaining){const beats=[2,1,.5,.25].find(value=>value<=remaining);rests.push({midi:null,beats});remaining-=beats;}
  const events=imported([...steps,...rests]).events;assert.equal(events.filter(event=>event.tuplet).length,count);
  let padding=2,result=engravedBounds(events,padding);
  if(count===3)assert.ok(layout.notePaddingForBounds(engravedBounds(events,padding,true).bounds,padding)>padding,'reproduce the old compact-grid triplet collision');
  for(let attempt=0;attempt<6;attempt++){
   const next=layout.notePaddingForBounds(result.bounds,padding);if(next===padding)break;
   padding=next;result=engravedBounds(events,padding);
  }
  assert.equal(layout.notePaddingForBounds(result.bounds,padding),padding);
  result.bounds.slice(1).forEach((bounds,index)=>assert.ok(bounds.left-result.bounds[index].right >= (bounds.rest ? .5 : 2.5)));
  assert.ok(Math.abs(result.notes.reduce((sum,note)=>sum+note.duration,0)-1)<1e-8,'zero ABC spacers must not add hidden beats');
  for(const note of result.notes.filter(note=>note.type==='note'))for(const stem of note.children.filter(child=>child.type==='stem')){
   assert.ok(note.heads.some(head=>Math.abs(stem.x-head.x)<1||Math.abs(stem.x-(head.x+head.w))<1));
  }
 }
});

test('a later dense measure does not stretch an earlier simple measure',()=>{
 const events=imported([
  ...Array.from({length:8},(_,index)=>({midi:60+index%5,duration:'eighth'})),
  ...Array.from({length:32},(_,index)=>({midi:60+index%5,duration:'thirty-second'})),
 ]).events;
 const before=JSON.stringify(events),firstBarWidth=result=>result.group.voices[0].children.find(note=>note.type==='bar').x-result.notes[0].x;
 const old=engravedBounds(events,2,true),compact=engravedBounds(events,2);
 assert.ok(firstBarWidth(old)>300,'reproduce score-wide grid inflation');
 assert.ok(firstBarWidth(compact)<220);assert.ok(firstBarWidth(compact)<firstBarWidth(old)*.7);
 assert.equal(JSON.stringify(events),before);
});

test('default F3–F6 pointer geometry stays anchored to E4 independently of full MIDI limits',()=>{
 const geometry={left:100,right:600,bottom:300,step:5};
 for(const midi of m.NATURAL_PITCHES){
  assert.equal(m.naturalAt(m.staffStep(midi)),midi);
  const hit=m.staffPitch({x:200,y:m.pitchY(midi,geometry)},geometry);
  assert.equal(hit,midi>=53&&midi<=89?midi:null);
 }
 assert.equal(m.pitchY(64,geometry),300);assert.equal(m.pitchY(53,geometry),330);assert.equal(m.pitchY(89,geometry),225);
 assert.ok(m.PITCH_OPTIONS.some(p=>m.pitchKey(p)==='F3'));assert.ok(m.PITCH_OPTIONS.some(p=>m.pitchKey(p)==='F6'));
 assert.equal(m.shiftPitch(53,-1),52);assert.equal(m.shiftPitch(89,1),91);assert.equal(m.shiftPitch(0,-1),0);assert.equal(m.shiftPitch(127,1),127);
});
test('wide scores format, parse and survive production validation across the full MIDI range',()=>{
 const values=[0,30,52,53,89,102,104,127];
 const state=imported(values.map(midi=>({midi,beats:1}))),steps=m.scoreSteps(state.events);
 assert.deepEqual(steps.map(s=>s.midi),values);assert.deepEqual(parseSheetCode(sheetEditorCode(state.events)).steps.map(s=>s.midi),values);
 assert.equal(steps.reduce((n,s)=>n+s.beats,0),8);
 assert.deepEqual(restoreVictoryNotes(steps).map(note=>note.midi),values);
 assert.equal(m.validMidi(NaN),false);
 const chord=imported([{midi:0,pitches:[0,30,52,53,89,102,104,127],beats:4}]);assert.equal(m.scoreSteps(chord.events)[0].pitches.length,8);
 for(const midi of [-1,128,60.5])assert.throws(()=>parseSheetCode(codeFor([{midi,beats:4}])));
});
test('per-member edits preserve identity when pitch order changes and reject explicit stale members',()=>{
 let state=imported([{midi:53,pitches:[53,60,101],beats:4}]);state=m.editorReducer(state,{type:'mode',mode:'edit'});
 const id=state.events[0].id,tone=m.eventTones(state.events[0])[1];state=m.editorReducer(state,{type:'select',id,toneId:tone.id});
 state=m.editorReducer(state,{type:'transpose',id,delta:1});assert.deepEqual(m.scoreSteps(state.events)[0].pitches,[53,61,101]);assert.equal(state.selectedToneId,tone.id);
 state=m.editorReducer(state,{type:'update',id,midi:30,duration:'whole'});assert.deepEqual(m.scoreSteps(state.events)[0].pitches,[30,53,101]);assert.equal(state.selectedToneId,tone.id);assert.equal(m.activeTone(state).id,tone.id);
 const selected=state;state=m.editorReducer(state,{type:'select',id});assert.equal(state.selectedToneId,tone.id,'coarse reselection retains member');
 assert.equal(m.editorReducer(state,{type:'select',id,toneId:'old-member'}),state);
 const stale={...selected,selectedToneId:'old-member'};assert.equal(m.activeTone(stale),null);assert.equal(m.editorReducer(stale,{type:'transpose',id,delta:1}),stale);
});
test('chromatic edits cross default F boundaries but reject absolute limits and chord collisions',()=>{
 for(const [midi,delta,expected] of [[53,-1,52],[89,1,90],[0,-1,0],[127,1,127]]){
  let state=imported([{midi,beats:4}]);state=m.editorReducer(state,{type:'mode',mode:'edit'});const id=state.events[0].id;state=m.editorReducer(state,{type:'select',id});
  const before=state;state=m.editorReducer(state,{type:'transpose',id,delta});assert.equal(state.events[0].midi,expected);
  if(midi===expected){assert.equal(state.events,before.events);assert.equal(state.past,before.past);assert.match(state.message,/0–127/);}
 }
 let state=imported([{midi:60,pitches:[60,61],beats:4}]);state=m.editorReducer(state,{type:'mode',mode:'edit'});const id=state.events[0].id;state=m.editorReducer(state,{type:'select',id});
 const before=state,next=m.editorReducer(state,{type:'transpose',id,delta:1});assert.equal(next.events,before.events);assert.equal(next.selectedToneId,before.selectedToneId);
});
test('row packing keeps fitting measures intact, fills wider rows and splits dense measures without data edits',()=>{
 const events=imported(Array.from({length:16},()=>({midi:null,beats:1}))).events,widths=events.map(()=>40),before=JSON.stringify(events);
 assert.deepEqual(layout.rowStarts(events,widths,320),[0,8]);assert.deepEqual(layout.rowStarts(events,widths,160),[0,4,8,12]);
 const dense=imported(Array.from({length:64},()=>({midi:60,beats:.25}))).events;
 const starts=layout.rowStarts(dense,dense.map(()=>36),180);assert.equal(starts[0],0);assert.ok(starts.length>=16);
 assert.equal(new Set(starts).size,starts.length);assert.equal(JSON.stringify(events),before);
 assert.equal(layout.rowStarts(dense,dense.map(()=>500),100).length,64,'an indivisible event still advances the partition');
});
test('visual continuations preserve bar timing and repeat needed accidentals without adding musical events',()=>{
 const state=imported(Array.from({length:16},(_,i)=>({midi:i<8?54:89,beats:.25}))),breaks=[4,8,12];
 const built=notation.sheetNotation(state.events,1,breaks),tune=abcjs.parseOnly(built.abc)[0];
 assert.equal(tune.lines.filter(l=>l.staff).length,4);assert.deepEqual(built.fragmentRows,[...Array(4).fill(0),...Array(4).fill(1),...Array(4).fill(2),...Array(4).fill(3)]);
 const notes=tune.lines.flatMap(l=>l.staff?.[0].voices.flat()??[]).filter(n=>n.el_type==='note'&&n.duration>0);
 assert.equal(notes.length,16);assert.equal(notes.reduce((n,s)=>n+s.duration,0),1);
 assert.ok(built.abc.split('\n').filter(line=>line.includes('^F,')).length>=2,'F-sharp is explicit on a mid-measure continuation');
 assert.equal(tune.lines.flatMap(l=>l.staff?.[0].voices.flat()??[]).filter(n=>n.el_type==='bar').length,1);
 for(let i=0;i<16;i+=4){assert.ok(notes[i].startBeam);assert.ok(notes[i+3].endBeam);}
});
