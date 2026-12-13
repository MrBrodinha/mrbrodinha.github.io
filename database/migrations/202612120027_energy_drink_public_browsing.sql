-- Public catalog/review reads; participation still requires the existing account checks.
begin;

grant select(id,name,brand,flavour,image_url,image_path,source_url) on public.redbull to anon;

-- The original shared SELECT policies already permit public reads. Replace
-- the historical all-command guards with guards that apply only to writes.
drop policy redbull_access_guard on public.redbull;
drop policy redbull_rating_access_guard on public.redbull_rating;

create policy redbull_insert_access_guard on public.redbull as restrictive for insert to anon,authenticated
  with check ((select public.can_use_redbull()));
create policy redbull_update_access_guard on public.redbull as restrictive for update to anon,authenticated
  using ((select public.can_use_redbull())) with check ((select public.can_use_redbull()));
create policy redbull_delete_access_guard on public.redbull as restrictive for delete to anon,authenticated
  using ((select public.can_use_redbull()));
create policy redbull_rating_insert_access_guard on public.redbull_rating as restrictive for insert to anon,authenticated
  with check ((select public.can_use_redbull()));
create policy redbull_rating_update_access_guard on public.redbull_rating as restrictive for update to anon,authenticated
  using ((select public.can_use_redbull())) with check ((select public.can_use_redbull()));
create policy redbull_rating_delete_access_guard on public.redbull_rating as restrictive for delete to anon,authenticated
  using ((select public.can_use_redbull()));

-- Keep the bucket private. Guests may download only files referenced by the
-- catalog; eligible owners can still read their own pending uploads. Upload,
-- cleanup, immutability and quota policies are unchanged.
drop policy redbull_images_read on storage.objects;
drop policy redbull_images_read_guard on storage.objects;
create policy redbull_images_read on storage.objects for select to anon,authenticated
  using (bucket_id='redbull-images' and (
    exists(select 1 from public.redbull r where r.image_path=storage.objects.name)
    or ((select public.can_use_redbull()) and (storage.foldername(name))[1]=(select auth.uid())::text)
  ));
create policy redbull_images_read_guard on storage.objects as restrictive for select to anon,authenticated
  using (bucket_id<>'redbull-images' or (
    exists(select 1 from public.redbull r where r.image_path=storage.objects.name)
    or ((select public.can_use_redbull()) and (storage.foldername(name))[1]=(select auth.uid())::text)
  ));

commit;
