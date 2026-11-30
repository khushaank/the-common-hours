-- Apply after expand-note-editor.sql. The first application compacts existing numbers.
begin;
set local lock_timeout = '5s';
lock table public.qmargin_b74_posts in access exclusive mode;

do $$
begin
  if to_regprocedure('qmargin_b74_private.next_note_number()') is not null then return; end if;

  create temporary table compact_note_numbers on commit drop as
    select id, row_number() over (order by published desc, published_on, id) as number
    from public.qmargin_b74_posts where is_note and (published or note_number is not null);

  alter table public.qmargin_b74_posts disable trigger qmargin_b74_organize_note;
  update public.qmargin_b74_posts post set note_number = null
    from compact_note_numbers target where post.id = target.id and post.note_number is not null;
  update public.qmargin_b74_posts post set note_number = target.number
    from compact_note_numbers target where post.id = target.id;
  alter table public.qmargin_b74_posts enable trigger qmargin_b74_organize_note;
end;
$$;

create or replace function qmargin_b74_private.next_note_number()
returns bigint language sql stable set search_path = '' as $$
  select coalesce(max(note_number), 0) + 1 from public.qmargin_b74_posts;
$$;
revoke all on function qmargin_b74_private.next_note_number() from public, anon, authenticated;

create or replace function qmargin_b74_private.organize_note()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  separator constant text := E'\n\n<!-- common-hours-note-extras -->\n';
  photo_pattern constant text := '^!\[(.*)\]\(media:([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})\)$';
  previous_number bigint;
  next_number bigint;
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
  if previous_number is not null then
    if new.note_number is not null and new.note_number <> previous_number then
      raise exception 'The assigned note number is fixed' using errcode = 'QN002';
    end if;
    new.note_number := previous_number;
  elsif not new.published then
    new.note_number := null;
  else
    perform pg_advisory_xact_lock(hashtextextended('qmargin_b74_private.note_numbers', 0));
    next_number := qmargin_b74_private.next_note_number();
    new.note_number := coalesce(new.note_number, next_number);
    if new.note_number not between 1 and next_number then
      raise exception 'Choose the assigned number or a vacant number below it' using errcode = '22023';
    elsif exists (select 1 from public.qmargin_b74_posts where note_number = new.note_number) then
      raise exception 'This note number is already in use' using errcode = 'QN001';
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

commit;
