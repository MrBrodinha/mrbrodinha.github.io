-- Open participation to verified accounts, with transactional rolling quotas.
begin;

alter table public.users add column energy_drinks_blocked boolean not null default false;
revoke all (energy_drinks_blocked) on public.users from public,anon,authenticated;

-- Historical redbull_enabled/slot values are retained but no longer grant access.
create or replace function public.can_use_redbull() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.users p join auth.users a on a.id=p.id
    where p.id=(select auth.uid()) and a.email_confirmed_at is not null
      and not p.energy_drinks_blocked
  );
$$;
revoke all on function public.can_use_redbull() from public;
grant execute on function public.can_use_redbull() to anon,authenticated;

-- Clients cannot read, forge or reset quota history. Failed transactions roll
-- back their usage; deleting a review/image does not refund successful writes.
create table public.energy_drink_activity (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  action text not null check (action in ('drink','upload','review')),
  created_at timestamptz not null default clock_timestamp()
);
create index energy_drink_activity_user_window on public.energy_drink_activity(user_id,action,created_at);
alter table public.energy_drink_activity enable row level security;
revoke all on public.energy_drink_activity from public,anon,authenticated;
revoke all on sequence public.energy_drink_activity_id_seq from public,anon,authenticated;

create function public.consume_energy_drink_quota(p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid:=auth.uid(); cutoff timestamptz; daily integer; hourly integer;
begin
  if actor is null or not public.can_use_redbull() then
    raise exception 'redbull_access_required' using errcode='42501';
  end if;
  if p_action not in ('drink','upload','review') or p_action is null then
    raise exception 'energy_drink_invalid_action' using errcode='22023';
  end if;
  -- Serialize all writes by this account, including direct PostgREST writes.
  perform pg_advisory_xact_lock(hashtextextended('energy-drink-quota:'||actor::text,0));
  cutoff:=clock_timestamp();
  delete from public.energy_drink_activity where user_id=actor and created_at<cutoff-interval '30 days';
  select count(*),count(*) filter (where created_at>cutoff-interval '1 hour') into daily,hourly
    from public.energy_drink_activity where user_id=actor and action=p_action and created_at>cutoff-interval '24 hours';
  if p_action='drink' and daily>=5 then raise exception 'energy_drink_create_limit'; end if;
  if p_action='upload' and daily>=10 then raise exception 'energy_drink_upload_limit'; end if;
  if p_action='review' and (daily>=200 or hourly>=60) then raise exception 'energy_drink_review_limit'; end if;
  insert into public.energy_drink_activity(user_id,action,created_at) values(actor,p_action,cutoff);
end $$;
revoke all on function public.consume_energy_drink_quota(text) from public,anon,authenticated;

create function public.limit_energy_drink_creation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Trusted administrator imports without a user JWT are outside account quotas.
  if auth.uid() is not null then
    if new.created_by is distinct from auth.uid() then raise exception 'redbull_access_required' using errcode='42501'; end if;
    perform public.consume_energy_drink_quota('drink');
  end if;
  return new;
end $$;
revoke all on function public.limit_energy_drink_creation() from public,anon,authenticated;
create trigger limit_energy_drink_creation before insert on public.redbull
  for each row execute function public.limit_energy_drink_creation();

-- AFTER triggers count an upsert exactly once, including its conflict/update
-- path. DELETE counts too, preventing a delete/reinsert quota bypass.
create function public.limit_energy_drink_reviews() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    if tg_op='UPDATE' and new.rating is not distinct from old.rating
      and new.opinion is not distinct from old.opinion
      and new.redbull_id is not distinct from old.redbull_id
      and new.user_id is not distinct from old.user_id then return null; end if;
    perform public.consume_energy_drink_quota('review');
  end if;
  return null;
end $$;
revoke all on function public.limit_energy_drink_reviews() from public,anon,authenticated;
create trigger limit_energy_drink_reviews after insert or update or delete on public.redbull_rating
  for each row execute function public.limit_energy_drink_reviews();
alter table public.redbull_rating add constraint energy_drink_opinion_length
  check (char_length(opinion)<=2000) not valid;

-- Storage rolls permission probes back and commits metadata as a privileged
-- role. Reserve capacity in a separate durable RPC before those probes. Count
-- attempts, including failed uploads; retries of an active reservation are free.
create table public.energy_drink_upload_reservations (
  path text primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  expires_at timestamptz not null
);
create index energy_drink_upload_reservations_expiry on public.energy_drink_upload_reservations(expires_at);
alter table public.energy_drink_upload_reservations enable row level security;
revoke all on public.energy_drink_upload_reservations from public,anon,authenticated;

create function public.reserve_energy_drink_upload(p_path text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare actor uuid:=auth.uid(); own_files integer; total_files integer; cutoff timestamptz;
begin
  if actor is null or not public.can_use_redbull()
    or (storage.foldername(p_path))[1] is distinct from actor::text
    or char_length(p_path)>512 then raise exception 'redbull_access_required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('energy-drink-quota:'||actor::text,0));
  -- The content-addressed file already exists: reuse it without uploading.
  if exists(select 1 from storage.objects where bucket_id='redbull-images' and name=p_path) then return false; end if;
  if exists(select 1 from public.energy_drink_upload_reservations where path=p_path and expires_at>clock_timestamp()) then return true; end if;
  perform public.consume_energy_drink_quota('upload');
  perform pg_advisory_xact_lock(hashtextextended('energy-drink-storage-cap',0));
  cutoff:=clock_timestamp();
  delete from public.energy_drink_upload_reservations where expires_at<=cutoff;
  -- Pending uploads reserve slots too, so simultaneous uploads cannot each
  -- claim the final slot. Use one snapshot for objects and pending paths: a
  -- Storage completion during this check must not fall between two counts.
  select count(*),count(*) filter (where occupied.owner_id=actor::text)
    into total_files,own_files from (
      select (storage.foldername(o.name))[1] as owner_id from storage.objects o where o.bucket_id='redbull-images'
      union all
      select r.user_id::text from public.energy_drink_upload_reservations r
        where r.expires_at>cutoff and not exists (
          select 1 from storage.objects o where o.bucket_id='redbull-images' and o.name=r.path
        )
    ) occupied;
  if own_files>=50 then raise exception 'energy_drink_account_storage_limit'; end if;
  if total_files>=200 then raise exception 'energy_drink_storage_limit'; end if;
  insert into public.energy_drink_upload_reservations(path,user_id,expires_at)
    values(p_path,actor,cutoff+interval '10 minutes');
  return true;
end $$;
revoke all on function public.reserve_energy_drink_upload(text) from public,anon,authenticated;
grant execute on function public.reserve_energy_drink_upload(text) to authenticated;

create function public.authorize_energy_drink_upload(p_path text) returns boolean
language sql volatile security definer set search_path = '' as $$
  select public.can_use_redbull() and exists (
    select 1 from public.energy_drink_upload_reservations
    where path=p_path and user_id=(select auth.uid()) and expires_at>clock_timestamp()
  );
$$;
revoke all on function public.authorize_energy_drink_upload(text) from public,anon,authenticated;
grant execute on function public.authorize_energy_drink_upload(text) to authenticated;
drop policy redbull_images_upload_guard on storage.objects;
create policy redbull_images_upload_guard on storage.objects as restrictive for insert to anon,authenticated
  with check (bucket_id<>'redbull-images' or public.authorize_energy_drink_upload(name));

create function public.release_energy_drink_upload(p_path text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.can_use_redbull() then raise exception 'redbull_access_required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('energy-drink-quota:'||auth.uid()::text,0));
  update public.energy_drink_upload_reservations set expires_at=clock_timestamp()
    where path=p_path and user_id=auth.uid();
end $$;
revoke all on function public.release_energy_drink_upload(text) from public,anon,authenticated;
grant execute on function public.release_energy_drink_upload(text) to authenticated;

-- Active reservations cannot be deleted/reuploaded repeatedly for free.
-- Cleanup closes a reservation first; the existing referenced-image guard stays.
create function public.can_cleanup_energy_drink_upload(p_path text) returns boolean
language sql volatile security definer set search_path = '' as $$
  select not exists(select 1 from public.energy_drink_upload_reservations where path=p_path and expires_at>clock_timestamp());
$$;
revoke all on function public.can_cleanup_energy_drink_upload(text) from public,anon,authenticated;
grant execute on function public.can_cleanup_energy_drink_upload(text) to authenticated;
create policy energy_drink_reserved_image_cleanup on storage.objects as restrictive for delete to authenticated
  using (bucket_id<>'redbull-images' or public.can_cleanup_energy_drink_upload(name));

-- Existing larger files stay readable; the smaller cap applies to new uploads.
update storage.buckets set public=false,file_size_limit=2097152,
  allowed_mime_types=array['image/jpeg','image/png','image/webp','image/gif'] where id='redbull-images';
notify pgrst, 'reload schema';
commit;
