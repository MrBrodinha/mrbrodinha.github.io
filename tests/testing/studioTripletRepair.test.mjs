import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { studio } from './studioModules.mjs';
import { expressiveDraft } from './studioExpressionFixtures.mjs';

const alice = '11111111-1111-4111-8111-111111111111';
const id = '44444444-4444-4444-8444-444444444444';
const migration = file => readFile(new URL('../../database/migrations/' + file, import.meta.url), 'utf8');

for (const missing of [true, false]) {
  test(`triplet helper repair preserves expression validation and saved data (${missing ? 'missing helper' : 'ordered upgrade'})`, async () => {
    const db = new PGlite();
    const scalar = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
    const asAuthor = async () => {
      await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: alice })]);
      await db.exec('set role authenticated');
    };
    const content = studio.studioPayload(expressiveDraft());
    const save = () => scalar('select to_jsonb(public.save_brodle_studio($1,null,$2))', [id, JSON.stringify(content)]);
    try {
      await db.exec(`create role anon; create role authenticated; create schema auth;
        grant usage on schema public,auth to anon,authenticated;
        create function auth.uid() returns uuid language sql stable as $$
          select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
        create table public.users(id uuid primary key,username text);
        insert into public.users values('${alice}','Alice');`);
      for (const file of [
        '202610310002_brodle_library.sql', '202610310003_victory_parts.sql',
        '202610310004_piano_range.sql', '202611010011_brodle_demisemiquavers.sql',
        '202611010012_brodle_victory_settings.sql',
        ...(!missing ? ['202611110016_brodle_triplets.sql'] : []),
        '202611250018_melody_studio_documents.sql',
      ]) await db.exec(await migration(file));
      await db.exec(`insert into public.brodle_melodies(created_by,title,bpm,key_signature,time_signature,notes)
        values('${alice}','Legacy',120,'C','4/4','[{"midi":60,"beats":4}]');
        insert into public.brodle_daily_challenges(play_date,melody_id,scheduled_by,snapshot)
        select '2026-11-26',id,created_by,'{"title":"Published","melody":[{"midi":60,"beats":4}]}'
        from public.brodle_melodies;`);
      await db.exec(await migration('202611250019_brodle_expressions.sql'));
      await asAuthor();
      if (missing) {
        await assert.rejects(save(), { code: '42883', message: 'function public.brodle_valid_triplets(jsonb) does not exist' });
      } else {
        await save();
      }
      await db.exec('reset role');
      const rows = () => scalar('select jsonb_agg(to_jsonb(m) order by id) from public.brodle_melodies m');
      const snapshots = () => scalar('select jsonb_agg(to_jsonb(d) order by id) from public.brodle_daily_challenges d');
      const validators = () => scalar(`select jsonb_agg(pg_get_functiondef(oid) order by proname)
        from pg_proc where oid in ('public.brodle_valid_notes(jsonb,integer)'::regprocedure,
          'public.brodle_valid_victory_notes(jsonb)'::regprocedure)`);
      const before = { rows: await rows(), snapshots: await snapshots(), validators: await validators() };
      const repair = await migration('202611270020_restore_brodle_triplet_validator.sql');
      await db.exec(repair);
      await db.exec(repair);
      assert.deepEqual({ rows: await rows(), snapshots: await snapshots(), validators: await validators() }, before);

      await asAuthor();
      const saved = await save();
      assert.deepEqual(saved.notes, content.notes);
      assert.deepEqual(saved.final_notes, content.final_notes);
      assert.deepEqual(saved.studio_document, content.studio_document);
      await db.query('select public.submit_brodle_melody($1)', [id]);
      assert.equal(await scalar('select status from public.brodle_melodies where id=$1', [id]), 'submitted');
      const triplets = [1, 2, 3].map(triplet => ({ midi: 60, beats: .5, triplet }));
      for (const sql of ['select public.brodle_valid_notes($1,256)', 'select public.brodle_valid_victory_notes($1)']) {
        assert.equal(await scalar(sql, [JSON.stringify(triplets)]), true);
        for (const invalid of [
          triplets.slice(0, 2), [triplets[1], triplets[0], triplets[2]],
          [triplets[0], { ...triplets[1], beats: 1 }, triplets[2]],
          [{ midi: 60, beats: 1, tieToNext: [60] }],
          [{ midi: null, beats: 1, staccato: true }],
          [{ midi: 60, beats: 1, staccato: 'yes' }],
        ]) assert.equal(await scalar(sql, [JSON.stringify(invalid)]), false);
      }
      assert.equal(await scalar('select public.brodle_valid_notes($1,256)', [JSON.stringify([{ midi: 60, pitches: [60, 64], beats: 1 }])]), false);
    } finally {
      await db.close();
    }
  });
}
