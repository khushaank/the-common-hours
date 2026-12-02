import { coverPhoto, photoArrows, photoGallery, photoSlot } from "./carousel.js";

const carousel = ".note-gallery[data-carousel]";
const direction = event => event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;

function listenForSwipes(root, selector, onSwipe) {
  let drag;
  const reset = () => {
    if (!drag) return;
    drag.stage.removeAttribute("data-swiping");
    drag.stage.style.removeProperty("--photo-drag");
    drag = undefined;
  };
  root.addEventListener("pointerdown", event => {
    if (!event.isPrimary) { reset(); return; }
    if (event.pointerType === "mouse" || event.button !== 0 || event.target.closest("button:not(.zoom-image)")) return;
    const stage = event.target.closest(selector);
    if (!stage?.querySelector("[data-photo-step]:not([hidden])")) return;
    drag = { stage, id: event.pointerId, x: event.clientX, y: event.clientY, width: stage.clientWidth };
  });
  root.addEventListener("pointermove", event => {
    if (event.pointerId !== drag?.id) return;
    const { stage, id, x, y, width } = drag;
    const dx = event.clientX - x;
    if (!drag.horizontal) {
      const dy = Math.abs(event.clientY - y);
      if (dy > 8 && dy > Math.abs(dx)) { reset(); return; }
      if (Math.abs(dx) < 8 || Math.abs(dx) < dy * 1.25) return;
      stage.setPointerCapture(id);
      stage.setAttribute("data-swiping", "");
      drag.horizontal = true;
    }
    const amount = dx < 0 ? 1 : -1;
    const atEdge = stage.querySelector(`[data-photo-step="${amount}"]`).getAttribute("aria-disabled") === "true";
    const offset = Math.min(Math.abs(dx), width * .45) * (atEdge ? .2 : 1);
    stage.style.setProperty("--photo-drag", Math.sign(dx) * offset + "px");
  });
  root.addEventListener("pointerup", event => {
    if (event.pointerId !== drag?.id) return;
    const { stage, x, width, horizontal } = drag;
    const dx = event.clientX - x;
    reset();
    if (horizontal && Math.abs(dx) >= Math.min(48, width * .14)) onSwipe(stage, dx < 0 ? 1 : -1);
  });
  root.addEventListener("pointercancel", event => { if (event.pointerId === drag?.id) reset(); });
  root.addEventListener("lostpointercapture", event => {
    if (event.pointerId === drag?.id && event.target === drag.stage) reset();
  });
}

function galleryIndex(gallery) {
  return Number(gallery.dataset.active || 0);
}

function updateArrows(stage, index, count) {
  for (const button of stage.querySelectorAll("[data-photo-step]")) {
    const target = index + Number(button.dataset.photoStep);
    button.setAttribute("aria-disabled", String(target < 0 || target >= count));
  }
}

function showGalleryPhoto(gallery, index) {
  const slides = [...gallery.children];
  gallery.dataset.active = index;
  for (const [i, slide] of slides.entries()) {
    const position = i === index ? "current" : i === index + 1 ? "next" : i === index - 1 ? "previous" : "";
    slide.dataset.position = position;
    slide.setAttribute("aria-hidden", String(i !== index));
    const trigger = slide.querySelector(".zoom-image");
    if (trigger) trigger.tabIndex = i === index ? 0 : -1;
  }
  const status = gallery.closest(".note-carousel").querySelector("[aria-live]");
  status.textContent = (index + 1) + " of " + slides.length;
  updateArrows(gallery.parentElement, index, slides.length);
  for (const slide of slides) {
    if (slide.dataset.position) slide.dispatchEvent(new Event("show-note-photo"));
  }
}

function stepGallery(gallery, amount) {
  const index = galleryIndex(gallery) + amount;
  if (index >= 0 && index < gallery.children.length) showGalleryPhoto(gallery, index);
}

