import {
  activityChannel, activityDatabase, activityId, deskSession, liveOrigin, localOrigin, readActivity, verifyActivitySession,
} from "./activity-store.js";
import { url } from "./config.js";

const id = location.hash.slice(1);
const opener = window.opener;
const status = document.querySelector("#connect-status");
const approve = document.querySelector("#approve-activity");

async function liveProof() {
  const direct = deskSession();
  if (direct) {
    try {
      const proof = await verifyActivitySession(direct);
      if (proof) return proof;
    } catch { /* An open Writing Desk tab can refresh and verify the session. */ }
  }
  if (typeof BroadcastChannel !== "function") return;
  return new Promise(resolve => {
    const channel = new BroadcastChannel(activityChannel);
    const finish = proof => {
      clearTimeout(timeout);
      channel.close();
      resolve(proof);
    };
    const timeout = setTimeout(finish, 6500);
    channel.addEventListener("message", ({ data }) => {
      if (data?.type === "verified" && data.id === id && activityId(data.user) && data.expires > Date.now()) finish(data);
    });
    channel.postMessage({ type: "check", id });
  });
}

async function share(proof) {
  if (proof.expires <= Date.now()) {
    status.textContent = "Your sign-in expired. Return to the local log and connect again.";
    opener.postMessage({ type: "activity-unavailable", id }, localOrigin);
    return;
  }
  try {
    const db = await activityDatabase(proof.user);
    let rows;
    try { rows = await readActivity(db); }
    finally { db.close(); }
    const expires = Math.min(proof.expires, Date.now() + 5 * 60_000);
    opener.postMessage({ type: "activity-log", id, user: proof.user, expires, project: url, rows }, localOrigin);
    window.close();
  } catch {
    status.textContent = "This browser couldn’t read the live activity log.";
    opener.postMessage({ type: "activity-unavailable", id }, localOrigin);
  }
}

async function connect(pairing) {
  const proof = await liveProof();
  if (!proof) {
    status.textContent = "Open or refresh the live Writing Desk in this browser and confirm you’re signed in. Then try the local connection again.";
    opener.postMessage({ type: "activity-unavailable", id }, localOrigin);
    return;
  }
  const key = "common-hours:activity-pairing:" + proof.user;
  try {
    if (localStorage.getItem(key) === pairing) {
      await share(proof);
      return;
    }
  } catch { /* A browser that blocks storage can still approve this connection. */ }
  status.textContent = "Allow the activity page on this computer to read your Writing Desk activity from this browser?";
  approve.hidden = false;
  opener.postMessage({ type: "activity-approval", id }, localOrigin);
  approve.addEventListener("click", async () => {
    approve.disabled = true;
    const current = await liveProof();
    if (current?.user === proof.user) {
      try { localStorage.setItem(key, pairing); } catch { /* Approval still applies to this connection. */ }
      await share(current);
    }
    else {
      status.textContent = "Your Writing Desk sign-in changed. Return to the local log and connect again.";
      opener.postMessage({ type: "activity-unavailable", id }, localOrigin);
    }
  }, { once: true });
}

if (location.origin === liveOrigin && opener && activityId(id)) {
  const receive = event => {
    const message = event.data;
    if (event.origin !== localOrigin || event.source !== opener || message?.type !== "activity-connect" ||
        message.id !== id || !activityId(message.pairing)) return;
    window.removeEventListener("message", receive);
    void connect(message.pairing);
  };
  window.addEventListener("message", receive);
  opener.postMessage({ type: "activity-ready", id }, localOrigin);
} else {
  status.textContent = "Open this connection from the local activity log.";
}
