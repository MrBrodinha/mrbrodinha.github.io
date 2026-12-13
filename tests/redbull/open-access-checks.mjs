import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Run after the historical migration regressions, against their existing data.
export async function verifyOpenAccess(db,{role,scalar,create,values,alice,bob,mallory,drinkId,uploadPath}) {
  const admin=async()=>{await role(null);await db.exec('reset role');};
  const events=async(action)=>{await admin();return scalar('select count(*)::int from public.energy_drink_activity where user_id=$1 and action=$2',[mallory,action]);};
  const rawUpload=(path)=>db.query("insert into storage.objects(bucket_id,name) values('redbull-images',$1)",[path]);
  const reserve=(path)=>scalar('select public.reserve_energy_drink_upload($1)',[path]);
  const upload=async(path)=>{
    if(await scalar('select auth.uid()')) {
      const needed=await reserve(path);
      if(!needed)return {reused:true};
    }
    return rawUpload(path);
  };
  const review=(opinion)=>db.query('insert into public.redbull_rating(user_id,redbull_id,rating,opinion)values($1,$2,8,$3) on conflict(user_id,redbull_id) do update set opinion=excluded.opinion',[mallory,drinkId,opinion]);
  await admin();
  const before=await scalar('select jsonb_agg(to_jsonb(r) order by id) from public.redbull r');
  const oldReviews=await scalar('select jsonb_agg(to_jsonb(r) order by id) from public.redbull_rating r');
  await db.exec('alter table auth.users add column email_confirmed_at timestamptz');
  await db.query('update auth.users set email_confirmed_at=now() where id in($1,$2)',[alice,bob]);
  await db.exec(await readFile(new URL('../../database/migrations/202612040026_energy_drink_open_access_limits.sql',import.meta.url),'utf8'));
  assert.deepEqual(await scalar('select jsonb_agg(to_jsonb(r) order by id) from public.redbull r'),before,'opening participation preserves every existing drink');
  assert.deepEqual(await scalar('select jsonb_agg(to_jsonb(r) order by id) from public.redbull_rating r'),oldReviews,'existing reviews and timestamps are preserved');
  assert.equal(await scalar("select file_size_limit from storage.buckets where id='redbull-images'"),2097152);
  assert.equal(await scalar("select public from storage.buckets where id='redbull-images'"),false);
  assert.equal(await scalar('select count(*)::int from storage.objects where name=$1',[uploadPath]),1,'legacy files are retained');
  for(const id of [null,mallory]) {
    await role(id);
    assert.equal(await scalar('select public.can_use_redbull()'),false,'guests and unconfirmed accounts cannot participate');
    assert.equal(await scalar('select count(*)::int from public.redbull'),0);
    assert.equal(await scalar('select count(*)::int from public.redbull_rating'),0);
    assert.equal(await scalar('select count(*)::int from storage.objects'),0);
    await assert.rejects(upload((id??alice)+'/blocked.png'),{code:'42501'});
    if(id) {
      await assert.rejects(create(values({p_id:crypto.randomUUID(),p_source_url:null})),{code:'42501'});
      await assert.rejects(review('unconfirmed'),{code:'42501'});
    }
  }
  // Confirmation comes from Auth, never signup metadata or a profile edit.
  await admin();await db.query('update auth.users set email_confirmed_at=now() where id=$1',[mallory]);
  for(const id of [alice,bob,mallory]) {
    await role(id);assert.equal(await scalar('select public.can_use_redbull()'),true,'all verified accounts join without occupying an old access slot');
  }
  await assert.rejects(db.exec('select email_confirmed_at from auth.users'),{code:'42501'});
  await assert.rejects(db.exec('select energy_drinks_blocked from public.users'),{code:'42501'});
  await assert.rejects(db.query('update public.users set energy_drinks_blocked=false where id=$1',[mallory]),{code:'42501'});
  await assert.rejects(db.exec('select * from public.energy_drink_activity'),{code:'42501'});
  await assert.rejects(db.exec('select * from public.energy_drink_upload_reservations'),{code:'42501'});
  await assert.rejects(db.query("insert into public.energy_drink_upload_reservations(path,user_id,expires_at) values($1,$2,now())",[mallory+'/forged.png',mallory]),{code:'42501'});
  await assert.rejects(db.query("insert into public.energy_drink_activity(user_id,action)values($1,'drink')",[mallory]),{code:'42501'});
  await assert.rejects(db.exec('delete from public.energy_drink_activity'),{code:'42501'});
  await assert.rejects(db.exec("select public.consume_energy_drink_quota('drink')"),{code:'42501'});
  await assert.rejects(upload(alice+'/forged.png'),{code:'42501'});
  await assert.rejects(rawUpload(mallory+'/no-reservation.png'),{code:'42501'},'direct uploads cannot bypass the reservation RPC');
  assert.equal(await scalar('select public.authorize_energy_drink_upload($1)',[alice+'/forged.png']),false);
  await assert.rejects(db.query('insert into public.redbull_rating(user_id,redbull_id,rating)values($1,$2,8)',[alice,drinkId]),{code:'42501'});
  assert.equal((await db.query('update public.redbull_rating set rating=0 where user_id=$1 returning id',[alice])).rows.length,0);
  assert.equal((await db.query('delete from public.redbull_rating where user_id=$1 returning id',[alice])).rows.length,0);
  await assert.rejects(db.query("insert into public.redbull(name,flavour)values('Direct write','Lemon')"),{code:'42501'});
  await assert.rejects(review('x'.repeat(2001)),{code:'23514'});

  const firstInput=values({p_id:crypto.randomUUID(),p_source_url:null,p_brand:'Monster'});
  const first=await create(firstInput);
  assert.equal(first.drink.created_by,mallory);
  const path=mallory+'/'+first.drink.id+'/can.png';
  await upload(path);
  await role(alice);assert.equal(await scalar('select count(*)::int from storage.objects where name=$1',[path]),1,'verified members can read each other’s images');
  assert.equal((await db.query('delete from storage.objects where name=$1 returning id',[path])).rows.length,0,'only the image owner can clean it up');
  await admin();await db.query('update public.users set energy_drinks_blocked=true where id=$1',[mallory]);
  await role(mallory);assert.equal(await scalar('select public.can_use_redbull()'),false);
  for(const table of ['public.redbull','public.redbull_rating','storage.objects']) assert.equal(await scalar(`select count(*)::int from ${table}`),0,'admin block immediately revokes data access');
  await assert.rejects(create(values({p_id:crypto.randomUUID(),p_source_url:null})),{code:'42501'});
  await assert.rejects(review('blocked'),{code:'42501'});
  await assert.rejects(upload(mallory+'/blocked-again.png'),{code:'42501'});
  await admin();await db.query('update public.users set energy_drinks_blocked=false where id=$1',[mallory]);

  // A failed first review rolls back its drink, both usage events and all data.
  const drinkUsage=await events('drink'),reviewUsage=await events('review');
  await role(mallory);
  const failedId=crypto.randomUUID();
  await assert.rejects(create(values({p_id:failedId,p_source_url:null,p_opinion:'FORCE_FAILURE'})),/forced_rating_failure/);
  assert.equal(await scalar('select count(*)::int from public.redbull where id=$1',[failedId]),0);
  assert.equal(await events('drink'),drinkUsage);assert.equal(await events('review'),reviewUsage);
  await role(mallory);
  for(let i=1;i<5;i++) await create(values({p_id:crypto.randomUUID(),p_source_url:null}));
  await assert.rejects(create(values({p_id:crypto.randomUUID(),p_source_url:null})),/energy_drink_create_limit/);
  assert.deepEqual(await create(firstInput),first,'idempotent retries remain available at the daily limit');
  assert.equal(await events('drink'),5);
  await db.query("update public.energy_drink_activity set created_at=clock_timestamp()-interval '25 hours' where user_id=$1 and action='drink'",[mallory]);
  await role(mallory);await create(values({p_id:crypto.randomUUID(),p_source_url:null}));

  // Direct API upserts count once; unchanged upserts consume no further usage.
  await admin();await db.query("delete from public.energy_drink_activity where user_id=$1 and action='review'",[mallory]);
  await role(mallory);await review('one');await review('one');
  assert.equal(await events('review'),1);
  await role(mallory);
  for(let i=1;i<60;i++) await review('change '+i);
  await assert.rejects(review('hourly overflow'),/energy_drink_review_limit/);
  assert.equal(await scalar('select opinion from public.redbull_rating where redbull_id=$1 and user_id=$2',[drinkId,mallory]),'change 59','rejected updates leave the saved review untouched');
  await assert.rejects(db.query('delete from public.redbull_rating where redbull_id=$1 and user_id=$2',[drinkId,mallory]),/energy_drink_review_limit/);
  assert.equal(await events('review'),60);
  await db.query("update public.energy_drink_activity set created_at=clock_timestamp()-interval '2 hours' where user_id=$1 and action='review'",[mallory]);
  await role(mallory);await review('new hour');
  await admin();
  await db.query("insert into public.energy_drink_activity(user_id,action,created_at) select $1,'review',clock_timestamp()-interval '2 hours' from generate_series(1,139)",[mallory]);
  await role(mallory);await assert.rejects(review('daily overflow'),/energy_drink_review_limit/);
  await admin();await db.query("update public.energy_drink_activity set created_at=clock_timestamp()-interval '25 hours' where user_id=$1 and action='review'",[mallory]);
  await role(mallory);await review('new day');
  await db.query('delete from public.redbull_rating where redbull_id=$1 and user_id=$2',[drinkId,mallory]);
  await review('insert after deletion');
  await admin();assert.equal(await scalar("select count(*)::int from public.energy_drink_activity where user_id=$1 and action='review' and created_at>clock_timestamp()-interval '1 hour'",[mallory]),3,'update, delete and reinsert all count');

  // Durable reservations survive Storage's rolled-back permission probes.
  const pending=mallory+'/pending.png';
  await role(mallory);assert.equal(await reserve(pending),true);
  const reservedUsage=await events('upload');
  await role(mallory);assert.equal(await reserve(pending),true,'retrying an active reservation is free');
  await db.exec('begin');await rawUpload(pending);await db.exec('rollback');
  assert.equal(await events('upload'),reservedUsage,'a rolled-back Storage probe cannot erase the durable quota');
  await role(mallory);await rawUpload(pending);
  // Reservations count even when the image is later removed, and an expired
  // reservation cannot authorize any new Storage insertion.
  await admin();await db.query('update public.energy_drink_upload_reservations set expires_at=clock_timestamp()-interval \'1 minute\' where path=$1',[pending]);
  await role(mallory);assert.equal(await reserve(pending),false,'stored files can be reused after a reservation expires');
  await db.query('delete from storage.objects where name=$1',[pending]);
  await assert.rejects(rawUpload(pending),{code:'42501'});
  const remaining=10-await events('upload');
  await role(mallory);
  for(let i=1;i<=remaining;i++) await upload(mallory+'/quota-'+i+'.png');
  await assert.rejects(upload(mallory+'/quota-overflow.png'),/energy_drink_upload_limit/);
  assert.equal(await reserve(path),false,'stored-file retries work at the daily limit');
  await assert.rejects(rawUpload(path),{code:'23505'});
  assert.equal(await events('upload'),10);
  await role(mallory);
  assert.equal((await db.query('delete from storage.objects where name=$1 returning name',[mallory+'/quota-1.png'])).rows.length,0,'active upload reservations cannot be deleted/reuploaded for free');
  await db.query('select public.release_energy_drink_upload($1)',[mallory+'/quota-1.png']);
  await db.query('delete from storage.objects where name=$1',[mallory+'/quota-1.png']);
  await assert.rejects(upload(mallory+'/deleted-does-not-refund.png'),/energy_drink_upload_limit/);
  await admin();await db.query("update public.energy_drink_activity set created_at=clock_timestamp()-interval '25 hours' where user_id=$1 and action='upload'",[mallory]);
  await role(mallory);await upload(mallory+'/new-day.png');
  const ownFiles=await scalar("select count(*)::int from storage.objects where bucket_id='redbull-images' and name like $1",[mallory+'/%']);
  await admin();
  for(let i=ownFiles;i<49;i++) await upload(mallory+'/admin-seed-'+i+'.png');
  await role(mallory);assert.equal(await reserve(mallory+'/last-account-slot.png'),true);
  const beforeCap=await events('upload');
  await role(mallory);await assert.rejects(upload(mallory+'/account-cap.png'),/energy_drink_account_storage_limit/);
  assert.equal(await events('upload'),beforeCap,'failed capacity checks do not consume quota');
  const total=await scalar("select count(*)::int from storage.objects where bucket_id='redbull-images'");
  for(let i=total;i<199;i++) await upload(bob+'/admin-seed-'+i+'.png');
  await role(alice);await assert.rejects(upload(alice+'/global-cap.png'),/energy_drink_storage_limit/);
  assert.equal(await scalar('select count(*)::int from storage.objects where name=$1',[uploadPath]),1,'old referenced images remain readable at capacity');
  // Unrelated buckets keep their existing policies and do not consume quotas.
  await admin();await db.exec("insert into storage.buckets(id,name,public) values('other','other',false)");
  await role(mallory);await db.exec("insert into storage.objects(bucket_id,name)values('other','unrelated.png')");
  assert.equal(await events('upload'),beforeCap);
  await role(mallory);
}
