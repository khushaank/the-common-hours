import { getProjectOrigin } from "./config.js";
import { request, table } from "./common.js";

export const liveOrigin = "https://commonhours.qd.je";
export const localOrigin = "http://127.0.0.1:8001";
export const liveDesk = liveOrigin + "/folio-80f54af81f7d/";
export const activityChannel = "common-hours:activity-authorization";
export const activityId = value => typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

export function deskSession() {
  try {
    const session = JSON.parse(sessionStorage.getItem("common-hours:desk-session:" + getProjectOrigin()));
    const claims = JSON.parse(atob(session.access_token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/")));
    if (claims.aal === "aal2" && typeof claims.sub === "string" && session.expires > Date.now()) {
      return { token: session.access_token, user: claims.sub, expires: session.expires };
    }
  } catch { /* The desk is signed out or the session is unavailable. */ }
}

export async function verifyActivitySession(session) {
  if (!session) return;
  const [account] = await request(table("admins?select=user_id&limit=1"), { token: session.token, timeout: 5000 });
  if (account?.user_id === session.user && session.expires > Date.now()) {
    return { user: session.user, expires: session.expires };
  }
}

export function activityDatabase(user, project = getProjectOrigin()) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("common-hours:activity:" + project + ":" + user, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("events", { autoIncrement: true });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

export function readActivity(db) {
  return new Promise((resolve, reject) => {
    const read = db.transaction("events").objectStore("events").getAll();
    read.onsuccess = () => resolve(read.result.reverse());
    read.onerror = () => reject(read.error);
  });
}
