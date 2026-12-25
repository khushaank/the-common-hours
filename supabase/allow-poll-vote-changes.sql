-- Apply after reader-polls.sql. A reader can clear their own recorded choice.
begin;
set local lock_timeout = '5s';

create or replace function qmargin_b74_private.reader_poll(p_post uuid, p_poll jsonb, p_voter uuid, p_choice integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  current_poll jsonb;
  version text;
  selected integer;
  totals jsonb;
begin
  select poll into current_poll from public.qmargin_b74_posts
    where id = p_post and published;
  if current_poll is null or current_poll is distinct from p_poll or p_voter is null then
    return null;
  end if;
  version := md5(current_poll::text);
  if p_choice = 0 then
    delete from qmargin_b74_private.reader_poll_votes
      where post_id = p_post and poll_version = version and voter = p_voter;
  elsif p_choice is not null then
    if p_choice < 1 or p_choice > jsonb_array_length(current_poll->'options') then
      raise exception 'Invalid poll option' using errcode = '22023';
    end if;
    insert into qmargin_b74_private.reader_poll_votes (post_id, poll_version, voter, choice)
      values (p_post, version, p_voter, p_choice) on conflict do nothing;
  end if;
  select choice into selected from qmargin_b74_private.reader_poll_votes
    where post_id = p_post and poll_version = version and voter = p_voter;
  if not found and p_choice is distinct from 0 then return null; end if;
  select jsonb_agg(coalesce(v.total, 0) order by option.number) into totals
    from generate_series(1, jsonb_array_length(current_poll->'options')) option(number)
    left join (
      select choice, count(*) as total from qmargin_b74_private.reader_poll_votes
        where post_id = p_post and poll_version = version group by choice
    ) v on v.choice = option.number;
  return jsonb_build_object('choice', selected, 'counts', totals);
end;
$$;

notify pgrst, 'reload schema';
commit;
