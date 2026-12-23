import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("editor migration requires an enrolled admin for writes and keeps draft audio private", async () => {
  const db = new PGlite();
  const admin = '11111111-1111-4111-a111-111111111111';
  const reader = '22222222-2222-4222-a222-222222222222';
  const audio = '33333333-3333-4333-a333-333333333333';
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth; create schema storage; create schema qmargin_b74_private;
      grant usage on schema auth, storage, qmargin_b74_private to anon, authenticated;
      create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt',true)::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
      create function storage.allow_any_operation(text[]) returns boolean language sql as $$ select true $$;
      create table public.qmargin_b74_admins (user_id uuid);
      insert into public.qmargin_b74_admins values ('${admin}');
      alter table public.qmargin_b74_admins enable row level security;
      grant select on public.qmargin_b74_admins to authenticated;
      create policy own_admin on public.qmargin_b74_admins for select to authenticated using (user_id=auth.uid() and auth.jwt()->>'aal'='aal2');
      create table public.qmargin_b74_posts (id uuid default gen_random_uuid(), published boolean, is_note boolean, body text);
      create table public.qmargin_b74_media (id uuid primary key);
      create table public.qmargin_b74_carousels (id uuid primary key);
      create table public.qmargin_b74_weekly_photos (media_id uuid, created_at timestamptz);
      create table storage.objects (name text, bucket_id text);
      alter table storage.objects enable row level security;
      grant select on public.qmargin_b74_posts to anon, authenticated;
      alter table public.qmargin_b74_posts enable row level security;
      create policy published on public.qmargin_b74_posts for select using (published);
      -- A permissive legacy write policy must not defeat the new restrictive guard.
      create policy legacy_writes on public.qmargin_b74_posts for all to authenticated using (true) with check (true);
      grant insert, update, delete on public.qmargin_b74_posts to authenticated;
      grant select, insert, update, delete on storage.objects to authenticated;
      grant select on storage.objects to anon;
      create policy legacy_upload on storage.objects for all to authenticated using (true) with check (true);
      create policy qmargin_b74_public_read_attachments on storage.objects for select to anon using (false);
    `);
    const sql = await readFile(new URL('./editor-media-security.sql', import.meta.url), 'utf8');
    await db.exec(sql); await db.exec(sql);
    const as = async (role, sub, aal) => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt',$1,false)", [JSON.stringify({sub, aal})]);
      await db.exec('set role ' + role);
    };
    for (const [user, aal] of [[reader,'aal2'],[admin,'aal1']]) {
      await as('authenticated',user,aal);
      await assert.rejects(db.exec("insert into public.qmargin_b74_posts(published,is_note,body) values(false,true,'Private')"),{code:'42501'});
      await assert.rejects(db.query("insert into storage.objects values($1,'qmargin-b74-attachments')",[audio]),{code:'42501'});
    }
    await as('authenticated',admin,'aal2');
    await db.query("insert into public.qmargin_b74_posts(published,is_note,body) values(false,true,$1)",['::audio [voice.mp3](attachment:'+audio+')']);
    await db.query("insert into storage.objects values($1,'qmargin-b74-attachments')",[audio]);
    await as('anon',reader,'aal1');
    assert.equal((await db.query('select * from storage.objects')).rows.length,0);
    await as('authenticated',admin,'aal2');
    await db.exec('update public.qmargin_b74_posts set published=true');
    await as('anon',reader,'aal1');
    assert.equal((await db.query('select * from storage.objects')).rows.length,1);
    await assert.rejects(db.exec('delete from public.qmargin_b74_posts'),{code:'42501'});
    await as('authenticated',reader,'aal2');
    await db.exec('update public.qmargin_b74_posts set published=false');
    await db.exec('reset role');
    assert.equal((await db.query('select published from public.qmargin_b74_posts')).rows[0].published,true);
  } finally { await db.close(); }
});
