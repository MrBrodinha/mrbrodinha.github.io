import { abcLength, melodyNotation, melodyBeats, stepTicks, swingScale, RHYTHM_TICKS, validateTriplets, PIANO_MIN_MIDI, PIANO_MAX_MIDI, MAX_PART_EVENTS, tempoMark } from './musicGame';
import type { MelodyStep, MusicalKey, NoteNaming, TimeSignature, ScoreClef, TempoBeat } from './musicGame';

export type Clef = ScoreClef;
export const isClef = (value: unknown): value is Clef => ['treble','bass','alto','tenor'].includes(value as string);
export type VictoryPart = { notes: VictoryStep[]; clef: Clef };
export function restoreExtraParts(raw: unknown): VictoryPart[] {
  if (!Array.isArray(raw) || raw.length > 2) throw new Error('Use up to four Victory staffs.');
  return raw.map(part => { if (!part || !isClef(part.clef)) throw new Error('Invalid Victory staff.'); const notes=restoreVictoryNotes(part.notes);validateTriplets(notes,true);return {clef:part.clef,notes}; });
}
export type VictoryStep = MelodyStep & { pitches?: number[] };
export type PlayableStep = Pick<VictoryStep, 'midi' | 'beats' | 'pitches' | 'triplet' | 'tuplet' | 'swing' | 'staccato' | 'arpeggio' | 'tieToNext'>;
export const VICTORY_MIN_MIDI = PIANO_MIN_MIDI;
export const VICTORY_MAX_MIDI = PIANO_MAX_MIDI;
export const stepPitches = (step: PlayableStep): readonly number[] => step.pitches ?? (step.midi === null ? [] : [step.midi]);

export function victoryPianoRange(parts: readonly (readonly PlayableStep[])[]) {
  const pitches = parts.flatMap((part) => part.flatMap(stepPitches));
  if (!pitches.length) return null;
  const lowest = Math.min(...pitches);
  const highest = Math.max(...pitches);
  const black = [1, 3, 6, 8, 10];
  return {
    minMidi: lowest - (black.includes((lowest % 12 + 12) % 12) ? 1 : 0),
    maxMidi: highest + (black.includes((highest % 12 + 12) % 12) ? 1 : 0),
  };
}

const rhythms: Record<number, string> = { .125:'Demisemiquaver', .1875:'Dotted demisemiquaver', .25:'Sixteenth', .375:'Dotted sixteenth', .5:'Eighth', .75:'Dotted eighth', 1:'Quarter', 1.5:'Dotted quarter', 2:'Half', 3:'Dotted half', 4:'Whole', 6:'Dotted whole' };
export function restoreVictoryNotes(raw: unknown, limit = MAX_PART_EVENTS): VictoryStep[] {
  if (!Array.isArray(raw) || raw.length > limit) throw new Error('Invalid victory part');
  const notes = raw.map((step) => {
    const validPitch = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= VICTORY_MIN_MIDI && Number(value) <= VICTORY_MAX_MIDI;
    if (!step || (step.midi !== null && !validPitch(step.midi)) || !Object.prototype.hasOwnProperty.call(rhythms, step.beats) || typeof step.beats !== 'number') throw new Error('Invalid victory note');
    let pitches: number[] | undefined;
    if (Object.prototype.hasOwnProperty.call(step, 'pitches')) {
      if (!Array.isArray(step.pitches) || step.pitches.length < 2 || step.pitches.length > 8 || !step.pitches.every(validPitch)) throw new Error('Invalid chord');
      pitches = [...step.pitches];
      if (pitches.some((pitch, index) => index > 0 && pitch <= pitches![index - 1]) || step.midi !== pitches[0]) throw new Error('Invalid chord pitches');
    }
    return { midi: step.midi, beats: step.beats, length: abcLength(step.beats), rhythm: `${rhythms[step.beats]}${step.triplet !== undefined ? ' triplet' : ''} ${pitches ? 'chord' : step.midi === null ? 'rest' : 'note'}`, ...(pitches ? { pitches } : {}), ...(step.tuplet !== undefined ? {tuplet:{...step.tuplet}} : {}), ...(step.swing !== undefined ? {swing:step.swing} : {}), ...(step.staccato !== undefined ? {staccato:step.staccato} : {}), ...(step.arpeggio !== undefined ? {arpeggio:step.arpeggio} : {}), ...(step.tieToNext !== undefined ? {tieToNext:Array.isArray(step.tieToNext)?[...step.tieToNext]:step.tieToNext} : {}), ...(Object.prototype.hasOwnProperty.call(step, 'triplet') ? { triplet: step.triplet } : {}) };
  });
  validateTriplets(notes);
  validateExpressions(notes);
  return notes;
}
export function transposeVictory(part: readonly VictoryStep[], offset: number): VictoryStep[] {
  return part.map((step) => ({ ...step, midi: step.midi === null ? null : step.midi + offset, ...(step.pitches ? { pitches: step.pitches.map((pitch) => pitch + offset) } : {}), ...(step.tieToNext ? {tieToNext:step.tieToNext.map(pitch=>pitch+offset)} : {}) }));
}
export function validateExpressions(notes: readonly PlayableStep[]) {
  let tick = 0;
  for (const [i, step] of notes.entries()) {
    const pitches = stepPitches(step);
    if (step.staccato !== undefined && (typeof step.staccato !== 'boolean' || !pitches.length)) throw new Error('Invalid staccato');
    if (step.arpeggio !== undefined && (!['up','down'].includes(step.arpeggio) || pitches.length < 2)) throw new Error('Invalid arpeggio');
    if (step.swing !== undefined) {
      if (!['long', 'short'].includes(step.swing) || step.beats !== .5 || (step.triplet !== undefined || step.tuplet !== undefined)
        || (step.swing === 'long' && (tick % RHYTHM_TICKS !== 0 || notes[i + 1]?.swing !== 'short'))
        || (step.swing === 'short' && notes[i - 1]?.swing !== 'long')) throw new Error('Swing needs a complete long–short eighth pair on a quarter-note beat.');
    }
    if (step.tieToNext !== undefined) {
      if (!Array.isArray(step.tieToNext) || !step.tieToNext.length || step.tieToNext.length > 8 || step.tieToNext.some((pitch,j,a) => !Number.isInteger(pitch) || (j>0 && pitch<=a[j-1]) || !pitches.includes(pitch) || !stepPitches(notes[i+1] ?? {midi:null,beats:1}).includes(pitch))) throw new Error('Invalid tie destination');
    }
    tick += stepTicks(step);
  }
}
export function arrangementTimeline(parts: readonly (readonly PlayableStep[])[], bpm: number) {
  if (!Number.isFinite(bpm) || bpm <= 0) throw new Error('Invalid tempo');
  const events: { pitches: readonly number[]; time: number; duration: number; sustain?: boolean }[] = [];
  let totalDuration = 0;
  for (const part of parts) {
    let ticks = 0;
    const durations = part.map(step => stepTicks(step) * swingScale(step.swing));
    const starts = durations.map(duration => {const start=ticks;ticks+=duration;return start;});
    const seconds = (ticks:number) => ticks/RHYTHM_TICKS*60/bpm;
    for (const [i,step] of part.entries()) {
      const pitches=stepPitches(step),attacks=pitches.filter(pitch => !part[i-1]?.tieToNext?.includes(pitch));
      const ordered=[...attacks].sort((a,b)=>(a-b)*(step.arpeggio==='down'?-1:1));
      const spread=step.arpeggio&&ordered.length>1?Math.min(.12,seconds(durations[i])/3):0;
      if (!step.staccato && !step.arpeggio && !step.tieToNext && attacks.length===pitches.length) {
        if(pitches.length)events.push({pitches,time:seconds(starts[i]),duration:seconds(durations[i])});
        continue;
      }
      for(const pitch of attacks){
        let end=starts[i]+durations[i],cursor=i,tied=false;
        while(part[cursor]?.tieToNext?.includes(pitch)&&part[cursor+1]&&stepPitches(part[cursor+1]).includes(pitch)){cursor++;end=starts[cursor]+durations[cursor];tied=true;}
        const time=seconds(starts[i])+(ordered.length>1?ordered.indexOf(pitch)*spread/(ordered.length-1):0);
        events.push({pitches:[pitch],time,duration:(seconds(end)-time)*(step.staccato && !tied ? .5 : 1),sustain:true});
      }
    }
    totalDuration=Math.max(totalDuration,seconds(ticks));
  }
  return {events:events.sort((a,b)=>a.time-b.time),totalDuration};
}

