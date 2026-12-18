const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const JS_DIR =
  process.env.CLIENT_JS_DIR || path.join(__dirname, "..", "public", "js");

async function load(file, body, opts = {}) {
  const dom = new JSDOM(`<!doctype html><html><body>${body}</body></html>`, {
    url: opts.url || "https://shop.example.com/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const errors = [];
  window.addEventListener("error", (e) => errors.push(e.error || e.message));
  window.Element.prototype.scrollIntoView = () => {};
  if (opts.fetch) window.fetch = opts.fetch;
  Object.assign(window, opts.globals || {});
  window.console.error = () => {};
  window.eval(fs.readFileSync(path.join(JS_DIR, file), "utf8"));
  if (window.document.readyState !== "complete") {
    await new Promise((r) =>
      window.document.addEventListener("DOMContentLoaded", r),
    );
  }
  return { window, document: window.document, errors };
}

function tick(ms = 0) {
  return new Promise((r) => setTimeout(r, ms));
}

function htmlResponse(status, extra = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    redirected: false,
    headers: { get: () => "text/html" },
    json: async () => {
      throw new SyntaxError(
        "Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON",
      );
    },
    ...extra,
  };
}

function jsonResponse(status, data) {
  return {
    ok: status >= 200 && status < 300,
    status,
    redirected: false,
    headers: { get: () => "application/json" },
    json: async () => data,
  };
}

const CHECKOUT_HTML = `
  <form id="payment-form" data-price="49.00" data-description="Book" data-product-id="book-1"></form>
  <div id="paypal-button-container"></div>
  <p id="payment-messages"></p>`;

test("bug 45: checkout shows a message when the PayPal SDK did not load", async () => {
  const { document, errors } = await load("checkout.js", CHECKOUT_HTML);
  assert.deepStrictEqual(errors, [], `script threw: ${errors.join(", ")}`);
  assert.match(
    document.getElementById("payment-messages").textContent,
    /PayPal/,
  );
});

test("bug 45: a non-JSON error from the server shows a readable message", async () => {
  let config;
  const paypal = {
    Buttons(c) {
      config = c;
      return { render() {} };
    },
  };
  const { document } = await load("checkout.js", CHECKOUT_HTML, {
    globals: { paypal },
    fetch: async () => htmlResponse(502),
  });
  await config.onApprove({ orderID: "ORDER1" }, {});
  const text = document.getElementById("payment-messages").textContent;
  assert.ok(
    !/Unexpected token|JSON|SyntaxError/.test(text),
    `raw parse error shown: ${text}`,
  );
  assert.ok(text.length > 0);
});

test("bug 45: IDs placed in redirect URLs are URL-encoded", async () => {
  const src = fs.readFileSync(path.join(JS_DIR, "checkout.js"), "utf8");
  assert.match(src, /encodeURIComponent\(orderDetails\.transactionId\)/);
  assert.match(src, /encodeURIComponent\(productID\)/);
});

const DASHBOARD_HTML = `
  <div id="products-view-container"><div id="products-table-container">
    <table><tbody id="products-table-body" data-reorder-enabled="true" data-start-index="0">
      <tr draggable="true" data-id="a"><td>A</td><td class="actions"></td></tr>
      <tr draggable="true" data-id="b"><td>B</td><td class="actions"></td></tr>
      <tr draggable="true" data-id="c"><td>C</td><td class="actions"></td></tr>
    </tbody></table>
  </div></div>
  <p id="empty-state-message" class="hidden"></p>
  <div id="toast-notification" class="hidden"><span id="toast-message"></span></div>`;

function drag(window, target, type, dropEffect = "move") {
  const event = new window.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: { effectAllowed: "", dropEffect },
  });
  target.dispatchEvent(event);
}

async function loadDashboard(respond) {
  const calls = [];
  const ctx = await load("admin-dashboard.js", DASHBOARD_HTML, {
    url: "https://shop.example.com/admin/dashboard",
    fetch: (url, init) => {
      calls.push({
        url,
        body: init && init.body ? JSON.parse(init.body) : null,
      });
      return respond(calls.length);
    },
  });
  return { ...ctx, calls };
}

