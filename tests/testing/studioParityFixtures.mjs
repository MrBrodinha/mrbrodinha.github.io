import { studio } from './studioModules.mjs';
import { scoreModel, model } from './sheetEditorModules.mjs';
export const group = (count,duration,id,midi=60) => Array.from({length:count},(_,index)=>({midi:index===1?null:midi+index%4,duration,tuplet:{id,count,inTimeOf:model.TUPLET_RATIOS[count],index:index+1}}));
export function parityDraft() {
 const draft=studio.emptyStudioDraft();draft.title='All Studio features';
 const main=[...group(5,'eighth','five'),...group(7,'sixteenth','seven'),...group(3,'sixteenth','three'),
  {midi:62,duration:'quarter',dotted:true},...[64,65].map(midi=>({midi,duration:'eighth'})),
  {midi:67,duration:'quarter'},...group(6,'sixteenth','six'),{midi:null,duration:'quarter'}];
 const final=[
  {id:'top',clef:'treble',steps:[{midi:60,pitches:[60,64],duration:'eighth',tieToNext:[60],arpeggio:'down'},
   {midi:60,pitches:[60,67],duration:'eighth',staccato:true},...group(3,'sixteenth','top-three'),{midi:127,duration:'quarter'}]},
  {id:'bass',clef:'bass',steps:[...group(2,'eighth','two',0),{midi:0,duration:'quarter'}]},
  {id:'alto',clef:'alto',steps:[...group(4,'sixteenth','four'),{midi:64,duration:'quarter',dotted:true},{midi:65,duration:'sixteenth'}]},
  {id:'tenor',clef:'tenor',steps:[...group(8,'sixteenth','eight'),{midi:48,duration:'quarter'}]},
 ];
 for(const [track,settings,staffs] of [
  ['main',{bpm:20,tempoBeat:{duration:'sixteenth',dotted:true},meter:{numerator:9,denominator:4}},[{id:'main',clef:'treble',steps:main}]],
  ['final',{bpm:400,tempoBeat:{duration:'whole',dotted:true},meter:{numerator:5,denominator:8}},final],
 ]) {
  const score=scoreModel.importScore(scoreModel.initialScore(),{...settings,key:'C',swing:true,staffs},'parity');
  if(!score)throw new Error('Invalid parity fixture '+track);
  draft.document[track]=studio.studioScoreDocument(score,null);
 }
 return draft;
}
