import { attachmentLimit, imageSource, missingFeature, readMediaImage, videoFrom } from "./common.js";
import { noteReferenceLimit, readNote, writeNote } from "./note.js";
import { carouselMarkup } from "./carousel.js";
import { renderMarkup, renderNoteBlocks, renderNoteText, renderText } from "./rich.js";
import { clipboardMarkdown, createVisualEditor, visualMarkdown } from "./visual-editor.js";


const MAX_INPUT = 15 * 1024 * 1024;
const MAX_IMAGE = 1000000;
const allowedImages = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);

export async function encodeImage(file) {
  if (!file?.size || !allowedImages.has(file.type)) throw new Error("Choose a JPEG, PNG, WebP, GIF, or AVIF image.");
  if (file.size > MAX_INPUT) throw new Error("Choose an image under 15 MB.");
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "#fffefa";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [.87, .7, .5]) {
      const data = canvas.toDataURL("image/jpeg", quality);
      const encoded = data.slice(data.indexOf(",") + 1);
      if (data.startsWith("data:image/jpeg;base64,") && encoded.length <= Math.ceil(MAX_IMAGE / 3) * 4) {
        return { encoded, width: canvas.width, height: canvas.height };
      }
    }
    throw new Error("The image could not be compressed below 1 MB.");
  } finally {
    URL.revokeObjectURL(url);
  }
}


