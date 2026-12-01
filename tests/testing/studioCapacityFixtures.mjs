import { studio } from './studioModules.mjs';
import { scoreModel, model } from './sheetEditorModules.mjs';

export function largeStudioDraft() {
  const draft = studio.emptyStudioDraft();
  draft.title = 'Long composition';
  for (const track of ['main', 'final']) {
    const staffs = Array.from({ length: track === 'main' ? 1 : 2 }, (_, index) => ({
      id: 'part-' + index, clef: index ? 'bass' : 'treble',
      steps: Array.from({ length: model.MAX_EVENTS }, (_, event) => ({
        midi: track === 'main' ? 60 + event % 12 : 48,
        ...(track === 'final' ? { pitches: [48, 52, 55, 60, 64, 67, 72, 76] } : {}),
        duration: 'quarter',
      })),
    }));
    const score = scoreModel.importScore(scoreModel.initialScore(), { bpm: 120, key: 'C', staffs }, 'large');
    if (!score) throw new Error('Could not import the large score');
    draft.document[track] = studio.studioScoreDocument(score, null);
  }
  return draft;
}
