export type Feedback = 'correct' | 'octave' | 'shifted' | 'low' | 'high';
export type WinKind = 'exact';
export type Attempt = { id?: string; notes: number[]; feedback: Feedback[]; hintsUsed?: number };
export type NoteNaming = 'letters' | 'solfege';
export type TripletPosition = 1 | 2 | 3;
export type SwingPosition = 'long' | 'short';
export type TupletSpec = { id: string; count: number; inTimeOf: number; index: number };
export type TempoBeat = { duration: 'sixteenth' | 'eighth' | 'quarter' | 'half' | 'whole'; dotted: boolean };
export type ScoreClef = 'treble' | 'bass' | 'alto' | 'tenor';
export const TUPLET_RATIOS: Record<number, number> = { 2:3, 3:2, 4:3, 5:4, 6:4, 7:4, 8:6 };
export type MelodyStep = { midi: number | null; length: string; beats: number; rhythm: string; triplet?: TripletPosition; tuplet?: TupletSpec; swing?: SwingPosition; staccato?: boolean; arpeggio?: 'up' | 'down'; tieToNext?: number[] };

// Written durations stay unchanged; a triplet takes two thirds of that time.
// 6720 ticks preserve all Studio tuplets plus small tied notation fragments.
export const RHYTHM_TICKS = 6720;
export const MAX_PART_EVENTS = 1024;
export const swingScale = (position?: SwingPosition) => position === 'long' ? 4 / 3 : position === 'short' ? 2 / 3 : 1;
// Written timing stays intact. Only complete eighth pairs within a quarter and
// a measure qualify; callers supply exact timing in their own tick units.
export function swingPairs(spans: readonly { start: number; end: number; eligible: boolean }[], beat: number, bar: number) {
  const positions = new Map<number, SwingPosition>();
  for (let index = 0; index < spans.length - 1; index++) {
    const first = spans[index], second = spans[index + 1];
    if (first.eligible && second.eligible && first.end === second.start
      && first.end - first.start === beat / 2 && second.end - second.start === beat / 2
      && first.start % beat === 0 && first.start % bar + beat <= bar) {
      positions.set(index, 'long'); positions.set(index + 1, 'short'); index++;
    }
  }
  return positions;
}
export const stepTicks = (step: Pick<MelodyStep, 'beats' | 'triplet' | 'tuplet'>) => Math.round(step.beats * RHYTHM_TICKS * (step.tuplet ? step.tuplet.inTimeOf / step.tuplet.count : step.triplet ? 2 / 3 : 1));
export const stepBeats = (step: Pick<MelodyStep, 'beats' | 'triplet' | 'tuplet'>) => stepTicks(step) / RHYTHM_TICKS;
export const melodyBeats = (steps: readonly Pick<MelodyStep, 'beats' | 'triplet' | 'tuplet'>[]) => steps.reduce((sum, step) => sum + stepTicks(step), 0) / RHYTHM_TICKS;