const markdownLabel = text => text.replace(/[\\[\]*_`<>&]/g, "\\$&").replace(/[\r\n]+/g, " ");
const imageTypes = [...allowedImages].join(",");
const toolbarFormats = [
  ["@carousel", "Photo carousel"],
  ["list", "Bulleted list", "- List item"],
  ["numbered", "Numbered list", "1. List item"],
  ["quote", "Book quote"],
  ["code", "Code block"],
  ["audio", "Audio"],
  ["library", "Image library"],
  ["video", "Embed video"],
  ["link", "Link"],
  ["divider", "Divider", "---"],
];
const inlineFormats = {
  bold: ["**", "**", "Bold text"],
  italic: ["*", "*", "Italic text"],
  underline: ["[", "]{underline}", "Underlined text"],
};
const commands = [
  ["image", "Image"],
  ["audio", "Audio"],
  ["quote", "Book quote"],
  ["code", "Code block"],
  ["video", "Video"],
  ["carousel", "Photo carousel"],
  ["file", "File"],
  ["pdf", "PDF"],
  ["entry", "Link to entry"],
  ["footnote", "Footnote", "^[Footnote text]"],
];

export const isSupportedImage = file => allowedImages.has(file.type);

const imageNames = new WeakMap();
export const imageName = file => imageNames.get(file) || file.name.slice(0, 200);
export function promptImageAlt(file) {
  const name = prompt("Image name", file.name)?.trim();
  if (name === undefined) return null;
  if (name.length > 200) throw new Error("Use 200 characters or fewer for the image name.");
  imageNames.set(file, name || file.name.slice(0, 200));
  const alt = prompt("Alt text (optional; defaults to the image name).\n" + file.name);
  if (alt === null) return null;
  const value = alt.trim() || imageName(file);
  if (value.length > 200) throw new Error("Use 200 characters or fewer for alt text.");
  return value;
}

export async function entryExcerpt(body, title, markdown = true) {
  let text = body;
  if (markdown && body) {
    const { renderMarkup } = await import("./rich.js");
    const container = document.createElement("template");
    container.innerHTML = renderMarkup(body);
    container.content.querySelectorAll(".media-slot, .video, .footnotes, .footnote-ref").forEach(element => element.remove());
    text = [...container.content.childNodes].map(node => node.textContent).join(" ");
  }
  const excerpt = text.trim().replace(/\s+/g, " ") || title.trim();
  if (excerpt.length <= 240) return excerpt;
  const limit = excerpt.lastIndexOf(" ", 239);
  return excerpt.slice(0, limit > 160 ? limit : 239).replace(/[\uD800-\uDBFF]$/, "").trimEnd() + "…";
}

export async function uploadImage(api, file, alt) {
  const record = await encodeImage(file);
  if (alt) record.alt = alt;
  let saved;
  try {
    [saved] = await api("media", { method: "POST", body: record, prefer: "return=representation" });
  } catch (error) {
    if (!alt || !["PGRST204", "42703"].includes(error.code)) throw error;
    delete record.alt;
    [saved] = await api("media", { method: "POST", body: record, prefer: "return=representation" });
  }
  if (!saved?.id) throw new Error("The image could not be saved.");
  return saved;
}

export const loadImage = readMediaImage;

export function setupEditorTools(editor, api, attachments, getEntries, getReferences = () => [], books = null) {
  const body = editor.elements.namedItem("body");
  const dialog = document.querySelector("#insert-dialog");
  const insert = document.querySelector("#insert-form");
  const insertStatus = document.querySelector("#insert-status");
  const quoteLibrary = document.querySelector("#quote-library");
  const quoteBook = document.querySelector("#quote-book");
  const quoteSaved = document.querySelector("#quote-saved");
  const quoteLibraryStatus = document.querySelector("#quote-library-status");
  let quoteBooks = [];
  let quoteRevision = 0;
  document.querySelector("#quote-add-book").addEventListener("click", () => {
    if (!books) return;
    const dialog = document.querySelector("#book-dialog");
    dialog.addEventListener("close", () => {
      if (insertion?.type !== "quote") return;
      const previous = quoteBook.value;
      quoteBooks = books.get();
      quoteBook.replaceChildren(new Option("No book", ""));
      for (const book of quoteBooks) quoteBook.add(new Option([book.title || "Untitled book", book.author].filter(Boolean).join(" — "), book.id));
      quoteBook.value = previous;
    }, { once: true });
    books.add();
  });
  quoteBook.addEventListener("change", () => {
    const book = quoteBooks.find(item => item.id === quoteBook.value);
    quoteSaved.replaceChildren(new Option("Write a quote", ""));
    for (const [index, quote] of (book?.quotes || []).entries()) quoteSaved.add(new Option(quote.slice(0, 100), String(index)));
    insert.elements.namedItem("label").value = book ? [book.title, book.author].filter(Boolean).join(" — ") : "";
  });
  quoteSaved.addEventListener("change", () => {
    const book = quoteBooks.find(item => item.id === quoteBook.value);
    if (book && quoteSaved.value !== "") insert.elements.namedItem("block_text").value = book.quotes[Number(quoteSaved.value)] || "";
  });
  const cancel = document.querySelector("#cancel-insert");
  const previewBody = document.querySelector("#preview-body");
  const writePanel = document.querySelector("#write-panel");
  const previewPanel = document.querySelector("#entry-preview");
  const writeMode = document.querySelector("#write-mode");
  const previewMode = document.querySelector("#preview-mode");
  const menu = document.querySelector("#command-menu");
  const count = document.querySelector("#word-count");
  const blockFormat = document.querySelector("#block-format");
  const status = document.querySelector("#status");
  const entryDialog = document.querySelector("#entry-link-dialog");
  const entrySearch = document.querySelector("#entry-link-search");
  const entryResults = document.querySelector("#entry-link-results");
  let insertion;
  let command;
  let active = 0;
  let matches = [];
  let attachmentId;
  let linkRange;
  let library;
  let previousBody;
  let displayMarkdown = true;
  let note = false;
  let noteAssets = { photos: [], references: [], carousels: [] };
  const carouselTitles = new Map();
  let editorRevision = 0;
  const previewImages = new Map();
  const image = id => {
    if (!previewImages.has(id)) previewImages.set(id, loadImage(api, id).catch(error => {
      previewImages.delete(id);
      throw error;
    }));
    return previewImages.get(id);
  };
  const visual = createVisualEditor(previewBody, image, () => note);
  const bodyControl = () => previewPanel.hidden ? body : previewBody;
  const focus = () => bodyControl().focus();
  if (body.ownerDocument) void import("./editor-extras.js").then(({ setupEditorExtras }) => setupEditorExtras({
    editor, body, visual, previewBody, previewPanel, image, attachments, isNote: () => note, replace,
  })).catch(() => { status.textContent = "Additional editor tools could not load. Reload the desk."; });

  function checkSpace(length, start, end) {
    const replaced = typeof start === "number" ? end - start : start.toString().length;
    if (body.value.length - replaced + length > body.maxLength) {
      throw new Error("This entry has reached its length limit.");
    }
  }

  function replace(text, start, end, selection) {
    checkSpace(text.length, start, end);
    if (typeof start !== "number") {
      if (previewPanel.hidden || !previewBody.contains(start.commonAncestorContainer)) throw new Error("Choose where to insert this in the preview.");
      document.querySelector("#insert-dialog[open], #entry-link-dialog[open], #library-dialog[open], #carousel-dialog[open]")?.close();
      visual.insert(text, start);
      return;
    }
    body.setRangeText(text, start, end, "end");
    body.focus();
    if (selection) body.setSelectionRange(start + selection[0], start + selection[1]);
    body.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function closeMenu() {
    command = undefined;
    menu.hidden = true;
    menu.style.left = "";
    menu.style.top = "";
    menu.replaceChildren();
  }

  function renderMenu() {
    const options = matches.map(([key, name], index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.command = key;
      button.dataset.index = index;
      button.classList.toggle("active", index === active);
      button.textContent = name;
      const shortcut = document.createElement("kbd");
      shortcut.textContent = key.startsWith("@") ? key : "/" + key;
      button.append(shortcut);
      return button;
    });
    menu.replaceChildren(...options);
    menu.hidden = !options.length;
    menu.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }

  function updateMenu() {
    const range = previewPanel.hidden ? null : visual.range();
    const end = range ? range.startOffset : body.selectionStart;
    const before = range ? range.startContainer.nodeValue?.slice(0, end) || "" : body.value.slice(0, end);
    const match = note ? /(?:^|\s)(@)([a-z]*)$/i.exec(before) || /(?:^|\s)(\/)([^/\n]*)$/u.exec(before) :
      /(?:^|[^\p{L}\p{N}_@./-])([/@])([a-z0-9_-]*)$/iu.exec(before);
    if ((range ? !range.collapsed : body.selectionEnd !== end) || !match) { closeMenu(); return; }
    const [, trigger, value] = match;
    if (/\s$/.test(value)) { closeMenu(); return; }
    const query = value.toLowerCase();
    if (note && trigger === "@") {
      matches = [["@image", "Add a photo"], ["@carousel", "Photo carousel"]].filter(([key]) => key.slice(1).startsWith(query));
    } else if (note) {
      matches = [...commands.filter(([key, name]) => key.startsWith(query) || name.toLowerCase().startsWith(query)), ...getEntries().filter(entry => entry.published && !entry.is_note &&
        [entry.slug, entry.title].some(field => field.toLowerCase().includes(query)))
        .slice(0, 12).map(entry => [entry.slug, entry.title, entry])];
    } else if (trigger === "@") {
      const saved = getReferences().filter(ref => ref.alias.startsWith(query) || ref.label.toLowerCase().startsWith(query));
      const entries = getEntries().filter(entry => entry.published && query &&
        (entry.slug.startsWith(query) || entry.title.toLowerCase().startsWith(query)) &&
        !saved.some(ref => ref.alias === entry.slug));
      matches = [...saved.map(ref => ["@" + ref.alias, ref.label, ref.url]),
        ...entries.map(entry => ["@" + entry.slug, entry.title, "?post=" + entry.slug])].slice(0, 12);
      if (query && "carousel".startsWith(query)) matches.unshift(["@carousel", "Photo carousel"]);
    } else {
      matches = commands.filter(([key, name]) => key.startsWith(query) || name.toLowerCase().startsWith(query));
    }
    if (!matches.length) { closeMenu(); return; }
    if (range) {
      range.setStart(range.startContainer, end - value.length - 1);
      command = { start: range };
    } else command = { start: end - value.length - 1, end };
    active = 0;
    renderMenu();
  }

  function refresh() {
    closeMenu();
    updateBlockFormat();
    const words = body.value.trim().split(/\s+/).filter(Boolean).length;
    count.textContent = words + (words === 1 ? " word" : " words");
  }

  function updateBlockFormat() {
    const start = body.value.slice(0, body.selectionStart).lastIndexOf("\n") + 1;
    blockFormat.value = /^(#{1,6})\s/.exec(body.value.slice(start))?.[1].length.toString() || "";
  }

  function openImageLibrary(onPick, onClose, onError) {
    library ??= import("./image-library.js").then(({ setupImageLibrary }) => setupImageLibrary(api, id => loadImage(api, id), attachments.uploadMedia, promptImageAlt));
    void library.then(open => open(onPick, onClose)).catch(() => {
      library = undefined;
      onError("The image library could not open. Try again.");
    });
  }

  const noteAttachments = document.querySelector("#note-attachments");

  let draggedNote;
  function addReorder(item, assets, asset) {
    item.draggable = true;
    item.addEventListener("dragstart", event => {
      draggedNote = { assets, asset };
      event.dataTransfer.setData("text/x-common-hours-note", "move");
      event.dataTransfer.effectAllowed = "move";
    });
    item.addEventListener("dragend", () => { draggedNote = null; });
    function move(from, to) {
      if (from === to || to < 0 || to >= assets.length) return;
      const [value] = assets.splice(from, 1);
      assets.splice(to, 0, value);
      renderNoteAssets();
      body.dispatchEvent(new Event("input", { bubbles: true }));
    }
    item.addEventListener("dragover", event => { if (draggedNote?.assets === assets) event.preventDefault(); });
    item.addEventListener("drop", event => {
      event.preventDefault();
      if (draggedNote?.assets === assets) move(assets.indexOf(draggedNote.asset), assets.indexOf(asset));
      draggedNote = null;
    });
    for (const [step, label] of [[-1, "Move up"], [1, "Move down"]]) {
      const button = document.createElement("button");
      button.type = "button"; button.textContent = step < 0 ? "↑" : "↓";
      button.setAttribute("aria-label", label);
      button.disabled = assets.indexOf(asset) + step < 0 || assets.indexOf(asset) + step >= assets.length;
      button.addEventListener("click", () => move(assets.indexOf(asset), assets.indexOf(asset) + step));
      item.append(button);
    }
  }

  function renderNoteAssets() {
    const items = [];
    for (const assets of [noteAssets.photos, noteAssets.references]) {
      for (const asset of assets) {
        const label = asset.alt || asset.title || "Photo";
        const item = document.createElement("li");
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "Remove";
        remove.setAttribute("aria-label", "Remove " + label);
        remove.addEventListener("click", () => {
          assets.splice(assets.indexOf(asset), 1);
          renderNoteAssets();
          body.dispatchEvent(new Event("input", { bubbles: true }));
          focus();
        });
        if (asset.id) {
          const thumbnail = document.createElement("span");
          thumbnail.textContent = "▧";
          item.append(thumbnail);
          item.className = "editor-media";
          item.dataset.image = asset.id;
          item.dataset.alt = asset.alt || "";
          const preview = document.createElement("button");
          preview.type = "button";
          preview.dataset.mediaPreview = "";
          preview.textContent = "Preview";
          item.append(preview);
        }
        const title = document.createElement("span");
        title.textContent = label;
        item.append(title, remove);
        addReorder(item, assets, asset);
        items.push(item);
      }
    }
    for (const id of noteAssets.carousels) {
      const item = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = carouselTitles.get(id) || "Photo carousel";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove " + label.textContent);
      remove.addEventListener("click", () => {
        noteAssets.carousels = noteAssets.carousels.filter(item => item !== id);
        renderNoteAssets();
        body.dispatchEvent(new Event("input", { bubbles: true }));
        focus();
      });
      item.append(label, remove);
      addReorder(item, noteAssets.carousels, id);
      items.push(item);
    }
    noteAttachments.replaceChildren(...items);
  }

  function addNotePhoto(start, end) {
    const revision = editorRevision;
    const value = body.value;
    openImageLibrary(({ id, alt }) => {
      if (revision !== editorRevision || value !== body.value || !note) return;
      if (noteAssets.photos.some(photo => photo.id === id)) throw new Error("This photo is already attached.");
      noteAssets.photos.push({ id, alt: String(alt || "").slice(0, 200) });
      renderNoteAssets();
      replace("", start, end);
      if (typeof start !== "number") body.dispatchEvent(new Event("input", { bubbles: true }));
    }, focus, message => { status.textContent = message; });
  }

  function addCarousel(start, end) {
    const revision = editorRevision;
    void attachments.carousel({
      onPick: asset => {
        if (revision !== editorRevision) return;
        if (!note) { replace("\n\n" + carouselMarkup(asset.id) + "\n\n", start, end); return; }
        if (noteAssets.carousels.includes(asset.id)) throw new Error("This carousel is already attached.");
        noteAssets.carousels.push(asset.id);
        carouselTitles.set(asset.id, asset.title);
        renderNoteAssets();
        replace("", start, end);
        if (typeof start !== "number") body.dispatchEvent(new Event("input", { bubbles: true }));
      },
      onClose: focus,
    }).catch(error => { status.textContent = error.message; });
  }

  blockFormat.addEventListener("change", () => {
    if (!previewPanel.hidden) {
      visual.format("formatBlock", blockFormat.value ? "h" + blockFormat.value : "p");
      return;
    }
    const start = body.value.slice(0, body.selectionStart).lastIndexOf("\n") + 1;
    const last = Math.max(body.selectionStart, body.selectionEnd - 1);
    const newline = body.value.indexOf("\n", last);
    const end = newline < 0 ? body.value.length : newline;
    const prefix = blockFormat.value ? "#".repeat(Number(blockFormat.value)) + " " : "";
    try {
      replace(body.value.slice(start, end).split("\n").map(line => prefix + line.replace(/^#{1,6}[ \t]+/, "")).join("\n"), start, end);
    } catch (error) { status.textContent = error.message; updateBlockFormat(); }
  });
  body.addEventListener("select", updateBlockFormat);
  body.addEventListener("keyup", updateBlockFormat);

  function choose([type, name, template], selected = "") {
    const { start, end } = command;
    closeMenu();
    if (note && type === "library") { addNotePhoto(start, end); return; }
    if (note && type === "image") { addNotePhoto(start, end); return; }
    if (type === "@carousel" || type === "carousel") {
      addCarousel(start, end);
      return;
    }
    if (note && (type === "@image" || getEntries().some(entry => entry.slug === type))) {
      if (type === "@image") { addNotePhoto(start, end); return; }
      if (noteAssets.references.some(reference => reference.slug === type)) {
        status.textContent = "This article is already referenced.";
        return;
      }
      if (noteAssets.references.length >= noteReferenceLimit) {
        status.textContent = "A note can reference up to eight articles.";
        return;
      }
      noteAssets.references.push({ slug: type, title: name });
      renderNoteAssets();
      replace("", start, end);
      return;
    }
    if (type.startsWith("@")) {
      try {
        let href = template;
        if (!/^\?post=[a-z0-9-]{1,120}$/.test(href)) {
          const url = new URL(href);
          if (url.protocol !== "https:" || url.username || url.password) throw new Error("This reference needs a valid HTTPS URL.");
          href = url.href;
        }
        replace("[" + markdownLabel(name) + "](<" + href + ">)", start, end);
      } catch (error) { status.textContent = error.message; }
      return;
    }
    if (type === "library") {
      openImageLibrary(({ id, alt, title }) => {
        replace("\n\n![" + markdownLabel(alt) + "](media:" + id + (title ? ' "' + title.replace(/[\\"]/g, "\\$&").replace(/[\r\n]+/g, " ") + '"' : "") + ")\n\n", start, end);
      }, focus, message => { status.textContent = message; });
      return;
    }
    if (type === "entry") {
      linkRange = { start, end };
      entrySearch.value = "";
      renderEntryLinks();
      entryDialog.showModal();
      entrySearch.focus();
      return;
    }
    if (template) {
      try {
        if (selected && type !== "divider") {
          const formatted = selected.split("\n").map((line, index) =>
            (type === "numbered" ? (index + 1) + ". " : template.slice(0, template.indexOf(" ") + 1)) + line).join("\n");
          replace("\n\n" + formatted + "\n\n", start, end);
          return;
        }
        const line = type === "footnote" ? template : "\n\n" + template + "\n\n";
        const text = /[A-Za-z].*/.exec(template)?.[0].replace(/[*\]]+$/, "");
        const at = text ? line.indexOf(text) : -1;
        replace(line, start, end, at >= 0 ? [at, at + text.length] : undefined);
      } catch (error) { status.textContent = error.message; }
      return;
    }

    insertion = { type, start, end };
    const revision = ++quoteRevision;
    quoteLibrary.hidden = type !== "quote";
    if (type === "quote") {
      quoteBooks = [];
      quoteBook.replaceChildren(new Option("No book", ""));
      quoteSaved.replaceChildren(new Option("Write a quote", ""));
      quoteLibraryStatus.textContent = books ? "Loading books…" : "";
      if (books) void books.load().then(() => {
        if (revision !== quoteRevision) return;
        quoteBooks = books.get();
        for (const book of quoteBooks) quoteBook.add(new Option([book.title || "Untitled book", book.author].filter(Boolean).join(" — "), book.id));
        quoteLibraryStatus.textContent = "";
      }).catch(() => { if (revision === quoteRevision) quoteLibraryStatus.textContent = "Books could not load. You can still write a quote."; });
    }
    insert.reset();
    insert.elements.namedItem("label").value = type === "quote" ? "" : selected;
    attachmentId = undefined;
    insertStatus.textContent = "";
    document.querySelector("#insert-title").textContent = type === "video" ? "Embed video" :
      type === "pdf" ? "Insert PDF" : "Insert " + name.toLowerCase();
    const label = insert.elements.namedItem("label");
    const url = insert.elements.namedItem("url");
    const file = insert.elements.namedItem("file");
    const isBlock = type === "quote" || type === "code";
    const isFile = ["image", "file", "pdf", "audio"].includes(type);
    const imageNameField = insert.elements.namedItem("image_name");
    if (imageNameField) imageNameField.parentElement.hidden = imageNameField.disabled = type !== "image";
    const blockText = insert.elements.namedItem("block_text");
    if (blockText) {
      blockText.parentElement.hidden = blockText.disabled = !isBlock;
      blockText.required = isBlock;
      blockText.value = isBlock ? selected : "";
      blockText.parentElement.firstChild.textContent = type === "code" ? "Code " : "Quote ";
    }
    label.parentElement.firstChild.textContent = type === "image" ? "Alt text (optional) " : type === "quote" ? "Book title (optional) " : type === "code" ? "Language (optional) " : "Link text ";
    label.parentElement.hidden = label.disabled = !(isBlock || type === "image" || type === "link");
    url.parentElement.hidden = url.disabled = isFile || isBlock;
    file.parentElement.hidden = file.disabled = !isFile;
    file.parentElement.firstChild.textContent = name + " ";
    label.required = type === "link";
    url.required = !url.disabled;
    file.required = isFile;
    file.accept = type === "image" ? imageTypes : type === "pdf" ? "application/pdf,.pdf" : type === "audio" ? "audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/ogg,audio/flac,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac" : "";
    dialog.showModal();
  }

  function renderEntryLinks() {
    const query = entrySearch.value.trim().toLowerCase();
    const entries = getEntries().filter(entry => entry.published && entry.title.toLowerCase().includes(query)).slice(0, 20);
    entryResults.replaceChildren();
    if (!entries.length) entryResults.textContent = "No matching published entries.";
    for (const entry of entries) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = entry.title;
      button.addEventListener("click", () => {
        try {
          replace("[" + markdownLabel(entry.title) + "](?post=" + entry.slug + ")", linkRange.start, linkRange.end);
          entryDialog.close();
        } catch (error) { entryResults.textContent = error.message; }
      });
      entryResults.append(button);
    }
  }

  entrySearch.addEventListener("input", renderEntryLinks);
  document.querySelector("#entry-link-close").addEventListener("click", () => entryDialog.close());
  entryDialog.addEventListener("close", focus);

  body.addEventListener("input", () => { refresh(); if (previewPanel.hidden) updateMenu(); });
  previewBody.addEventListener("input", () => {
    const value = visualMarkdown(previewBody);
    if (value.length > body.maxLength) {
      status.textContent = "This entry has reached its length limit.";
      previousBody = undefined;
      void renderPreview();
      return;
    }
    if (value !== body.value) {
      previousBody = body.value = value;
      displayMarkdown = true;
      body.dispatchEvent(new Event("input", { bubbles: true }));
    }
    updateMenu();
  });
  document.addEventListener("pointerdown", event => {
    if (!menu.hidden && !menu.contains(event.target)) closeMenu();
  });
  previewBody.addEventListener("blur", event => {
    if (!menu.contains(event.relatedTarget)) closeMenu();
  });
  body.addEventListener("click", updateBlockFormat);
  body.addEventListener("blur", event => {
    if (!menu.contains(event.relatedTarget)) closeMenu();
  });
  menu.addEventListener("focusout", event => {
    if (event.relatedTarget !== bodyControl() && !menu.contains(event.relatedTarget)) closeMenu();
  });
  function commandKey(event) {
    if (menu.hidden || event.isComposing) return;
    if (event.key === "Escape") { event.preventDefault(); closeMenu(); }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const moveFocus = menu.contains(document.activeElement);
      active = (active + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
      renderMenu();
      if (moveFocus) menu.children[active]?.focus();
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      choose(matches[active]);
    }
  }
  function formatInline(type) {
    if (!previewPanel.hidden) { visual.format(type); updateFormatState(); return; }
    const [prefix, suffix, sample] = inlineFormats[type];
    formatSource(prefix, suffix, sample);
  }

  function sourceHasFormat(prefix, suffix) {
    const { value, selectionStart: start, selectionEnd: end } = body;
    return (value.slice(Math.max(0, start - prefix.length), start) === prefix &&
      value.slice(end, end + suffix.length) === suffix &&
      (prefix !== "*" || value[start - 2] !== "*" && value[end + 1] !== "*")) ||
      (end - start > prefix.length + suffix.length && value.slice(start, start + prefix.length) === prefix &&
       value.slice(end - suffix.length, end) === suffix &&
       (prefix !== "*" || value[start + 1] !== "*" && value[end - 2] !== "*"));
  }

  function updateFormatState() {
    for (const [type, [prefix, suffix]] of Object.entries(inlineFormats)) {
      document.querySelector('[data-format="' + type + '"]').setAttribute("aria-pressed", String(
        previewPanel.hidden ? sourceHasFormat(prefix, suffix) : Boolean(visual.pressed?.(type))));
    }
  }

  document.addEventListener("selectionchange", updateFormatState);
  body.addEventListener("select", updateFormatState);
  body.addEventListener("input", updateFormatState);

  function formatSource(prefix, suffix, sample) {
    const { selectionStart: start, selectionEnd: end, value } = body;
    const selected = value.slice(start, end);
    const surrounded = value.slice(Math.max(0, start - prefix.length), start) === prefix &&
      value.slice(end, end + suffix.length) === suffix &&
      (prefix !== "*" || value[start - 2] !== "*" && value[end + 1] !== "*");
    try {
      if (surrounded && selected) replace(selected, start - prefix.length, end + suffix.length, [0, selected.length]);
      else {
        const text = selected || sample;
        replace(prefix + text + suffix, start, end, [prefix.length, prefix.length + text.length]);
      }
      updateFormatState();
    } catch (error) { status.textContent = error.message; }
  }

  function formatShortcut(event) {
    if (event.defaultPrevented || event.isComposing || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return false;
    const type = { b: "bold", i: "italic", u: "underline" }[event.key.toLowerCase()];
    if (!type) return false;
    event.preventDefault();
    formatInline(type);
    return true;
  }

  previewBody.addEventListener("keydown", event => { if (!formatShortcut(event)) commandKey(event); });
  menu.addEventListener("keydown", commandKey);
  body.addEventListener("keydown", event => {
    if (event.isComposing || formatShortcut(event)) return;
    if (menu.hidden) {
      if (note) return;
      if (event.key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const { value, selectionStart: start, selectionEnd: end } = body;
        if (start !== end) return;
        const lineStart = value.lastIndexOf("\n", start - 1) + 1;
        const lineEnd = value.indexOf("\n", start);
        const line = value.slice(lineStart, lineEnd === -1 ? undefined : lineEnd);
        const item = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]+)(.*)$/.exec(line);
        if (!item) return;
        const [, indent, marker, spaces, content] = item;
        if (start < lineStart + indent.length + marker.length + spaces.length) return;
        event.preventDefault();
        try {
          if (!content.trim()) {
            replace("", lineStart, lineStart + line.length);
          } else {
            const next = /^\d/.test(marker) ? Math.min(Number.parseInt(marker, 10) + 1, 999999999) + marker.at(-1) : marker;
            replace("\n" + indent + next + " ", start, end);
          }
        } catch (error) { status.textContent = error.message; }
      }
      return;
    }
    commandKey(event);
  });
  menu.addEventListener("mousedown", event => event.preventDefault());
  menu.addEventListener("click", event => {
    const button = event.target.closest("[data-command]");
    if (button && command) choose(matches[Number(button.dataset.index)]);
  });
  const formatTools = document.querySelector(".format-tools");
  function closeFormats() {
    if (formatTools.matches?.(":popover-open")) formatTools.hidePopover();
  }
  for (const [id, kind] of [["ink-color", "ink"], ["highlight-color", "mark"]]) {
    const select = document.querySelector("#" + id);
    select.addEventListener("change", () => {
      const color = select.value;
      select.value = "";
      closeFormats();
      if (previewPanel.hidden) formatSource("[", "]{" + kind + "-" + color + "}", "Text");
      else if (!visual.decorate(kind, color)) status.textContent = "Select text to format.";
    });
  }
  formatTools.addEventListener("mousedown", event => { if (!event.target.closest("select")) event.preventDefault(); });
  function formatClick(event) {
    const button = event.target.closest("[data-format], #more-formats");
    if (!button) return;
    const type = button.dataset?.format;
    closeFormats();
    if (Object.hasOwn(inlineFormats, type)) { formatInline(type); return; }
    const visualCommands = { list: "insertUnorderedList",
      numbered: "insertOrderedList", divider: "insertHorizontalRule" };
    if (!previewPanel.hidden && visualCommands[type]) {
      visual.format(visualCommands[type], type === "quote" ? "blockquote" : undefined);
      return;
    }
    command = previewPanel.hidden ? { start: body.selectionStart, end: body.selectionEnd } : { start: visual.range() };
    if (button.id === "more-formats") {
      matches = [["library", "Image library"], ["link", "Link"], ...commands];
      active = 0;
      renderMenu();
      const workspace = menu.offsetParent.getBoundingClientRect();
      const trigger = button.getBoundingClientRect();
      const width = menu.getBoundingClientRect().width;
      menu.style.left = Math.max(4, Math.min(trigger.left - workspace.left, workspace.width - width - 4)) + "px";
      menu.style.top = Math.max(0, trigger.bottom - workspace.top + 4) + "px";
    } else choose(toolbarFormats.find(([key]) => key === type) || [type, button.getAttribute("aria-label")],
      previewPanel.hidden ? body.value.slice(command.start, command.end) : command.start.toString());
  }
  formatTools.addEventListener("click", formatClick);
  document.querySelector("#more-formats").addEventListener("mousedown", event => event.preventDefault());
  document.querySelector("#more-formats").addEventListener("click", formatClick);
  body.addEventListener("paste", event => {
    const text = event.clipboardData?.getData("text/plain") || "";
    const markdown = clipboardMarkdown(event.clipboardData, text);
    if (!markdown) return;
    const { selectionStart: start, selectionEnd: end, value } = body;
    const video = !note && videoFrom(text.trim());
    const before = value.slice(value.lastIndexOf("\n", start - 1) + 1, start);
    const after = value.slice(end).split("\n", 1)[0];
    if (video && (before.trim() || after.trim())) return;
    event.preventDefault();
    try {
      replace(video ? "\n\n::video " + text.trim() + "\n\n" : markdown, start, end);
      setPreview(true);
      focus();
    }
    catch (error) { status.textContent = error.message; }
  });
  body.addEventListener("copy", event => {
    if (!event.clipboardData || body.selectionStart === body.selectionEnd) return;
    const text = body.value.slice(body.selectionStart, body.selectionEnd);
    event.clipboardData.setData("text/plain", text);
    event.clipboardData.setData("text/markdown", text);
    event.clipboardData.setData("text/html", note ? renderNoteText(text) : renderMarkup(text));
    event.preventDefault();
  });

  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", focus);
  dialog.addEventListener("cancel", event => { if (cancel.disabled) event.preventDefault(); });
  insert.elements.namedItem("file").addEventListener("change", () => { attachmentId = undefined; });
  insert.addEventListener("submit", async event => {
    event.preventDefault();
    if (cancel.disabled) return;
    const button = insert.querySelector('[type="submit"]');
    const fields = new FormData(insert);
    const { type, start, end } = insertion;
    button.disabled = cancel.disabled = true;
    insertStatus.textContent = "";
    try {
      const plainLabel = fields.get("label")?.trim() || "";
      const label = markdownLabel(plainLabel);
      const file = fields.get("file");
      let text;
      if (type === "image") {
        const name = fields.get("image_name")?.trim() || file.name.slice(0, 200);
        const imageAlt = plainLabel || name;
        checkSpace(label.length + 51, start, end);
        insertStatus.textContent = "Preparing image…";
        const image = await attachments.uploadMedia(file, imageAlt, name);
        text = "\n\n![" + markdownLabel(imageAlt) + "](media:" + image.id + ' "' + name.replace(/[\\"]/g, "\\$&") + '")\n\n';
      } else if (type === "quote" || type === "code") {
        const content = fields.get("block_text") || "";
        if (!content.trim()) throw new Error("Enter text to insert.");
        if (type === "quote") {
          const citation = plainLabel ? "\n> — *" + markdownLabel(plainLabel) + "*" : "";
          text = "\n\n" + content.split("\n").map(line => "> " + line).join("\n") + citation + "\n\n";
        } else {
          const runs = [...content.matchAll(/`+/g)].map(match => match[0].length);
          const fence = "`".repeat(Math.max(3, ...runs.map(length => length + 1)));
          const language = /^[a-z0-9_+-]{0,30}$/i.test(plainLabel) ? plainLabel : "";
          text = "\n\n" + fence + language + "\n" + content + "\n" + fence + "\n\n";
        }
      } else if (type === "file" || type === "pdf" || type === "audio") {
        if (!file?.size || file.size > attachmentLimit) throw new Error("Choose a file up to 25 MB.");
        if (type === "pdf" && !/\.pdf$/i.test(file.name)) throw new Error("Choose a PDF file.");
        if (type === "audio" && !/\.(mp3|m4a|aac|wav|ogg|oga|flac|opus)$/i.test(file.name)) throw new Error("Choose a supported audio file.");
        const filename = markdownLabel(file.name);
        attachmentId ??= crypto.randomUUID();
        text = "\n\n" + (type === "audio" ? "::audio " : "") + "[" + filename + "](attachment:" + attachmentId + ")\n\n";
        checkSpace(text.length, start, end);
        insertStatus.textContent = "Uploading " + file.name + "…";
        await attachments.upload(attachmentId, file);
      } else {
        const raw = fields.get("url").trim();
        const url = new URL(raw);
        if (url.protocol !== "https:" || url.username || url.password) throw new Error("Enter an HTTPS link.");
        if (type === "video") {
          if (!videoFrom(raw)) throw new Error("Enter a YouTube, Vimeo, or direct MP4, WebM or Ogg video link.");
          text = "\n\n::video " + raw + "\n\n";
        } else {
          if (!label) throw new Error("Enter link text.");
          text = "[" + label + "](<" + url.href.replaceAll(">", "%3E").replaceAll("<", "%3C") + ">)";
          if (videoFrom(url.href)) text = "\n\n" + text + "\n\n";
        }
      }
      replace(text, start, end);
      dialog.close();
    } catch (error) {
      insertStatus.textContent = missingFeature(error) ? "Apply the Supabase editorial upgrade to upload media." :
        error instanceof TypeError || error.name === "EncodingError" ? "Check the link or choose a readable file." :
        error.code === "BucketNotFound" || error.code === "NoSuchBucket" ? "Apply the Supabase writing desk upgrade to upload files." : error.message;
    } finally {
      button.disabled = cancel.disabled = false;
    }
  });
  function renderPreview() {
    const value = body.value;
    try {
      if (value !== previousBody) {
        previousBody = value;
        if (note) previewBody.innerHTML = renderNoteBlocks(value, true);
        else renderText(previewBody, value, image, { markdown: displayMarkdown, editable: true });
      }
    } catch {
      status.textContent = "Preview could not load. Open Markdown to continue.";
    }
  }

  function setPreview(show) {
    closeMenu();
    if (show && previewPanel.hidden) previousBody = undefined;
    writePanel.hidden = show;
    previewPanel.hidden = !show;
    writeMode.setAttribute("aria-pressed", String(!show));
    previewMode.setAttribute("aria-pressed", String(show));
    if (!show) displayMarkdown = true;
    if (show) void renderPreview();
    updateFormatState();
  }

  for (const button of [writeMode, previewMode]) {
    button.addEventListener("click", () => {
      setPreview(button === previewMode);
      focus();
    });
    button.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const show = event.key === "ArrowRight";
      setPreview(show);
      (show ? previewMode : writeMode).focus();
    });
  }
  editor.addEventListener("input", () => { if (!previewPanel.hidden) void renderPreview(); });

  return {
    refresh(markdown = true) {
      editorRevision++;
      displayMarkdown = markdown;
      refresh();
      previewImages.clear();
      previousBody = undefined;
      previewBody.replaceChildren();
      if (!previewPanel.hidden) void renderPreview();
    },
    setNote(value, savedBody) {
      note = value;
      editor.toggleAttribute("data-note", note);
      noteAttachments.hidden = !note;
      if (note) {
        noteAssets = readNote(savedBody);
        body.value = noteAssets.text;
        renderNoteAssets();
      }
      body.required = !note;
      body.placeholder = note ? "Write a note…" : "Start writing…";
      body.setAttribute("aria-label", note ? "Note text in Markdown" : "Entry body in Markdown");
      previewBody.setAttribute("aria-label", note ? "Note text" : "Entry body");
      previewBody.dataset.placeholder = body.placeholder;
      if (note) body.setAttribute("aria-description", "Type @ for photos and carousels, or / for reader polls and article links.");
      else body.removeAttribute("aria-description");
      previousBody = undefined;
      setPreview(true);
      refresh();
    },
    noteBody: () => writeNote(body.value, noteAssets),
    bodyControl,
    focus,
    openImageLibrary,
  };
}
