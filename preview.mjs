import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { adminFiles, assetSource, blogFiles, browserConfig, readSiteConfig, securityHeaders, sharedFiles, withConnectSource } from "./site-config.mjs";
import { renderFeed } from "./feed.mjs";
import { generatedFile, loadPublicSnapshot, renderPublicPages } from "./prerender.mjs";

const app = process.argv[2];
if (app !== "blog" && app !== "admin") {
  console.error("Use node preview.mjs blog or node preview.mjs admin.");
  process.exit(1);
}
const port = process.argv[3] === undefined ? (app === "blog" ? 8000 : 8001) : Number(process.argv[3]);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error("Use a port from 0 to 65535. Port 0 picks an available port.");
  process.exit(1);
}
const built = app === "blog" && process.argv.includes("--built");
const activity = app === "admin" && process.argv.includes("--activity");
const files = new Set(app === "blog" ? [...blogFiles, "feed.xml"] :
  adminFiles.filter(file => !file.startsWith("activity-") || activity));
const activityFiles = new Map([
  ["activity", "index.html"], ["activity/", "index.html"],
  ["activity-viewer.js", "viewer.js"], ["activity.css", "style.css"],
]);
for (const file of sharedFiles) files.add(file);
files.add("config.js");
const types = { html: "text/html", css: "text/css", js: "text/javascript", jpg: "image/jpeg", webp: "image/webp", png: "image/png", svg: "image/svg+xml", webmanifest: "application/manifest+json", woff2: "font/woff2", txt: "text/plain", xml: "application/rss+xml", bin: "application/octet-stream" };
let config;
let publicPages;
try {
  config = readSiteConfig({ preview: !process.argv.includes("--live") });
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const server = createServer(async (request, response) => {
  for (const [name, value] of Object.entries(securityHeaders)) response.setHeader(name, value);
  try {
    const path = new URL(request.url, "http://localhost").pathname;
    const name = path === "/" ? "index.html" : path.slice(1);
    const localFile = activity && activityFiles.get(name);
    if (localFile) {
      const asset = await readFile(new URL("./local-activity/" + localFile, import.meta.url), "utf8");
      response.writeHead(200, { "Content-Type": types[localFile.split(".").pop()], "Cache-Control": "no-store" });
      response.end(localFile === "index.html" ? withConnectSource(asset, config) : asset);
      return;
    }
    const file = app === "blog" && !name.includes(".") && generatedFile.test(name + ".html") ? name + ".html" : name;
    if (!files.has(file) && !(app === "blog" && generatedFile.test(file))) {
      response.writeHead(404);
      response.end("Page not found");
      return;
    }
    if (app === "blog" && !built && (file === "index.html" || generatedFile.test(file)) && !publicPages) {
      publicPages = Promise.all([readFile(assetSource(app, "index.html"), "utf8"), loadPublicSnapshot(config)]).then(async ([html, snapshot]) => {
        return renderPublicPages(withConnectSource(html, config), snapshot);
      }).catch(error => { publicPages = null; throw error; });
    }
    let data = file === "config.js" ? browserConfig(config) :
      built ? await readFile(new URL("./dist/" + file, import.meta.url)) :
      app === "blog" && (file === "index.html" || generatedFile.test(file)) ? (await publicPages).get(file) :
      file === "feed.xml" ? await renderFeed(config) :
      await readFile(assetSource(app, file));
    if (data === undefined) {
      response.writeHead(404);
      response.end("Page not found");
      return;
    }
    if (file.endsWith(".html")) data = withConnectSource(data.toString("utf8"), config);
    if (activity && file === "index.html") {
      data = data.replace("<html lang=\"en\">", '<html lang="en" data-activity-preview>');
    }
    response.writeHead(200, { "Content-Type": types[file.split(".").pop()] + (file.endsWith(".bin") ? "" : "; charset=utf-8"), "Cache-Control": "no-store" });
    response.end(data);
  } catch (error) {
    response.writeHead(error.code === "ENOENT" ? 404 : 503);
    response.end(error.code === "ENOENT" ? "Page not found" : "Preview unavailable. Try again.");
  }
});
server.on("error", error => {
  console.error(error.code === "EADDRINUSE" ? "That port is in use. Try node preview.mjs " + app + " 0." : error.message);
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${server.address().port}/`));
