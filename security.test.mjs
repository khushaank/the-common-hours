import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { reviewAttachment } from "./supabase/functions/review-attachment/handler.mjs";
import { securityHeaders } from "./site-config.mjs";
import { renderMarkup } from "./shared/rich.js";

const id = "12345678-1234-1234-1234-123456789abc";
const token = "a".repeat(64);
const env = { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "server-only-secret" };
const download = body => new Request("https://example.test/review-attachment", {
  method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
});

test("review downloads validate input before accessing privileged APIs", async () => {
  const send = () => { throw new Error("Unexpected network request"); };
  for (const input of ["{", "null", { token, id: "../private" }, { token: "bad", id }]) {
    assert.equal((await reviewAttachment(download(input), env, send)).status, 400);
  }
  assert.equal((await reviewAttachment(download(" ".repeat(1025)), env, send)).status, 413);
  assert.equal((await reviewAttachment(new Request("https://example.test"), env, send)).status, 405);
  assert.equal((await reviewAttachment(new Request("https://example.test", { method: "OPTIONS" }), env, send)).status, 204);
});

test("expired, revoked, unrelated, and failed review checks fail closed", async () => {
  for (const result of [() => Response.json(false), () => new Response("failed", { status: 500 }), () => { throw new Error(); }]) {
    let calls = 0;
    const response = await reviewAttachment(download({ token, id }), env, async () => { calls++; return result(); });
    assert.ok([404, 503].includes(response.status));
    assert.equal(calls, 1);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.doesNotMatch(await response.text(), /server-only-secret/);
  }
});

