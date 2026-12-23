import "./markdown-it.min.js";
import footnotes from "./markdown-it-footnote.js";
import { escape, imageSource, markdownMarker, mediaId, videoFrom } from "./text.js";
import { photoText } from "./photo-text.js";
import { carouselLine, carouselSlot } from "./carousel.js";
import { linkIcon } from "./link-icons.js";

const md = globalThis.markdownit({ html: false, linkify: true, breaks: true }).use(footnotes);
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
const assetId = (url, prefix) => url.startsWith(prefix) && mediaId.test(url.slice(prefix.length)) ? url.slice(prefix.length) : "";
md.validateLink = url => /^https:\/\//i.test(url) || /^#[a-z0-9_-]+$/i.test(url) || /^\?post=[a-z0-9-]{1,120}$/.test(url) ||
  Boolean(assetId(url, "media:") || assetId(url, "attachment:"));

export const inkColors = Object.freeze({ red: "#a42436", blue: "#1e5194", green: "#32613b", purple: "#684292" });
export const highlightColors = Object.freeze({ yellow: "#fae69b", mint: "#ccebd7", rose: "#f9d9df", blue: "#d3e6fc" });

md.inline.ruler.after("link", "text_decoration", (state, silent) => {
  if (state.src[state.pos] !== "[") return false;
  const end = state.md.helpers.parseLinkLabel(state, state.pos, false);
  if (end < 0 || state.src[end + 1] !== "{") return false;
  const match = /^\{(underline|(?:ink|mark)-[a-z]+)\}/.exec(state.src.slice(end + 1, end + 19));
  if (!match) return false;
  const name = match[1];
  const [kind, color] = name.split("-");
  if (kind === "ink" && !Object.hasOwn(inkColors, color) ||
      kind === "mark" && !Object.hasOwn(highlightColors, color)) return false;
  if (!silent) {
    const tag = kind === "underline" ? "u" : kind === "ink" ? "span" : "mark";
    const open = state.push("text_decoration_open", tag, 1);
    if (color) open.attrSet("data-" + kind, color);
    const max = state.posMax;
    state.pos++;
    state.posMax = end;
    state.md.inline.tokenize(state);
    state.posMax = max;
    state.push("text_decoration_close", tag, -1);
  }
  state.pos = end + 1 + match[0].length;
  return true;
});

md.renderer.rules.image = (tokens, index, options, env, self) => {
  const token = tokens[index];
  const alt = self.renderInlineAsText(token.children, options, env);
  if (env.note) return escape(alt);
  const id = assetId(token.attrGet("src") || "", "media:");
  const legacyCaption = env.editable && token.attrGet("title");
  if (id && env.editable) return '<span class="media-slot editor-media" contenteditable="false" draggable="true" data-image="' + id +
    '" data-alt="' + escape(alt) + '"' + (legacyCaption ? ' data-caption="' + escape(legacyCaption) + '"' : '') +
    '><span aria-hidden="true">▧</span><span class="editor-media-name">' + escape(legacyCaption || alt || "Image") +
    '</span><button type="button" data-media-preview>Preview</button></span>';
  return id ? '<span class="media-slot" aria-busy="true" data-image="' + id + '" data-alt="' + escape(alt) + '"' +
    (legacyCaption ? ' data-caption="' + escape(legacyCaption) + '"' : "") + '></span>' :
    escape(alt || "Image unavailable");
};

md.renderer.rules.link_open = (tokens, index, options, env, self) => {
  const token = tokens[index];
  const href = token.attrGet("href") || "";
  const id = assetId(href, "attachment:");
  if (id) {
    token.attrSet("href", "#");
    token.attrSet("data-attachment", id);
    token.attrSet("class", "attachment");
  } else if (href.startsWith("media:")) token.attrSet("href", "#");
  token.attrSet("rel", "noreferrer");
  return self.renderToken(tokens, index, options) + linkIcon(href);
};

md.renderer.rules.bullet_list_open = (tokens, index, options, env, self) => {
  if (tokens[index].markup === "+") tokens[index].attrSet("class", "square-list");
  return self.renderToken(tokens, index, options);
};

md.renderer.rules.ordered_list_open = (tokens, index, options, env, self) => {
  if (tokens[index].markup === ")") tokens[index].attrSet("type", "a");
  return self.renderToken(tokens, index, options);
};

md.core.ruler.after("inline", "task_list", ({ tokens, Token }) => {
  for (let i = 2; i < tokens.length; i++) {
    const item = tokens[i - 2];
    const inline = tokens[i];
    if (item.type !== "list_item_open" || inline.type !== "inline") continue;
    if (!/^\[([ xX])\]\s+/.test(inline.content)) continue;
    const first = inline.children?.[0];
    const task = first?.type === "text" && /^\[([ xX])\]\s+/.exec(first.content);
    if (!task) continue;
    item.attrJoin("class", "task-item");
    first.content = first.content.slice(task[0].length);
    const checkbox = new Token("task_checkbox", "input", 0);
    checkbox.meta = { checked: task[1] !== " " };
    inline.children.unshift(checkbox);
  }
});

