import assert from 'node:assert/strict';
import test from 'node:test';
import { hookHostUrl, moduleUrl, sourceUrl, musicUrl, victoryUrl } from './sheetEditorModules.mjs';

// Exercise the shared hook behind entry auditions, including delayed
// sampler readiness. This adapter never downloads samples or opens audio devices.
const hostUrl=hookHostUrl('sheet entry audio'),host=await import(hostUrl);
const soundsUrl=moduleUrl(`export const fixture={instrument:null};
 export const defaultPianoSound=()=> 'synth';export const PIANO_SOUNDS={grand:'Grand piano'};
 export const createSampledPiano=async()=>fixture.instrument;`);
const {fixture}=await import(soundsUrl);
const {usePianoAudio}=await import(await sourceUrl('src/components/brodle/hooks/usePianoAudio.ts',{
 react:hostUrl,'../lib/musicGame':musicUrl,'../lib/victoryMusic':victoryUrl,'../lib/pianoSounds':soundsUrl,
}));
function mount(t){
 t.mock.timers.enable({apis:['setTimeout']});host.reset();
 const starts=[],stops=[],contexts=[];let resolve,reject,disposed=0;
 fixture.instrument={ready:new Promise((yes,no)=>{resolve=yes;reject=no;}),dispose:()=>disposed++,start:options=>{starts.push(options);return at=>stops.push(at);}};
 const parameter=()=>({value:0,setValueAtTime(v){this.value=v;},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){},cancelScheduledValues(){}});
 const node=()=>({connect(){},disconnect(){}});
 class AudioContext{
  state='running';currentTime=0;destination=node();oscillators=[];
  constructor(){contexts.push(this);}
  createGain(){return {...node(),gain:parameter()};}
  createOscillator(){const voice={...node(),frequency:parameter(),start(){},stop(){}};this.oscillators.push(voice);return voice;}
  async resume(){this.state='running';}async close(){this.state='closed';}
 }
 const globals={AudioContext,window:new EventTarget(),document:Object.assign(new EventTarget(),{hidden:false})};
 const originals=new Map(Object.keys(globals).map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
 for(const [name,value] of Object.entries(globals))Object.defineProperty(globalThis,name,{configurable:true,value});
 t.after(()=>{host.reset();for(const [name,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}});
 const render=()=>{host.begin();const audio=usePianoAudio([],120,'grand');host.flush();return audio;};
 return {audio:render(),render,starts,stops,contexts,resolve:()=>resolve(),reject:()=>reject(new Error('Offline')),disposed:()=>disposed};
}
const preview=(midi,pitches)=>[{midi,beats:1,...(pitches?{pitches}:{})}];
test('rapid entry auditions waiting for a sampler play only the newest accepted chord',async t=>{
 const f=mount(t),first=f.audio.playMelody(preview(60),'testing-sheet-editor-entry',120),last=f.audio.playMelody(preview(64,[64,67]),'testing-sheet-editor-entry',120);
 f.resolve();await Promise.all([first,last]);assert.deepEqual(f.starts.map(note=>note.note),[64,67]);
 assert.equal(f.starts[0].time,f.starts[1].time);assert.equal(f.starts[0].duration,.45);
 f.audio.stopAudio();assert.equal(f.stops.length,2);assert.equal(f.render().playing,null);
});
for(const cancellation of ['stop','unmount'])test(`${cancellation} cancels a pending sampled entry without late notes`,async t=>{
 const f=mount(t),pending=f.audio.playMelody(preview(60),'testing-sheet-editor-entry',120);
 if(cancellation==='stop')f.audio.stopAudio();else host.reset();
 f.resolve();await pending;assert.equal(f.starts.length,0);
 if(cancellation==='unmount')assert.equal(f.contexts[0].state,'closed');
});
test('a failed sampler falls back to synth for this accepted entry and remains editable',async t=>{
 const f=mount(t),pending=f.audio.playMelody(preview(60),'testing-sheet-editor-entry',120);f.reject();await pending;
 assert.equal(f.starts.length,0);assert.equal(f.contexts[0].oscillators.length,1);const audio=f.render();
 assert.equal(audio.sound,'grand');assert.equal(audio.usingSynthFallback,true);assert.match(audio.audioError,/could not load/);
 await audio.playMelody(preview(62),'testing-sheet-editor-entry',120);assert.equal(f.contexts[0].oscillators.length,2);
 audio.stopAudio();
});

test('newer precise timeline/Stop cancels older delayed sampler voices and preserves full sustain',async t=>{
 const f=mount(t),old=f.audio.playTimeline({totalDuration:1,events:[{midi:60,time:0,duration:1,sustain:true}]},'old');
 const current=f.audio.playTimeline({totalDuration:1,events:[{midi:64,time:0,duration:1,sustain:true},{midi:67,time:.12,duration:.88,sustain:true}]},'new');
 f.resolve();await Promise.all([old,current]);assert.deepEqual(f.starts.map(n=>n.note),[64,67]);assert.deepEqual(f.starts.map(n=>n.duration),[1,.88]);f.audio.stopAudio();assert.equal(f.stops.length,2);
});

test('unmount cancels delayed precise arpeggio/tied timelines before any sound',async t=>{
 const f=mount(t),pending=f.audio.playTimeline({totalDuration:1,events:[{midi:60,time:.12,duration:.88,sustain:true},{midi:64,time:0,duration:1,sustain:true}]},'pending');host.reset();f.resolve();await pending;assert.equal(f.starts.length,0);assert.equal(f.contexts[0].oscillators.length,0);
});

test('accepted timeline snapshots cannot be changed while waiting for a sampler',async t=>{
 const f=mount(t),timeline={totalDuration:1,events:[{midi:60,time:0,duration:1,sustain:true}]};const pending=f.audio.playTimeline(timeline,'snapshot');timeline.events[0].midi=99;timeline.events[0].time=.5;f.resolve();await pending;assert.equal(f.starts[0].note,60);assert.equal(f.starts[0].time,.03);
});


test('Studio fixes Grand on devices that default to Synth and prevents manual instrument changes',t=>{
 const f=mount(t);assert.equal(f.audio.sound,'grand');f.audio.setSound('synth');assert.equal(f.render().sound,'grand');f.audio.setSound('electric');assert.equal(f.render().sound,'grand');
});

test('shared game playback honors expressive durations instead of the default short tap envelope',async t=>{
 const f=mount(t),pending=f.audio.playMelody([{midi:60,beats:1,tieToNext:[60]},{midi:60,beats:1},{midi:64,beats:2,staccato:true}],'song',120);
 f.resolve();await pending;assert.deepEqual(f.starts.map(note=>note.note),[60,64]);assert.deepEqual(f.starts.map(note=>note.duration),[1,.5]);
});

test('score highlights follow the audio clock and distinguish overlapping and repeated pitches',async t=>{
 const f=mount(t),pending=f.audio.playTimeline({totalDuration:1,events:[
  {midi:60,time:0,duration:.5},{midi:60,time:.25,duration:.5},{midi:60,time:.5,duration:.5},
 ],highlights:[{id:'upper-first',time:0,duration:.5},{id:'lower',time:.25,duration:.5},{id:'upper-next',time:.5,duration:.5}]},'score');
 assert.equal(f.render().activeHighlights.size,0,'sampler loading must not start highlights');
 f.resolve();await pending;
 const advance=(time,ms)=>{f.contexts[0].currentTime=time;t.mock.timers.tick(ms);return f.render();};
 assert.deepEqual([...advance(.04,40).activeHighlights],['upper-first']);
 assert.deepEqual([...advance(.29,250).activeHighlights],['upper-first','lower']);
 assert.deepEqual([...advance(.54,250).activeHighlights],['lower','upper-next']);
 assert.deepEqual([...advance(.79,250).activeHighlights],['upper-next']);
 const done=advance(1.04,300);assert.equal(done.activeHighlights.size,0);assert.equal(done.playing,null);
});

test('paused clocks, sampler delays, Stop and replacement playback cannot leave stale score highlights',async t=>{
 const f=mount(t),timeline={totalDuration:1,events:[{midi:60,time:0,duration:1}],highlights:[{id:'accepted',time:0,duration:1}]};
 const pending=f.audio.playTimeline(timeline,'score');timeline.highlights[0].id='changed';timeline.highlights[0].time=.5;
 f.resolve();await pending;
 t.mock.timers.tick(2000);assert.equal(f.render().activeHighlights.size,0,'paused audio clock cannot advance highlights');
 f.contexts[0].currentTime=.04;t.mock.timers.tick(60);assert.deepEqual([...f.render().activeHighlights],['accepted']);
 f.audio.stopAudio();assert.equal(f.render().activeHighlights.size,0);
 await f.audio.playTimeline({totalDuration:1,events:[{midi:64,time:0,duration:1}],highlights:[{id:'replacement',time:0,duration:1}]},'replacement');
 f.contexts[0].currentTime=.08;t.mock.timers.tick(40);assert.deepEqual([...f.render().activeHighlights],['replacement']);
 f.audio.stopAudio();f.contexts[0].currentTime=10;t.mock.timers.tick(10000);assert.equal(f.render().activeHighlights.size,0);
});

test('malformed score highlight timing is rejected before scheduling audio',async t=>{
 const f=mount(t);f.resolve();
 await f.audio.playTimeline({totalDuration:1,events:[{midi:60,time:0,duration:1}],highlights:[{id:'bad',time:.75,duration:.5}]},'invalid');
 assert.equal(f.starts.length,0);assert.equal(f.render().activeHighlights.size,0);assert.ok(f.render().audioError);
});

test('playback time comes from the audio clock after readiness and clears on completion and Stop',async t=>{
 const f=mount(t),getTime=f.audio.getPlaybackTime;
 const pending=f.audio.playTimeline({totalDuration:1,events:[{midi:60,time:0,duration:1}]},'follow');
 assert.equal(getTime(),null);f.resolve();await pending;assert.equal(getTime(),0);
 f.contexts[0].currentTime=.43;assert.ok(Math.abs(getTime()-.4)<1e-10);
 t.mock.timers.tick(100);assert.ok(Math.abs(getTime()-.4)<1e-10,'wall clock alone does not advance playback position');
 f.contexts[0].currentTime=1.5;assert.equal(getTime(),1);t.mock.timers.tick(1500);assert.equal(getTime(),null);
 await f.audio.playTimeline({totalDuration:1,events:[{midi:64,time:0,duration:1}]},'follow');assert.equal(getTime(),0);
 f.audio.stopAudio();assert.equal(getTime(),null);assert.equal(f.render().getPlaybackTime,getTime);
});
