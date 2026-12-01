import { MUSICAL_KEYS, validTimeSignature, validBpm, validTempoBeat, PIANO_MIN_MIDI, PIANO_MAX_MIDI, validateTriplets, MAX_PART_EVENTS } from '../lib/musicGame';
import type { MusicalKey, TimeSignature } from '../lib/musicGame';
import { restoreVictoryNotes, restoreExtraParts, isClef } from '../lib/victoryMusic';
import type { ComposerDraft } from './melodyComposer';

// Read the exported constants as data. Never evaluate user-supplied JavaScript.
class LiteralReader {
  position = 0;
  constructor(readonly text: string) {}
  fail(message: string): never {
    const line = this.text.slice(0, this.position).split('\n').length;
    throw new Error(`${message} (line ${line}).`);
  }
  space() {
    const match = this.text.slice(this.position).match(/^(?:\s|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/)!;
    this.position += match[0].length;
  }
  take(token: string) {
    this.space();
    if (!this.text.startsWith(token, this.position)) return false;
    this.position += token.length;
    return true;
  }
  literal(depth = 0): unknown {
    this.space();
    if (depth > 8) this.fail('The data is nested too deeply');
    if (this.take('[')) {
      const array: unknown[] = [];
      while (!this.take(']')) {
        if (array.length >= MAX_PART_EVENTS) this.fail(`Use at most ${MAX_PART_EVENTS} entries per part`);
        array.push(this.literal(depth + 1));
        if (!this.take(',')) { if (!this.take(']')) this.fail('Expected a comma or ]'); else return array; }
      }
      return array;
    }
    if (this.take('{')) {
      const object: Record<string, unknown> = Object.create(null);
      while (!this.take('}')) {
        this.space();
        const key = this.text.slice(this.position).match(/^[A-Za-z_][A-Za-z0-9_]*/)?.[0];
        const name = key ?? this.literal(depth + 1);
        if (key) this.position += key.length;
        if (typeof name !== 'string' || !['midi', 'beats', 'pitches', 'length', 'rhythm', 'triplet', 'swing', 'staccato', 'arpeggio', 'tieToNext', 'tuplet', 'id', 'count', 'inTimeOf', 'index', 'notes', 'clef', 'duration', 'dotted'].includes(name)) this.fail('Unknown note field');
        if (Object.prototype.hasOwnProperty.call(object, name)) this.fail(`Duplicate ${name} field`);
        if (!this.take(':')) this.fail('Expected : after the field name');
        object[name] = this.literal(depth + 1);
        if (!this.take(',')) { if (!this.take('}')) this.fail('Expected a comma or }'); else return object; }
      }
      return object;
    }
    for (const [word,value] of [['true',true],['false',false]] as const) { if (this.text.slice(this.position).match(new RegExp('^'+word+'\\b'))) { this.position+=word.length;return value; } }
    const quote = this.text[this.position];
    if (quote === "'" || quote === '"') {
      this.position++;
      let value = '';
      while (this.position < this.text.length) {
        const character = this.text[this.position++];
        if (character === quote) return value;
        if (character === '\n' || character === '\r') this.fail('Close the string before the end of the line');
        if (character !== '\\') { value += character; continue; }
        const escape = this.text[this.position++];
        const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', '\\': '\\', "'": "'", '"': '"' };
        if (!Object.prototype.hasOwnProperty.call(escapes, escape)) this.fail('Unsupported string escape');
        value += escapes[escape];
      }
      this.fail('Unclosed string');
    }
    const number = this.text.slice(this.position).match(/^-?(?:\d+(?:\.\d+)?|\.\d+)\b/)?.[0];
    if (number) { this.position += number.length; return Number(number); }
    if (this.take('null')) return null;
    return this.fail('Use literal numbers, strings, arrays, objects, or null');
  }
}

export function parseMelodyCode(code: string): Omit<ComposerDraft, 'title' | 'source' | 'hint'> {
  if (code.length > 2_000_000) throw new Error('The code is too long. Use up to 2,000,000 characters.');
  const reader = new LiteralReader(code);
  const constants: Record<string, unknown> = Object.create(null);
  const allowed = ['BPM', 'KEY', 'FINAL_BPM', 'FINAL_KEY', 'TIME_SIGNATURE', 'MELODY', 'MELODY_FINAL', 'MELODY_FINAL_BASS', 'FINAL_CLEF', 'FINAL_BASS_CLEF', 'FINAL_EXTRA_PARTS', 'FINAL_TIME_SIGNATURE', 'TEMPO_BEAT', 'FINAL_TEMPO_BEAT'];
  reader.space();
  while (reader.position < code.length) {
    const declaration = code.slice(reader.position).match(/^(?:export\s+)?const\s+([A-Z_]+)\s*(?::[A-Za-z0-9_\s[\]{}()?;|&:'"-]*)?=/) ?? reader.fail('Expected one of the exported melody constants');
    if (!allowed.includes(declaration[1])) reader.fail('Expected one of the exported melody constants');
    const name = declaration[1];
    if (Object.prototype.hasOwnProperty.call(constants, name)) reader.fail(`Duplicate ${name}`);
    reader.position += declaration[0].length;
    constants[name] = reader.literal();
    reader.take(';');
    reader.space();
  }
  for (const required of ['BPM', 'KEY', 'TIME_SIGNATURE', 'MELODY']) {
    if (!Object.prototype.hasOwnProperty.call(constants, required)) throw new Error(`Missing ${required}. Keep all four required constants.`);
  }
  if (!validBpm(constants.BPM)) throw new Error('Use a quarter-note BPM from 5 to 2400.');
  if (!MUSICAL_KEYS.includes(constants.KEY as MusicalKey)) throw new Error('Choose a supported KEY, such as C, F, or Am.');
  if (constants.FINAL_BPM !== undefined && !validBpm(constants.FINAL_BPM)) throw new Error('FINAL_BPM must be a quarter-note BPM from 5 to 2400.');
  if (constants.FINAL_KEY !== undefined && !MUSICAL_KEYS.includes(constants.FINAL_KEY as MusicalKey)) throw new Error('Choose a supported FINAL_KEY, such as C, F, or Am.');
  if (!validTimeSignature(constants.TIME_SIGNATURE)) throw new Error('Choose a supported TIME_SIGNATURE, such as 4/4 or 6/8.');
  const part = (name: string, limit: number, challenge = false) => {
    try {
      const notes = restoreVictoryNotes(Object.prototype.hasOwnProperty.call(constants, name) ? constants[name] : [], limit);
      if (challenge && notes.some((step) => step.pitches)) throw new Error();
      validateTriplets(notes, true);
      return notes;
    } catch { throw new Error(`${name}: use up to ${limit} entries with midi ${PIANO_MIN_MIDI}–${PIANO_MAX_MIDI} or null, and supported beats (.125, .1875, .25, .375, .5, .75, 1, 1.5, 2, 3, 4, 6). Triplets use triplet: 1, 2, 3 with matching beats of .5 or 1.${challenge ? ' Chords are only allowed in victory parts.' : ' Chord pitches must contain 2–8 ascending, unique notes; midi must equal the first pitch.'}`); }
  };
  for (const name of ['FINAL_CLEF', 'FINAL_BASS_CLEF']) {
    if (constants[name] !== undefined && !isClef(constants[name])) throw new Error(`${name} must be treble, bass, alto or tenor.`);
  }
  if (constants.FINAL_TIME_SIGNATURE !== undefined && !validTimeSignature(constants.FINAL_TIME_SIGNATURE)) throw new Error('Invalid Victory meter.');
  for (const field of ['TEMPO_BEAT','FINAL_TEMPO_BEAT']) if (constants[field] !== undefined && !validTempoBeat(constants[field])) throw new Error('Invalid tempo beat.');
  return {
    ...(constants.FINAL_EXTRA_PARTS !== undefined ? { finalExtraParts: restoreExtraParts(constants.FINAL_EXTRA_PARTS) } : {}),
    ...(constants.FINAL_TIME_SIGNATURE !== undefined ? { finalTimeSignature: constants.FINAL_TIME_SIGNATURE as TimeSignature } : {}),
    ...(constants.TEMPO_BEAT !== undefined ? { tempoBeat: constants.TEMPO_BEAT as ComposerDraft['tempoBeat'] } : {}),
    ...(constants.FINAL_TEMPO_BEAT !== undefined ? { finalTempoBeat: constants.FINAL_TEMPO_BEAT as ComposerDraft['tempoBeat'] } : {}),
    bpm: Number(constants.BPM), key: constants.KEY as MusicalKey, timeSignature: constants.TIME_SIGNATURE as TimeSignature,
    ...(constants.FINAL_BPM !== undefined ? { finalBpm: Number(constants.FINAL_BPM) } : {}),
    ...(constants.FINAL_KEY !== undefined ? { finalKey: constants.FINAL_KEY as MusicalKey } : {}),
    melody: part('MELODY', MAX_PART_EVENTS, true), finalMelody: part('MELODY_FINAL', MAX_PART_EVENTS), finalBass: part('MELODY_FINAL_BASS', MAX_PART_EVENTS),
    finalClef: (constants.FINAL_CLEF ?? 'treble') as import('../lib/victoryMusic').Clef, finalBassClef: (constants.FINAL_BASS_CLEF ?? 'bass') as import('../lib/victoryMusic').Clef,
  };
}
