-- Apply after reusable-carousels.sql.
begin;
set local lock_timeout = '5s';

grant insert (note_number), update (note_number) on public.qmargin_b74_posts to authenticated;

alter table public.qmargin_b74_posts drop constraint qmargin_b74_note_text_and_media,
  add constraint qmargin_b74_note_text_and_media check (
    not is_note or (
      btrim(regexp_replace(body, $pattern$(?s)\A(.*)\n\n<!-- common-hours-note-extras -->\n.*\Z$pattern$, '\1'), E' \t\n\r') <> ''
      or split_part(body, E'\n\n<!-- common-hours-note-extras -->\n', -1) ~ $pattern$(^|\n)!\[.*\]\((media|carousel):[a-f0-9-]{36}\)(\n|$)$pattern$
    )
  );

create or replace function qmargin_b74_private.organize_note()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  separator constant text := E'\n\n<!-- common-hours-note-extras -->\n';
  photo_pattern constant text := '^!\[(.*)\]\(media:([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})\)$';
  previous_number bigint;
  extras text;
  rest text;
  photo_count integer;
  gallery uuid;
begin
  if not new.is_note then
    new.note_number := null;
    return new;
  end if;
  if tg_op = 'UPDATE' then previous_number := old.note_number; end if;
  if not new.published then
    new.note_number := previous_number;
  else
    new.note_number := coalesce(new.note_number, previous_number);
    if new.note_number is distinct from previous_number or new.note_number is null then
      -- Serialize automatic assignments with explicit claims, including claims on future sequence numbers.
      perform pg_advisory_xact_lock(hashtextextended('qmargin_b74_private.note_numbers', 0));
      if new.note_number is null then
        loop
          new.note_number := nextval('qmargin_b74_private.note_numbers');
          exit when not exists (select 1 from public.qmargin_b74_posts where note_number = new.note_number);
        end loop;
      elsif new.note_number not between 1 and 9007199254740991 then
        raise exception 'Choose a positive note number within the supported range' using errcode = '22023';
      elsif exists (select 1 from public.qmargin_b74_posts where note_number = new.note_number) then
        raise exception 'This note number is already in use' using errcode = 'QN001';
      end if;
    end if;
  end if;

  if strpos(new.body, separator) = 0 then return new; end if;
  extras := split_part(new.body, separator, -1);
  select count(*) into photo_count from regexp_split_to_table(extras, E'\n') line where line ~ photo_pattern;
  if photo_count < 2 then return new; end if;
  if exists (
    select 1 from regexp_split_to_table(extras, E'\n') line
    cross join lateral (select regexp_match(line, photo_pattern) as parts) match
    where match.parts is not null and not exists (select 1 from public.qmargin_b74_media where id = match.parts[2]::uuid)
  ) then return new; end if;
  insert into public.qmargin_b74_carousels (title)
    values (coalesce(nullif(left(btrim(new.title), 180), ''), 'Note photos')) returning id into gallery;
  insert into public.qmargin_b74_carousel_photos (carousel_id, media_id, alt)
    select gallery, media.id, coalesce(nullif(left(btrim(match.parts[1], '"'), 200), ''), media.alt)
    from regexp_split_to_table(extras, E'\n') with ordinality line(markup, ordinal)
    cross join lateral (select regexp_match(line.markup, photo_pattern) as parts) match
    join public.qmargin_b74_media media on media.id = (match.parts[2])::uuid
    order by line.ordinal
    on conflict do nothing;
  select string_agg(line.markup, E'\n' order by ordinal) into rest
    from regexp_split_to_table(extras, E'\n') with ordinality line(markup, ordinal) where line.markup !~ photo_pattern;
  new.body := left(new.body, length(new.body) - length(extras)) ||
    '![carousel](carousel:' || gallery || ')' || case when rest is null then '' else E'\n' || rest end;
  return new;
end;
$$;

drop trigger qmargin_b74_organize_note on public.qmargin_b74_posts;
create trigger qmargin_b74_organize_note before insert or update of body, is_note, published, note_number on public.qmargin_b74_posts
  for each row execute function qmargin_b74_private.organize_note();

notify pgrst, 'reload schema';
commit;
