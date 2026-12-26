import { allRows, imageSource, missingFeature, readMediaImage } from "./common.js";

export function setupBooks(api, uploadMedia, confirmDelete, isSupportedImage) {
  const query = selector => document.querySelector(selector);
  const list = query("#books-list"), status = query("#books-status");
  const dialog = query("#book-dialog"), form = query("#book-form"), message = query("#book-form-status");
  const quotes = query("#book-quotes"), cancel = query("#book-cancel");
  let books = [], editing, revision = 0;

  function addQuote(value = "") {
    const row = document.createElement("div"), label = document.createElement("label");
    const input = document.createElement("textarea"), remove = document.createElement("button");
    label.textContent = "Quote "; input.rows = 3; input.maxLength = 90000; input.value = value;
    remove.type = "button"; remove.textContent = "Remove quote";
    remove.addEventListener("click", () => row.remove());
    label.append(input); row.append(label, remove); quotes.append(row);
  }
  function edit(book) {
    editing = book; form.reset(); quotes.replaceChildren(); message.textContent = "";
    query("#book-title").textContent = book ? "Edit book" : "Add book";
    form.elements.namedItem("title").value = book?.title || "";
    form.elements.namedItem("author").value = book?.author || "";
    form.elements.namedItem("remove_cover").parentElement.hidden = !book?.cover_id;
    for (const quote of book?.quotes || []) addQuote(quote);
    dialog.showModal();
  }
  function render() {
    list.replaceChildren();
    if (!books.length) { list.textContent = "No books saved yet."; return; }
    for (const book of books) {
      const row = document.createElement("article"), details = document.createElement("div");
      row.className = "book-row";
      if (book.cover_id) {
        const img = document.createElement("img"); img.alt = ""; img.className = "book-cover"; row.append(img);
        void readMediaImage(api, book.cover_id).then(image => { if (image && img.isConnected) img.src = imageSource(image); }).catch(() => {});
      }
      const title = document.createElement("h2"), info = document.createElement("p");
      title.textContent = book.title || "Untitled book";
      info.textContent = [book.author, `${book.quotes.length} ${book.quotes.length === 1 ? "quote" : "quotes"}`].filter(Boolean).join(" · ");
      details.append(title, info);
      const actions = document.createElement("div"), change = document.createElement("button"), remove = document.createElement("button");
      actions.className = "actions"; change.type = remove.type = "button"; change.textContent = "Edit"; remove.textContent = "Delete";
      change.addEventListener("click", () => edit(book));
      remove.addEventListener("click", async () => {
        if (!await confirmDelete('Delete “' + (book.title || "Untitled book") + '”?', "Saved quotes in this book will be deleted. Quotes already inserted in entries will remain.")) return;
        try { await api("books?id=eq." + encodeURIComponent(book.id), { method: "DELETE" }); await load(); }
        catch (error) { status.textContent = error.message || "Could not delete book."; }
      });
      actions.append(change, remove); row.append(details, actions); list.append(row);
    }
  }
  async function load() {
    const request = ++revision; status.textContent = "Loading books…";
    try {
      const rows = await allRows(api, "books?select=id,title,author,cover_id,quotes,updated_at&order=updated_at.desc,id.asc");
      if (request !== revision) return;
      books = rows.map(book => ({ ...book, quotes: Array.isArray(book.quotes) ? book.quotes.filter(q => typeof q === "string") : [] }));
      status.textContent = ""; render();
    } catch (error) {
      if (request === revision) status.textContent = missingFeature(error) ? "Books need the database upgrade before they can be used." : "Books could not load. Try Refresh.";
      throw error;
    }
  }
  query("#add-book").addEventListener("click", () => edit());
  query("#refresh-books").addEventListener("click", () => { void load().catch(() => {}); });
  query("#book-add-quote").addEventListener("click", () => addQuote());
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (cancel.disabled) event.preventDefault(); });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const save = form.querySelector('[type="submit"]'); save.disabled = cancel.disabled = true; message.textContent = "Saving…";
    try {
      const file = form.elements.namedItem("cover").files[0];
      let cover = form.elements.namedItem("remove_cover").checked ? null : editing?.cover_id || null;
      if (file) {
        if (!isSupportedImage(file)) throw new Error("Choose a supported image for the cover.");
        cover = (await uploadMedia(file, form.elements.namedItem("title").value.trim() || "Book cover")).id;
      }
      const body = { title: form.elements.namedItem("title").value.trim(), author: form.elements.namedItem("author").value.trim(), cover_id: cover,
        quotes: [...quotes.querySelectorAll("textarea")].map(input => input.value.trim()).filter(Boolean), updated_at: new Date().toISOString() };
      await api(editing ? "books?id=eq." + encodeURIComponent(editing.id) : "books", { method: editing ? "PATCH" : "POST", body });
      await load(); dialog.close(); status.textContent = "Book saved.";
    } catch (error) { message.textContent = error.message || "Could not save book."; }
    finally { save.disabled = cancel.disabled = false; }
  });
  return { load, get: () => books, add: () => edit() };
}