md.renderer.rules.task_checkbox = (tokens, index) => '<input class="task-check" type="checkbox" disabled' +
  (tokens[index].meta.checked ? ' checked aria-label="Completed task"' : ' aria-label="Incomplete task"') + '> ';

md.block.ruler.before("paragraph", "video", (state, line, endLine, silent) => {
  if (state.sCount[line] - state.blkIndent >= 4) return false;
  const start = state.bMarks[line] + state.tShift[line];
  const text = state.src.slice(start, state.eMarks[line]).trim();
  const legacy = /^::youtube ([a-zA-Z0-9_-]{11})$/.exec(text);
  const video = videoFrom(legacy ? "https://youtu.be/" + legacy[1] : text.replace(/^::video /, ""));
  if (!video) return false;
  if (silent) return true;
  state.push("video", "", 0).meta = video;
  state.line = line + 1;
  return true;
}, { alt: ["paragraph", "blockquote", "list"] });

md.block.ruler.before("paragraph", "carousel", (state, line, endLine, silent) => {
  if (state.sCount[line] - state.blkIndent >= 4) return false;
  const start = state.bMarks[line] + state.tShift[line];
  const match = carouselLine.exec(state.src.slice(start, state.eMarks[line]).trim());
  if (!match) return false;
  if (!silent) {
    state.push("carousel", "", 0).meta = match[1];
    state.line = line + 1;
  }
  return true;
}, { alt: ["paragraph", "blockquote", "list"] });

md.renderer.rules.carousel = (tokens, index, options, env) => carouselSlot(tokens[index].meta, env.editable);

md.core.ruler.after("inline", "linked_video", state => {
  const tokens = state.tokens;
  for (let index = tokens.length - 3; index >= 0; index--) {
    if (tokens[index].type !== "paragraph_open" || tokens[index + 2].type !== "paragraph_close") continue;
    const links = tokens[index + 1].children;
    if (links?.[0]?.type !== "link_open" || links.at(-1)?.type !== "link_close") continue;
    const linkText = links.slice(1, -1);
    if (linkText.some(token => token.type === "link_open" || token.type === "link_close")) continue;
    const video = videoFrom(links[0].attrGet("href") || "");
    if (!video) continue;
    const token = new state.Token("video", "", 0);
    token.meta = { ...video, title: md.renderer.renderInlineAsText(linkText, md.options, state.env) };
    tokens.splice(index, 3, token);
  }
});

md.renderer.rules.video = (tokens, index, options, env = {}) => {
  const { src, href, label, title, poster } = tokens[index].meta;
  if (env.editable) return '<div class="video editor-media" contenteditable="false" draggable="true"><span aria-hidden="true">' +
    (linkIcon(href) || '▷') + '</span><a class="video-link editor-media-name" rel="noreferrer" href="' + escape(href) + '">' +
    escape(title || label || "Video") + '</a><button type="button" data-media-preview>Preview</button>' +
    (title ? '<span class="video-caption" hidden>' + escape(title) + '</span>' : '') + '</div>';
  const player = label
    ? '<button class="video-play" type="button" data-player="' + escape(src) + '" aria-label="Play ' + escape(title || label + ' video') + '">' +
      (poster && globalThis.navigator?.onLine !== false ? '<img class="video-poster" src="' + escape(poster) + '" width="480" height="360" alt="" draggable="false" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '') +
      '<span class="video-play-label"><span aria-hidden="true">▶</span> Play video</span></button>'
    : '<video controls playsinline preload="none" src="' + escape(src) + '"></video>';
  return '<div class="video">' + player + (title ? '<p class="video-caption">' + escape(title) + '</p>' : "") +
    '<a class="video-link" rel="noreferrer" href="' + escape(href) +
    '">Watch ' + (label ? "on " + label : "video") + ' ↗</a></div>';
};

md.block.ruler.before("paragraph", "audio", (state, line, endLine, silent) => {
  if (state.sCount[line] - state.blkIndent >= 4) return false;
  const text = state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]).trim();
  if (!text.startsWith("::audio ")) return false;
  const [inline] = md.parseInline(text.slice(8), {});
  const children = inline.children;
  if (children?.[0]?.type !== "link_open" || children.at(-1)?.type !== "link_close") return false;
  const href = children[0].attrGet("href") || "";
  if (!assetId(href, "attachment:")) {
    try { const url = new URL(href); if (url.protocol !== "https:" || url.username || url.password) return false; }
    catch { return false; }
  }
  if (!silent) {
    state.push("audio", "", 0).meta = { href, title: md.renderer.renderInlineAsText(children.slice(1, -1), md.options, {}), markdown: text };
    state.line = line + 1;
  }
  return true;
}, { alt: ["paragraph", "blockquote", "list"] });

