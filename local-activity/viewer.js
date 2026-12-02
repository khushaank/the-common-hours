import { activityDatabase, activityId, deskSession, liveDesk, liveOrigin, localOrigin, readActivity, verifyActivitySession }
  from "/activity-store.js";

const date = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Kolkata",
});
const status = document.querySelector("#activity-status");
const list = document.querySelector("#activity-list");
const connect = document.querySelector("#connect-live");
const canConnect = location.origin === localOrigin;
const pairingKey = "common-hours:activity-pairing";
let pairing = crypto.randomUUID();
try {
  const saved = localStorage.getItem(pairingKey);
  if (activityId(saved)) pairing = saved;
  else localStorage.setItem(pairingKey, pairing);
} catch { /* This browser can still connect for this page. */ }

let attempt;
let pendingTimeout;
let expiryTimeout;
let revision = 0;

function hideActivity() {
  clearTimeout(expiryTimeout);
  revision++;
  list.hidden = true;
  list.replaceChildren();
}

function finishConnection(message) {
  clearTimeout(pendingTimeout);
  attempt?.popup.close();
  attempt = undefined;
  connect.disabled = false;
  status.textContent = message;
}

async function display(proof, remote = []) {
  hideActivity();
  const current = revision;
  let local = [];
  let localError = false;
  try {
    const db = await activityDatabase(proof.user, proof.project);
    try { local = await readActivity(db); }
    finally { db.close(); }
  } catch { localError = true; }
  if (current !== revision) return;
  const expiry = proof.expires - Date.now();
  if (!(expiry > 0)) {
    status.textContent = "Your Writing Desk session expired. Connect again.";
    return;
  }

  const rows = [...remote, ...local]
    .filter(row => typeof row?.at === "string" && Number.isFinite(Date.parse(row.at)) && typeof row.action === "string")
    .sort((first, second) => second.at.localeCompare(first.at));
  const items = document.createDocumentFragment();
  for (const row of rows) {
    const item = document.createElement("li");
    const time = document.createElement("time");
    time.dateTime = row.at;
    time.textContent = date.format(new Date(row.at));
    const details = document.createElement("div");
    details.textContent = row.action;
    if (row.result) {
      const result = document.createElement("small");
      result.textContent = row.result;
      details.append(result);
    }
    item.append(time, details);
    items.append(item);
  }
  list.replaceChildren(items);
  list.hidden = !list.childElementCount;
  status.textContent = localError ? "This browser couldn’t read its local preview activity." :
    list.hidden ? "No activity recorded yet." : "";
  expiryTimeout = setTimeout(() => {
    hideActivity();
    status.textContent = "Your Writing Desk session expired. Connect again.";
  }, expiry);
}

async function useLocalSession() {
  const current = revision;
  const session = deskSession();
  if (!session) return;
  try {
    const proof = await verifyActivitySession(session);
    if (proof && current === revision && deskSession()?.token === session.token) await display(proof);
  } catch {
    if (current === revision) status.textContent = "Couldn’t verify the preview sign-in. Try the live sign-in or open the Writing Desk again.";
  }
}

function openLive() {
  const id = crypto.randomUUID();
  let popup;
  try { popup = window.open(liveDesk + "activity-auth.html#" + id, "_blank", "popup,width=470,height=390"); }
  catch { /* The browser can require a user gesture. */ }
  if (!popup) {
    status.textContent = "Use your live Writing Desk sign-in to open the log.";
    return false;
  }
  hideActivity();
  attempt = { id, popup };
  connect.disabled = true;
  status.textContent = "Checking your live Writing Desk sign-in…";
  pendingTimeout = setTimeout(() => finishConnection("The live connection didn’t respond. Use live sign-in to try again."), 16000);
  return true;
}

window.addEventListener("message", ({ data, origin, source }) => {
  if (!attempt || origin !== liveOrigin || source !== attempt.popup || data?.id !== attempt.id) return;
  if (data.type === "activity-ready") {
    source.postMessage({ type: "activity-connect", id: attempt.id, pairing }, liveOrigin);
  } else if (data.type === "activity-approval") {
    clearTimeout(pendingTimeout);
    status.textContent = "Approve this browser in the live connection window.";
    pendingTimeout = setTimeout(() => finishConnection("The approval window timed out. Use live sign-in to try again."), 120000);
  } else if (data.type === "activity-unavailable") {
    finishConnection("Open or refresh the live Writing Desk and confirm you’re signed in, then try again.");
    void useLocalSession();
  } else if (data.type === "activity-log" && activityId(data.user) && Number.isFinite(data.expires) &&
      typeof data.project === "string" && /^https:\/\/[a-z0-9.-]+$/i.test(data.project) && Array.isArray(data.rows)) {
    finishConnection("Loading activity…");
    connect.textContent = "Refresh live activity";
    void display(data, data.rows);
  }
});

function openActivity() {
  connect.hidden = !canConnect;
  if (canConnect && openLive()) return;
  if (!canConnect) status.textContent = "Sign in to the preview Writing Desk in this tab to read its activity.";
  void useLocalSession();
}

connect.addEventListener("click", openLive);
window.addEventListener("pagehide", () => {
  hideActivity();
  finishConnection("Opening the local activity log…");
});
window.addEventListener("pageshow", event => { if (event.persisted) openActivity(); });
openActivity();
