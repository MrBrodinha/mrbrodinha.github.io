import { studio } from './studioModules.mjs';
import { scoreModel } from './sheetEditorModules.mjs';

export function swingDraft() {
  const draft = studio.emptyStudioDraft(); draft.title = 'Swing tune';
  const main = [60,62,64,null,67,67,69,71].map((midi,index) => ({ midi, duration: 'eighth',
    ...(index === 2 ? { staccato: true } : {}), ...(index === 4 ? { tieToNext: [67] } : {}),
  }));
  const final = main.map((step,index) => index < 2 ? { ...step, pitches: [step.midi,step.midi+4], arpeggio: 'down' } : step);
  for (const [track,staffs] of [
    ['main', [{ id: 'main', clef: 'treble', steps: main }]],
    ['final', [{ id: 'top', clef: 'treble', steps: final }, { id: 'bass', clef: 'bass', steps: [36,38,40,43].map(midi => ({ midi, duration: 'quarter' })) }]],
  ]) {
    const score = scoreModel.importScore(scoreModel.initialScore(), { bpm: 120, key: 'C', swing: true, staffs }, 'swing');
    if (!score) throw new Error('Could not import swing fixture');
    draft.document[track] = studio.studioScoreDocument(score, null);
  }
  return draft;
}

export const invalidSwing = [
  [{midi:60,beats:.5,swing:true}],
  [{midi:60,beats:.5,swing:'long'}],
  [{midi:60,beats:.5,swing:'short'},{midi:62,beats:.5,swing:'long'}],
  [{midi:60,beats:.5},{midi:60,beats:.5,swing:'long'},{midi:62,beats:.5,swing:'short'}],
  [{midi:60,beats:1,swing:'long'},{midi:62,beats:.5,swing:'short'}],
  [{midi:60,beats:.5,swing:'long',triplet:1},{midi:62,beats:.5,swing:'short',triplet:2},{midi:64,beats:.5,triplet:3}],
];
