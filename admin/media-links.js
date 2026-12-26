import { allRows, missingFeature } from "./common.js";

// Collect links from both Markdown and legacy HTML, including plain-text URLs.
export function extractLinks(body = "") {
  const text = String(body)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/<img\b[^>]*>/gi, " ")
    .replace(/&amp;/g, "&");
  const urls = text.match(/(?:https?:\/\/|www\.)[^\s<>"'`]+/gi) || [];
  return urls.map(value => value.replace(/[.,!?;:]+$/, "").replace(/\)+$/, match => {
    const opens = (value.match(/\(/g) || []).length;
    const closes = (value.match(/\)/g) || []).length;
    return ")".repeat(Math.max(0, match.length - Math.max(0, closes - opens)));
  })).map(value => {
    try {
      const url = new URL(/^www\./i.test(value) ? "https://" + value : value);
      return /^https?:$/.test(url.protocol) ? url.href : null;
    } catch { return null; }
  }).filter(Boolean);
}

export function linkSite(url) {
  const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  if (host === "youtu.be" || host === "youtube.com" || host.endsWith(".youtube.com")) return ["YouTube", "youtube"];
  if (host === "drive.google.com" || host === "docs.google.com") return ["Google Drive", "drive"];
  if (host === "linkedin.com" || host.endsWith(".linkedin.com")) return ["LinkedIn", "linkedin"];
  if (host === "instagram.com" || host.endsWith(".instagram.com")) return ["Instagram", "instagram"];
  if (host === "github.com" || host.endsWith(".github.com")) return ["GitHub", "github"];
  return [host, "website"];
}

export function youtubeThumbnail(value) {
  const url = new URL(value);
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  let id;
  if (host === "youtu.be") id = url.pathname.split("/")[1];
  else if (host === "youtube.com" || host.endsWith(".youtube.com")) {
    id = url.searchParams.get("v") || url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1];
  }
  return /^[\w-]{11}$/.test(id || "") ? "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" : "";
}

export async function loadLinks(api) {
  const [posts, drafts, references] = await Promise.all([
    allRows(api, "posts?select=body&order=id"),
    allRows(api, "working_drafts?select=fields&order=slot").catch(error => { if (missingFeature(error)) return []; throw error; }),
    allRows(api, "references?select=url&order=alias").catch(error => { if (missingFeature(error)) return []; throw error; }),
  ]);
  const unique = new Map();
  for (const body of [...posts.map(post => post.body), ...drafts.map(draft => draft.fields?.body), ...references.map(reference => reference.url)]) {
    for (const url of extractLinks(body)) if (!unique.has(url)) {
      const [site, brand] = linkSite(url);
      unique.set(url, { id: url, kind: "link", type: "link", title: site, url, brand });
    }
  }
  return [...unique.values()].sort((a, b) => a.title.localeCompare(b.title) || a.url.localeCompare(b.url));
}