function moveToEnd(document, id) {
  const tbody = document.getElementById("products-table-body");
  tbody.appendChild(tbody.querySelector(`tr[data-id="${id}"]`));
}

function order(document) {
  return [...document.querySelectorAll("tr[data-id]")].map((r) => r.dataset.id);
}

test("bug 46: a drag that changes nothing does not save", async () => {
  const { window, document, calls } = await loadDashboard(async () =>
    jsonResponse(200, { success: true }),
  );
  const row = document.querySelector('tr[data-id="a"]');
  drag(window, row, "dragstart");
  drag(window, row, "dragend");
  await tick();
  assert.strictEqual(calls.length, 0, "an unchanged order was saved");
});

test("bug 46: a cancelled drag restores the order and does not save", async () => {
  const { window, document, calls } = await loadDashboard(async () =>
    jsonResponse(200, { success: true }),
  );
  const row = document.querySelector('tr[data-id="a"]');
  drag(window, row, "dragstart");
  moveToEnd(document, "a");
  drag(window, row, "dragend", "none");
  await tick();
  assert.strictEqual(calls.length, 0, "a cancelled drag was saved");
  assert.deepStrictEqual(order(document), ["a", "b", "c"]);
});

test("bug 46: saves run one at a time and the last order wins", async () => {
  let release;
  const { window, document, calls } = await loadDashboard((n) =>
    n === 1
      ? new Promise((r) => {
          release = () => r(jsonResponse(200, { success: true }));
        })
      : Promise.resolve(jsonResponse(200, { success: true })),
  );
  let row = document.querySelector('tr[data-id="a"]');
  drag(window, row, "dragstart");
  moveToEnd(document, "a");
  drag(window, row, "dragend");
  await tick();
  assert.strictEqual(calls.length, 1);

  row = document.querySelector('tr[data-id="b"]');
  drag(window, row, "dragstart");
  moveToEnd(document, "b");
  drag(window, row, "dragend");
  await tick();
  assert.strictEqual(
    calls.length,
    1,
    "a second save started while the first was pending",
  );

  release();
  await tick(10);
  assert.strictEqual(calls.length, 2);
  assert.deepStrictEqual(calls[1].body.order, ["c", "a", "b"]);
});

test("bug 46: an expired session shows a sign-in message, not a network error", async () => {
  const { window, document } = await loadDashboard(async () =>
    htmlResponse(200, {
      redirected: true,
      url: "https://shop.example.com/admin/login",
    }),
  );
  const row = document.querySelector('tr[data-id="a"]');
  drag(window, row, "dragstart");
  moveToEnd(document, "a");
  drag(window, row, "dragend");
  await tick(10);
  const text = document.getElementById("toast-message").textContent;
  assert.match(text, /sign in/i, `toast said: ${text}`);
});

const REDOWNLOAD_HTML = `
  <section id="redownload-intro"></section>
  <form id="redownload-form">
    <input id="transactionId" value="CAP1" /><input id="email" value="a@example.com" />
  </form>
  <div id="error-container"></div><div id="result-container"></div>`;

async function submitRedownload(response) {
  const { window, document } = await load(
    "redownload-handler.js",
    REDOWNLOAD_HTML,
    {
      fetch: async () => response,
    },
  );
  document
    .getElementById("redownload-form")
    .dispatchEvent(new window.Event("submit", { cancelable: true }));
  await tick(10);
  return document;
}

test("bug 47: a 2xx reply without success does not leave 'Verifying...' on the page", async () => {
  const document = await submitRedownload(
    jsonResponse(200, { success: false }),
  );
  assert.ok(
    !document
      .getElementById("result-container")
      .textContent.includes("Verifying"),
    "page stuck on Verifying...",
  );
  assert.ok(
    document.getElementById("error-container").textContent.trim().length > 0,
  );
});

test("bug 47: a non-JSON reply on the redownload page shows a readable error", async () => {
  const document = await submitRedownload(htmlResponse(502));
  const text = document.getElementById("error-container").textContent;
  assert.ok(text.trim().length > 0, "no error shown");
  assert.ok(
    !/Unexpected token|JSON|SyntaxError/.test(text),
    `raw parse error shown: ${text}`,
  );
});

