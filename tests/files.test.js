const { setupEnv, touch, settle, rand, ROOT } = require("./helpers");
setupEnv();

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const upload = require("../middleware/upload");
const { deletePublicUpload } = require("../lib/files");
const { noFileDownloadPage } = require("../lib/render");

function filter(file) {
  return new Promise((resolve) => {
    upload.fileFilter({}, file, (err, ok) => resolve(err ? err : ok));
  });
}

function storedName(file) {
  return new Promise((resolve, reject) => {
    upload.storage.getFilename({}, file, (err, name) =>
      err ? reject(err) : resolve(name),
    );
  });
}

test("bug 3: an HTML file sent as image/png is rejected", async () => {
  const result = await filter({
    fieldname: "image",
    originalname: "x.html",
    mimetype: "image/png",
  });
  assert.ok(result instanceof Error, "x.html was accepted as an image");
});

test("bug 3: SVG images are rejected (they can carry script)", async () => {
  const result = await filter({
    fieldname: "gallery",
    originalname: "a.svg",
    mimetype: "image/svg+xml",
  });
  assert.ok(result instanceof Error);
});

test("bug 3: normal images are still accepted", async () => {
  for (const name of ["a.png", "b.JPG", "c.jpeg", "d.webp", "e.gif"]) {
    const result = await filter({
      fieldname: "image",
      originalname: name,
      mimetype: "image/png",
    });
    assert.strictEqual(result, true, `${name} was rejected`);
  }
});

test("bug 23: product files get a unique stored name that keeps the original name", async () => {
  const file = { fieldname: "productfile", originalname: "book.pdf" };
  const a = await storedName(file);
  const b = await storedName(file);
  assert.notStrictEqual(a, b, "two uploads of book.pdf share one stored name");
  assert.match(a, /^\d{13}-[0-9a-f]{8}-book\.pdf$/);
});

test("bug 23: displayFileName strips the unique prefix and leaves legacy names alone", () => {
  const { displayFileName } = require("../lib/files");
  assert.strictEqual(
    displayFileName("1700000000000-0a1b2c3d-book.pdf"),
    "book.pdf",
  );
  assert.strictEqual(displayFileName("book.pdf"), "book.pdf");
});

test("bug 4: deletePublicUpload refuses paths that escape the upload folders", async () => {
  const name = `traversal-sentinel-${rand()}.txt`;
  const sentinel = touch(path.join(ROOT, "public", name));
  try {
    deletePublicUpload(`/uploads/../${name}`);
    await settle();
    assert.ok(fs.existsSync(sentinel), "a file outside /uploads was deleted");
  } finally {
    fs.rmSync(sentinel, { force: true });
  }
});

test("bug 4: deletePublicUpload still deletes a real upload", async () => {
  const name = `test-del-${rand()}.png`;
  const file = touch(path.join(ROOT, "public", "uploads", name));
  deletePublicUpload(`/uploads/${name}`);
  await settle();
  assert.ok(!fs.existsSync(file));
});

test("bug 5: noFileDownloadPage escapes every value", () => {
  const html = noFileDownloadPage(
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(2)>",
    'javascript:alert(3)"',
    "<b>back</b>",
  );
  assert.ok(!html.includes("<script>alert(1)"), "name not escaped");
  assert.ok(!html.includes("<img src=x"), "message not escaped");
  assert.ok(!html.includes("<b>back</b>"), "link text not escaped");
  assert.ok(!/href="javascript:/i.test(html), "javascript: link allowed");
});

test("bug 6: the gallery strip does not build <img> markup from the src attribute", () => {
  const src = fs.readFileSync(
    path.join(ROOT, "public", "js", "gallery-lightbox.js"),
    "utf8",
  );
  assert.ok(
    !/innerHTML\s*=[^;]*image\.preview/.test(src),
    "image.preview is still concatenated into innerHTML",
  );
});