export function setupImageViewer() {
  let dialog;
  let gallery;
  let index;
  let origin;
  const update = () => {
    const center = gallery ? gallery.children[index]?.querySelector("img") : origin?.querySelector("img");
    if (!center?.src) return;
    const slides = gallery?.children;
    for (const [position, photo] of [
      ["previous", slides?.[index - 1]?.querySelector("img")],
      ["current", center],
      ["next", slides?.[index + 1]?.querySelector("img")],
    ]) {
      const image = dialog.querySelector('[data-view-photo="' + position + '"]');
      image.hidden = !photo?.src;
      image.alt = position === "current" ? center.alt : "";
      if (photo?.src) {
        const src = photo.currentSrc || photo.src;
        if (image.getAttribute("src") === src) continue;
        image.src = src;
        if (dialog.open && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
          image.animate([{ opacity: 0 }, { opacity: getComputedStyle(image).opacity }], { duration: 220 });
        }
      }
      else image.removeAttribute("src");
    }
    dialog.querySelector("[aria-live]").textContent = gallery ? (index + 1) + " of " + slides.length : "";
    for (const button of dialog.querySelectorAll("[data-photo-step]")) button.hidden = !gallery;
    if (gallery) updateArrows(dialog.querySelector(".viewer-stage"), index, slides.length);
  };
  const step = amount => {
    if (!gallery) return false;
    const destination = index + amount;
    if (destination < 0 || destination >= gallery.children.length) return true;
    index = destination;
    showGalleryPhoto(gallery, index);
    update();
    return true;
  };
  document.addEventListener("click", event => {
    const trigger = event.target.closest(".zoom-image");
    if (!trigger || event.defaultPrevented || event.button !== 0 || event.ctrlKey ||
        event.metaKey || event.altKey || event.shiftKey || document.querySelector("dialog[open]")) return;
    const photo = trigger.querySelector("img");
    if (!photo?.src) return;
    event.preventDefault();
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.className = "image-viewer";
      dialog.setAttribute("aria-label", "Enlarged photo");
      dialog.setAttribute("closedby", "any");
      dialog.innerHTML = '<button class="viewer-close" type="button" aria-label="Close photo viewer" title="Close (Esc)" autofocus>×</button><div class="viewer-stage"><img data-view-photo="previous" alt="" hidden><img data-view-photo="next" alt="" hidden><img data-view-photo="current" alt="">' + photoArrows + '</div><p class="viewer-count" aria-live="polite"></p>';
      dialog.querySelector(".viewer-close").addEventListener("click", () => dialog.close());
      dialog.addEventListener("click", click => {
        const button = click.target.closest("[data-photo-step]");
        if (button) step(Number(button.dataset.photoStep));
      });
      dialog.addEventListener("keydown", event => {
        const amount = direction(event);
        if (amount && step(amount)) event.preventDefault();
      });
      listenForSwipes(dialog, ".viewer-stage", (_, amount) => step(amount));
      dialog.addEventListener("close", () => {
        for (const image of dialog.querySelectorAll("img")) image.removeAttribute("src");
        gallery?.removeEventListener("note-photo-loaded", update);
        const focus = gallery?.children[index]?.querySelector(".zoom-image") || origin;
        if (focus?.isConnected) focus.focus({ preventScroll: true });
        gallery = null;
      });
      document.body.append(dialog);
    }
    origin = trigger;
    gallery = trigger.closest(carousel);
    index = gallery ? [...gallery.children].indexOf(trigger.closest(".media-slot")) : 0;
    if (gallery) {
      gallery.addEventListener("note-photo-loaded", update);
      showGalleryPhoto(gallery, index);
    }
    update();
    dialog.showModal();
  });
}

export function setupNoteCarousels() {
  for (const gallery of document.querySelectorAll(carousel)) showGalleryPhoto(gallery, 0);
  document.addEventListener("click", event => {
    const button = event.target.closest(".note-stage > [data-photo-step]");
    if (button) stepGallery(button.parentElement.querySelector(carousel), Number(button.dataset.photoStep));
  });
  document.addEventListener("keydown", event => {
    const gallery = event.target.closest(".note-stage")?.querySelector(carousel);
    const amount = direction(event);
    if (!gallery || !amount || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.target.closest(".zoom-image")) gallery.focus({ preventScroll: true });
    event.preventDefault();
    stepGallery(gallery, amount);
  });
  listenForSwipes(document, ".note-stage", (stage, amount) => stepGallery(stage.querySelector(carousel), amount));
}

const queuedNoteImages = new WeakSet();
const queuedCarousels = new WeakSet();

function nearViewport(elements, reveal) {
  if (typeof IntersectionObserver !== "function") {
    for (const element of elements) reveal(element);
    return;
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting && entry.target.isConnected) continue;
      observer.unobserve(entry.target);
      if (entry.target.isConnected) reveal(entry.target);
    }
  }, { rootMargin: "250px" });
  for (const element of elements) observer.observe(element);
}

export async function loadCarousels(target, read, loadImage, readCover = () => null) {
  const galleries = [...target.querySelectorAll("[data-carousel-id], [data-carousel-cover]")]
    .filter(gallery => !queuedCarousels.has(gallery));
  const requests = new Map();
  for (const gallery of galleries) queuedCarousels.add(gallery);
  nearViewport(galleries, async gallery => {
    const id = gallery.dataset.carouselId || gallery.dataset.carouselCover;
    try {
      if (!requests.has(id)) requests.set(id, read(id));
      const [photos, coverId] = await Promise.all([requests.get(id), gallery.dataset.carouselCover ? readCover(id) : null]);
      if (!gallery.isConnected) return;
      const cover = gallery.dataset.carouselCover && coverPhoto(photos, coverId);
      const identity = gallery.dataset.carouselCover ? cover?.id || "" : photos.map(photo => photo.id).join(",");
      if (gallery.dataset.photos === identity) return;
      gallery.dataset.photos = identity;
      gallery.innerHTML = gallery.dataset.carouselCover ? (cover ? photoSlot(cover) : "") : photoGallery(photos);
      await loadNoteImages(gallery, loadImage);
    } catch { /* Keep any published photos when a refresh fails. */ }
  });
  await loadNoteImages(target, loadImage);
}

export async function loadNoteImages(target, loadImage) {
  for (const gallery of target.querySelectorAll(carousel)) {
    if (!gallery.hasAttribute("data-active")) showGalleryPhoto(gallery, 0);
  }
  const slots = [...target.querySelectorAll(":is(.note-gallery, .note-thumb) [data-image][aria-busy]")].filter(slot => !queuedNoteImages.has(slot));
  if (!slots.length) return;
  const { loadImageSlot } = await import("./rich.js");
  const reveal = slot => {
    if (!slot.isConnected) return;
    const gallery = slot.closest(carousel);
    const render = () => void loadImageSlot(slot, loadImage, Boolean(slot.closest(".note-gallery"))).then(() => {
      if (!gallery) return;
      const trigger = slot.querySelector(".zoom-image");
      if (trigger) trigger.tabIndex = slot.dataset.position === "current" ? 0 : -1;
      gallery.dispatchEvent(new Event("note-photo-loaded"));
    });
    if (gallery && !slot.dataset.position) slot.addEventListener("show-note-photo", render, { once: true });
    else render();
  };
  for (const slot of slots) queuedNoteImages.add(slot);
  nearViewport(slots, reveal);
}