export function validateTriplets(steps: readonly Pick<MelodyStep, 'beats' | 'triplet' | 'tuplet'>[], complete = false) {
  let expected = 1;
  let duration = 0;
  let elapsed = 0;
  let group: TupletSpec | undefined;
  const seen = new Set<string>();
  for (const step of steps) {
    if (step.tuplet !== undefined) {
      const t = step.tuplet;
      if (expected !== 1 && !group) throw new Error('Do not mix tuplet formats within a group.');
      if (!t || step.triplet !== undefined || typeof t.id !== 'string' || !/^[A-Za-z0-9_.:-]{1,80}$/.test(t.id)
        || !Number.isInteger(t.count) || ![2,3,4,5,6,7,8].includes(t.count) || TUPLET_RATIOS[t.count] !== t.inTimeOf || t.index !== expected
        || ![.25,.5,1,2,4].includes(step.beats) || (group && (t.id !== group.id || t.count !== group.count || t.inTimeOf !== group.inTimeOf || step.beats !== duration))) throw new Error('Use complete matching tuplet groups.');
      if (expected === 1) { if (seen.has(t.id)) throw new Error('Tuplet IDs must be unique per part.'); seen.add(t.id); group = t; duration = step.beats; }
      expected = t.index === t.count ? 1 : expected + 1;
      if (expected === 1) group = undefined;
      elapsed += stepTicks(step); continue;
    }
    if (group) throw new Error('Complete each tuplet group.');
    if (step.triplet === undefined) {
      if (expected !== 1) throw new Error('Complete each triplet with three entries.');
    } else {
      // abcjs supports flags through 64ths. Starting halfway through a 32nd
      // would need unsupported 128th-note ties when a triplet crosses a bar.
      if (expected === 1 && elapsed % (RHYTHM_TICKS / 24) !== 0) throw new Error('Complete the dotted 32nd subdivision before starting a triplet.');
      if (![1, 2, 3].includes(step.triplet) || step.triplet !== expected || ![.5, 1].includes(step.beats)
        || (expected !== 1 && step.beats !== duration)) throw new Error('Use three matching eighth or quarter notes/rests per triplet.');
      duration = step.beats;
      expected = step.triplet === 3 ? 1 : step.triplet + 1;
    }
    elapsed += stepTicks(step);
  }
  if (complete && expected !== 1) throw new Error('Complete each triplet with three entries.');
}

export const PIANO_MIN_MIDI = 0; // C-1
export const PIANO_MAX_MIDI = 127; // G9

export function challengePianoRange(target: readonly number[]) {
  const lowest = target.length ? Math.min(...target) : PIANO_MIN_MIDI;
  const highest = target.length ? Math.max(...target) : PIANO_MAX_MIDI;
  // Use complete C-to-C octaves, ending at G9 for the final MIDI octave.
  const minMidi = Math.floor(lowest / 12) * 12;
  return {
    minMidi,
    maxMidi: Math.min(PIANO_MAX_MIDI, Math.max(minMidi + 12, Math.ceil(highest / 12) * 12)),
  };
}
// Quarter-note beats per minute for the challenge melody.
export const BPM = 180;
export const TIME_SIGNATURES = ['2/4', '3/4', '4/4', '5/4', '6/4', '7/4', '3/8', '5/8', '6/8', '7/8', '9/8', '12/8', '2/2', '3/2', '4/2', '5/16', '7/16'] as const;
export type TimeSignature = `${number}/${1 | 2 | 4 | 8 | 16 | 32}`;
export function validTimeSignature(value: unknown): value is TimeSignature {
  const match = typeof value === 'string' && /^([1-9]|[12][0-9]|3[0-2])\/(1|2|4|8|16|32)$/.exec(value);
  return Boolean(match && Number(match[1]) >= 1 && Number(match[1]) <= 32);
}
export const validBpm = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 5 && value <= 2400;
export const tempoBeatFactor = (beat?: TempoBeat) => ({sixteenth:.25,eighth:.5,quarter:1,half:2,whole:4}[beat?.duration ?? 'quarter']) * (beat?.dotted ? 1.5 : 1);
export function validTempoBeat(value: unknown): value is TempoBeat {
  const beat = value as TempoBeat | null;
  return Boolean(beat && ['sixteenth','eighth','quarter','half','whole'].includes(beat.duration) && typeof beat.dotted === 'boolean');
}
export function tempoMark(bpm: number, beat?: TempoBeat) {
  if (beat) { const unit = abcLength(tempoBeatFactor(beat) / 4); return `${unit === '1' ? '1/1' : unit.startsWith('/') ? '1' + unit : unit}=${bpm / tempoBeatFactor(beat)}`; }
  return Number.isInteger(bpm) ? `1/4=${bpm}` : `1/32=${bpm * 8}`;
}
export const TIME_SIGNATURE: TimeSignature = '4/4';

