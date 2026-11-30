import { imageSource, readMediaImage, showFailure } from "./common.js";
import { carouselSummary, photoResolution, readCarouselCatalog } from "./media-catalog.js";
import { coverPhoto } from "./carousel.js";
import { confirmDelete } from "./confirm-delete.js";

export function setupCarouselEditor(api, openImages, deletePhoto, movePhoto) {
  const dialog = document.querySelector("#carousel-dialog");
  const form = document.querySelector("#carousel-form");
  const chooser = document.querySelector("#carousel-chooser");
  const select = document.querySelector("#carousel-select");
  const close = document.querySelector("#carousel-close");
  const add = document.querySelector("#carousel-add");
  const save = document.querySelector("#carousel-save");
  const title = form.elements.namedItem("title");
  const titleField = document.querySelector("#carousel-title-field");
  const status = document.querySelector("#carousel-status");
  const list = document.querySelector("#carousel-photos");
  const summary = document.querySelector("#carousel-summary");
  const autoCover = document.querySelector("#carousel-auto-cover");
  let groups = [];
  let current;
  let pick;
  let onClose;
  let changed;
  let busy = false;
  let observer;
  let revision = 0;

  function render() {
    const asset = groups.find(group => group.id === current);
    const selecting = Boolean(pick && asset);
    const cover = coverPhoto(asset?.photos, asset?.cover_media_id);
    title.value = asset?.title || "";
    title.disabled = titleField.hidden = selecting;
    summary.textContent = asset ? carouselSummary(asset) : "";
    select.replaceChildren(new Option("New carousel", ""), ...groups.map(group =>
      new Option(group.title + " (" + group.photos.length + ")", group.id)));
    select.value = current || "";
    save.textContent = selecting ? "Insert carousel" : asset ? "Save title" : "Create carousel";
    save.disabled = selecting && !asset.photos.length;
    add.hidden = !asset;
    autoCover.hidden = !asset?.cover_media_id;
    list.replaceChildren();
    observer?.disconnect();
    const reveal = async image => {
      try {
        const src = imageSource(await readMediaImage(api, image.dataset.id));
        if (image.isConnected && src) image.src = src;
      } catch { /* Alt text remains available. */ }
    };
    observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        void reveal(entry.target);
      }
    }, { root: dialog, rootMargin: "120px" }) : null;
    for (const [index, photo] of (asset?.photos || []).entries()) {
      const row = document.createElement("li");
      row.dataset.photo = photo.id;
      const image = document.createElement("img");
      image.alt = "";
      image.width = 72;
      image.height = 56;
      image.dataset.id = photo.id;
      const photoName = photo.alt || "photo " + (index + 1);
      const label = document.createElement("span");
      label.textContent = (index + 1) + ". " + (photo.alt || "Photo") + (photoResolution(photo) ? " · " + photoResolution(photo) : "");
      if (photo.id === cover?.id && photo.id !== asset.cover_media_id) {
        const marker = document.createElement("strong");
        marker.className = "carousel-cover-label";
        marker.textContent = "Automatic cover";
        label.append(marker);
      }
      const controls = document.createElement("div");
      controls.className = "carousel-photo-actions";
      const reorder = document.createElement("div");
      reorder.className = "carousel-reorder";
      for (const [direction, glyph, action] of [[-1, "↑", "Move up"], [1, "↓", "Move down"]]) {
        const move = document.createElement("button");
        move.type = "button";
        move.dataset.move = direction;
        move.textContent = glyph;
        move.title = action;
        move.setAttribute("aria-label", action + " " + photoName);
        move.disabled = index + direction < 0 || index + direction >= asset.photos.length;
        move.addEventListener("click", () => void change(async () => {
          if (!await movePhoto(current, photo.id, direction)) throw new Error("This photo is already at the end of the list or was removed.");
          return "Photo order updated.";
        }, photo.id, '[data-move="' + direction + '"]'));
        reorder.append(move);
      }
      const chooseCover = document.createElement("button");
      chooseCover.type = "button";
      chooseCover.dataset.setCover = "";
      chooseCover.disabled = photo.id === asset.cover_media_id;
      chooseCover.textContent = chooseCover.disabled ? "Cover" : "Set cover";
      chooseCover.setAttribute("aria-label", chooseCover.disabled ? photoName + " is the cover" : "Set " + photoName + " as cover");
      chooseCover.addEventListener("click", () => void change(() => setCover(photo.id), photo.id));
      const more = document.createElement("button");
      more.type = "button";
      more.className = "icon-button";
      more.dataset.photoMore = "";
      more.textContent = "⋯";
      more.title = "More actions";
      more.setAttribute("aria-label", "More actions for " + photoName);
      const menu = document.createElement("div");
      menu.className = "carousel-photo-menu";
      menu.popover = "auto";
      more.popoverTargetElement = menu;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.autofocus = true;
      remove.textContent = "Remove from carousel";
      remove.addEventListener("click", () => {
        menu.hidePopover();
        void change(async () => {
          await api("carousel_photos?carousel_id=eq." + current + "&media_id=eq." + photo.id, { method: "DELETE" });
          return "Photo removed from the carousel.";
        }, photo.id, "[data-photo-more]");
      });
      const erase = document.createElement("button");
      erase.type = "button";
      erase.textContent = "Delete photo…";
      erase.addEventListener("click", async () => {
        menu.hidePopover();
        more.focus();
        if (busy || !await confirmDelete("Delete photo?", "This permanently removes the photo from Media and this carousel.")) return;
        void change(async () => {
          if (!await deletePhoto(current, photo.id)) throw new Error("This photo is no longer in the carousel.");
          return "Photo deleted.";
        }, photo.id, "[data-photo-more]");
      });
      menu.append(remove, erase);
      controls.append(reorder, chooseCover, more, menu);
      row.append(image, label, controls);
      list.append(row);
      if (observer) observer.observe(image);
      else void reveal(image);
    }
  }

  async function setCover(id) {
    await api("carousels?id=eq." + current, { method: "PATCH", body: { cover_media_id: id } });
    return id ? "Carousel cover updated." : "The first photo is now the cover.";
  }
  autoCover.addEventListener("click", () => void change(() => setCover(null)));

  async function change(action, focusPhoto, control = "[data-set-cover]") {
    if (busy) return;
    const focusIndex = focusPhoto ? [...list.children].findIndex(row => row.dataset.photo === focusPhoto) : -1;
    busy = true;
    for (const element of dialog.querySelectorAll("button, input, select")) element.disabled = true;
    status.textContent = "Saving…";
    const enteredTitle = title.value;
    let saved = false;
    try {
      const message = await action();
      saved = changed = true;
      status.textContent = message;
    } catch (error) { status.textContent = error?.message || "This carousel could not be saved. Try again."; }
    if (saved) {
      try { groups = await readCarouselCatalog(api); }
      catch {
        showFailure(status, "Saved. The carousel details could not refresh.", async () => {
          groups = await readCarouselCatalog(api);
          render();
          status.textContent = "";
        });
      }
    }
    try {
      render();
      if (!saved && !title.disabled) title.value = enteredTitle;
    }
    finally {
      busy = false;
      for (const element of [close, select, add, autoCover]) element.disabled = false;
      if (focusPhoto) {
        const row = [...list.children].find(item => item.dataset.photo === focusPhoto) ||
          list.children[Math.min(focusIndex, list.children.length - 1)];
        const preferred = row?.querySelector(control);
        (preferred && !preferred.disabled ? preferred : row?.querySelector("button:not(:disabled)") || add).focus();
      }
    }
    return saved;
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (busy) return;
    const asset = groups.find(group => group.id === current);
    if (pick && asset) {
      if (!asset.photos.length) return;
      try {
        pick(asset);
        dialog.close();
      } catch (error) { status.textContent = error?.message || "The carousel could not be inserted."; }
      return;
    }
    const name = title.value.trim();
    if (!name) { status.textContent = "Enter a title."; return; }
    const creating = !current;
    void change(async () => {
      if (!creating) await api("carousels?id=eq." + current, { method: "PATCH", body: { title: name } });
      else {
        const [saved] = await api("carousels", { method: "POST", body: { title: name }, prefer: "return=representation" });
        if (!saved?.id) throw new Error("The carousel could not be created.");
        current = saved.id;
        groups = [...groups, { ...saved, photos: [] }];
      }
      return creating ? "Carousel created. Add a photo to get started." : "Title saved.";
    }).then(saved => { if (creating && saved) add.focus(); });
  });
  select.addEventListener("change", () => { current = select.value || null; status.textContent = ""; render(); });
  add.addEventListener("click", () => openImages(photo => {
    if (groups.find(group => group.id === current)?.photos.some(item => photo.id === item.id)) throw new Error("This photo is already in the carousel.");
    return change(async () => {
      await api("carousel_photos", { method: "POST", body: { carousel_id: current, media_id: photo.id, alt: photo.alt || "" } });
      return "Photo added.";
    });
  }, () => { if (!busy) add.focus(); }, message => { status.textContent = message; }));
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const menu = list.querySelector(".carousel-photo-menu:popover-open");
    if (!menu) return;
    event.preventDefault();
    menu.hidePopover();
    menu.closest(".carousel-photo-actions").querySelector("[data-photo-more]").focus();
  });
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => { revision++; observer?.disconnect(); onClose?.(changed); });

  return ({ id, onPick, onClose: done }) => {
    if (dialog.open) return;
    const opened = ++revision;
    current = id || null;
    pick = onPick;
    onClose = done;
    changed = false;
    chooser.hidden = form.hidden = true;
    status.textContent = "Loading carousels…";
    dialog.showModal();
    async function load() {
      try {
        const catalog = await readCarouselCatalog(api);
        if (!dialog.open || revision !== opened) return;
        groups = catalog;
        if (id && !groups.some(group => group.id === id)) {
          status.textContent = "This carousel is no longer available.";
          return;
        }
        render();
        chooser.hidden = !pick;
        form.hidden = false;
        status.textContent = "";
        (pick ? select : title).focus();
      } catch {
        if (dialog.open && revision === opened) showFailure(status, "Carousels could not load.", load);
      }
    }
    return load();
  };
}
