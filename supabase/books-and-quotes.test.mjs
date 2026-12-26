import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("books are private to MFA-verified desk admins and optional fields can be empty", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create table public.qmargin_b74_admins (user_id text);
      grant select on public.qmargin_b74_admins to authenticated;
      alter table public.qmargin_b74_admins enable row level security;
      create policy verified_admin on public.qmargin_b74_admins to authenticated
        using (user_id = current_setting('test.actor', true) and current_setting('test.aal', true) = 'aal2');
      insert into public.qmargin_b74_admins values ('editor');`);
    const sql = await readFile(new URL('./books-and-quotes.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    await db.exec(`set role authenticated; set test.actor = 'editor'; set test.aal = 'aal2';`);
    await db.exec(`insert into public.qmargin_b74_books default values;
      insert into public.qmargin_b74_books (title, author, quotes) values ('Book', 'Author', '["First quote", "Second quote"]');`);
    assert.equal((await db.query('select * from public.qmargin_b74_books')).rows.length, 2);
    await assert.rejects(db.exec(`insert into public.qmargin_b74_books (quotes) values ('{}');`));
    await db.exec(`set test.aal = 'aal1';`);
    assert.equal((await db.query('select * from public.qmargin_b74_books')).rows.length, 0);
    await assert.rejects(db.exec('insert into public.qmargin_b74_books default values'));
    await db.exec('reset role; set role anon;');
    await assert.rejects(db.exec('select * from public.qmargin_b74_books'));
  } finally { await db.close(); }
});
