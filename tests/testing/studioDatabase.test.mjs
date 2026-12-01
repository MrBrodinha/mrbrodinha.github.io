import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { studio, libraryUrl } from './studioModules.mjs';
import {expressiveDraft} from './studioExpressionFixtures.mjs';
import { largeStudioDraft } from './studioCapacityFixtures.mjs';
import { swingDraft, invalidSwing } from './studioSwingFixtures.mjs';
import { parityDraft } from './studioParityFixtures.mjs';
const { publishedChallenge } = await import(libraryUrl);
import { codeUrl, scoreModel } from './sheetEditorModules.mjs';
const { scoreCodeSnapshot } = await import(codeUrl);
const alice='11111111-1111-4111-8111-111111111111',bob='22222222-2222-4222-8222-222222222222',admin='33333333-3333-4333-8333-333333333333',id='44444444-4444-4444-8444-444444444444';
test('Studio migration preserves old records and enforces private optimistic saves plus review/return/resubmit',async()=>{
 const db=new PGlite();
 const role=async(user)=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(user?{sub:user}:{})]);await db.exec('set role '+(user?'authenticated':'anon'));};
 const scalar=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
 const save=(content,expected=null,key=id)=>scalar('select to_jsonb(public.save_brodle_studio($1,$2,$3))',[key,expected,JSON.stringify(content)]);
 try{
  await db.exec(`create role anon;create role authenticated;create schema auth;grant usage on schema public,auth to anon,authenticated;
   create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
   create table public.users(id uuid primary key,username text);insert into public.users values('${alice}','Alice'),('${bob}','Bob'),('${admin}','Admin');`);
  for(const file of ['202610310002_brodle_library.sql','202610310003_victory_parts.sql','202610310004_piano_range.sql','202611010011_brodle_demisemiquavers.sql','202611010012_brodle_victory_settings.sql','202611010013_brodle_player_progress.sql','202611010014_brodle_return_approved_melodies.sql','202611020015_brodle_note_hints.sql','202611110016_brodle_triplets.sql','202611130017_brodle_hint_mode_lock.sql'])await db.exec(await readFile(new URL('../../database/migrations/'+file,import.meta.url),'utf8'));
  await db.exec(`insert into public.brodle_admins values('${admin}');insert into public.brodle_melodies(created_by,title,bpm,key_signature,time_signature,notes) values('${alice}','Legacy',120,'C','4/4','[{"midi":60,"beats":4}]');`);
  await db.exec(await readFile(new URL('../../database/migrations/202611250018_melody_studio_documents.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../../database/migrations/202611250019_brodle_expressions.sql',import.meta.url),'utf8'));
  const legacyBefore = await scalar("select to_jsonb(m) from public.brodle_melodies m where title='Legacy'");
  for (const file of ['202611270020_restore_brodle_triplet_validator.sql', '202611270021_brodle_event_capacity.sql']) await db.exec(await readFile(new URL('../../database/migrations/' + file, import.meta.url), 'utf8'));
  assert.deepEqual(await scalar("select to_jsonb(m) from public.brodle_melodies m where title='Legacy'"), legacyBefore);
  assert.equal(await scalar("select count(*)::int from public.brodle_melodies where title='Legacy' and studio_document is null"),1);
  const draft=studio.emptyStudioDraft();draft.title='My tune';draft.source='Artist';const score=scoreModel.importScore(scoreModel.initialScore(),{bpm:120,key:'C',staffs:[{id:'staff-1',clef:'treble',steps:[{midi:60,duration:'whole'}]}]},'save');draft.document.main=studio.studioScoreDocument(score,null);
  const content=studio.studioPayload(draft);
  await role(null);await assert.rejects(save(content),{code:'42501'});
  await role(alice);let row=await save(content);assert.equal(row.created_by,alice);assert.deepEqual(row.studio_document,draft.document);
  assert.equal((await save(content)).updated_at,row.updated_at,'lost first response retries without duplicate or new revision');
  await assert.rejects(db.query('update public.brodle_melodies set studio_document=$1 where id=$2',[JSON.stringify(draft.document),id]),{code:'42501'});
  await role(bob);assert.equal(await scalar('select count(*)::int from public.brodle_melodies where id=$1',[id]),0);await assert.rejects(save(content,row.updated_at),/brodle_not_editable/);
  await role(admin);assert.equal(await scalar('select count(*)::int from public.brodle_melodies where id=$1',[id]),0,'admins cannot browse private drafts');await assert.rejects(save(content,row.updated_at),/brodle_not_editable/);
  await role(alice);const stale=row.updated_at;const changed={...content,title:'Updated tune'};row=await save(changed,stale);assert.notEqual(row.updated_at,stale);
  await assert.rejects(save({...changed,source:'Stale device'},stale),/brodle_studio_conflict/);assert.equal((await save(changed,stale)).updated_at,row.updated_at,'retries of a committed update are idempotent');
  const pending=structuredClone(changed);pending.studio_document.final.codeDraft='unfinished';row=await save(pending,row.updated_at);
  await assert.rejects(db.query('select public.submit_brodle_melody($1)',[id]),/brodle_studio_unapplied/);
  row=await save(changed,row.updated_at);await db.query('select public.submit_brodle_melody($1)',[id]);await assert.rejects(save(changed,row.updated_at),/brodle_not_editable/);
  await role(admin);assert.equal(await scalar('select count(*)::int from public.brodle_melodies where id=$1',[id]),1);await db.query("select public.review_brodle_melody($1,'rejected','Please revise the ending')",[id]);
  await role(alice);row=await scalar('select to_jsonb(m) from public.brodle_melodies m where id=$1',[id]);assert.equal(row.review_note,'Please revise the ending');assert.deepEqual(row.studio_document,draft.document);
  row=await save({...changed,source:'Revised artist'},row.updated_at);assert.equal(row.status,'draft');await db.query('select public.submit_brodle_melody($1)',[id]);
  await role(admin);await db.query("select public.review_brodle_melody($1,'approved','Ready')",[id]);await db.query("select public.schedule_brodle_melody($1,(now() at time zone 'Europe/Lisbon')::date+1)",[id]);
  const snapshot=await scalar('select snapshot from public.brodle_daily_challenges');assert.equal(snapshot.melody[0].midi,60);assert.equal(snapshot.source,'Revised artist');
  await role(alice);await assert.rejects(save(changed,row.updated_at),/brodle_not_editable/);
  await role(alice);let expressive=await save(studio.studioPayload(expressiveDraft()),null,'66666666-6666-4666-8666-666666666666');
  await db.query('select public.submit_brodle_melody($1)',[expressive.id]);await role(admin);await db.query("select public.review_brodle_melody($1,'approved','')",[expressive.id]);await db.query("select public.schedule_brodle_melody($1,(now() at time zone 'Europe/Lisbon')::date+2)",[expressive.id]);
  const published=await scalar('select snapshot from public.brodle_daily_challenges where melody_id=$1',[expressive.id]);assert.deepEqual(published.melody[0].tieToNext,[60]);assert.equal(published.melody[2].staccato,true);assert.equal(published.finalMelody[0].arpeggio,'down');assert.deepEqual(published.finalMelody[0].tieToNext,[60,64]);
  for(const notes of [[{midi:60,pitches:[60,64],beats:1}],[{midi:60,beats:1,tieToNext:[60]}],[{midi:60,beats:1,staccato:'yes'}],[{midi:60,beats:1,arpeggio:'up'}]])assert.equal(await scalar('select public.brodle_valid_notes($1,256)',[JSON.stringify(notes)]),false);

  const malformed=structuredClone(content);malformed.studio_document.main.score='';await assert.rejects(save(malformed,null,'55555555-5555-4555-8555-555555555555'),{code:'23514'});
  const longId = '77777777-7777-4777-8777-777777777777';
  const longContent = studio.studioPayload(largeStudioDraft());
  const long = await save(longContent, null, longId);
  for (const field of ['notes', 'final_notes', 'final_bass_notes', 'studio_document']) assert.deepEqual(long[field], longContent[field]);
  for (const field of ['notes', 'final_notes', 'final_bass_notes']) {
    const overflow = { ...longContent, [field]: [...longContent[field], longContent[field][0]] };
    await assert.rejects(save(overflow, long.updated_at, longId), { code: '23514' });
  }
  await db.query('select public.submit_brodle_melody($1)', [longId]);
  await role(admin);
  await db.query("select public.review_brodle_melody($1,'approved','')", [longId]);
  await db.query("select public.schedule_brodle_melody($1,(now() at time zone 'Europe/Lisbon')::date+3)", [longId]);
  const longSnapshot = await scalar('select snapshot from public.brodle_daily_challenges where melody_id=$1', [longId]);
  for (const field of ['melody', 'finalMelody', 'finalBass']) assert.equal(longSnapshot[field].length, 1024);
  await db.exec('reset role');
  const records = () => scalar('select jsonb_agg(to_jsonb(m) order by id) from public.brodle_melodies m');
  const snapshots = () => scalar('select jsonb_agg(to_jsonb(d) order by id) from public.brodle_daily_challenges d');
  const beforeRangeUpgrade = { records: await records(), snapshots: await snapshots() };
  await db.exec(await readFile(new URL('../../database/migrations/202611270022_brodle_full_midi_range.sql', import.meta.url), 'utf8'));
  assert.deepEqual({ records: await records(), snapshots: await snapshots() }, beforeRangeUpgrade);
  const fullRange = studio.emptyStudioDraft(); fullRange.title = 'Full MIDI range';
  const rangeScore = (staffs) => scoreModel.importScore(scoreModel.initialScore(), { bpm: 120, key: 'C', staffs }, 'range');
  fullRange.document.main = studio.studioScoreDocument(rangeScore([{ id: 'main', clef: 'treble', steps: [0,24,104,127].map(midi => ({ midi, duration: 'quarter' })) }]), null);
  fullRange.document.final = studio.studioScoreDocument(rangeScore([
    { id: 'top', clef: 'treble', steps: [{ midi: 0, pitches: [0,127], duration: 'whole' }] },
    { id: 'low', clef: 'bass', steps: [24,104].map(midi => ({ midi, duration: 'half' })) },
  ]), null);
  assert.equal(studio.studioSubmissionIssue(fullRange), '');
  await role(alice);
  const rangeId = '88888888-8888-4888-8888-888888888888';
  const rangeContent = studio.studioPayload(fullRange);
  const rangeSaved = await save(rangeContent, null, rangeId);
  assert.deepEqual(studio.studioFromRecord(rangeSaved), fullRange);
  for (const midi of [-1,128]) {
    for (const field of ['notes','final_notes','final_bass_notes']) {
      await assert.rejects(save({ ...rangeContent, [field]: [{ midi, beats: 4 }] }, rangeSaved.updated_at, rangeId), { code: '23514' });
    }
  }
  await db.query('select public.submit_brodle_melody($1)', [rangeId]);
  await role(admin);
  await db.query("select public.review_brodle_melody($1,'approved','')", [rangeId]);
  await db.query("select public.schedule_brodle_melody($1,(now() at time zone 'Europe/Lisbon')::date+4)", [rangeId]);
  const rangeSnapshot = await scalar('select snapshot from public.brodle_daily_challenges where melody_id=$1', [rangeId]);
  assert.deepEqual(rangeSnapshot.melody.map(note => note.midi), [0,24,104,127]);
  assert.deepEqual(rangeSnapshot.finalMelody[0].pitches, [0,127]);
  await role(alice);
  const rangeProgress = { guess: [], attempts: [[0,24,104,127]], attemptIds: ['full-range-win'], selectedAttempt: 0 };
  const savedProgress = await scalar('select public.save_brodle_progress($1,$2,$3,$4)', [alice, 'range-game', [0,24,104,127], JSON.stringify(rangeProgress)]);
  assert.deepEqual(savedProgress.attempts, rangeProgress.attempts);
  assert.deepEqual(await scalar('select public.get_brodle_progress($1,$2,$3)', [alice, 'range-game', [0,24,104,127]]), savedProgress);
  await db.exec('reset role');
  const beforeSwing = { records: await records(), snapshots: await snapshots() };
  await db.exec(await readFile(new URL('../../database/migrations/202611270023_brodle_swing.sql', import.meta.url), 'utf8'));
  assert.deepEqual({ records: await records(), snapshots: await snapshots() }, beforeSwing);
  await role(alice);
  const swingId='99999999-9999-4999-8999-999999999999', swingContent=studio.studioPayload(swingDraft());
  const savedSwing=await save(swingContent,null,swingId);
  assert.deepEqual(studio.studioFromRecord(savedSwing),swingDraft());
  for(const notes of invalidSwing) {
    assert.equal(await scalar('select public.brodle_valid_notes($1,1024)',[JSON.stringify(notes)]),false);
    assert.equal(await scalar('select public.brodle_valid_victory_notes($1)',[JSON.stringify(notes)]),false);
  }
  await db.query('select public.submit_brodle_melody($1)',[swingId]);
  await role(admin);await db.query("select public.review_brodle_melody($1,'approved','')",[swingId]);
  await db.query("select public.schedule_brodle_melody($1,(now() at time zone 'Europe/Lisbon')::date+5)",[swingId]);
  const swingSnapshot=await scalar('select snapshot from public.brodle_daily_challenges where melody_id=$1',[swingId]);
  assert.deepEqual(swingSnapshot.melody,swingContent.notes);assert.deepEqual(swingSnapshot.finalMelody,swingContent.final_notes);
  assert.deepEqual(swingSnapshot.finalBass,swingContent.final_bass_notes);
  await db.exec('reset role');
  const existingRows=()=>scalar("select jsonb_agg(to_jsonb(m)-array['tempo_beat','final_tempo_beat','final_time_signature','final_extra_parts'] order by id) from public.brodle_melodies m");
  const beforeParity={records:await existingRows(),snapshots:await snapshots()};
  await db.exec(await readFile(new URL('../../database/migrations/202611270024_brodle_studio_parity.sql',import.meta.url),'utf8'));
  assert.deepEqual({records:await existingRows(),snapshots:await snapshots()},beforeParity);
  await role(alice);
  const parityId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',parityContent=studio.studioPayload(parityDraft());
  for(const notes of [
    [1,2,3].map(triplet=>({midi:60,beats:.5,triplet})),
    Array.from({length:6},(_,index)=>({midi:60,beats:1,tuplet:{id:'six',count:6,inTimeOf:4,index:index+1}})),
  ])assert.equal(await scalar('select public.brodle_valid_notes($1,1024)',[JSON.stringify([...notes,{midi:62,beats:.5,swing:'long'},{midi:64,beats:.5,swing:'short'}])]),true,'swing after complete tuplets starts exactly on the next beat');
  let rich=await save(parityContent,null,parityId);
  assert.deepEqual(studio.studioFromRecord(rich),parityDraft());
  assert.equal((await save(parityContent,null,parityId)).updated_at,rich.updated_at);
  await role(bob);await assert.rejects(save(parityContent,rich.updated_at,parityId),/brodle_not_editable/);await role(alice);
  for(const invalid of [
    {...parityContent,final_extra_parts:[...parityContent.final_extra_parts,parityContent.final_extra_parts[0]]},
    {...parityContent,final_extra_parts:[{clef:'percussion',notes:parityContent.notes}]},
    {...parityContent,tempo_beat:{duration:'quarter'}},
    {...parityContent,final_time_signature:'33/4'},
    {...parityContent,notes:[{midi:60,beats:.5,tuplet:{id:'bad',count:5,inTimeOf:4,index:1}}]},
  ])await assert.rejects(save(invalid,rich.updated_at,parityId),{code:'23514'});
  rich=await save({...content,title:'Simplified'},rich.updated_at,parityId);
  for(const field of ['tempo_beat','final_tempo_beat','final_time_signature','final_extra_parts'])assert.equal(rich[field],null);
  rich=await save(parityContent,rich.updated_at,parityId);
  await db.query('select public.submit_brodle_melody($1)',[parityId]);
  await role(admin);await db.query("select public.review_brodle_melody($1,'approved','')",[parityId]);
  await db.query("select public.schedule_brodle_melody($1,(now() at time zone 'Europe/Lisbon')::date+6)",[parityId]);
  const richSnapshot=await scalar('select snapshot from public.brodle_daily_challenges where melody_id=$1',[parityId]);
  assert.deepEqual(richSnapshot.finalExtraParts,parityContent.final_extra_parts);assert.deepEqual(richSnapshot.tempoBeat,parityContent.tempo_beat);
  assert.equal(richSnapshot.finalTimeSignature,'5/8');assert.equal(richSnapshot.bpm,7.5);assert.equal(richSnapshot.finalBpm,2400);
  const decoded=publishedChallenge('rich','2026-11-27',richSnapshot);
  assert.equal(decoded.finalExtraParts.length,2);assert.equal(decoded.finalExtraParts[1].clef,'tenor');
  assert.ok(!JSON.stringify(richSnapshot).includes('studio_document'));assert.ok(!JSON.stringify(richSnapshot).includes('codeDraft'));
 }finally{await db.close();}
});