md.renderer.rules.audio = (tokens, index, options, env = {}) => {
  const { href, title, markdown } = tokens[index].meta;
  const id = assetId(href, "attachment:");
  const player = env.editable ? '<button type="button" data-media-preview>Preview</button>' :
    '<audio controls preload="none" aria-label="' + escape(title || "Audio") + '"' +
    (id ? ' data-audio-attachment="' + id + '"' : ' src="' + escape(href) + '"') + '></audio>' +
    (id ? '<button type="button" data-load-audio>Load audio</button><small role="status"></small>' : '');
  return '<div class="audio-block' + (env.editable ? ' editor-media' : '') + '" data-editor-markdown="' + escape(markdown) +
    '"' + (env.editable ? ' contenteditable="false" draggable="true"' : '') + '><span aria-hidden="true">♫</span><span class="editor-media-name">' +
    escape(title || "Audio") + '</span>' + player + '</div>';
};

export function enhanceAudio(target, loadAttachment) {
  for (const button of target.querySelectorAll("[data-load-audio]:not([data-audio-ready])")) {
    button.dataset.audioReady = "";
    button.addEventListener("click", async () => {
      const player = button.parentElement.querySelector("audio");
      const status = button.parentElement.querySelector("[role=status]");
      button.disabled = true;
      status.textContent = "Loading audio…";
      try {
        const filename = "attachment-" + player.dataset.audioAttachment + ".bin";
        const local = document.querySelector("#public-pages")?.dataset.files.split(" ").includes(filename);
        const data = local ? await fetch(filename).then(response => { if (!response.ok) throw new Error(); return response.blob(); }) : await loadAttachment(player.dataset.audioAttachment);
        const title = player.getAttribute("aria-label");
        const type = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", flac: "audio/flac" }[title.split(".").at(-1).toLowerCase()];
        const url = URL.createObjectURL(type ? new Blob([data], { type }) : data);
        player.src = url;
        window.addEventListener("pagehide", () => URL.revokeObjectURL(url), { once: true });
        button.remove();
        status.textContent = "";
        player.focus();
        try { await player.play(); } catch { /* Native controls remain available. */ }
      } catch { status.textContent = "Audio could not load. Try again."; button.disabled = false; }
    });
  }
}

export function mediaReferences(body) {
  if (!body.startsWith(markdownMarker)) return [];
  const references = [];
  for (const block of md.parse(body.slice(markdownMarker.length), {})) {
    if (block.type === "audio") {
      const id = assetId(block.meta.href, "attachment:");
      if (id) references.push({ id, kind: "file", title: block.meta.title });
    }
    if (block.type === "carousel") references.push({ id: block.meta, kind: "carousel" });
    const tokens = block.children || [];
    for (const [index, token] of tokens.entries()) {
      if (token.type === "image") {
        const id = assetId(token.attrGet("src") || "", "media:");
        if (id) references.push({ id, kind: "image", alt: md.renderer.renderInlineAsText(token.children, md.options, {}) });
      } else if (token.type === "link_open") {
        const id = assetId(token.attrGet("href") || "", "attachment:");
        const end = tokens.findIndex((child, childIndex) => childIndex > index && child.type === "link_close");
        if (id && end !== -1) references.push({
          id, kind: "file", title: md.renderer.renderInlineAsText(tokens.slice(index + 1, end), md.options, {}),
        });
      }
    }
  }
  return references;
}

export const renderMarkup = (body, environment) => md.render(body.startsWith(markdownMarker) ? body.slice(markdownMarker.length) : body, environment);
export function hasMarkdownFormatting(text) {
  return md.parse(text, {}).some(token =>
    (token.nesting === 1 && token.type !== "paragraph_open") ||
    ["fence", "code_block", "hr", "video", "audio", "carousel"].includes(token.type) ||
    token.children?.some(inline => inline.nesting === 1 && inline.info !== "auto" ||
      ["code_inline", "image", "footnote_ref"].includes(inline.type)));
}

export const renderNoteText = text => md.renderInline(text, { note: true });
export const renderNoteBlocks = (text, editable = false) => md.render(text, { note: true, editable });

export function plainNoteText(text) {
  const [line] = md.parseInline(text, {});
  return line.children.map(token => {
    if (token.type === "softbreak" || token.type === "hardbreak") return " ";
    return token.content;
  }).join("").replace(/\s+/gu, " ").trim();
}

