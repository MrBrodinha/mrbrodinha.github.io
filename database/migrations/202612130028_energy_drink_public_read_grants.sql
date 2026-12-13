-- Apply after 0027. Repair older grants without granting writes/private fields.
begin;
grant select(id,name,brand,flavour,image_url,image_path,source_url)
  on public.redbull to anon,authenticated;
grant select(id,user_id,redbull_id,rating,opinion,created_at,updated_at)
  on public.redbull_rating to anon,authenticated;
grant select(id,username) on public.users to anon,authenticated;

drop policy if exists energy_drink_public_catalog_read on public.redbull;
create policy energy_drink_public_catalog_read on public.redbull
  for select to anon,authenticated using (true);
drop policy if exists energy_drink_public_review_read on public.redbull_rating;
create policy energy_drink_public_review_read on public.redbull_rating
  for select to anon,authenticated using (true);
drop policy if exists energy_drink_public_username_read on public.users;
create policy energy_drink_public_username_read on public.users
  for select to anon,authenticated using (true);
-- Restrictive write, ownership, upload and quota policies remain unchanged.
commit;