// Durations and BPM use quarter-note units, regardless of the meter.
export function beatsPerBar(timeSignature: TimeSignature): number {
  const [numerator, denominator] = timeSignature.split('/').map(Number);
  return numerator * 4 / denominator;
}

const KEY_SIGNATURES = {
  Cb: -7, Gb: -6, Db: -5, Ab: -4, Eb: -3, Bb: -2, F: -1,
  C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7,
  Abm: -7, Ebm: -6, Bbm: -5, Fm: -4, Cm: -3, Gm: -2, Dm: -1,
  Am: 0, Em: 1, Bm: 2, 'F#m': 3, 'C#m': 4, 'G#m': 5, 'D#m': 6, 'A#m': 7,
} as const;
export type MusicalKey = keyof typeof KEY_SIGNATURES;
export const MUSICAL_KEYS = Object.keys(KEY_SIGNATURES) as MusicalKey[];
// ABC key names: 'C' = C major, 'G' = G major, 'Am' = A minor, etc.
// MIDI pitches stay literal: in F major, 70 is B-flat and 71 is B natural.
export const KEY: MusicalKey = 'C';
export const FINAL_BPM = 180;
export const FINAL_KEY: MusicalKey = 'C';

export const CHALLENGE = {
  // Give each new challenge its own ID so saved rounds stay separate.
  id: 'supermario-v1',
  title: 'Super Mario Bros. Theme',
  source: 'Super Mario Bros. 1',
  hint: 'italian bros',
};

// Use midi: null for a rest. Rhythm and rests are hints, never guessed or scored.
export const MELODY: MelodyStep[] = [
  { midi: 76, length: '/2', beats: .5, rhythm: 'Sixth note' },
  { midi: 76, length: '/2', beats: .5, rhythm: 'Sixth note' },
  { midi: null, length: '/2', beats: 0.5, rhythm: 'Eighth rest' },
  { midi: 76, length: '/2', beats: .5, rhythm: 'Sixth note' },
  { midi: null, length: '/2', beats: 0.5, rhythm: 'Eighth rest' },
  { midi: 72, length: '/2', beats: .5, rhythm: 'Sixth note' },
  { midi: 76, length: '/2', beats: .5, rhythm: 'Sixth note' },
  { midi: null, length: '/2', beats: 0.5, rhythm: 'Eighth rest' },
  { midi: 79, length: '/2', beats: .5, rhythm: 'Sixth note' },
  { midi: null, length: '1', beats: 1, rhythm: 'Quarter rest' },
  { midi: null, length: '/2', beats: 0.5, rhythm: 'Eighth rest' },
  { midi: 67, length: '/2', beats: .5, rhythm: 'Sixth note' },
];


export const MELODY_FINAL: (MelodyStep & { pitches?: number[] })[] = [
  { midi: 76, length: '/2', beats: .5, rhythm: 'Sixth note' },
  { midi: 76, length: '/2', beats: .5, rhythm: 'Sixth note' },
  { midi: null, length: '/2', beats: 0.5, rhythm: 'Eighth rest' },
  { midi: 76, length: '/2', beats: .5, rhythm: 'Sixth note' },
  { midi: null, length: '/2', beats: 0.5, rhythm: 'Eighth rest' },
  { midi: 72, length: '/2', beats: .5, rhythm: 'Sixth note' },
  { midi: 76, length: '/2', beats: .5, rhythm: 'Sixth note' },
  { midi: null, length: '/2', beats: 0.5, rhythm: 'Eighth rest' },
  { midi: 79, length: '/2', beats: .5, rhythm: 'Sixth note' },
  { midi: null, length: '1.5', beats: 1.5, rhythm: 'Quarter rest' },
  { midi: 67, length: '/2', beats: .5, rhythm: 'Sixth note' },
];



export const MELODY_FINAL_BASS: (MelodyStep & { pitches?: number[] })[] = [];
export const FINAL_CLEF: 'treble' | 'bass' = 'treble';
export const FINAL_BASS_CLEF: 'treble' | 'bass' = 'bass';