test("bug 47: a non-JSON reply on the contact page shows a readable error", async () => {
  const { window, document } = await load(
    "contact-handler.js",
    `<form id="contact-form">
       <input id="name" value="Ann" /><input id="email" value="ann@example.com" />
       <textarea id="message">Hello</textarea>
       <button id="contact-submit"></button>
     </form>
     <p id="error-name"></p><p id="error-email"></p><p id="error-message"></p>
     <div id="notice-container"></div>`,
    { fetch: async () => htmlResponse(502) },
  );
  document
    .getElementById("contact-form")
    .dispatchEvent(new window.Event("submit", { cancelable: true }));
  await tick(10);
  const text = document.getElementById("notice-container").textContent;
  assert.ok(
    !/Unexpected token|JSON|SyntaxError/.test(text),
    `raw parse error shown: ${text}`,
  );
  assert.ok(text.trim().length > 0);
});

const TAGS_HTML = `
  <form><div data-tag-input-wrap>
    <span data-tag-chips></span>
    <input data-tag-input />
    <input type="hidden" name="tags" value="" />
  </div></form>`;

function enterTag(window, document, value) {
  const input = document.querySelector("[data-tag-input]");
  input.value = value;
  input.dispatchEvent(new window.Event("blur"));
}

test("bug 48: pasting 'a,b' adds two tags", async () => {
  const { window, document } = await load("tag-input.js", TAGS_HTML);
  enterTag(window, document, "alpha, beta,");
  const chips = [...document.querySelectorAll("[data-tag-chips] > span")];
  assert.strictEqual(chips.length, 2, "pasted text became one tag");
  assert.strictEqual(
    document.querySelector('input[name="tags"]').value,
    "alpha, beta",
  );
});

test("bug 48: duplicate tags are detected without regard to case", async () => {
  const { window, document } = await load("tag-input.js", TAGS_HTML);
  enterTag(window, document, "Web");
  enterTag(window, document, "web");
  assert.strictEqual(document.querySelector('input[name="tags"]').value, "Web");
});

const GALLERY_HTML = `
  <button id="before">before</button>
  <section data-gallery>
    <div data-gallery-item data-src="/g/1.png"><img src="/g/1-t.png" /></div>
    <div data-gallery-item data-src="/g/2.png"><img src="/g/2-t.png" /></div>
  </section>`;

test("bug 49: gallery items are reachable and openable from the keyboard", async () => {
  const { window, document } = await load("gallery-lightbox.js", GALLERY_HTML);
  const item = document.querySelector("[data-gallery-item]");
  assert.strictEqual(item.getAttribute("tabindex"), "0");
  assert.strictEqual(item.getAttribute("role"), "button");
  item.focus();
  item.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(
    !dialog.classList.contains("hidden"),
    "Enter did not open the lightbox",
  );
});

test("bug 49: focus moves into the dialog, stays there, and returns on close", async () => {
  const { window, document } = await load("gallery-lightbox.js", GALLERY_HTML);
  const item = document.querySelectorAll("[data-gallery-item]")[1];
  item.focus();
  item.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(
    dialog.contains(document.activeElement),
    "focus did not move into the dialog",
  );

  const focusables = [...dialog.querySelectorAll("button, a[href]")];
  focusables[focusables.length - 1].focus();
  document.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
  );
  assert.ok(
    dialog.contains(document.activeElement),
    "Tab left the open dialog",
  );

  document.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  assert.strictEqual(
    document.activeElement,
    item,
    "focus did not return to the gallery item",
  );
});

test("bug 49: a pending image change does not run after the lightbox closes", async () => {
  const { window, document } = await load("gallery-lightbox.js", GALLERY_HTML);
  document
    .querySelector("[data-gallery-item]")
    .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  document.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
  );
  document.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  await tick(250);
  const img = document.querySelector("[data-lb-img]");
  assert.ok(
    !img.getAttribute("src"),
    `closed lightbox loaded ${img.getAttribute("src")}`,
  );
});