export function loadImageSlot(slot, loadImage, enlarge = false) {
  return Promise.resolve().then(() => loadImage(slot.dataset.image)).then(async image => {
    const src = imageSource(image);
    if (!src) throw new Error();
    const picture = new Image(image.width, image.height);
    picture.alt = photoText(slot.dataset.alt) || photoText(image.alt) || "Photograph";
    picture.draggable = false;
    picture.decoding = "async";
    picture.addEventListener("error", () => { slot.textContent = picture.alt || "Image unavailable"; });
    picture.src = src;
    await picture.decode();
    if (enlarge) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "zoom-image";
      button.setAttribute("aria-label", "Enlarge photo: " + picture.alt);
      button.append(picture);
      slot.replaceChildren(button);
    } else slot.replaceChildren(picture);
  }).catch(() => { slot.textContent = slot.dataset.alt || "Image unavailable"; })
    .finally(() => slot.removeAttribute("aria-busy"));
}

export function enhanceVideos(target, editable = false) {
  for (const poster of target.querySelectorAll(".video-poster")) {
    poster.addEventListener("error", () => poster.remove(), { once: true });
  }
  for (const play of target.querySelectorAll("[data-player]")) {
    if (editable) { play.disabled = true; continue; }
    play.addEventListener("click", () => {
      const frame = document.createElement("iframe");
      frame.title = play.getAttribute("aria-label").replace(/^Play /, "");
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
      frame.src = play.dataset.player + (play.dataset.player.includes("?") ? "&" : "?") + "autoplay=1";
      play.replaceWith(frame);
      frame.focus();
    });
  }
}

export function renderText(target, body, loadImage, { markdown = body.startsWith(markdownMarker), loadAttachment, preparePrint = false, preview = false, editable = false, enlargeImages = false } = {}) {
  if (!markdown) {
    target.replaceChildren(...body.split(/\n\s*\n/).filter(Boolean).map(text => {
      const p = document.createElement("p");
      p.textContent = text;
      return p;
    }));
    return;
  }

  target.innerHTML = renderMarkup(body, { editable });
  if (editable) {
    for (const item of target.querySelectorAll(".media-slot, .video, .footnote-ref, .footnotes")) item.contentEditable = "false";
  }
  enhanceVideos(target, editable);
  if (!editable) enhanceAudio(target, loadAttachment);
  if (preview) {
    for (const link of target.querySelectorAll("a[href]:not([href^='#'])")) {
      if (link.getAttribute("href").startsWith("?post=")) link.setAttribute("href", "../" + link.getAttribute("href"));
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
  }
  const images = new Map();
  const requested = new WeakSet();
  function reveal(slot) {
    if (requested.has(slot)) return;
    requested.add(slot);
    const id = slot.dataset.image;
    if (!images.has(id)) images.set(id, Promise.resolve().then(() => loadImage(id)));
    void loadImageSlot(slot, () => images.get(id), enlargeImages);
  }
  const slots = editable ? [] : target.querySelectorAll("[data-image]");
  if (slots.length && typeof IntersectionObserver === "function") {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting && entry.target.isConnected) continue;
        observer.unobserve(entry.target);
        if (entry.target.isConnected) reveal(entry.target);
      }
    }, { rootMargin: "350px" });
    for (const slot of slots) observer.observe(slot);
    if (preparePrint) {
      setTimeout(() => {
        for (const slot of slots) {
          if (slot.isConnected && !requested.has(slot)) {
            observer.unobserve(slot);
            reveal(slot);
          }
        }
      }, 1500);
    }
  } else for (const slot of slots) reveal(slot);

  enhanceAttachments(target, loadAttachment, { preview, editable });
}

export function enhanceAttachments(target, loadAttachment, { preview = false, editable = false } = {}) {
  for (const link of target.querySelectorAll("[data-attachment]")) {
    if (editable) continue;
    const file = "attachment-" + link.dataset.attachment + ".bin";
    if (!preview && document.querySelector("#public-pages")?.dataset.files.split(" ").includes(file)) {
      link.href = file;
      link.download = (link.textContent || "Attachment").replace(/[\x00-\x1f\x7f/\\]/g, "").slice(0, 200);
      link.removeAttribute("data-attachment");
      continue;
    }
    const button = document.createElement("button");
    const label = link.textContent || "Attachment";
    const id = link.dataset.attachment;
    button.type = "button";
    button.className = "attachment";
    button.textContent = "↓ " + label;
    link.replaceWith(button);
    const status = document.createElement("small");
    status.className = "attachment-status";
    status.setAttribute("role", "status");
    button.after(status);
    button.addEventListener("click", async () => {
      button.disabled = true;
      status.textContent = "Preparing download…";
      try {
        const data = await loadAttachment(id);
        const url = URL.createObjectURL(data);
        const download = document.createElement("a");
        download.href = url;
        download.download = label;
        download.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        status.textContent = "";
      } catch {
        status.textContent = "Download unavailable. Try again.";
      } finally {
        button.disabled = false;
      }
    });
    if (!loadAttachment) button.disabled = true;
  }
}
