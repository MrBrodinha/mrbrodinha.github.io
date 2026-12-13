import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Exercise the new read boundary after the historical access/quota regressions.
export async function verifyPublicBrowsing(db, { role, scalar, create, values, alice, bob, mallory, drinkId, uploadPath }) {
  const admin = async () => { await role(null); await db.exec('reset role'); };
  await admin();
  const tables = ['public.redbull', 'public.redbull_rating', 'storage.objects', 'public.energy_drink_activity', 'public.energy_drink_upload_reservations'];
  const snapshots = await Promise.all(tables.map(table => scalar(`select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text) from ${table} t`)));
  await db.exec(await readFile(new URL('../../database/migrations/202612120027_energy_drink_public_browsing.sql', import.meta.url), 'utf8'));
  // The live deployment retained these older missing grants despite 0027.
  await db.exec('revoke select on public.users,public.redbull_rating from anon; revoke select(id,username) on public.users from anon; revoke select(id,user_id,redbull_id,rating,opinion,created_at,updated_at) on public.redbull_rating from anon');
  await role(null);
  await assert.rejects(db.query('select user_id,redbull_id,rating,opinion from public.redbull_rating'), { code:'42501' });
  await assert.rejects(db.query('select id,username from public.users'), { code:'42501' });
  await admin();
  const grantRepair = await readFile(new URL('../../database/migrations/202612130028_energy_drink_public_read_grants.sql', import.meta.url), 'utf8');
  await db.exec(grantRepair);
  await db.exec(grantRepair); // Safe to retry if deployment confirmation was interrupted.
  for (const [index, table] of tables.entries()) {
    assert.deepEqual(await scalar(`select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text) from ${table} t`), snapshots[index], `${table} data must survive the public-read upgrade`);
  }
  assert.equal(await scalar("select public from storage.buckets where id='redbull-images'"), false);
  assert.equal(await scalar("select file_size_limit from storage.buckets where id='redbull-images'"), 2097152);
  await db.query('update auth.users set email_confirmed_at=null where id=$1', [alice]);
  await db.query('update public.users set energy_drinks_blocked=true where id=$1', [mallory]);
  const drinks = await scalar('select count(*)::int from public.redbull');
  const reviews = await scalar('select count(*)::int from public.redbull_rating');
  const ownRating = (actor, opinion) => db.query('insert into public.redbull_rating(user_id,redbull_id,rating,opinion)values($1,$2,7,$3) on conflict(user_id,redbull_id) do update set opinion=excluded.opinion', [actor, drinkId, opinion]);

  for (const actor of [null, alice, mallory]) {
    await role(actor);
    assert.equal(await scalar('select public.can_use_redbull()'), false);
    assert.equal(await scalar('select count(*)::int from public.redbull'), drinks, 'everyone can browse drinks');
    assert.equal(await scalar('select count(*)::int from public.redbull_rating'), reviews, 'everyone can read reviews');
    assert.ok((await db.query('select id,name,brand,flavour,image_url,image_path,source_url from public.redbull')).rows.length);
    assert.ok((await db.query('select r.rating,r.opinion,u.username from public.redbull_rating r join public.users u on u.id=r.user_id')).rows.length);
    assert.equal(await scalar('select count(*)::int from storage.objects where name=$1', [uploadPath]), 1, 'referenced catalog images are public');
    assert.equal(await scalar("select count(*)::int from storage.objects where bucket_id='redbull-images' and name<>$1", [uploadPath]), 0, 'unreferenced uploads stay private');
    assert.equal(await scalar("select count(*)::int from storage.objects where bucket_id='other'"), 1, 'unrelated bucket policies are retained');
    await assert.rejects(db.query('select energy_drinks_blocked from public.users'), { code: '42501' });
    await assert.rejects(db.query('select * from public.energy_drink_activity'), { code: '42501' });
    await assert.rejects(db.query('select * from public.energy_drink_upload_reservations'), { code: '42501' });
    await assert.rejects(create(values({ p_id: crypto.randomUUID(), p_source_url: null })), { code: '42501' });
    await assert.rejects(ownRating(actor ?? alice, 'forbidden'), { code: '42501' });
    await assert.rejects(db.query("insert into storage.objects(bucket_id,name)values('redbull-images',$1)", [(actor ?? alice) + '/forbidden.png']), { code: '42501' });
    if (actor) {
      assert.equal((await db.query("update public.redbull_rating set opinion='forbidden' returning id")).rows.length, 0);
      assert.equal((await db.query('delete from public.redbull_rating returning id')).rows.length, 0);
    } else {
      await assert.rejects(db.query("update public.redbull_rating set opinion='forbidden'"), { code: '42501' });
      await assert.rejects(db.query('delete from public.redbull_rating'), { code: '42501' });
      await assert.rejects(db.query('select created_by from public.redbull'), { code: '42501' });
    }
  }

  // Free fixture-only capacity so a confirmed account can exercise uploads.
  await admin();
  await db.exec('delete from public.energy_drink_activity; delete from public.energy_drink_upload_reservations');
  await db.exec("delete from storage.objects o where bucket_id='redbull-images' and not exists(select 1 from public.redbull r where r.image_path=o.name)");
  await role(bob);
  assert.equal(await scalar('select public.can_use_redbull()'), true);
  await ownRating(bob, 'Confirmed member review');
  assert.equal((await db.query("update public.redbull_rating set opinion='forged' where user_id=$1 returning id", [alice])).rows.length, 0);
  assert.equal((await db.query('delete from public.redbull_rating where user_id=$1 returning id', [alice])).rows.length, 0);
  await assert.rejects(db.query('insert into public.redbull_rating(user_id,redbull_id,rating)values($1,$2,1)', [alice, drinkId]), { code: '42501' });

  const newId = crypto.randomUUID();
  const path = `${bob}/${newId}/${'b'.repeat(64)}.png`;
  assert.equal(await scalar('select public.reserve_energy_drink_upload($1)', [path]), true);
  assert.equal((await db.query("insert into storage.objects(bucket_id,name)values('redbull-images',$1) returning name", [path])).rows[0].name, path, 'owners can read uploaded files before creating the drink');
  await role(null);
  assert.equal(await scalar('select count(*)::int from storage.objects where name=$1', [path]), 0);
  await role(bob);
  const created = await create(values({ p_id: newId, p_source_url: null, p_image_url: null, p_image_path: path }));
  assert.equal(created.drink.image_path, path);
  await role(null);
  assert.equal(await scalar('select count(*)::int from storage.objects where name=$1', [path]), 1, 'committing a catalog reference makes its image readable');
  await role(bob);
  assert.equal((await db.query('delete from storage.objects where name=$1 returning name', [path])).rows.length, 0, 'public images retain committed-file deletion protection');
  await admin();
  await db.query("insert into public.energy_drink_activity(user_id,action) select $1,'review' from generate_series(1,60)", [bob]);
  await role(bob);
  await assert.rejects(ownRating(bob, 'over quota'), /energy_drink_review_limit/);
}
