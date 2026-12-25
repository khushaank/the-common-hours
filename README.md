# The Common Hours

An independent journal by Ellis Vale.

For the security fixes and the Supabase SQL/deployment steps, see
[`SECURITY.md`](SECURITY.md). These changes require database and Edge Function
deployment before publishing the updated editor and reader.

[Read the journal](https://commonhours.qd.je/)

To enable file attachments and weekly photos on an existing site, run
`supabase/upgrade-writing-desk.sql` in the journal project's Supabase SQL Editor
before running the **Publish journal** workflow. For a new database, run
`supabase/install.sql` and `supabase/add-editorial-features.sql` first.

Run `supabase/add-image-library-and-traffic.sql` next to store alt text for new
uploads and enable the private traffic dashboard. Traffic counts begin when
the updated journal goes live.

Run `supabase/upgrade-editor-and-reading.sql` after the traffic upgrade to enable
cloud working drafts, media editing, body search, series, and private review links.
Review links expire after 24 hours. The RSS feed is rebuilt by **Publish journal**
on demand and every six hours while the GitHub Actions schedule is active.

Run `supabase/keep-entry-links.sql` to preserve links to published entries when
their slugs change. It starts with the slugs currently stored in the database.

Apply [`supabase/upgrade-desk-workflow.sql`](supabase/upgrade-desk-workflow.sql)
after the journal and security upgrades. It enables References, longer tag lists,
automatic series numbers, and deletion in Entries and Media. Apply
[`supabase/upgrade-private-drafts.sql`](supabase/upgrade-private-drafts.sql)
next to preserve comments when entries are removed and enable private preview links.

**Publish journal** also generates HTML for the journal, archive, series, photo
details, public entries with approved comments, and policies, plus `sitemap.xml`.
These pages can be read without
JavaScript. Legacy query links redirect in the browser; new links use separate
pages so search engines and link previews receive the right content. Public
links use extensionless addresses such as `/notes` and `/archive`; old `.html`
addresses still work. The archive has 15 entries per page and separate
pages for years, months, and topics, all browsable without JavaScript.
The Featured Photo slideshow, full-text search, comment submission, and the
contact form use JavaScript. The privacy page includes an email link.
The HTML copy refreshes with each workflow run, including the six-hour schedule.
Online readers wait for current entries before the journal shows them.
Unpublishing an entry, comment, or photo
also requires a successful **Publish journal** run to remove its HTML/image copy.
Published attachments are copied as binary downloads with their original link
labels as filenames. Only files readable with the public key and referenced by
published entries are included; private draft attachments stay in Supabase.
Removing a published attachment also requires a successful publishing run.
The journal saves its five latest published entries and pages you open for offline reading.
The offline screen lists saved articles, and each saved page opens at its original URL.
Live document requests revalidate the browser’s HTTP cache.

### Netlify setup

Connect the GitHub repository and choose branch `main`. Leave the base and
functions directories blank. Use `node build.mjs --clean-dist` as the build command,
`dist` as the publish directory, and Node.js 24. The included `netlify.toml`
sets the build command, output directory, and Node version. Netlify rebuilds
`dist` from scratch. The build emits route rewrites for clean URLs and the
site's response headers.

Add `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` as build variables using the
production Supabase project's URL and publishable key. The `PREVIEW_SUPABASE_*`
values are for local previews. Use the `.netlify.app` address to check the site
and Writing Desk before switching the custom domain. Use **Trigger deploy** in
Netlify to refresh static pages after changes made only in Supabase.

Run `node --test` for the rendering checks, `node build.mjs` to build, and
`node preview.mjs blog 8000 --built` to inspect the generated site locally.
Local previews use no backend by default. To test sign-in and writes, set
`PREVIEW_SUPABASE_URL` and `PREVIEW_SUPABASE_PUBLISHABLE_KEY` for your separate
test project. `--live` explicitly connects the preview to the production setup.

To read activity from the live Writing Desk, leave your signed-in live tab open,
run `node preview.mjs admin 8001 --activity`, and open
`http://127.0.0.1:8001/activity/` in the same browser. Approve the local log
on the first connection. If your browser blocks the connection window, select
**Use live sign-in**. The activity stays in that browser. The live connection
shares account verification and activity with the local page. It does not pass
your access token or refresh token. To record preview activity, sign in to the
preview Writing Desk using a configured test project. Add `--live` only when
you want the preview editor to use production data.

The Writing Desk opens on **Dashboard** by default. Section links such as
`#media` reopen that section when refreshed. **All entries** includes your saved
drafts. **Save draft** on a published entry creates a private copy with a
`/draft` suffix in the desk. Select **Generate preview link** to give someone
with the link access to that saved copy for up to 24 hours. Use **↑** and **↓**
to move through Entries and **Enter** to open the highlighted item. Refresh
restores the selected row or the open editor. The editor opens in editable
**Preview** mode. Use the toolbar toggle to switch to **Markdown** and the gear
beside the publish controls to open **Publish settings** over the writing area.
Leave the excerpt blank to generate it from the body when publishing. **Comments** shows
all comments, with Published and Pending filters; privacy requests stay in Inbox.

Dashboard uses the existing daily traffic totals and each entry’s publication
date. No new database migration is required for this layout.

**New note** opens the full-size, title-free editor. Notes can be saved as
drafts. Published notes appear at `/notes`
and keep their individual links. The Journal shows the three most recent notes
beside the latest articles.
Apply [`supabase/upgrade-notes-and-photos.sql`](supabase/upgrade-notes-and-photos.sql)
after the existing security and desk upgrades before deploying this version.
The upgrade enables publishing notes and retires the old editorial photo fields.
The **Reader prompt** field is still available in **Publish settings**.

Apply [the note media and search upgrade](supabase/upgrade-note-media-and-search.sql)
before publishing this version.
Type **@image** and press **Enter** to open the Media Library.
Type **/** in a note to find and attach a published article link.
Use Markdown for emphasis and external links. To create or reuse a carousel
from an article or Note, type **@carousel** and press **Enter**. The Media Library
also has a **New carousel** button. Open a carousel there to see its photo count,
resolutions, and members. **Remove from carousel** keeps the original photo in
Media. **Delete photo** removes it permanently when nothing else uses it.
Use **↑** and **↓** to reorder photos, or **Set cover** to pick the thumbnail
used in Media and for the carousel's public previews. The cover is independent
of the slide order. Changes to a carousel apply to every Note and article that
uses it.
Multiple individual photos attached to a Note become a carousel on publication.
Carousels have no app-imposed photo count limit and stop at the first and last
slide.
On the public site, **Alt + N** opens Notes and **Alt + O** opens the current
note. The left and right arrow keys work while the carousel has focus.

Apply [the reusable carousels upgrade](supabase/reusable-carousels.sql) before
deploying this version. It assigns existing public Notes a permanent number.
Apply [the carousel order and cover upgrade](supabase/carousel-order-and-cover.sql)
after that schema to enable those controls.
Apply [the expanded Note editor upgrade](supabase/expand-note-editor.sql) and
[the vacant note numbers upgrade](supabase/choose-vacant-note-number.sql)
before deploying the new editor. The second upgrade compacts existing numbers once.
For a new note, **Publish settings** offers vacant numbers below the assigned
number. Leave the selection blank to use the next number. A note's number is
fixed after its first publication.
After deploying the reader and Writing Desk, run [the existing photo
grouping script](supabase/group-existing-note-photos.sql) and publish again.
Article comments still use the existing moderation workflow.
Apply [the comment moderation upgrade](supabase/comment-moderation.sql) to
enable the **Ignored** state and exclude it from the pending queue.
Apply [the reader polls upgrade](supabase/reader-polls.sql) and then
[the entry stats upgrade](supabase/entry-stats.sql) before deploying the desk.
Poll questions and options are managed in **Publish settings**.
Use the stats button beside a published entry to see traffic, comments, and votes.

Before deploying the updated poll controls, apply
[`supabase/allow-poll-vote-changes.sql`](supabase/allow-poll-vote-changes.sql)
in the Supabase SQL Editor. Readers can then clear their recorded vote and choose
again; the change does not remove other readers' votes.

Apply [`supabase/upgrade-featured-photo.sql`](supabase/upgrade-featured-photo.sql)
after the Notes and live review upgrades. It carries the current homepage photos
over to the Featured Photo selection. In **Writing Desk → Photos**, upload or
choose images from **Media** to feature them. They stay on the homepage until
you unfeature them. Unfeatured photos stay in **Media**.

The confirmed sample cleanup and its optional undo are saved as
[`supabase/remove-confirmed-samples.sql`](supabase/remove-confirmed-samples.sql)
and [`supabase/restore-confirmed-samples.sql`](supabase/restore-confirmed-samples.sql).
The cleanup keeps a private database backup with no visitor or signed-in client
grants. It was applied on 16 November 2026: 68 sample entries, 32 sample photos,
and 57 attached comments were removed. Elephant, Love - the test, This shall pass,
and the five actual photo uploads remain. The read-only confirmation is saved in
[`supabase/verify-confirmed-samples.sql`](supabase/verify-confirmed-samples.sql).
Rerunning the content cleanup with its backup in place leaves content alone.
If the SQL Editor reported that `sample_cleanup_20261116` already exists, verify
the earlier cleanup and run only [`supabase/reset-sample-traffic.sql`](supabase/reset-sample-traffic.sql)
to back up and clear the remaining counters once. The counters have no sample
flag, so this clears all views and visits recorded before the first reset.
[`supabase/remove-sample-inbox.sql`](supabase/remove-sample-inbox.sql) backs up and
deletes requests submitted from the reserved `example.com` test domain.
Browser-only development previews contain no sample articles.

Original journal material and project code are reserved by their respective rights holders. Third-party files retain their accompanying licenses.

### Editor and media fixes (December 2026)

Run [`supabase/editor-media-security.sql`](supabase/editor-media-security.sql)
manually in the Supabase SQL Editor after the existing upgrades, including
`require-desk-mfa.sql`, `expand-note-editor.sql`, and `reader-polls.sql`, then
publish the updated site and Writing Desk together. The migration adds upload
timestamps and indexes, requires an MFA-verified admin for editor writes, and
allows published Notes to reference audio/files while keeping draft files
private. It is safe to rerun. The site owner reports applying this migration to the live project.
Existing images without historical timestamps cannot be put into an exact upload
order; the earliest known photo date is used where available. New uploads sort
newest first in both Media and the image picker.

In entries and Notes, use **Ctrl+F** (or **Cmd+F**) for Find and **Ctrl+H**
(or **Cmd+H**) for Find/Replace. Selected text fills Find automatically.
Search is literal, supports multiple lines, and offers case matching, previous/
next, Replace, and Replace all. **+** opens insertion choices for photos, audio,
files, book quotes, code, and other blocks. Images, videos, and audio use compact
rows with an explicit **Preview** button in the editor. Drag media rows or use
their arrow buttons to move them; Note photo/reference attachments can be reordered
within their groups. The fullscreen button expands the editor; **Esc** exits.
Long entry titles collapse to one line; click the title or pencil to see/edit it.

The first multiline paste into an empty, untitled article moves its first line
to Title and keeps the remaining rich text in the body. Image uploads ask for a
name and optional alt text; blank alt text uses the image name. Audio uploads
support MP3, M4A/AAC, WAV, Ogg/Opus, and FLAC up to the existing 25 MB file limit;
playback support depends on the reader's browser. Code blocks and book quotes
work in Notes as well as articles. Reader prompts and polls now appear in entry
details; the initial published HTML also includes their questions.

The Featured Photo waits behind a skeleton until the current server selection
and image are ready. Public image data is saved in a bounded browser cache and
localStorage when available. Reloads (including Ctrl+Shift+R) bypass the saved
image and check the server; ordinary visits may reuse the matching image for up
to a day. Private admin data and review media never enter this image cache.
