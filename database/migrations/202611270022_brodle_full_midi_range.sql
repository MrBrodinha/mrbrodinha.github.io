-- Accept the full MIDI range in Game/Victory melodies and player progress.
-- Apply after 0021. Existing rows, snapshots, hints and permissions stay intact.
begin;

create or replace function public.brodle_valid_notes(notes jsonb, max_steps integer) returns boolean
language plpgsql immutable set search_path = '' as $$
declare step jsonb; pitch numeric; duration numeric;
begin
  if max_steps is null or max_steps < 1 or max_steps > 1024 then return false; end if;
  if notes is null or jsonb_typeof(notes) <> 'array' then return false; end if;
  if jsonb_array_length(notes) > max_steps then return false; end if;
  for step in select value from jsonb_array_elements(notes) loop
    if jsonb_typeof(step) <> 'object' or not (step ? 'midi') or not (step ? 'beats') or jsonb_typeof(step->'beats') <> 'number' then return false; end if;
    duration := (step->>'beats')::numeric;
    if duration not in (0.125,0.1875,0.25,0.375,0.5,0.75,1,1.5,2,3,4,6) then return false; end if;
    if jsonb_typeof(step->'midi') <> 'null' then
      if jsonb_typeof(step->'midi') <> 'number' then return false; end if;
      pitch := (step->>'midi')::numeric;
      if pitch < 0 or pitch > 127 or trunc(pitch) <> pitch then return false; end if;
    end if;
  end loop;
  return public.brodle_valid_triplets(notes) and public.brodle_valid_expressions(notes,false);
end $$;

create or replace function public.brodle_valid_victory_notes(notes jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare step jsonb; pitch numeric; previous_pitch numeric; item jsonb;
begin
  if notes is null or jsonb_typeof(notes) <> 'array' then return false; end if;
  if jsonb_array_length(notes) > 1024 then return false; end if;
  for step in select value from jsonb_array_elements(notes) loop
    if jsonb_typeof(step) <> 'object' or not(step ? 'midi') or not(step ? 'beats') or jsonb_typeof(step->'beats') <> 'number' then return false; end if;
    if (step->>'beats')::numeric not in (0.125,0.1875,0.25,0.375,0.5,0.75,1,1.5,2,3,4,6) then return false; end if;
    if jsonb_typeof(step->'midi') <> 'null' then
      if jsonb_typeof(step->'midi') <> 'number' then return false; end if;
      pitch := (step->>'midi')::numeric;
      if pitch < 0 or pitch > 127 or trunc(pitch) <> pitch then return false; end if;
    end if;
    if step ? 'pitches' then
      if jsonb_typeof(step->'pitches') <> 'array' then return false; end if;
      if jsonb_array_length(step->'pitches') not between 2 and 8 then return false; end if;
      if step->'midi' is distinct from step->'pitches'->0 then return false; end if;
      previous_pitch := null;
      for item in select value from jsonb_array_elements(step->'pitches') loop
        if jsonb_typeof(item) <> 'number' then return false; end if;
        pitch := item::text::numeric;
        if pitch < 0 or pitch > 127 or trunc(pitch) <> pitch or (previous_pitch is not null and pitch <= previous_pitch) then return false; end if;
        previous_pitch := pitch;
      end loop;
    end if;
  end loop;
  return public.brodle_valid_triplets(notes) and public.brodle_valid_expressions(notes,true);
end $$;
create or replace function public.brodle_valid_progress(target_notes integer[], progress jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare part jsonb; note jsonb; item jsonb; position bigint; attempt_count integer;
  selected numeric; pitch numeric; ids jsonb := '{}'::jsonb; attempt_id text;
  hints numeric; used numeric; hint_index integer;
begin
  if target_notes is null or coalesce(array_ndims(target_notes),0) <> 1
    or array_lower(target_notes,1) <> 1 or cardinality(target_notes) not between 1 and 1024
    or exists(select 1 from unnest(target_notes) n where n is null or n not between 0 and 127) then return false; end if;
  if jsonb_typeof(progress) is distinct from 'object' or pg_column_size(progress) > 1048576
    or jsonb_typeof(progress->'attempts') is distinct from 'array'
    or jsonb_typeof(progress->'attemptIds') is distinct from 'array'
    or jsonb_typeof(progress->'guess') is distinct from 'array'
    or jsonb_typeof(progress->'selectedAttempt') is distinct from 'number' then return false; end if;
  if progress ? 'songHintUsed' and jsonb_typeof(progress->'songHintUsed') <> 'boolean' then return false; end if;
  attempt_count := jsonb_array_length(progress->'attempts');
  if jsonb_array_length(progress->'attemptIds') <> attempt_count then return false; end if;
  selected := (progress->>'selectedAttempt')::numeric;
  if selected <> trunc(selected) or selected < 0 or selected >= greatest(1,attempt_count) then return false; end if;
  if jsonb_typeof(coalesce(progress->'hintsUsed','0'::jsonb)) <> 'number' then return false; end if;
  hints := coalesce((progress->>'hintsUsed')::numeric,0);
  if hints <> trunc(hints) or hints < 0 or hints > cardinality(target_notes)/2 then return false; end if;
  if progress ? 'attemptHints' then
    if jsonb_typeof(progress->'attemptHints') <> 'array' then return false; end if;
    if jsonb_array_length(progress->'attemptHints') <> attempt_count then return false; end if;
  end if;
  for item in select value from jsonb_array_elements(progress->'attemptIds') loop
    if jsonb_typeof(item) <> 'string' then return false; end if;
    attempt_id := item #>> '{}';
    if char_length(attempt_id) not between 1 and 1500 or attempt_id !~ '^[A-Za-z0-9:-]+$' or ids ? attempt_id then return false; end if;
    ids := ids || jsonb_build_object(attempt_id,true);
  end loop;
  for part,position in select value,ordinality from jsonb_array_elements((progress->'attempts') || jsonb_build_array(progress->'guess')) with ordinality loop
    if jsonb_typeof(part) <> 'array' then return false; end if;
    if (position <= attempt_count and jsonb_array_length(part) <> cardinality(target_notes))
      or jsonb_array_length(part) > cardinality(target_notes) then return false; end if;
    for note in select value from jsonb_array_elements(part) loop
      if jsonb_typeof(note) <> 'number' then return false; end if;
      pitch := note::text::numeric;
      if pitch <> trunc(pitch) or pitch not between 0 and 127 then return false; end if;
    end loop;
    if position <= attempt_count then
      item := coalesce(progress->'attemptHints'->(position::integer-1),'0'::jsonb);
      if jsonb_typeof(item) <> 'number' then return false; end if;
      used := item::text::numeric;
      if used <> trunc(used) or used < 0 or used > hints then return false; end if;
    else
      used := case when jsonb_array_length(part) = 0 then 0 else hints end;
      if jsonb_array_length(part) > 0 and jsonb_array_length(part) < used then return false; end if;
    end if;
    for hint_index in 0..used::integer-1 loop
      if (part->>hint_index)::integer is distinct from target_notes[hint_index+1] then return false; end if;
    end loop;
  end loop;
  return true;
end $$;

notify pgrst, 'reload schema';
commit;
