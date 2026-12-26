import { imageSource } from "./common.js";
import { addedDate, carouselSummary, groupedCatalog, loadCatalog } from "./media-catalog.js";

import { coverPhoto } from "./carousel.js";

const pageSize = 12;

export function setupImageLibrary(api, loadImage, upload, describe) {
  const dialog = document.querySelector("#library-dialog");
  const search = document.querySelector("#library-search");
  const searchToggle = document.querySelector("#library-search-toggle");
  const searchWrap = document.querySelector("#library-search-wrap");
  const grid = document.querySelector("#library-results");
  const status = document.querySelector("#library-status");
  const more = document.querySelector("#library-more");
  const back = document.querySelector("#library-back");
  const heading = document.querySelector("#library-title");
  const add = document.querySelector("#library-add");
  const fileInput = document.querySelector("#library-file");
  let images = [];
  let group = null;
  let picking = false;
  let limit = pageSize;
  let revision = 0;
  let observer;
  let pick;
  let restoreFocus;
  const sources = new Map();

  function render() {
    observer?.disconnect();
    const query = search.value.trim().toLowerCase();
    const allImages = new Map(images.filter(item => item.kind === "image").map(item => [item.id, item]));
    const items = group ? group.photos.map(photo => allImages.get(photo.id)).filter(Boolean) : groupedCatalog(images);
    const matching = items.filter(image =>
      [image.alt, image.title, image.photos?.map(photo => photo.alt).join(" ")].some(text => text?.toLowerCase().includes(query)));
    back.hidden = !group;
    heading.textContent = group ? group.title || "Carousel" : "Image library";
    status.textContent = matching.length ? "" : query ? "No images match your search." : group ? "This carousel has no photos." : "No images have been uploaded yet.";
    more.hidden = matching.length <= limit;
    grid.replaceChildren();
    if (typeof IntersectionObserver === "function") {
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          void reveal(entry.target);
        }
      }, { root: dialog, rootMargin: "100px" });
    }
    for (const image of matching.slice(0, limit)) {
      const button = document.createElement("button");
      const picture = document.createElement("img");
      const label = document.createElement("strong");
      const isGroup = image.kind === "carousel";
      const cover = isGroup ? coverPhoto(image.photos, image.cover_media_id)?.id : image.id;
      button.type = "button";
      picture.alt = "";
      picture.dataset.id = cover || "";
      picture.decoding = "async";
      if (cover) picture.setAttribute("aria-busy", "true");
      label.textContent = image.title || image.alt || (isGroup ? "Untitled carousel" : "Untitled image");
      button.append(picture, label);
      const metadata = document.createElement("small");
      metadata.className = "media-meta";
      const date = addedDate(image.created_at);
      const kind = document.createElement("span");
      kind.textContent = isGroup ? carouselSummary(image) : "Image";
      metadata.append(kind);
      if (date) {
        const added = document.createElement("time");
        added.dateTime = image.created_at;
        added.textContent = date;
        added.title = isGroup ? "Carousel created" : "Date added";
        metadata.append(added);
      }
      button.append(metadata);
      button.addEventListener("click", async () => {
        if (picking) return;
        if (isGroup) {
          group = image;
          search.value = "";
          limit = pageSize;
          render();
          back.focus();
          return;
        }
        picking = true;
        try { await pick(image); dialog.close(); }
        catch (error) { status.textContent = error.message; }
        finally { picking = false; }
      });
      grid.append(button);
      if (cover && observer) observer.observe(picture);
      else if (cover) void reveal(picture);
    }
  }

  async function reveal(picture) {
    const id = picture.dataset.id;
    if (!sources.has(id)) sources.set(id, loadImage(id).then(imageSource));
    try {
      const src = await sources.get(id);
      if (src && picture.isConnected) {
        picture.src = src;
        await picture.decode();
      }
    } catch { sources.delete(id); }
    finally { picture.removeAttribute("aria-busy"); }
  }

  back.addEventListener("click", () => {
    group = null;
    search.value = "";
    limit = pageSize;
    render();
    searchToggle.focus();
  });
  searchToggle.addEventListener("click", () => {
    searchWrap.hidden = !searchWrap.hidden;
    searchToggle.setAttribute("aria-expanded", String(!searchWrap.hidden));
    if (!searchWrap.hidden) search.focus();
    else { search.value = ""; limit = pageSize; render(); }
  });
  search.addEventListener("input", () => { limit = pageSize; render(); });
  add.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async () => {
    const [file] = fileInput.files;
    fileInput.value = "";
    if (!file) return;
    add.disabled = true;
    const loading = revision;
    try {
      const alt = describe(file);
      if (!alt) return;
      status.textContent = "Uploading " + file.name + "…";
      const image = await upload(file, alt);
      if (revision !== loading) return;
      images.unshift(image);
      group = null;
      search.value = "";
      search.disabled = false;
      render();
      grid.firstElementChild?.focus();
      status.textContent = "Image uploaded. Select it to insert.";
    } catch (error) {
      if (revision === loading) status.textContent = error.message;
    } finally { add.disabled = false; }
  });
  more.addEventListener("click", () => {
    const firstNew = limit;
    limit += pageSize;
    render();
    grid.children[firstNew]?.focus();
  });
  document.querySelector("#library-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    revision++;
    observer?.disconnect();
    grid.replaceChildren();
    grid.removeAttribute("aria-busy");
    sources.clear();
    restoreFocus();
  });

  return async (onPick, onClose) => {
    const loading = ++revision;
    pick = onPick;
    restoreFocus = onClose;
    images = [];
    group = null;
    limit = pageSize;
    search.value = "";
    searchWrap.hidden = true;
    searchToggle.setAttribute("aria-expanded", "false");
    search.disabled = add.disabled = true;
    more.hidden = true;
    status.textContent = "Loading images…";
    grid.setAttribute("aria-busy", "true");
    grid.replaceChildren(document.querySelector("#media-skeleton").content.cloneNode(true));
    dialog.showModal();
    try {
      const catalog = await loadCatalog(api, undefined, { includeCarousels: true });
      if (revision !== loading) return;
      images = catalog;
      search.disabled = false;
      render();
    } catch {
      if (revision === loading) {
        grid.replaceChildren();
        status.textContent = "The image library could not load. Close it and try again.";
      }
    } finally {
      if (revision === loading) {
        grid.removeAttribute("aria-busy");
        add.disabled = false;
      }
    }
  };
}
