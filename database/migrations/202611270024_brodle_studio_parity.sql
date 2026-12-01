-- Full Studio musical compatibility. Existing melodies and snapshots stay intact.
begin;

create or replace function public.brodle_valid_time_signature(value text) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if value is null or value !~ '^([1-9]|[12][0-9]|3[0-2])/(1|2|4|8|16|32)$' then return false; end if;
  return true;
end $$;
create or replace function public.brodle_valid_tempo_beat(value jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if value is null then return true; end if;
  if jsonb_typeof(value) is distinct from 'object' then return false; end if;
  return coalesce(value->>'duration' in ('sixteenth','eighth','quarter','half','whole')
    and jsonb_typeof(value->'dotted')='boolean' and value ? 'duration' and value ? 'dotted'
    and value-'duration'-'dotted'='{}'::jsonb,false);
end $$;
create or replace function public.brodle_valid_triplets(notes jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare step jsonb; t jsonb; expected integer:=1; size integer; ratio integer; pos numeric;
  duration numeric; written numeric; elapsed numeric:=0; kind text; group_id text; group_size integer; group_ratio integer; seen jsonb:='{}'::jsonb;
begin
  if jsonb_typeof(notes) is distinct from 'array' then return false; end if;
  for step in select value from jsonb_array_elements(notes) loop
    if jsonb_typeof(step) is distinct from 'object' or jsonb_typeof(step->'beats') is distinct from 'number' then return false; end if;
    written:=(step->>'beats')::numeric;
    if step ? 'tuplet' then
      t:=step->'tuplet';
      if step ? 'triplet' or jsonb_typeof(t) is distinct from 'object' or jsonb_typeof(t->'id') is distinct from 'string'
        or char_length(t->>'id') not between 1 and 80 or t->>'id' !~ '^[A-Za-z0-9_.:-]+$'
        or jsonb_typeof(t->'count') is distinct from 'number' or jsonb_typeof(t->'inTimeOf') is distinct from 'number'
        or jsonb_typeof(t->'index') is distinct from 'number' or written not in (.25,.5,1,2,4) then return false; end if;
      if (t->>'count')::numeric not in (2,3,4,5,6,7,8) then return false; end if;
      size:=(t->>'count')::integer;
      ratio:=case size when 2 then 3 when 3 then 2 when 4 then 3 when 5 then 4 when 6 then 4 when 7 then 4 when 8 then 6 end;
      if (t->>'inTimeOf')::numeric<>ratio or (t->>'index')::numeric<>expected then return false; end if;
      if expected=1 then
        if seen ? (t->>'id') then return false; end if;
        seen:=seen||jsonb_build_object(t->>'id',true);group_id:=t->>'id';duration:=written;kind:='tuplet';group_size:=size;group_ratio:=ratio;
      elsif kind is distinct from 'tuplet' or group_id<>t->>'id' or duration<>written or group_size<>size or group_ratio<>ratio then return false; end if;
      -- Every member shares the first member's complete ratio.
      elapsed:=elapsed+written*6720*ratio/size;
      expected:=case when expected=size then 1 else expected+1 end;
      if expected=1 then kind:=null; end if;
    elsif step ? 'triplet' then
      if kind='tuplet' or jsonb_typeof(step->'triplet') is distinct from 'number' then return false; end if;
      pos:=(step->>'triplet')::numeric;
      if pos<>expected or pos not in (1,2,3) or written not in (.5,1) then return false; end if;
      if expected=1 then if mod(elapsed,280)<>0 then return false; end if;duration:=written;kind:='triplet';
      elsif duration<>written then return false; end if;
      elapsed:=elapsed+written*4480;expected:=case when pos=3 then 1 else expected+1 end;
      if expected=1 then kind:=null; end if;
    else
      if expected<>1 then return false; end if;
      elapsed:=elapsed+written*6720;
    end if;
  end loop;
  return expected=1;
end $$;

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
        or step->'beats' is distinct from '0.5'::jsonb or step ? 'triplet' or step ? 'tuplet' then return false; end if;
      if step->>'swing' = 'long' and (mod(elapsed,6720) <> 0 or following->>'swing' is distinct from 'short') then return false; end if;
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
    -- Multiply before division to keep complete groups exactly on beat boundaries.
    elapsed := elapsed + (step->>'beats')::numeric * 6720
      * case when step ? 'tuplet' then (step#>>'{tuplet,inTimeOf}')::numeric when step ? 'triplet' then 2 else 1 end
      / case when step ? 'tuplet' then (step#>>'{tuplet,count}')::numeric when step ? 'triplet' then 3 else 1 end;
  end loop;
  return true;
end $$;


create function public.brodle_valid_extra_parts(parts jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare part jsonb;
begin
  if parts is null then return true; end if;
  if jsonb_typeof(parts) is distinct from 'array' then return false; end if;
  if jsonb_array_length(parts)>2 then return false; end if;
  for part in select value from jsonb_array_elements(parts) loop
    if jsonb_typeof(part) is distinct from 'object' or part->>'clef' is null or part->>'clef' not in ('treble','bass','alto','tenor')
      or not public.brodle_valid_victory_notes(part->'notes') then return false; end if;
  end loop;
  return true;
end $$;
alter table public.brodle_melodies
  drop constraint brodle_melodies_bpm_check,
  drop constraint brodle_melodies_final_bpm_check,
  drop constraint brodle_melodies_time_signature_check,
  drop constraint brodle_melodies_final_clef_check,
  drop constraint brodle_melodies_final_bass_clef_check,
  alter column bpm type numeric using bpm::numeric,
  alter column final_bpm type numeric using final_bpm::numeric,
  add constraint brodle_melodies_bpm_check check(bpm between 5 and 2400),
  add constraint brodle_melodies_final_bpm_check check(final_bpm between 5 and 2400),
  add constraint brodle_melodies_time_signature_check check(public.brodle_valid_time_signature(time_signature)),
  add constraint brodle_melodies_final_clef_check check(final_clef in ('treble','bass','alto','tenor')),
  add constraint brodle_melodies_final_bass_clef_check check(final_bass_clef in ('treble','bass','alto','tenor')),
  add column final_extra_parts jsonb check(public.brodle_valid_extra_parts(final_extra_parts)),
  add column final_time_signature text check(final_time_signature is null or public.brodle_valid_time_signature(final_time_signature)),
  add column tempo_beat jsonb check(public.brodle_valid_tempo_beat(tempo_beat)),
  add column final_tempo_beat jsonb check(public.brodle_valid_tempo_beat(final_tempo_beat));
grant insert(final_extra_parts,final_time_signature,tempo_beat,final_tempo_beat),
  update(final_extra_parts,final_time_signature,tempo_beat,final_tempo_beat) on public.brodle_melodies to authenticated;
revoke all on function public.brodle_valid_time_signature(text),public.brodle_valid_tempo_beat(jsonb),public.brodle_valid_extra_parts(jsonb) from public;
grant execute on function public.brodle_valid_time_signature(text),public.brodle_valid_tempo_beat(jsonb),public.brodle_valid_extra_parts(jsonb) to authenticated;

create or replace function public.save_brodle_studio(melody_id uuid, expected_updated_at timestamptz, content jsonb)
returns public.brodle_melodies language plpgsql security definer set search_path = '' as $$
declare m public.brodle_melodies; existing jsonb; field text;
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  if melody_id is null or jsonb_typeof(content) is distinct from 'object' or content->'studio_document' is null
    or not public.brodle_valid_studio_document(content->'studio_document') then raise check_violation; end if;
  -- Serialize first inserts too, including requests retried after a lost response.
  perform pg_advisory_xact_lock(hashtextextended(melody_id::text,0));
  select * into m from public.brodle_melodies where id = melody_id for update;
  if found then
    if m.created_by <> auth.uid() or m.status not in ('draft','rejected') then raise exception 'brodle_not_editable'; end if;
    existing := jsonb_build_object('title',m.title,'source',m.source,'hint',m.hint,'bpm',m.bpm,'key_signature',m.key_signature,
      'time_signature',m.time_signature,'final_bpm',m.final_bpm,'final_key_signature',m.final_key_signature,
      'notes',m.notes,'final_notes',m.final_notes,'final_bass_notes',m.final_bass_notes,'final_clef',m.final_clef,
      'final_bass_clef',m.final_bass_clef,'studio_document',m.studio_document);
    foreach field in array array['final_extra_parts','final_time_signature','tempo_beat','final_tempo_beat'] loop
      if content ? field then existing:=existing||jsonb_build_object(field,to_jsonb(m)->field); end if;
    end loop;
    if existing = content then return m; end if;
    if expected_updated_at is null or expected_updated_at <> m.updated_at then raise exception 'brodle_studio_conflict'; end if;
    update public.brodle_melodies set title=content->>'title',source=content->>'source',hint=content->>'hint',
      bpm=(content->>'bpm')::numeric,key_signature=content->>'key_signature',time_signature=content->>'time_signature',
      final_bpm=(content->>'final_bpm')::numeric,final_key_signature=content->>'final_key_signature',
      notes=content->'notes',final_notes=nullif(content->'final_notes','null'::jsonb),
      final_bass_notes=nullif(content->'final_bass_notes','null'::jsonb),final_clef=content->>'final_clef',final_bass_clef=content->>'final_bass_clef',
      final_extra_parts=nullif(content->'final_extra_parts','null'::jsonb),final_time_signature=content->>'final_time_signature',
      tempo_beat=nullif(content->'tempo_beat','null'::jsonb),final_tempo_beat=nullif(content->'final_tempo_beat','null'::jsonb),
      studio_document=content->'studio_document' where id=melody_id returning * into m;
  else
    if expected_updated_at is not null then raise exception 'brodle_not_found'; end if;
    insert into public.brodle_melodies(id,created_by,title,source,hint,bpm,key_signature,time_signature,final_bpm,final_key_signature,
      notes,final_notes,final_bass_notes,final_clef,final_bass_clef,studio_document,final_extra_parts,final_time_signature,tempo_beat,final_tempo_beat)
    values(melody_id,auth.uid(),content->>'title',content->>'source',content->>'hint',(content->>'bpm')::numeric,content->>'key_signature',content->>'time_signature',
      (content->>'final_bpm')::numeric,content->>'final_key_signature',content->'notes',nullif(content->'final_notes','null'::jsonb),
      nullif(content->'final_bass_notes','null'::jsonb),content->>'final_clef',content->>'final_bass_clef',content->'studio_document',nullif(content->'final_extra_parts','null'::jsonb),content->>'final_time_signature',
      nullif(content->'tempo_beat','null'::jsonb),nullif(content->'final_tempo_beat','null'::jsonb)) returning * into m;
  end if;
  return m;
end $$;


create or replace function public.schedule_brodle_melody(melody_id uuid, play_date date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare m public.brodle_melodies; result uuid; today date := (now() at time zone 'Europe/Lisbon')::date;
begin
  if not public.is_brodle_admin() then raise exception 'brodle_admin_required'; end if;
  if play_date is null or play_date < today then raise exception 'brodle_date_past'; end if;
  select * into m from public.brodle_melodies where id = melody_id for update;
  if not found then raise exception 'brodle_not_found'; end if;
  if not (m.status = 'approved' or (m.created_by = auth.uid() and m.status in ('draft','rejected'))) then raise exception 'brodle_not_approved'; end if;
  if length(btrim(m.title)) = 0 then raise exception 'brodle_title_required'; end if;
  if not exists(select 1 from jsonb_array_elements(m.notes) n where n->'midi' <> 'null'::jsonb) then raise exception 'brodle_notes_required'; end if;
  insert into public.brodle_daily_challenges(play_date, melody_id, scheduled_by, snapshot)
  values(play_date, m.id, auth.uid(), jsonb_build_object('title',m.title,'source',m.source,'hint',m.hint,
    'bpm',m.bpm,'key',m.key_signature,'timeSignature',m.time_signature,'melody',m.notes,
    'finalBpm',coalesce(m.final_bpm,m.bpm),'finalKey',coalesce(m.final_key_signature,m.key_signature),
    'finalMelody',coalesce(nullif(m.final_notes,'[]'::jsonb),m.notes),'author',m.author_username,
    'finalBass',coalesce(m.final_bass_notes,'[]'::jsonb),'finalClef',m.final_clef,'finalBassClef',m.final_bass_clef)||jsonb_strip_nulls(jsonb_build_object(
      'finalTimeSignature',m.final_time_signature,'tempoBeat',m.tempo_beat,'finalTempoBeat',m.final_tempo_beat))
      ||case when m.final_extra_parts is null then '{}'::jsonb else jsonb_build_object('finalExtraParts',m.final_extra_parts) end) returning id into result;
  if m.status <> 'approved' then update public.brodle_melodies set status = 'approved', reviewed_at = now() where id = m.id; end if;
  return result;
exception when unique_violation then raise exception 'brodle_date_taken';
end $$;

notify pgrst, 'reload schema';
commit;
