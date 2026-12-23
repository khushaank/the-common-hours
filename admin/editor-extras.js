import { renderMarkup, loadImageSlot, enhanceVideos, enhanceAudio, inkColors, highlightColors } from "./rich.js";
import { clipboardMarkdown } from "./visual-editor.js";

// Literal matching deliberately avoids regular expressions supplied by the user.
export function literalMatches(text, query, sensitive = false) {
  if (!query) return [];
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), sensitive ? "gu" : "giu");
  return [...text.matchAll(pattern)].map(match => ({ start: match.index, end: match.index + match[0].length }));
}

export function pastedTitle(text) {
  const lines = text.replace(/\r\n?/g, "\n").trim().split("\n");
  const title = lines.shift()?.replace(/^#{1,6}\s+/, "").replace(/^(\*\*|__)(.*)\1$/, "$2").trim();
  const body = lines.join("\n").trimStart();
  return title && title.length <= 180 && body.trim() && !/^(?:[-*>]|\d+[.)]|```|~~~|https?:)/.test(title) ? { title, body } : null;
}

export function setupEditorExtras({ editor, body, visual, previewBody, previewPanel, image, attachments, isNote, replace }) {
  const findPanel = document.querySelector("#editor-find");
  const find = document.querySelector("#editor-find-text");
  const replacement = document.querySelector("#editor-replace-text");
  const result = document.querySelector("#editor-find-status");
  const sensitive = document.querySelector("#editor-find-case");
  let active = -1;
  let fingerprint;
  const source = () => previewPanel.hidden;
  function searchable() {
    if (source()) return { text: body.value };
    const nodes = [];
    const walker = document.createTreeWalker(previewBody, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: node => node.parentElement.closest('[contenteditable="false"], .editor-media, button') ? NodeFilter.FILTER_REJECT :
        node.nodeType === Node.TEXT_NODE || node.nodeName === "BR" ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
    });
    let text = "", block;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeName === "BR") { text += "\n"; continue; }
      const parent = node.parentElement.closest("p, h1, h2, h3, h4, h5, h6, li, pre, blockquote, td");
      if (parent !== block && text) text += "\n";
      block = parent;
      nodes.push({ node, start: text.length, end: text.length + node.length });
      text += node.data;
    }
    return { text, nodes };
  }
  function rangeFor(data, match) {
    const first = data.nodes.find(part => part.end > match.start);
    const last = data.nodes.find(part => part.end >= match.end);
    if (!first || !last) return null;
    const range = document.createRange();
    range.setStart(first.node, match.start - first.start);
    range.setEnd(last.node, match.end - last.start);
    return range;
  }
  function scan() {
    const data = searchable();
    const key = JSON.stringify([data.text, find.value, sensitive.checked, source()]);
    if (key !== fingerprint) { active = -1; fingerprint = key; }
    return { ...data, matches: literalMatches(data.text, find.value, sensitive.checked) };
  }
  function show(step = 1) {
    const data = scan();
    if (!data.matches.length) { result.textContent = find.value ? "No matches" : "Enter text to find"; return; }
    active = (active + step + data.matches.length) % data.matches.length;
    const current = data.matches[active];
    if (source()) { body.focus(); body.setSelectionRange(current.start, current.end); }
    else {
      const range = rangeFor(data, current);
      if (range) {
        previewBody.focus();
        document.getSelection().removeAllRanges();
        document.getSelection().addRange(range);
        range.startContainer.parentElement.scrollIntoView({ block: "center" });
      }
    }
    result.textContent = (active + 1) + " of " + data.matches.length;
    find.focus();
  }
  function open(withReplace) {
    const selected = source() ? body.value.slice(body.selectionStart, body.selectionEnd) : visual.range().toString();
    if (selected) find.value = selected;
    document.querySelector("#editor-replacement").hidden = !withReplace;
    findPanel.hidden = false;
    active = -1; fingerprint = undefined;
    result.textContent = "";
    find.focus(); find.select();
  }
  function close() { findPanel.hidden = true; (source() ? body : previewBody).focus(); }
  document.querySelector("#editor-open-find").addEventListener("click", () => open(false));
  document.querySelector("#editor-open-replace").addEventListener("click", () => open(true));
  document.querySelector("#editor-find-close").addEventListener("click", close);
  document.querySelector("#editor-find-next").addEventListener("click", () => show(1));
  document.querySelector("#editor-find-previous").addEventListener("click", () => show(-1));
  find.addEventListener("input", () => { const { matches } = scan(); result.textContent = matches.length + " matches"; });
  sensitive.addEventListener("change", () => { const { matches } = scan(); result.textContent = matches.length + " matches"; });
  function replaceMatches(all) {
    const data = scan();
    if (!data.matches.length) { show(); return; }
    const chosen = all ? data.matches : [data.matches[active < 0 ? 0 : active]];
    const growth = chosen.reduce((total, match) => total + replacement.value.length - (match.end - match.start), 0);
    if (body.value.length + growth > body.maxLength) { result.textContent = "Replacement exceeds the entry length limit."; return; }
    for (const match of [...chosen].reverse()) {
      if (source()) body.setRangeText(replacement.value, match.start, match.end, "end");
      else {
        const range = rangeFor(data, match);
        if (range) { previewBody.focus(); document.getSelection().removeAllRanges(); document.getSelection().addRange(range); document.execCommand("insertText", false, replacement.value); }
      }
    }
    (source() ? body : previewBody).dispatchEvent(new Event("input", { bubbles: true }));
    fingerprint = undefined;
    result.textContent = chosen.length + (chosen.length === 1 ? " replacement" : " replacements");
    find.focus();
  }
  document.querySelector("#editor-replace-one").addEventListener("click", () => replaceMatches(false));
  document.querySelector("#editor-replace-all").addEventListener("click", () => replaceMatches(true));
  document.addEventListener("keydown", event => {
    if (editor.closest("[hidden]") || event.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && ["f", "h"].includes(event.key.toLowerCase()) &&
        !document.querySelector("dialog[open]")) {
      event.preventDefault(); open(event.key.toLowerCase() === "h");
    } else if (!findPanel.hidden && event.key === "Escape") { event.preventDefault(); close(); }
    else if (findPanel.contains(event.target) && event.key === "Enter") { event.preventDefault(); show(event.shiftKey ? -1 : 1); }
  });
  // A title is inferred only for the first multi-line paste into a blank article.
  editor.addEventListener("paste", event => {
    if (isNote() || ![body, previewBody].some(target => target === event.target || target.contains(event.target)) ||
        editor.elements.namedItem("title").value.trim() || body.value.trim()) return;
    const text = event.clipboardData?.getData("text/plain") || "";
    const plain = pastedTitle(text);
    const inferred = plain && (pastedTitle(clipboardMarkdown(event.clipboardData, text) || text) || plain);
    if (!inferred || inferred.body.length > body.maxLength) return;
    event.preventDefault(); event.stopImmediatePropagation();
    editor.elements.namedItem("title").value = inferred.title;
    editor.elements.namedItem("title").dispatchEvent(new Event("input", { bubbles: true }));
    replace(inferred.body, source() ? body.selectionStart : visual.range(), source() ? body.selectionEnd : undefined);
  }, true);
  // Keep exact color samples beside their names inside the dropdown.
  for (const [id, colors] of [["ink-color", inkColors], ["highlight-color", highlightColors]]) {
    const select = document.getElementById(id);
    const wrapper = document.createElement("span");
    wrapper.className = "palette-dropdown" + (select.classList.contains("entry-only") ? " entry-only" : "");
    const trigger = document.createElement("button");
    const menu = document.createElement("div");
    trigger.type = "button";
    trigger.className = "palette-trigger";
    trigger.textContent = select.getAttribute("aria-label") + " ▾";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    menu.id = id + "-menu";
    menu.className = "palette-menu";
    menu.setAttribute("popover", "auto");
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", select.getAttribute("aria-label"));
    trigger.setAttribute("popovertarget", menu.id);
    const choices = [];
    for (const color of Object.keys(colors)) {
      const button = document.createElement("button");
      const sample = document.createElement("span");
      button.type = "button";
      button.className = "palette-menu-option";
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", "false");
      sample.className = "palette-preview palette-" + id + "-" + color;
      sample.setAttribute("aria-hidden", "true");
      button.append(sample, color[0].toUpperCase() + color.slice(1));
      button.addEventListener("mousedown", event => event.preventDefault());
      button.addEventListener("click", () => {
        menu.hidePopover();
        for (const choice of choices) choice.setAttribute("aria-selected", String(choice === button));
        select.value = color;
        select.dispatchEvent(new Event("change"));
      });
      choices.push(button);
      menu.append(button);
    }
    menu.addEventListener("beforetoggle", event => {
      if (event.newState !== "open") return;
      const rect = trigger.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - 180)) + "px";
      menu.style.top = Math.max(8, Math.min(rect.bottom + 4, innerHeight - 200)) + "px";
    });
    menu.addEventListener("toggle", event => {
      trigger.setAttribute("aria-expanded", String(event.newState === "open"));
      if (event.newState === "open") choices[0].focus();
    });
    menu.addEventListener("keydown", event => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const at = choices.indexOf(document.activeElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1 :
        (at + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
      choices[next].focus();
    });
    trigger.addEventListener("keydown", event => {
      if (event.key === "ArrowDown") { event.preventDefault(); menu.showPopover(); }
    });
    select.hidden = true;
    wrapper.append(trigger, menu);
    select.after(wrapper);
  }
  const full = document.querySelector("#editor-fullscreen");
  let fallbackFullscreen = false;
  function updateFullscreen() {
    const enabled = Boolean(document.fullscreenElement) || fallbackFullscreen;
    document.body.classList.toggle("editor-fullscreen", enabled);
    full.setAttribute("aria-pressed", String(enabled)); full.title = enabled ? "Exit full screen" : "Full screen";
    full.setAttribute("aria-label", full.title);
  }
  full.addEventListener("click", async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (fallbackFullscreen) fallbackFullscreen = false;
    else try { await document.documentElement.requestFullscreen(); } catch { fallbackFullscreen = true; }
    updateFullscreen();
  });
  document.addEventListener("fullscreenchange", updateFullscreen);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && fallbackFullscreen) { fallbackFullscreen = false; updateFullscreen(); }
  });
  // Media previews are created only in response to the author's Preview action.
  const mediaDialog = document.querySelector("#editor-media-dialog");
  const mediaContent = mediaDialog.querySelector(".editor-media-content");
  mediaDialog.querySelector("button").addEventListener("click", () => mediaDialog.close());
  mediaDialog.addEventListener("close", () => { mediaContent.replaceChildren(); previewBody.focus(); });
  editor.addEventListener("click", async event => {
    const button = event.target.closest("[data-media-preview]");
    if (!button) return;
    const row = button.closest(".editor-media");
    mediaContent.replaceChildren();
    mediaDialog.showModal();
    if (row.dataset.image) {
      const slot = document.createElement("span");
      slot.dataset.image = row.dataset.image; slot.dataset.alt = row.dataset.alt;
      slot.className = "media-slot"; mediaContent.append(slot);
      await loadImageSlot(slot, image);
    } else {
      const markdown = row.dataset.editorMarkdown || "::video " + row.querySelector(".video-link").href;
      mediaContent.innerHTML = renderMarkup(markdown);
      enhanceVideos(mediaContent);
      enhanceAudio(mediaContent, attachments.download);
    }
  });
  function mediaBlock(row) {
    return row.parentElement?.tagName === "P" && row.parentElement.childNodes.length === 1 ? row.parentElement : row;
  }
  function movementControls() {
    for (const row of previewBody.querySelectorAll('.editor-media:not([data-move-ready]), [data-carousel-id]:not([data-move-ready])')) {
      row.dataset.moveReady = "";
      const controls = document.createElement("span");
      controls.className = "editor-media-controls";
      for (const [step, label] of [[-1, "Move media up"], [1, "Move media down"]]) {
        const button = document.createElement("button");
        button.type = "button"; button.textContent = step < 0 ? "↑" : "↓";
        button.setAttribute("aria-label", label);
        button.addEventListener("click", () => {
          const block = mediaBlock(row);
          const sibling = step < 0 ? block.previousElementSibling : block.nextElementSibling;
          if (!sibling) return;
          sibling[step < 0 ? "before" : "after"](block);
          previewBody.dispatchEvent(new Event("input", { bubbles: true }));
          button.focus();
        });
        controls.append(button);
      }
      row.append(controls);
    }
  }
  movementControls();
  new MutationObserver(movementControls).observe(previewBody, { childList: true, subtree: true });
  let dragged;
  previewBody.addEventListener("dragstart", event => {
    const row = event.target.closest('.editor-media, [data-carousel-id]');
    if (!row || !previewBody.contains(row)) return;
    dragged = mediaBlock(row);
    event.dataTransfer.effectAllowed = "move";
    // Never trust an external drag's markup or use it as an editor command.
    event.dataTransfer.setData("text/plain", "Move media");
  });
  previewBody.addEventListener("dragover", event => { if (dragged) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } });
  previewBody.addEventListener("dragend", () => { dragged = null; });
  previewBody.addEventListener("drop", event => {
    event.preventDefault();
    if (!dragged || !previewBody.contains(dragged)) return;
    const position = document.caretPositionFromPoint?.(event.clientX, event.clientY);
    let range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
    if (position) { range = document.createRange(); range.setStart(position.offsetNode, position.offset); range.collapse(true); }
    if (range && previewBody.contains(range.startContainer) && !dragged.contains(range.startContainer)) {
      let block = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement;
      while (block.parentElement && block.parentElement !== previewBody) block = block.parentElement;
      if (block !== previewBody && block !== dragged) {
        const rect = block.getBoundingClientRect();
        block[event.clientY < rect.top + rect.height / 2 ? "before" : "after"](dragged);
      } else if (block === previewBody) previewBody.append(dragged);
      previewBody.dispatchEvent(new Event("input", { bubbles: true }));
    }
    dragged = null;
  });
  // Notes use separate attachment lists; reorder within each list by drag or arrow controls.
  const notes = document.querySelector("#note-attachments");
  notes.addEventListener("dragover", event => { if (event.dataTransfer.types.includes("text/x-common-hours-note")) event.preventDefault(); });
  return { closeFind: close };
}
