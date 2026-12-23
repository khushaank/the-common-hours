import Turndown from "./turndown.js";
import { hasMarkdownFormatting, highlightColors, inkColors, loadImageSlot, renderMarkup, renderNoteBlocks, renderNoteText } from "./rich.js";
import { carouselMarkup } from "./carousel.js";
import { linkIcon } from "./link-icons.js";

const converter = new Turndown({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-", emDelimiter: "*", br: "" });
const label = text => text.replace(/[\\[\]*_<>]/g, "\\$&").replace(/[\r\n]+/g, " ");
converter.addRule("storedMarkup", {
  filter: node => node.hasAttribute("data-editor-markdown"),
  replacement: (_, node) => node.dataset.editorMarkdown,
});
converter.addRule("attachment", {
  filter: node => node.hasAttribute("data-attachment"),
  replacement: (content, node) => "[" + content + "](attachment:" + node.dataset.attachment + ")",
});
converter.addRule("strike", { filter: ["s", "del", "strike"], replacement: content => "~~" + content + "~~" });
function paletteName(value, palette) {
  const channels = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/.exec(value);
  const hex = channels ? "#" + channels.slice(1).map(channel => Number(channel).toString(16).padStart(2, "0")).join("") : value?.toLowerCase();
  return Object.keys(palette).find(name => palette[name] === hex);
}

converter.addRule("textDecoration", {
  filter: node => node.matches("u, mark, font[color], span[data-ink], span[style], b[style], i[style]"),
  replacement: (content, node) => {
    const style = document.createElement("span").style;
    style.cssText = node.getAttribute("style") || "";
    const ink = paletteName(style.color || node.getAttribute("color"), inkColors) ||
      (Object.hasOwn(inkColors, node.dataset.ink) && node.dataset.ink);
    const mark = paletteName(style.backgroundColor, highlightColors) ||
      (Object.hasOwn(highlightColors, node.dataset.mark) && node.dataset.mark) || (node.tagName === "MARK" && "yellow");
    if (node.tagName === "B" && style.fontWeight !== "normal" && style.fontWeight !== "400" ||
        style.fontWeight === "bold" || Number(style.fontWeight) >= 600) content = "**" + content + "**";
    if (node.tagName === "I" || style.fontStyle === "italic") content = "*" + content + "*";
    if (style.textDecorationLine.includes("line-through")) content = "~~" + content + "~~";
    if (node.tagName === "U" || style.textDecorationLine.includes("underline")) content = "[" + content + "]{underline}";
    if (ink) content = "[" + content + "]{ink-" + ink + "}";
    if (mark) content = "[" + content + "]{mark-" + mark + "}";
    return content;
  },
});
converter.addRule("listStyle", {
  filter: node => node.matches("ul.square-list > li, ol[type=a] > li"),
  replacement: (content, node) => {
    const list = node.parentElement;
    const prefix = list.tagName === "UL" ? "+   " :
      (Number(list.getAttribute("start") || 1) + [...list.children].indexOf(node)) + ")  ";
    const paragraph = /\n$/.test(content) ? "\n" : "";
    const indented = content.trim().replace(/\n/g, "\n" + " ".repeat(prefix.length));
    return prefix + indented + paragraph + (node.nextSibling ? "\n" : "");
  },
});
converter.addRule("table", {
  filter: "table",
  replacement: (_, table) => {
    const rows = [...table.rows].map(row => [...row.cells].map(cell =>
      converter.turndown(cell).replace(/(?<!\\)\|/g, "\\|").replace(/\n+/g, " ")));
    if (!rows.length) return "";
    const alignment = [...table.rows[0].cells].map(cell => ({ left: ":---", center: ":---:", right: "---:" })[cell.style.textAlign] || "---");
    rows.splice(1, 0, alignment);
    return "\n\n" + rows.map(row => "| " + row.join(" | ") + " |").join("\n") + "\n\n";
  },
});

function stored(node, markdown) {
  const replacement = document.createElement("span");
  replacement.dataset.editorMarkdown = markdown;
  replacement.textContent = "x";
  node.replaceWith(replacement);
}

function imageMarkup(node) {
  const caption = node.dataset.caption;
  const title = caption ? ' "' + caption.replace(/[\\"]/g, "\\$&").replace(/\n+/g, " ") + '"' : "";
  return "![" + label(node.dataset.alt || "") + "](media:" + node.dataset.image + title + ")";
}

export function visualMarkdown(target) {
  const copy = target.cloneNode(true);
  copy.querySelectorAll(".service-link-icon, .editor-media-controls").forEach(icon => icon.remove());
  for (const block of copy.querySelectorAll("[data-editor-markdown]")) stored(block, "\n\n" + block.dataset.editorMarkdown + "\n\n");
  for (const carousel of copy.querySelectorAll("[data-carousel-id]")) stored(carousel, "\n\n" + carouselMarkup(carousel.dataset.carouselId) + "\n\n");
  for (const image of copy.querySelectorAll("[data-image]")) stored(image, imageMarkup(image));
  for (const video of copy.querySelectorAll(".video")) {
    const href = video.querySelector(".video-link")?.getAttribute("href");
    if (!href) continue;
    const title = video.querySelector(".video-caption")?.textContent.trim();
    stored(video, "\n\n" + (title ? "[" + label(title) + "](<" + href + ">)" : "::video " + href) + "\n\n");
  }
  for (const check of copy.querySelectorAll(".task-check")) stored(check, check.checked ? "[x]" : "[ ]");
  for (const reference of copy.querySelectorAll(".footnote-ref")) {
    const id = reference.querySelector("a")?.getAttribute("href")?.slice(1);
    if (id) stored(reference, "[^" + id + "]");
  }
  const notes = [];
  for (const section of copy.querySelectorAll(".footnotes")) {
    for (const note of section.querySelectorAll(".footnote-item")) {
      note.querySelectorAll(".footnote-backref").forEach(link => link.remove());
      notes.push("[^" + note.id + "]: " + converter.turndown(note).replace(/\n/g, "\n    "));
    }
    section.remove();
  }
  copy.querySelectorAll(".footnotes-sep").forEach(rule => rule.remove());
  return [converter.turndown(copy), ...notes].filter(Boolean).join("\n\n");
}

export function clipboardMarkdown(clipboard, text) {
  const markdown = clipboard?.getData("text/markdown");
  if (markdown) return markdown;
  const html = clipboard?.getData("text/html");
  if (html) {
    const fragment = document.createElement("template");
    fragment.innerHTML = html;
    fragment.content.querySelectorAll("script, style, noscript, iframe, object, button").forEach(node => node.remove());
    if (fragment.content.querySelector("h1, h2, h3, h4, h5, h6, strong, b, em, i, u, mark, font[color], span[data-ink], span[style], s, del, a[href], blockquote, ul, ol, table, hr") ||
        fragment.content.querySelector("code") && !hasMarkdownFormatting(text)) {
      return converter.turndown(fragment.content);
    }
  }
  return hasMarkdownFormatting(text) ? text : "";
}

export function createVisualEditor(target, loadImage, isNote) {
  let remembered;
  const selection = () => document.getSelection();
  const remember = () => {
    const selected = selection();
    if (selected?.rangeCount && target.contains(selected.getRangeAt(0).commonAncestorContainer)) {
      remembered = selected.getRangeAt(0).cloneRange();
    }
  };
  document.addEventListener("selectionchange", remember);
  target.addEventListener("click", event => { if (event.target.closest("a")) event.preventDefault(); });
  target.addEventListener("drop", event => event.preventDefault());
  target.addEventListener("paste", event => {
    event.preventDefault();
    const text = event.clipboardData?.getData("text/plain") || "";
    const markdown = clipboardMarkdown(event.clipboardData, text);
    if (markdown) {
      insert(markdown, range());
      return;
    }
    const icon = linkIcon(text);
    if (!icon) {
      document.execCommand("insertText", false, text);
      return;
    }
    const link = document.createElement("a");
    link.href = text;
    link.rel = "noreferrer";
    link.innerHTML = icon;
    link.append(text);
    document.execCommand("insertHTML", false, link.outerHTML);
  });

  function range() {
    remember();
    if (remembered && target.contains(remembered.commonAncestorContainer)) return remembered.cloneRange();
    const end = document.createRange();
    end.selectNodeContents(target);
    end.collapse(false);
    return end;
  }

  function restore(saved) {
    target.focus();
    selection().removeAllRanges();
    selection().addRange(target.contains(saved.commonAncestorContainer) ? saved : range());
  }

  function insert(markdown, start) {
    if (!markdown) {
      restore(start);
      if (!start.collapsed) document.execCommand("delete");
      return;
    }
    const fragment = document.createElement("template");
    fragment.innerHTML = isNote() ? renderNoteBlocks(markdown, true) : renderMarkup(markdown, { docId: crypto.randomUUID(), editable: true });
    for (const item of fragment.content.querySelectorAll(".media-slot, .video, .footnote-ref, .footnotes")) {
      item.contentEditable = "false";
    }
    const inline = markdown === markdown.trim() && fragment.content.firstElementChild?.tagName === "P" &&
      fragment.content.children.length === 1;
    restore(start);
    if (inline) {
      document.execCommand("insertHTML", false, fragment.content.firstElementChild.innerHTML);
      return;
    }
    const insertion = selection().getRangeAt(0);
    insertion.deleteContents();
    let block = insertion.startContainer.nodeType === Node.ELEMENT_NODE ? insertion.startContainer : insertion.startContainer.parentElement;
    while (block.parentElement && block.parentElement !== target) block = block.parentElement;
    const last = fragment.content.lastElementChild;
    if (block !== target && target.contains(block)) {
      const tailRange = insertion.cloneRange();
      tailRange.setEndAfter(block);
      const tail = tailRange.extractContents();
      const after = block.nextSibling;
      target.insertBefore(fragment.content, after);
      target.insertBefore(tail, after);
      if (!block.textContent.trim() && !block.querySelector(".editor-media, .media-slot")) block.remove();
    } else insertion.insertNode(fragment.content);
    const caret = document.createRange();
    if (last?.nextElementSibling) { caret.selectNodeContents(last.nextElementSibling); caret.collapse(true); }
    else {
      const paragraph = document.createElement("p");
      paragraph.append(document.createElement("br"));
      last?.after(paragraph);
      caret.selectNodeContents(paragraph); caret.collapse(true);
    }
    restore(caret);
    target.dispatchEvent(new Event("input", { bubbles: true }));

  }

  return {
    range,
    insert,
    pressed(command) {
      const selected = selection();
      return Boolean(selected?.rangeCount && target.contains(selected.getRangeAt(0).commonAncestorContainer) &&
        document.queryCommandState(command));
    },
    decorate(kind, color) {
      const palette = kind === "mark" ? highlightColors : inkColors;
      const saved = range();
      if (!Object.hasOwn(palette, color) || saved.collapsed || !saved.toString().trim()) return false;
      const { startContainer, startOffset, endContainer, endOffset, commonAncestorContainer } = saved;
      const walker = document.createTreeWalker(commonAncestorContainer, NodeFilter.SHOW_TEXT);
      const parts = [];
      for (let text = walker.currentNode; text; text = walker.nextNode()) {
        if (text.nodeType !== Node.TEXT_NODE || !saved.intersectsNode(text) || text.parentElement?.closest('[contenteditable="false"]')) continue;
        const start = text === startContainer ? startOffset : 0;
        const end = text === endContainer ? endOffset : text.length;
        if (end > start) parts.push({ text, start, end });
      }
      if (!parts.length) return false;
      const decorated = parts.map(({ text, start, end }) => {
        if (end < text.length) text.splitText(end);
        const selected = start ? text.splitText(start) : text;
        const wrapper = document.createElement(kind === "mark" ? "mark" : "span");
        wrapper.setAttribute("data-" + kind, color);
        selected.replaceWith(wrapper);
        wrapper.append(selected);
        return selected;
      });
      const updated = document.createRange();
      updated.setStart(decorated[0], 0);
      updated.setEnd(decorated.at(-1), decorated.at(-1).length);
      restore(updated);
      target.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    },
    format(command, value) {
      restore(range());
      document.execCommand(command, false, value);
    },
  };
}
