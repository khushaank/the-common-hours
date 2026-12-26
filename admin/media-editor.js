import { imageSource, missingFeature, showFailure } from "./common.js";
import { addedDate, carouselSummary, groupedCatalog, loadCatalog } from "./media-catalog.js";
import { loadLinks, youtubeThumbnail } from "./media-links.js";
import { coverPhoto } from "./carousel.js";
import { isSupportedImage, promptImageAlt } from "./editor-tools.js";
import { confirmDelete } from "./confirm-delete.js";

const types = { image: "Image", pdf: "PDF", document: "Document", file: "File", audio: "Audio", carousel: "Carousel" };
const pageSize = 18;
const fileBadge = extension => {
  if (/^(pptx?|odp)$/.test(extension)) return ["PPT", "slides"];
  if (/^(xlsx?|ods|csv)$/.test(extension)) return ["XLS", "sheet"];
  if (/^(docx?|odt|rtf)$/.test(extension)) return ["DOC", "document"];
  return [/^[a-z\d]{1,4}$/.test(extension) ? extension.toUpperCase() : "FILE", extension === "pdf" ? "pdf" : "file"];
};

export function setupMediaEditor(api, storage) {
  const search = document.querySelector("#media-search");
  const filter = document.querySelector("#media-filter");
  const status = document.querySelector("#media-status");
  const grid = document.querySelector("#media-results");
  const more = document.querySelector("#media-more");
  const dialog = document.querySelector("#media-dialog");
  const form = document.querySelector("#media-form");
  const picture = document.querySelector("#media-preview");
  const pictureFrame = document.querySelector("#media-preview-frame");
  const description = document.querySelector("#media-description-label");
  const download = document.querySelector("#media-download");
  const close = document.querySelector("#media-close");
  const remove = document.querySelector("#media-delete");
  const add = document.querySelector("#media-add");
  const newCarousel = document.querySelector("#media-new-carousel");
  const refreshButton = document.querySelector("#media-refresh");
  const fileInput = document.querySelector("#media-file");
  const save = form.querySelector('[type="submit"]');
  const message = document.querySelector("#media-edit-status");
  let catalog = [];
  let links = [];
  let linksError = false;
  let limit = pageSize;
  let selected;
  let revision = 0;
  let observer;
  let loaded = false;
  let stale = true;
  let pending;
  const previews = new Map();
  const covers = new Map();

  async function showImage(image, id) {
    const frame = image.parentElement;
    if (!previews.has(id)) previews.set(id, storage.image(id).then(imageSource));
    try {
      const src = await previews.get(id);
      if (image.dataset.id !== id || !image.isConnected || !src) return;
      image.src = src;
      await image.decode();
      if (image.dataset.id === id) image.hidden = false;
    } catch { previews.delete(id); }
    finally { if (image.dataset.id === id) frame.removeAttribute("aria-busy"); }
  }

  async function showCover(frame, id) {
    if (!covers.has(id)) {
      covers.set(id, import("./pdf-thumbnail.js")
        .then(async ({ pdfThumbnail }) => pdfThumbnail(await storage.download(id)))
        .catch(() => undefined));
    }
    const src = await covers.get(id);
    if (!src || !frame.isConnected) return;
    const image = document.createElement("img");
    image.alt = "";
    image.src = src;
    frame.replaceChildren(image);
  }

  function render() {
    observer?.disconnect();
    const query = search.value.trim().toLowerCase();
    const matches = (filter.value === "links" ? links : groupedCatalog(catalog)).filter(asset =>
      (filter.value === "all" || filter.value === "links" || (filter.value === "files" && asset.kind === "file" && asset.type !== "pdf") || filter.value === asset.type) &&
      [asset.title, asset.url, asset.original, asset.alt, asset.kind === "file" ? asset.description : "", asset.photos?.map(photo => photo.alt).join(" ")]
        .some(value => value?.toLowerCase().includes(query)));
    status.textContent = filter.value === "links" && linksError ? "Links could not load. Refresh Media to try again." : matches.length ? matches.length + (matches.length === 1 ? " item" : " items") : filter.value === "links" ? "No links found in entries or notes." : "No media matches.";
    grid.replaceChildren();
    more.hidden = matches.length <= limit;
    if (typeof IntersectionObserver === "function") {
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          const { id, type } = entry.target.dataset;
          if (type === "pdf") void showCover(entry.target, id);
          else void showImage(entry.target, id);
        }
      });
    }
    for (const asset of matches.slice(0, limit)) {
      if (asset.kind === "link") {
        const link = document.createElement("a");
        link.className = "media-link-card";
        link.href = asset.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        const frame = document.createElement("span");
        frame.className = "media-thumbnail link-thumbnail";
        const badge = document.createElement("span");
        badge.className = "link-badge";
        badge.dataset.brand = asset.brand;
        badge.textContent = ({ youtube: "▶", drive: "▲", linkedin: "in", instagram: "◎", github: "GH", website: "↗" })[asset.brand];
        frame.append(badge);
        const thumbnail = youtubeThumbnail(asset.url);
        if (thumbnail) {
          const image = document.createElement("img");
          image.alt = "";
          image.loading = "lazy";
          image.referrerPolicy = "no-referrer";
          image.addEventListener("error", () => image.remove());
          image.src = thumbnail;
          frame.prepend(image);
          frame.classList.add("has-link-thumbnail");
        }
        const title = document.createElement("strong");
        title.textContent = asset.title;
        const address = document.createElement("small");
        address.textContent = asset.url;
        link.append(frame, title, address);
        grid.append(link);
        continue;
      }
      const button = document.createElement("button");
      const name = document.createElement("strong");
      const type = document.createElement("small");
      button.type = "button";
      name.textContent = asset.title || asset.alt || "Untitled image";
      type.textContent = asset.kind === "carousel" ? carouselSummary(asset) : types[asset.type];
      const frame = document.createElement("span");
      frame.className = "media-thumbnail";
      frame.setAttribute("aria-hidden", "true");
      const cover = asset.kind === "carousel" ? coverPhoto(asset.photos, asset.cover_media_id)?.id : asset.kind === "image" ? asset.id : null;
      if (cover) {
        const image = document.createElement("img");
        image.alt = "";
        image.dataset.id = cover;
        image.decoding = "async";
        frame.setAttribute("aria-busy", "true");
        frame.append(image);
        if (observer) observer.observe(image);
        else void showImage(image, cover);
      } else {
        const [label, style] = asset.kind === "carousel" ? ["Photos", "file"] : fileBadge(asset.extension);
        const badge = document.createElement("span");
        badge.className = "media-file-badge";
        badge.dataset.format = style;
        badge.textContent = label;
        frame.append(badge);
        if (asset.type === "pdf") {
          frame.dataset.id = asset.id;
          frame.dataset.type = "pdf";
          if (observer) observer.observe(frame);
          else void showCover(frame, asset.id);
        }
      }
      const metadata = document.createElement("span");
      metadata.className = "media-meta";
      metadata.append(type);
      const date = addedDate(asset.created_at);
      if (date) {
        const added = document.createElement("time");
        added.dateTime = asset.created_at;
        added.textContent = date;
        added.title = "Date added";
        metadata.append(added);
      }
      button.append(frame, name, metadata);
      button.addEventListener("click", () => asset.kind === "carousel" ? openCarousel(asset.id, button) : edit(asset));
      grid.append(button);
    }
  }

  const openCarousel = (id, trigger) => storage.carousel({ id, onClose: async changed => {
    if (changed) await refresh();
    (trigger.isConnected ? trigger : newCarousel).focus();
  } }).catch(error => { status.textContent = error.message; });
  newCarousel.addEventListener("click", () => void openCarousel(null, newCarousel));

  function load() {
    if (pending) return pending;
    if (loaded && !stale) return Promise.resolve();
    const loading = ++revision;
    stale = false;
    status.textContent = loaded ? "Refreshing media…" : "Loading media…";
    grid.setAttribute("aria-busy", "true");
    refreshButton.disabled = true;
    if (!loaded) {
      grid.replaceChildren(document.querySelector("#media-skeleton").content.cloneNode(true));
      search.disabled = filter.disabled = true;
      more.hidden = true;
    }
    pending = (async () => {
      try {
        const [assets, linkResult] = await Promise.all([
          loadCatalog(api, storage.list),
          loadLinks(api).then(value => ({ value }), () => ({ error: true })),
        ]);
        if (loading !== revision) return;
        catalog = assets;
        links = linkResult.value || [];
        linksError = Boolean(linkResult.error);
        loaded = true;
        render();
      } catch {
        if (loading === revision) {
          stale = true;
          if (!loaded) grid.replaceChildren();
          showFailure(status, "Media could not load.", refresh);
        }
      } finally {
        if (loading === revision) {
          pending = null;
          grid.removeAttribute("aria-busy");
          search.disabled = filter.disabled = refreshButton.disabled = false;
        }
      }
    })();
    return pending;
  }

  async function refresh() {
    if (pending) await pending;
    stale = true;
    return load();
  }
  refreshButton.addEventListener("click", refresh);

  function edit(asset) {
    selected = asset;
    const isImage = asset.kind === "image";
    form.reset();
    message.textContent = "";
    form.elements.namedItem("title").value = asset.title;
    form.elements.namedItem("alt").value = asset.alt || "";
    form.elements.namedItem("alt").required = false;
    description.hidden = isImage;
    form.elements.namedItem("description").value = isImage ? "" : asset.description;
    document.querySelector("#media-alt-label").hidden = !isImage;
    pictureFrame.hidden = !isImage;
    picture.hidden = true;
    if (isImage) pictureFrame.setAttribute("aria-busy", "true");
    picture.removeAttribute("src");
    picture.dataset.id = asset.id;
    picture.alt = asset.alt || "";
    download.hidden = isImage;
    document.querySelector("#media-info").textContent = types[asset.type] +
      (asset.size ? " · " + new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(asset.size / 1024) + " KB" : "");
    dialog.showModal();
    if (isImage) void showImage(picture, asset.id);
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (save.disabled) return;
    const fields = new FormData(form);
    const record = {
      title: fields.get("title").trim(), alt: fields.get("alt").trim(),
      description: selected.kind === "image" ? selected.description : fields.get("description").trim(),
    };
    if (selected.kind === "image" && !record.alt) record.alt = record.title || selected.original || "Image";
    save.disabled = close.disabled = remove.disabled = true;
    try {
      await storage.save(selected, record);
      Object.assign(selected, record);
      render();
      dialog.close();
      status.textContent = "Media details saved.";
    } catch (error) {
      message.textContent = missingFeature(error) || error.code === "PGRST202" ? "Apply the editor upgrade to save media details." : error.message;
    } finally {
      save.disabled = close.disabled = remove.disabled = false;
    }
  });
  download.addEventListener("click", async () => {
    download.disabled = true;
    try {
      const asset = selected;
      const url = URL.createObjectURL(await storage.download(asset.id));
      const link = document.createElement("a");
      link.href = url;
      link.download = asset.original || asset.title;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch { message.textContent = "The file could not download."; }
    finally { download.disabled = false; }
  });
  add.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async () => {
    const [file] = fileInput.files;
    fileInput.value = "";
    if (!file) return;
    add.disabled = true;
    try {
      const image = isSupportedImage(file);
      const alt = image ? promptImageAlt(file) : "";
      if (image && !alt) return;
      status.textContent = "Uploading " + file.name + "…";
      await storage.upload(file, alt);
      search.value = "";
      filter.value = "all";
      await refresh();
    } catch (error) { status.textContent = error.message; }
    finally { add.disabled = false; }
  });
  remove.addEventListener("click", async () => {
    if (!await confirmDelete("Delete media?", "This permanently removes the selected item from the Media Library.")) return;
    const asset = selected;
    save.disabled = close.disabled = remove.disabled = download.disabled = true;
    message.textContent = "Deleting…";
    try {
      await storage.remove(asset);
      catalog = catalog.filter(item => item !== asset);
      previews.delete(asset.id);
      covers.delete(asset.id);
      dialog.close();
      render();
      status.textContent = "Media deleted.";
    } catch (error) {
      message.textContent = error.code === "PGRST202" ? "Apply the writing desk workflow SQL to delete media." : error.message;
    } finally { save.disabled = close.disabled = remove.disabled = download.disabled = false; }
  });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (save.disabled) event.preventDefault(); });
  const applyFilters = () => { limit = pageSize; render(); };
  search.addEventListener("input", applyFilters);
  filter.addEventListener("change", applyFilters);
  more.addEventListener("click", () => { limit += pageSize; render(); });
  return {
    load,
    invalidate() { stale = true; },
    clear() {
      revision++;
      pending = null;
      loaded = false;
      stale = true;
      observer?.disconnect();
      catalog = [];
      links = [];
      previews.clear();
      covers.clear();
      grid.replaceChildren();
      if (dialog.open) dialog.close();
    },
  };
}