test("downloads stream bytes, recheck access, and disclose no storage URL or credential", async () => {
  for (const stillAllowed of [true, false]) {
    const calls = [];
    const response = await reviewAttachment(download({ token, id }), env, async (url, options) => {
      calls.push({ url, options });
      if (calls.length === 2) return new Response("private file bytes", { headers: { "Set-Cookie": "internal=secret" } });
      return Response.json(calls.length === 1 || stillAllowed);
    });
    assert.equal(calls.length, 3);
    assert.equal(calls[1].url, env.SUPABASE_URL + "/storage/v1/object/authenticated/qmargin-b74-attachments/" + id);
    assert.equal(calls[0].options.headers.Authorization, "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY);
    assert.deepEqual(JSON.parse(calls[0].options.body), { p_token: token, p_file: id });
    assert.equal(response.status, stillAllowed ? 200 : 404);
    assert.equal(response.headers.get("Set-Cookie"), null);
    assert.equal(response.headers.get("Location"), null);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    if (stillAllowed) assert.equal(await response.text(), "private file bytes");
  }
});

test("a failed authorization recheck cancels the upstream file stream", async () => {
  for (const authorization of [Response.json(false), new Response(null, { status: 503 })]) {
    let cancelled = false;
    const stream = new ReadableStream({ cancel() { cancelled = true; } });
    const replies = [Response.json(true), new Response(stream), authorization];
    const response = await reviewAttachment(download({ token, id }), env, async () => replies.shift());
    assert.equal(response.status, authorization.ok ? 404 : 503);
    assert.equal(cancelled, true);
  }
});

test("preview sends security headers and defaults to a disconnected sandbox", async t => {
  const child = spawn(process.execPath, ["preview.mjs", "admin", "0"], { cwd: import.meta.dirname,
    env: { ...process.env, SUPABASE_URL: "https://production.example", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
      PREVIEW_SUPABASE_URL: "", PREVIEW_SUPABASE_PUBLISHABLE_KEY: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  t.after(async () => { child.kill(); if (child.exitCode === null) await once(child, "exit"); });
  const address = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.stderr.once("data", bytes => reject(new Error(bytes.toString())));
    child.stdout.once("data", bytes => resolve(bytes.toString().trim()));
  });
  for (const path of ["logo.png", "does-not-exist", "activity/", "activity-record.js", "activity-auth.html"]) {
    const response = await fetch(new URL(path, address));
    assert.equal(response.status, path === "logo.png" ? 200 : 404);
    for (const [name, value] of Object.entries(securityHeaders)) assert.equal(response.headers.get(name), value);
    await response.arrayBuffer();
  }
  const config = await fetch(new URL("config.js", address)).then(response => response.text());
  assert.match(config, /export const url = ""/);
  assert.doesNotMatch(config, /production\.example|sb_publishable_fixture/);
});

test("the local activity page is opt-in and the preview serves only its named files", async t => {
  const child = spawn(process.execPath, ["preview.mjs", "admin", "0", "--activity"], { cwd: import.meta.dirname,
    env: { ...process.env, PREVIEW_SUPABASE_URL: "", PREVIEW_SUPABASE_PUBLISHABLE_KEY: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  t.after(async () => { child.kill(); if (child.exitCode === null) await once(child, "exit"); });
  const address = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.stderr.once("data", bytes => reject(new Error(bytes.toString())));
    child.stdout.once("data", bytes => resolve(bytes.toString().trim()));
  });
  const get = path => fetch(new URL(path, address));
  const [desk, log, files] = await Promise.all([get(""), get("activity/"), get("local-activity/store.js")]);
  const deskHtml = await desk.text();
  assert.match(deskHtml, /<html lang="en" data-activity-preview>/);
  assert.doesNotMatch(deskHtml, /href="\/activity/);
  assert.equal(log.status, 200);
  assert.equal(log.headers.get("cache-control"), "no-store");
  assert.match(await log.text(), /id="activity-list"[^>]* hidden/);
  assert.equal(files.status, 404);
  await files.text();
});

test("the live activity connection requires the localhost opener and first-use approval", async () => {
  const script = (await readFile(new URL("./admin/activity-auth.js", import.meta.url), "utf8"))
    .replace(/^import[\s\S]+?from ".\/config\.js";\s*/, "");
  const liveOrigin = "https://commonhours.qd.je";
  const localOrigin = "http://127.0.0.1:8001";
  const proof = { user: "user", expires: Date.now() + 60_000 };
  const messages = [];
  const store = new Map();
  const rows = [{ at: new Date().toISOString(), action: "Saved cloud draft" }];
  const listeners = new Map();
  const approval = { hidden: true, addEventListener: (_, callback) => listeners.set("approve", callback) };
  let promptReady;
  const prompted = new Promise(resolve => { promptReady = resolve; });
  const opener = { postMessage(data, target) {
    messages.push({ data, target });
    if (data.type === "activity-approval") promptReady();
  } };
  let verified = 0;
  runInNewContext(script, {
    url: "https://project.example", liveOrigin, localOrigin, activityId: value => typeof value === "string",
    location: { origin: liveOrigin, hash: "#connection" },
    window: { opener, addEventListener: (event, callback) => listeners.set(event, callback),
      removeEventListener: event => listeners.delete(event), close() {} },
    document: { querySelector: selector => selector === "#approve-activity" ? approval : {} },
    localStorage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) },
    deskSession: () => ({ token: "verified-only-on-live" }),
    verifyActivitySession: async () => { verified++; return proof; },
    activityDatabase: async () => ({ close() {} }), readActivity: async () => rows,
  });
  const data = { type: "activity-connect", id: "connection", pairing: "browser-pairing" };
  const receive = listeners.get("message");
  receive({ origin: "https://other.example", source: opener, data });
  receive({ origin: localOrigin, source: {}, data });
  receive({ origin: localOrigin, source: opener, data: { ...data, id: "old-connection" } });
  assert.equal(verified, 0);
  receive({ origin: localOrigin, source: opener, data });
  await prompted;
  assert.equal(approval.hidden, false);
  assert.deepEqual(messages.map(message => message.data.type), ["activity-ready", "activity-approval"]);
  await listeners.get("approve")();
  assert.equal(verified, 2);
  assert.equal(messages.at(-1).data.rows, rows);
  assert.ok(messages.every(message => message.target === localOrigin));
  assert.doesNotMatch(JSON.stringify(messages), /verified-only-on-live/);
});

test("desk shares draft reviews through the review RPC without signed Storage URLs", async () => {
  const editor = await readFile(new URL("./admin/desk.js", import.meta.url), "utf8");
  assert.doesNotMatch(editor, /setupReviewLinks|review-links\.js|expiresIn|signedURL|object\/sign/);
  assert.match(editor, /adminRpc\("create_draft_preview"/);
  assert.match(editor, /url\.hash = token/);
  const reader = await readFile(new URL("./blog/reading.js", import.meta.url), "utf8");
  assert.match(reader, /\/functions\/v1\/review-attachment/);
  assert.doesNotMatch(reader, /draft\.files|object\/sign/);
});

test("article markup cannot inject scripts, handlers, frames, or executable URLs", () => {
  for (const input of [
    '<script>alert(1)</script>', '<img src=x onerror="alert(1)">', '<svg onload="alert(1)"></svg>',
    '<iframe src="https://attacker.invalid"></iframe>', '[click](javascript:alert(1))',
    '[click](jav&#x61;script:alert(1))', '[click](data:text/html;base64,PHNjcmlwdD4=)',
    '![" onerror="alert(1)](media:12345678-1234-1234-1234-123456789abc)',
    '![caption](media:12345678-1234-1234-1234-123456789abc "<img src=x onerror=alert(1)>")',
    '^[<script>alert(1)</script>]',
  ]) {
    const html = renderMarkup(input);
    assert.doesNotMatch(html, /<(?:script|iframe|svg|object|embed)\b/i);
    for (const tag of html.match(/<[^>]+>/g) || []) {
      assert.doesNotMatch(tag.replace(/"[^"]*"|'[^']*'/g, '""'), /\son(?:error|load|click)\s*=/i);
    }
    assert.doesNotMatch(html, /(?:href|src)="(?:javascript|data|vbscript):/i);
  }
});

test("the desk refuses to expose its UI inside a frame", async () => {
  const source = await readFile(new URL("./admin/desk.js", import.meta.url), "utf8");
  const guard = source.slice(source.indexOf("if (window.top"), source.indexOf("const login ="));
  let cleared = false;
  assert.throws(() => runInNewContext(guard, { window: { top: {}, self: {} }, document: { body: { replaceChildren() { cleared = true; } } } }), /Open the writing desk directly/);
  assert.equal(cleared, true);
  const sameWindow = {};
  assert.doesNotThrow(() => runInNewContext(guard, { window: { top: sameWindow, self: sameWindow } }));
});