export const TARGET = MELODY.flatMap((note, i) => note.midi === null || MELODY[i - 1]?.tieToNext?.includes(note.midi) ? [] : [note.midi]);
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const SOLFEGE_NAMES = ['Dó', 'Dó#', 'Ré', 'Mib', 'Mi', 'Fá', 'Fá#', 'Sol', 'Sol#', 'Lá', 'Sib', 'Si'];
const NATURAL_PITCHES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function keyName(key: MusicalKey, naming: NoteNaming = 'letters'): string {
  const minor = key.endsWith('m');
  const tonic = minor ? key.slice(0, -1) : key;
  const root = naming === 'solfege' ? SOLFEGE_NAMES[NATURAL_PITCHES[tonic[0]]] : tonic[0];
  const accidental = tonic.slice(1).replace('#', '♯').replace('b', '♭');
  return `${root}${accidental} ${minor ? 'minor' : 'major'}`;
}

export function notationKey(notes: readonly number[], melody: readonly MelodyStep[] = MELODY, key: MusicalKey = KEY): MusicalKey {
  const target = melody.flatMap((step) => step.midi === null ? [] : [step.midi]);
  const offset = transpositionOffset(notes, target) ?? 0;
  if (offset % 12 === 0) return key;
  const tonic = NATURAL_PITCHES[key[0]] + (key[1] === '#' ? 1 : key[1] === 'b' ? -1 : 0);
  const major: MusicalKey[] = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const minor: MusicalKey[] = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];
  return (key.endsWith('m') ? minor : major)[((tonic + offset) % 12 + 12) % 12];
}

function keyAccidentals(key: MusicalKey): Record<string, number> {
  const count = KEY_SIGNATURES[key];
  const accidentals: Record<string, number> = {};
  const order = count < 0 ? 'BEADGCF' : 'FCGDAEB';
  for (const letter of order.slice(0, Math.abs(count))) accidentals[letter] = count < 0 ? -1 : 1;
  return accidentals;
}

function spellPitch(midi: number, key: MusicalKey) {
  const signature = keyAccidentals(key);
  const diatonic = Object.keys(NATURAL_PITCHES).find((letter) =>
    (NATURAL_PITCHES[letter] + (signature[letter] ?? 0) + 12) % 12 === midi % 12,
  );
  const names = KEY_SIGNATURES[key] < 0
    ? ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
    : KEY_SIGNATURES[key] > 0 ? ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] : NAMES;
  const name = names[midi % 12];
  const letter = diatonic ?? name[0];
  const accidental = diatonic ? signature[letter] ?? 0 : name.includes('#') ? 1 : name.includes('b') ? -1 : 0;
  const octave = (midi - NATURAL_PITCHES[letter] - accidental) / 12 - 1;
  return { letter, accidental, octave };
}

