-- Repair databases where 0019 was applied without the helper from 0016.
-- Keep the helper's original behavior and any existing grants. Do not rerun
-- 0016: it would replace the expression-aware note validators from 0019.
-- No existing records or published snapshots are rewritten.
begin;

create or replace function public.brodle_valid_triplets(notes jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare step jsonb; expected integer := 1; position numeric; duration numeric; elapsed numeric := 0;
begin
  if notes is null or jsonb_typeof(notes) <> 'array' then return false; end if;
  for step in select value from jsonb_array_elements(notes) loop
    if jsonb_typeof(step) <> 'object' then return false; end if;
    if step ? 'triplet' then
      if jsonb_typeof(step->'triplet') is distinct from 'number' or jsonb_typeof(step->'beats') is distinct from 'number' then return false; end if;
      if expected = 1 and mod(elapsed,4) <> 0 then return false; end if;
      position := (step->>'triplet')::numeric;
      if position <> expected or position not in (1,2,3) or (step->>'beats')::numeric not in (0.5,1) then return false; end if;
      if expected > 1 and (step->>'beats')::numeric <> duration then return false; end if;
      duration := (step->>'beats')::numeric;
      expected := case when position = 3 then 1 else position::integer + 1 end;
      elapsed := elapsed + (step->>'beats')::numeric * 64;
    elsif expected <> 1 then return false;
    else elapsed := elapsed + (step->>'beats')::numeric * 96;
    end if;
  end loop;
  return expected = 1;
end $$;

notify pgrst, 'reload schema';
commit;
