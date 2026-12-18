const { setupEnv, fakeReq, fakeRes, rand } = require("./helpers");
setupEnv();

const test = require("node:test");
const assert = require("node:assert");

const { slugify } = require("../lib/slug");
const productService = require("../services/product.service");
const tagService = require("../services/tag.service");
const seoController = require("../controllers/seo.controller");

function makeProduct() {
  return productService.createProduct({
    id: `p-${rand()}`,
    name: "Test",
    price: "1.00",
  });
}

function tagIds() {
  return tagService.getAllTags().map((t) => t.id);
}

test("bug 52: createProduct works with only id, name and price", () => {
  const product = makeProduct();
  const row = productService.getProductById(product.id);
  assert.ok(row, "product was not inserted");
  for (const col of ["text", "filename", "image", "description"]) {
    assert.strictEqual(
      row[col],
      "",
      `${col} should default to an empty string`,
    );
  }
});

test("bug 51: slugify keeps non-ASCII letters and strips accents", () => {
  assert.strictEqual(slugify("Hello, World!"), "hello-world");
  assert.strictEqual(slugify("Café Crème"), "cafe-creme");
  assert.strictEqual(slugify("日本"), "日本");
  assert.strictEqual(slugify("Привет мир"), "привет-мир");
  assert.strictEqual(slugify("!!!"), "");
});

test("bug 51: tags in other scripts are kept and do not merge", () => {
  const product = makeProduct();
  tagService.setProductTags(product.id, "日本, 中国, café");
  const names = tagService
    .getTagsForProduct(product.id)
    .map((t) => t.name)
    .sort();
  assert.deepStrictEqual(names, ["café", "中国", "日本"].sort());
});

test("bug 51: sitemap URLs with non-ASCII IDs are percent-encoded", () => {
  const product = makeProduct();
  tagService.setProductTags(product.id, "日本");
  const res = fakeRes();
  res.type = () => res;
  seoController.sitemap(fakeReq({}), res);
  assert.ok(
    res.body.includes("/tag/%E6%97%A5%E6%9C%AC"),
    "tag URL not encoded",
  );
  assert.ok(!res.body.includes("/tag/日本"), "raw non-ASCII URL in sitemap");
});

test("bug 50: tags no product uses are removed when tags change", () => {
  const product = makeProduct();
  tagService.setProductTags(product.id, "keep-me, drop-me");
  tagService.setProductTags(product.id, "keep-me");
  assert.ok(tagIds().includes("keep-me"));
  assert.ok(!tagIds().includes("drop-me"), "unused tag left behind");
});

test("bug 50: a tag still used by another product is kept", () => {
  const a = makeProduct();
  const b = makeProduct();
  tagService.setProductTags(a.id, "shared");
  tagService.setProductTags(b.id, "shared");
  tagService.setProductTags(a.id, "");
  assert.ok(tagIds().includes("shared"));
});

test("bug 50: deleting a product removes the tags only it used", () => {
  const product = makeProduct();
  const other = makeProduct();
  tagService.setProductTags(product.id, "only-mine, common");
  tagService.setProductTags(other.id, "common");
  productService.deleteProduct(product.id);
  assert.ok(
    !tagIds().includes("only-mine"),
    "orphaned tag left after product delete",
  );
  assert.ok(tagIds().includes("common"));
});