export function noteName(midi: number, naming: NoteNaming = 'letters', key?: MusicalKey): string {
  if (key !== undefined) {
    const { letter, accidental, octave } = spellPitch(midi, key);
    const root = naming === 'solfege' ? SOLFEGE_NAMES[NATURAL_PITCHES[letter]] : letter;
    return `${root}${accidental === 1 ? '#' : accidental === -1 ? 'b' : ''}${octave}`;
  }
  const names = naming === 'solfege' ? SOLFEGE_NAMES : NAMES;
  return `${names[(midi % 12 + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

export function transpositionOffset(guess: readonly number[], target: readonly number[]): number | null {
  if (guess.length < 2 || guess.length !== target.length) return null;
  const offset = guess[0] - target[0];
  return offset !== 0 && guess.every((note, i) => note - target[i] === offset) ? offset : null;
}

export function melodyPitchHint(guess: readonly number[], target: readonly number[]): { direction: 'up' | 'down'; text: string } | null {
  const offset = transpositionOffset(guess, target);
  if (offset === null) return null;
  const high = offset > 0;
  const direction = high ? 'down' : 'up';
  const movement = high ? 'lower' : 'higher';
  const octaves = Math.abs(offset) / 12;
  return { direction, text: offset % 12 === 0
    ? `Right melody, different octave. Play the whole melody ${octaves === 1 ? 'one octave' : `${octaves} octaves`} ${movement}.`
    : `Right melody, shifted pitch. Play the whole melody ${movement}.` };
}

export function getWinKind(guess: readonly number[], target: readonly number[]): WinKind | null {
  if (!guess.length || guess.length !== target.length) return null;
  if (guess.every((note, index) => note === target[index])) return 'exact';
  return null;
}

export function scoreGuess(guess: readonly number[], target: readonly number[]): Feedback[] {
  if (guess.length !== target.length) throw new Error('A guess must match the target length.');
  return guess.map((note, i) => {
    if (note === target[i]) return 'correct';
    return note < target[i] ? 'low' : 'high';
  });
}

export function buildShareText(attempts: readonly Attempt[], target: readonly number[], url: string,
  hintsUsed = attempts.reduce((total, attempt) => Math.max(total, attempt.hintsUsed ?? 0), 0), songHintUsed = false): string {
  // Re-evaluate legacy feedback: only the original pitches finish a round.
  attempts = attempts.map((attempt) => ({ ...attempt, feedback: scoreGuess(attempt.notes, target) }));
  const symbols: Record<Feedback, string> = { correct: '✓', octave: '↕', shifted: '♪', low: '↑', high: '↓' };
  const recent = attempts.slice(-4);
  const start = attempts.length - recent.length;
  const exactWin = attempts.findIndex((attempt) => attempt.feedback.every((value) => value === 'correct'));
  const count = (value: number) => `${value} ${value === 1 ? 'attempt' : 'attempts'}`;
  const summary = exactWin !== -1
    ? `Exact pitch found in ${count(exactWin + 1)}!`
    : `${count(attempts.length)} so far`;

  return [
    `Brodle${exactWin !== -1 ? ' 🎉' : ''}`,
    summary, ...(hintsUsed > 0 ? [`Note hints used: ${hintsUsed}`] : []),
    ...(songHintUsed ? ['Song hint used: Yes'] : []), `Latest ${recent.length} of ${count(attempts.length)}:`,
    ...recent.map((attempt, index) =>
      `${start + index + 1}. ${attempt.feedback.map((value) => symbols[value]).join('')}`,
    ),
    '', '✓ exact pitch · ↑ play higher · ↓ play lower',
    url,
  ].join('\n');
}

// Written tie continuations share one attack, guess and feedback position.
export function melodyAttackIndices(melody: readonly { midi: number | null; tieToNext?: readonly number[] }[]): (number | null)[] {
  let index = -1;
  return melody.map((step, i) => step.midi === null ? null : melody[i - 1]?.tieToNext?.includes(step.midi) ? index : ++index);
}
export function melodyForGuess<T extends { midi: number | null; tieToNext?: number[] }>(notes: readonly number[], melody: readonly T[]): T[] {
  if (!notes.length) return [];
  const indices = melodyAttackIndices(melody);
  const complete = notes.length === Math.max(-1, ...indices.filter((index): index is number => index !== null)) + 1;
  const sequence: T[] = [];
  let entered = 0;
  for (const [i, step] of melody.entries()) {
    const index = indices[i];
    if (index === null) {
      if (entered === notes.length && !complete) break;
      sequence.push({ ...step });
    } else {
      if (index >= notes.length) break;
      entered = index + 1;
      sequence.push({ ...step, midi: notes[index], ...(step.tieToNext ? { tieToNext: [notes[index]] } : {}) });
    }
  }
  return sequence;
}

export function toAbc(notes: readonly number[], naming: NoteNaming = 'letters', melody: readonly MelodyStep[] = MELODY, key: MusicalKey = KEY, timeSignature: TimeSignature = TIME_SIGNATURE): string {
  return notationForGuess(notes, naming, melody, key, timeSignature).abc;
}

export function notationForGuess(notes: readonly number[], naming: NoteNaming, melody: readonly MelodyStep[], key: MusicalKey, timeSignature: TimeSignature = TIME_SIGNATURE, bpm = BPM, tempoBeat?: TempoBeat) {
  const steps = melodyForGuess(notes, melody);
  const notation = melodyNotation(steps, naming, key, bpm, timeSignature, true, 'treble', tempoBeat);
  const guessPositions = melodyAttackIndices(steps);
  return { ...notation, guessIndices: notation.stepIndices.map((index) => guessPositions[index]) };
}

export function melodyToAbc(melody: readonly MelodyStep[], naming: NoteNaming, key: MusicalKey, bpm: number, timeSignature: TimeSignature = TIME_SIGNATURE, tempoBeat?: TempoBeat): string {
  return melodyNotation(melody, naming, key, bpm, timeSignature, true, 'treble', tempoBeat).abc;
}

// Keep the original step/pitch indices when a long note or rest crosses a bar.
// This maps selection and game feedback onto every fragment of a tied note.
export function melodyNotation(melody: readonly MelodyStep[], naming: NoteNaming, key: MusicalKey, bpm: number, timeSignature: TimeSignature = TIME_SIGNATURE, showNoteNames = true, clef: ScoreClef = 'treble', tempoBeat?: TempoBeat) {
  const fragments: NotationFragment[] = [];
  const stepIndices: number[] = [];
  const noteIndices: number[] = [];
  const barTicks = Math.round(beatsPerBar(timeSignature) * RHYTHM_TICKS);
  let position = 0;
  const attackIndices = melodyAttackIndices(melody);
  let groupStart = 0;
  const finishGroup = () => {
    if (fragments.length > groupStart) fragments[groupStart].tupletCount = fragments.length - groupStart;
  };
  melody.forEach((step, stepIndex) => {
    if (step.triplet === 1 || step.tuplet?.index === 1) groupStart = fragments.length;
    let remaining = stepTicks(step);
    let first = true;
    while (remaining > 0) {
      const available = Math.min(remaining, barTicks - position);
      // Odd meters can leave durations such as 2.5 beats. Tie together
      // representable note values instead of asking the renderer to draw one.
      const scale = step.tuplet ? step.tuplet.inTimeOf / step.tuplet.count : step.triplet ? 2 / 3 : 1;
      const written = [6, 4, 3, 2, 1.5, 1, .75, .5, .375, .25, .1875, .125, .0625, .03125]
        .find((value) => Math.round(value * RHYTHM_TICKS * scale) <= available) ?? available / RHYTHM_TICKS / scale;
      const ticks = Math.round(written * RHYTHM_TICKS * scale);
      remaining -= ticks;
      fragments.push({ ...step, beats: ticks / RHYTHM_TICKS, ticks, length: abcLength(written), tie: step.midi !== null && remaining > 0, hideLabel: !showNoteNames || !first || (stepIndex > 0 && attackIndices[stepIndex] === attackIndices[stepIndex - 1]), ...(first ? {} : { staccato: false, arpeggio: undefined }), tieToNext: remaining > 0 ? undefined : step.tieToNext });
      stepIndices.push(stepIndex);
      if (step.midi !== null) noteIndices.push(attackIndices[stepIndex]!);
      first = false;
      position = (position + ticks) % barTicks;
    }
    if ((step.triplet && (step.triplet === 3 || !melody[stepIndex + 1]?.triplet)) || (step.tuplet && (step.tuplet.index === step.tuplet.count || melody[stepIndex + 1]?.tuplet?.id !== step.tuplet.id))) finishGroup();
  });
  return { abc: renderMelodyAbc(fragments, naming, key, bpm, timeSignature, clef, tempoBeat), stepIndices, noteIndices };
}

export function abcLength(beats: number): string {
  let numerator = Math.round(beats * RHYTHM_TICKS);
  let denominator = RHYTHM_TICKS;
  let a = numerator, b = denominator;
  while (b) { const remainder = a % b; a = b; b = remainder; }
  numerator /= a; denominator /= a;
  return denominator === 1 ? String(numerator) : numerator === 1 ? `/${denominator}` : `${numerator}/${denominator}`;
}

type NotationFragment = MelodyStep & { pitches?: readonly number[]; tie?: boolean; hideLabel?: boolean; ticks: number; tupletCount?: number };

function renderMelodyAbc(melody: readonly NotationFragment[], naming: NoteNaming, key: MusicalKey, bpm: number, timeSignature: TimeSignature, clef: ScoreClef = 'treble', tempoBeat?: TempoBeat): string {
  const altered = new Map<string, number>();
  const signature = keyAccidentals(key);
  const tokens: string[] = [];
  let ticksInBar = 0;
  const barBeats = beatsPerBar(timeSignature);
  melody.forEach(({ midi, pitches, length, ticks, tie, hideLabel, tupletCount, tuplet, staccato, arpeggio, tieToNext }) => {
    if (ticksInBar >= Math.round(barBeats * RHYTHM_TICKS)) {
      tokens.push('|');
      altered.clear();
      ticksInBar = 0;
    }
    if (tupletCount) tokens.push(`(${tuplet?.count ?? 3}:${tuplet?.inTimeOf ?? 2}:${tupletCount}`);
    if (midi === null) {
      tokens.push(`z${length}`);
      ticksInBar += ticks;
      return;
    }
    const renderPitch = (midi: number) => {
      const spelling = spellPitch(midi, key);
      const { octave } = spelling;
      const letter = octave >= 5 ? spelling.letter.toLowerCase() : spelling.letter;
      const suffix = octave >= 5 ? "'".repeat(octave - 5) : ','.repeat(4 - octave);
      const pitch = `${spelling.letter}${octave}`;
      let accidental = '';
      if ((altered.get(pitch) ?? signature[spelling.letter] ?? 0) !== spelling.accidental) {
        accidental = spelling.accidental === 1 ? '^' : spelling.accidental === -1 ? '_' : '=';
      }
      altered.set(pitch, spelling.accidental);
      return `${accidental}${letter}${suffix}`;
    };
    const symbol = pitches?.length ? `[${pitches.map(pitch => renderPitch(pitch) + (tieToNext?.includes(pitch) ? '-' : '')).join('')}]` : renderPitch(midi);
    tokens.push(`${hideLabel ? '' : `"_${noteName(midi, naming, key)}"`}${arpeggio ? (arpeggio === 'down' ? '"^↓"!arpeggio!' : '!arpeggio!') : ''}${staccato ? '.' : ''}${symbol}${length}${tie || (!pitches?.length && tieToNext?.includes(midi)) ? '-' : ''}`);
    ticksInBar += ticks;
  });
  // No future durations are visible. An invisible spacer draws an empty staff.
  const music = tokens.length ? tokens.join(' ') : `x${abcLength(barBeats)}`;
  return `X:1\nM:${timeSignature}\nL:1/4\nQ:${tempoMark(bpm, tempoBeat)}\nK:${key} clef=${clef}\n${music} |]\n`;
}

export function keyboardKeys(minMidi = PIANO_MIN_MIDI, maxMidi = PIANO_MAX_MIDI) {
  const keys = Array.from({ length: maxMidi - minMidi + 1 }, (_, index) => ({ midi: minMidi + index, name: noteName(minMidi + index), black: NAMES[((minMidi + index) % 12 + 12) % 12].length > 1 }));
  const white = keys.filter((key) => !key.black);
  return { whiteKeys: white, blackKeys: keys.filter((key) => key.black).map((key) => ({ ...key, position: white.filter((note) => note.midi < key.midi).length })) };
}
export const { whiteKeys, blackKeys } = keyboardKeys();