export function victoryNotation(main: readonly VictoryStep[], second: readonly VictoryStep[], naming: NoteNaming,
  key: MusicalKey, bpm: number, meter: TimeSignature, mainClef: Clef = 'treble', secondClef: Clef = 'bass', showSecond = second.length > 0): string {
  return victoryScore(main, second, naming, key, bpm, meter, mainClef, secondClef, showSecond).abc;
}
// Preserve authored indices through ties and the display-only rests which align parts.
export function victoryScore(main: readonly VictoryStep[], second: readonly VictoryStep[], naming: NoteNaming,
  key: MusicalKey, bpm: number, meter: TimeSignature, mainClef: Clef = 'treble', secondClef: Clef = 'bass', showSecond = second.length > 0) {
  if (!showSecond) {
    const score = melodyNotation(main, naming, key, bpm, meter, false, mainClef);
    return { abc: score.abc, stepIndices: [score.stepIndices] as (number | null)[][] };
  }
  return arrangementNotation([{ notes: [...main], clef: mainClef }, { notes: [...second], clef: secondClef }], naming, key, bpm, meter);

}

export function arrangementNotation(parts: readonly VictoryPart[], naming: NoteNaming, key: MusicalKey, bpm: number, meter: TimeSignature, tempoBeat?: TempoBeat) {
  if (!parts.length || parts.length > 4) throw new Error('Use one to four parts.');
  const length = Math.max(...parts.map(part => melodyBeats(part.notes)));
  const unfinished = parts.some(({notes}) => { const last=notes[notes.length-1]; return (last?.triplet && last.triplet<3) || (last?.tuplet && last.tuplet.index<last.tuplet.count); });
  const scores = parts.map(({notes,clef}) => {
    const gap = length - melodyBeats(notes);
    const padded = !unfinished && gap > 0 ? [...notes,{midi:null,beats:gap,length:abcLength(gap),rhythm:'Rest'}] : notes;
    return melodyNotation(padded,naming,key,bpm,meter,false,clef,tempoBeat);
  });
  if (parts.length === 1) return {abc:scores[0].abc,stepIndices:[scores[0].stepIndices]};
  const voices = parts.map((part,index) => ({...part,id:index===0?'upper':index===1?'lower':'part'+(index+1)}));
  return {abc:`X:1\nM:${meter}\nL:1/4\nQ:${tempoMark(bpm,tempoBeat)}\n%%score { ${voices.map(voice=>voice.id).join(' ')} }\n${voices.map(voice=>`V:${voice.id} clef=${voice.clef}`).join('\n')}\nK:${key}\n${voices.map((voice,index)=>`[V:${voice.id}] ${scores[index].abc.split('\n').slice(5).join('\n').trim()}`).join('\n')}`,
    stepIndices:scores.map((score,voice)=>score.stepIndices.map(index=>index<parts[voice].notes.length?index:null))};
}
