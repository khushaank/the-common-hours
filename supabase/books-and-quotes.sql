-- Apply after the writing desk and MFA upgrades, before deploying the updated desk.
begin;
set local lock_timeout = '5s';
create table if not exists public.qmargin_b74_books (
  id uuid primary key default gen_random_uuid(),
  title text not null default '' check (char_length(title) <= 200),
  author text not null default '' check (char_length(author) <= 200),
  cover_id uuid,
  quotes jsonb not null default '[]'::jsonb check (jsonb_typeof(quotes) = 'array' and pg_column_size(quotes) <= 500000),
  updated_at timestamptz not null default now()
);
alter table public.qmargin_b74_books enable row level security;
revoke all on public.qmargin_b74_books from public, anon, authenticated;
grant select, insert, update, delete on public.qmargin_b74_books to authenticated;
drop policy if exists qmargin_b74_admin_books on public.qmargin_b74_books;
create policy qmargin_b74_admin_books on public.qmargin_b74_books for all to authenticated
  using ((select exists (select 1 from public.qmargin_b74_admins)))
  with check ((select exists (select 1 from public.qmargin_b74_admins)));
notify pgrst, 'reload schema';
commit;
