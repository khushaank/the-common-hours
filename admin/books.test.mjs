import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const source = (await readFile(new URL("./books.js", import.meta.url), "utf8"))
  .replace(/^import .*\n/, "").replace("export function", "function");

function element() {
  const listeners = {};
  return {
    children: [], value: "", checked: false, files: [], parentElement: {},
    addEventListener(type, callback) { listeners[type] = callback; },
    dispatch(type, event = {}) { return listeners[type]?.({ preventDefault() {}, ...event }); },
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    querySelectorAll(selector) { return selector === "textarea" ? this.children.map(row => row.children[0].children[0]) : []; },
    remove() {}, reset() {}, showModal() { this.open = true; }, close() { this.open = false; },
  };
}

test("books save optional metadata, a cover, and multiple independently editable quotes", async () => {
  const nodes = new Map(), fields = new Map();
  const get = name => { if (!nodes.has(name)) nodes.set(name, element()); return nodes.get(name); };
  const field = name => { if (!fields.has(name)) fields.set(name, element()); return fields.get(name); };
  const form = get("#book-form");
  form.elements = { namedItem: field };
  form.querySelector = () => element();
  const calls = [];
  const rows = [];
  const api = async (path, options = {}) => {
    calls.push({ path, ...options });
    if (options.method === "POST") rows.push({ id: "book-1", ...options.body });
    return rows;
  };
  const setup = runInNewContext(source + "\nsetupBooks", {
    document: { querySelector: get, createElement: element },
    allRows: async (...args) => api(...args), missingFeature: () => false, readMediaImage: async () => null, imageSource: () => "",
  });
  const library = setup(api, async () => ({ id: "cover-1" }), async () => true, file => file.type === "image/jpeg");
  library.add();
  field("title").value = "A Book"; field("author").value = "An Author";
  field("cover").files = [{ type: "image/jpeg" }];
  get("#book-add-quote").dispatch("click");
  get("#book-add-quote").dispatch("click");
  const inputs = get("#book-quotes").querySelectorAll("textarea");
  inputs[0].value = "First quote"; inputs[1].value = "Second\nquote";
  await form.dispatch("submit");
  assert.equal(calls[0].path, "books");
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].body)), {
    title: "A Book", author: "An Author", cover_id: "cover-1", quotes: ["First quote", "Second\nquote"], updated_at: calls[0].body.updated_at,
  });
  assert.equal(library.get()[0].quotes.length, 2);
  assert.equal(get("#book-dialog").open, false);
});
