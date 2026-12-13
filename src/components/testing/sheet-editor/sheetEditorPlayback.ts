import {
  eventTones,
  pitchMidi,
  pitchKey,
  timedEvents,
  totalTicks,
  TICKS_PER_BEAT,
  secondsForTicks,
  swingPairs, swingScale, measureTicks,
} from './sheetEditorModel';
import type { TempoBeat } from './sheetEditorRhythm';
import type { ScoreEvent } from './sheetEditorModel';
import type { Score } from './scoreModel';
import type { AudioTimeline } from '../../brodle/hooks/usePianoAudio';
function performedSpans(score: Score, events: readonly ScoreEvent[]) {
  const written = timedEvents(events);
  const positions = score.swing ? swingPairs(written.map(span => ({ ...span,
    eligible: span.event.duration === 'eighth' && !span.event.dotted && !span.event.tuplet,
  })), TICKS_PER_BEAT, measureTicks(score.meter)) : new Map();
  let tick = 0;
  return written.map((span, index) => {
    const start = tick;
    tick += (span.end - span.start) * swingScale(positions.get(index));
    return { ...span, writtenStart: span.start, writtenEnd: span.end, start, end: tick };
  });
}
type PlaybackColumn = { staffId: string; id: string; start: number; end: number; x: number; endX: number };
export type PlaybackPoint = { time: number; x: number };
export function playbackScrollPoints(score: Score, columns: readonly PlaybackColumn[]): PlaybackPoint[] {
  if (!columns.length) return [];
  const capacity = totalTicks(score.staffs[0].events);
  const start = Math.max(...columns.filter(column => column.start === 0).map(column => column.x));
  const end = Math.max(...columns.filter(column => Math.abs(column.end - capacity) < 1e-8).map(column => column.endX));
  if (!Number.isFinite(start) || !Number.isFinite(end)) return [];
  // One line-wide velocity; local rhythm, swing and engraving gaps cannot
  // make the viewport accelerate or hesitate between individual notes.
  return [{ time: 0, x: start }, { time: secondsForTicks(capacity, score.bpm, score.tempoBeat), x: Math.max(start, end) }];
}

export function performanceTimeline(score: Score): AudioTimeline {
  const seconds = (tick: number) => secondsForTicks(tick, score.bpm, score.tempoBeat);
  const totalDuration = seconds(totalTicks(score.staffs[0].events)),
    events: AudioTimeline['events'] = [],
    highlights: NonNullable<AudioTimeline['highlights']> = [];
  for (const staff of score.staffs) {
    const spans = performedSpans(score, staff.events);
    const incoming = new Set<string>();
    for (const [index, span] of spans.entries()) {
      const attacks = eventTones(span.event).filter(
        (t) => !incoming.has(JSON.stringify([span.event.id, t.id])),
      );
      const ordered = [...attacks].sort(
        (a, b) =>
          (pitchMidi(a.spelling) - pitchMidi(b.spelling)) *
          (span.event.arpeggio === 'down' ? -1 : 1),
      );
      const spread =
        span.event.arpeggio && ordered.length > 1
          ? Math.min(0.12, seconds(span.end - span.start) / 3)
          : 0;
      for (const tone of attacks) {
        const time =
          seconds(span.start) +
          (ordered.length > 1 ? (ordered.indexOf(tone) * spread) / (ordered.length - 1) : 0);
        let current = tone,
          end = span.end,
          nextIndex = index + 1,
          tied = false;
        const segments = [{ span, tone }];
        while (current.tieToNext && spans[nextIndex]) {
          const next = eventTones(spans[nextIndex].event).find(
            (t) => pitchKey(t.spelling) === pitchKey(current.spelling),
          );
          if (!next) break;
          incoming.add(JSON.stringify([spans[nextIndex].event.id, next.id]));
          segments.push({ span: spans[nextIndex], tone: next });
          tied = true;
          end = spans[nextIndex].end;
          current = next;
          nextIndex++;
        }
        const duration = (seconds(end) - time) * (span.event.staccato && !tied ? .5 : 1),
          sustain = Boolean(tied || span.event.arpeggio || span.event.staccato),
          release = time + duration * (sustain ? 1 : .9);
        events.push({
          midi: pitchMidi(tone.spelling),
          time,
          duration,
          ...(sustain ? { sustain: true } : {}),
        });
        for (const segment of segments) {
          const from = Math.max(time, seconds(segment.span.start)),
            until = Math.min(release, seconds(segment.span.end));
          if (until > from) highlights.push({
            id: JSON.stringify([staff.id, segment.span.event.id, segment.tone.id]),
            time: from, duration: until - from,
          });
        }
      }
    }
  }
  return { events: events.sort((a, b) => a.time - b.time), totalDuration,
    highlights: highlights.sort((a, b) => a.time - b.time) };
}
export function auditionTimeline(
  pitches: readonly number[],
  bpm: number,
  beats = 1,
  arpeggio?: ScoreEvent['arpeggio'],
  tempoBeat?: TempoBeat,
  staccato = false,
): AudioTimeline {
  const totalDuration = Math.min(0.5, secondsForTicks(Math.min(beats, 1) * TICKS_PER_BEAT, bpm, tempoBeat)),
    ordered = [...new Set(pitches)].sort((a, b) => (a - b) * (arpeggio === 'down' ? -1 : 1)),
    spread = arpeggio && ordered.length > 1 ? Math.min(0.12, totalDuration / 3) : 0;
  return {
    totalDuration,
    events: ordered.map((midi, i) => {
      const time = ordered.length > 1 ? (spread * i) / (ordered.length - 1) : 0;
      return {
        midi,
        time,
        duration: (totalDuration - time) * (staccato ? .5 : 1),
        ...(arpeggio || staccato ? { sustain: true } : {}),
      };
    }),
  };
}
