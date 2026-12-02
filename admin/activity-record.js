import { url } from "./config.js";
import { activityChannel, activityDatabase, activityId, deskSession, liveOrigin } from "./activity-store.js";

const screens = {
  "entries-panel": "Entries", "compose-panel": "Editor", "site-panel": "Featured Photo", "media-panel": "Media",
  "references-panel": "References", "stats-panel": "Dashboard", "entry-stats-panel": "Entry stats",
  "comments-panel": "Comments", "inbox-panel": "Inbox",
};
const tables = {
  posts: "Entries", working_drafts: "Cloud drafts", comments: "Comments", references: "References",
  media: "Images", asset_details: "Media details", weekly_photos: "Featured photos", photos: "Archived photos",
  carousels: "Carousels", carousel_photos: "Carousel photos", privacy_requests: "Privacy requests",
  poll_votes: "Poll votes",
};
const procedures = {
  save_asset: "Save media details", delete_image: "Delete image", create_draft_preview: "Create draft review link",
  delete_carousel_photo: "Remove photo from carousel", move_carousel_photo: "Reorder carousel photos",
  entry_stats: "Load entry stats",
};
const notices = new Map([
  ["Draft saved.", "Saved cloud draft"], ["Cloud draft restored.", "Cleared device edits and restored cloud draft"],
  ["Published version restored.", "Cleared device edits and restored published entry"],
  ["Saved entry restored.", "Cleared device edits and restored saved entry"],
  ["Entry deleted.", "Deleted entry or draft"], ["Privacy request deleted.", "Deleted privacy request"],
  ["Check the highlighted fields.", "Publish validation flagged fields"],
  ["Entry published.", "Published entry"], ["Note published.", "Published note"],
  ["Entry published. The draft copy is still in Entries.", "Published entry and kept draft copy"],
  ["Note published. The draft copy is still in Entries.", "Published note and kept draft copy"],
]);

let database;
let screen;
let editorAddress;
const lastEdit = new Map();

function record(action, result = "", target = database) {
  if (!target || !action) return;
  const row = { at: new Date().toISOString(), action, result };
  void target.then(db => {
    db.transaction("events", "readwrite").objectStore("events").add(row);
  }).catch(() => { /* Local storage errors must never interrupt the desk. */ });
}

function watchDesk() {
  if (!document.body.classList.contains("desk-open")) {
    if (database) record("Closed Writing Desk session");
    database = screen = editorAddress = undefined;
    lastEdit.clear();
    return;
  }
  if (!database) {
    const session = deskSession();
    if (!session) return;
    database = activityDatabase(session.user);
    record("Opened signed-in Writing Desk");
  }
  const panel = document.querySelector("[data-desk-panel]:not([hidden])")?.id;
  const name = panel === "entries-panel" && location.hash === "#notes" ? "Notes" : screens[panel];
  if (panel === "compose-panel") {
    if (screen !== name || editorAddress !== location.search) {
      const params = new URLSearchParams(location.search);
      record(params.has("compose") ? "Opened local composition" : params.has("draft") ? "Opened cloud draft" : "Opened saved entry");
      editorAddress = location.search;
      lastEdit.clear();
    }
  } else if (name && screen !== name) {
    record("Opened " + name);
  }
  screen = name;
}

export function enableActivityApproval(verify) {
  if (location.origin !== liveOrigin || typeof BroadcastChannel !== "function") return;
  const channel = new BroadcastChannel(activityChannel);
  channel.addEventListener("message", async ({ data }) => {
    if (data?.type !== "check" || !activityId(data.id) || !database) return;
    try {
      const proof = await verify();
      if (proof) channel.postMessage({ type: "verified", id: data.id, ...proof });
    } catch { /* The viewer can retry when the account is available. */ }
  });
}

function requestAction(resource, options) {
  if (typeof resource !== "string" || !url) return;
  const endpoint = new URL(resource, location.href);
  if (endpoint.origin !== url) return;
  const method = options?.method || "GET";
  const path = endpoint.pathname;
  if (path.startsWith("/rest/v1/rpc/qmargin_b74_")) {
    const name = path.slice("/rest/v1/rpc/qmargin_b74_".length);
    if (Object.hasOwn(procedures, name)) return procedures[name];
    return;
  }
  if (path.startsWith("/storage/v1/object/") && /\/qmargin-b74-attachments(?:\/|$)/.test(path)) {
    if (path.startsWith("/storage/v1/object/list/")) return "List attachments";
    return { GET: "Download attachment", POST: "Upload attachment", DELETE: "Remove attachment" }[method];
  }
  if (!path.startsWith("/rest/v1/qmargin_b74_")) return;
  const table = tables[path.slice("/rest/v1/qmargin_b74_".length)];
  const operation = { GET: "Read", HEAD: "Count", POST: "Save", PATCH: "Update", DELETE: "Remove" }[method];
  if (typeof table === "string" && operation) return operation + " · " + table;
}

const fetchRequest = window.fetch;
window.fetch = async function (resource, options) {
  const target = database;
  let action;
  if (target) {
    try { action = requestAction(resource, options); } catch { /* Keep native fetch semantics. */ }
  }
  try {
    const response = await fetchRequest.call(this, resource, options);
    if (action) record(action, response.ok ? "Completed" : "HTTP " + response.status, target);
    return response;
  } catch (error) {
    if (action) record(action, "Request failed", target);
    throw error;
  }
};

const display = new MutationObserver(watchDesk);
display.observe(document.body, { attributeFilter: ["class"] });
for (const panel of document.querySelectorAll("[data-desk-panel]")) display.observe(panel, { attributeFilter: ["hidden"] });
display.observe(document.querySelector("#desk-nav"), { subtree: true, attributeFilter: ["aria-pressed"] });
display.observe(document.querySelector("#entry-heading"), { childList: true });
window.addEventListener("popstate", watchDesk);
window.addEventListener("hashchange", watchDesk);

const status = document.querySelector("#status");
new MutationObserver(() => record(notices.get(status.textContent))).observe(status, { childList: true });
const draft = document.querySelector("#draft-indicator");
new MutationObserver(() => {
  if (draft.dataset.state === "device") record("Saved device draft");
  if (draft.dataset.state === "unsaved" && document.querySelector("#draft-status").textContent === "Unsaved changes. Use Save draft.") {
    record("Device draft could not be saved");
  }
}).observe(draft, { attributeFilter: ["data-state"] });

document.querySelector("#editor").addEventListener("input", event => {
  if (!database) return;
  const action = event.target.matches("#entry-text, #preview-body, #preview-body *") ? "Edited body" :
    event.target.id === "editor-title" ? "Edited title" : "Edited entry settings";
  const now = performance.now();
  if (now - (lastEdit.get(action) ?? -Infinity) > 2000) record(action);
  lastEdit.set(action, now);
});

document.addEventListener("securitypolicyviolation", event => {
  const action = { inline: "Browser blocked inline code", eval: "Browser blocked string evaluation" }[event.blockedURI];
  if (action) record(action, "Content Security Policy");
});
window.addEventListener("error", event => { if (event.error) record("Writing Desk script error"); });
window.addEventListener("unhandledrejection", () => record("Unhandled Writing Desk error"));
watchDesk();
