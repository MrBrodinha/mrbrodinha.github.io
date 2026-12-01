-- Validate optional 2:1 swing pairs without changing written beats or old rows.
-- Apply after 0022. Existing expression rules and function grants are retained.
begin;

create or replace function public.brodle_valid_expressions(notes jsonb, chords boolean) returns boolean
language plpgsql immutable set search_path = '' as $$
declare step jsonb; following jsonb; pitch jsonb; previous numeric; current_pitches jsonb; next_pitches jsonb; i integer; elapsed numeric := 0;
begin
  if jsonb_typeof(notes) is distinct from 'array' then return false; end if;
  for i in 0..jsonb_array_length(notes)-1 loop
    step := notes->i; following := notes->(i+1);
    if not chords and step ? 'pitches' then return false; end if;
    current_pitches := case when step ? 'pitches' then step->'pitches' when step->'midi' <> 'null'::jsonb then jsonb_build_array(step->'midi') else '[]'::jsonb end;
    next_pitches := case when following ? 'pitches' then following->'pitches' when following->'midi' <> 'null'::jsonb then jsonb_build_array(following->'midi') else '[]'::jsonb end;
    if step ? 'staccato' and (jsonb_typeof(step->'staccato') is distinct from 'boolean' or jsonb_array_length(current_pitches)=0) then return false; end if;
    if step ? 'arpeggio' and (jsonb_typeof(step->'arpeggio') is distinct from 'string' or step->>'arpeggio' not in ('up','down') or jsonb_array_length(current_pitches)<2) then return false; end if;
    if step ? 'swing' then
      if jsonb_typeof(step->'swing') is distinct from 'string' or step->>'swing' not in ('long','short')
        or step->'beats' is distinct from '0.5'::jsonb or step ? 'triplet' then return false; end if;
      if step->>'swing' = 'long' and (mod(elapsed,96) <> 0 or following->>'swing' is distinct from 'short') then return false; end if;
      if step->>'swing' = 'short' and (i=0 or notes->(i-1)->>'swing' is distinct from 'long') then return false; end if;
    end if;
    if step ? 'tieToNext' then
      if jsonb_typeof(step->'tieToNext') is distinct from 'array' then return false; end if;
      if jsonb_array_length(step->'tieToNext') not between 1 and 8 then return false; end if;
      previous := null;
      for pitch in select value from jsonb_array_elements(step->'tieToNext') loop
        if jsonb_typeof(pitch) is distinct from 'number' then return false; end if;
        if trunc(pitch::text::numeric) <> pitch::text::numeric or (previous is not null and pitch::text::numeric<=previous) then return false; end if;
        if not(current_pitches @> jsonb_build_array(pitch)) or not(next_pitches @> jsonb_build_array(pitch)) then return false; end if;
        previous := pitch::text::numeric;
      end loop;
    end if;
    if jsonb_typeof(step->'beats') is distinct from 'number' then return false; end if;
    elapsed := elapsed + (step->>'beats')::numeric * case when step ? 'triplet' then 64 else 96 end;
  end loop;
  return true;
end $$;
notify pgrst, 'reload schema';
commit;
