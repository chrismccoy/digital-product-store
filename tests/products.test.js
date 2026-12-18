const {
  setupEnv,
  fakeReq,
  fakeRes,
  touch,
  settle,
  rand,
  ROOT,
} = require("./helpers");
setupEnv();

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const productService = require("../services/product.service");
const productImageService = require("../services/productImage.service");
const tagService = require("../services/tag.service");
const controller = require("../controllers/admin/products.controller");

const UPLOADS = path.join(ROOT, "public", "uploads");
const GALLERIES = path.join(ROOT, "public", "galleries");
const DOWNLOADS = path.join(ROOT, "private_downloads");

function makeProduct(fields = {}) {
  return productService.createProduct({
    id: `p-${rand()}`,
    name: "Test Product",
    price: "49.00",
    text: "",
    filename: "",
    image: "",
    description: "",
    ...fields,
  });
}

function editBody(product, extra = {}) {
  return {
    name: product.name,
    price: product.price,
    text: "",
    description: "",
    ...extra,
  };
}

async function update(product, body, files) {
  const res = fakeRes();
  await controller.updateProduct(
    fakeReq({ method: "PUT", params: { id: product.id }, body, files }),
    res,
  );
  return res;
}

test("bug 23: createProduct stores multer's unique file name", async () => {
  const res = fakeRes();
  await controller.createProduct(
    fakeReq({
      method: "POST",
      body: { name: "Book", price: "9.00" },
      files: {
        productfile: [
          {
            originalname: "book.pdf",
            filename: "1700000000000-0a1b2c3d-book.pdf",
            path: "/nonexistent",
          },
        ],
      },
    }),
    res,
  );
  assert.strictEqual(res.statusCode, 201, JSON.stringify(res.body));
  assert.strictEqual(
    res.body.product.filename,
    "1700000000000-0a1b2c3d-book.pdf",
  );
});

test("bug 4: a client-supplied existing_image path is ignored", async () => {
  const product = makeProduct({ image: "/uploads/real.png" });
  const res = await update(
    product,
    editBody(product, { existing_image: "/uploads/../../server.js" }),
  );
  assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
  assert.strictEqual(
    productService.getProductById(product.id).image,
    "/uploads/real.png",
  );
});

test("bug 24: an edit cannot delete another product's gallery image", async () => {
  const owner = makeProduct();
  const [img] = productImageService.addImages(
    owner.id,
    ["/galleries/x/a.png"],
    [],
  );
  const attacker = makeProduct();
  const res = await update(
    attacker,
    editBody(attacker, { delete_images: img.id }),
  );
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(
    productImageService.getImagesForProduct(owner.id).length,
    1,
  );
});

test("bug 25: a PUT without a tags field keeps the product's tags", async () => {
  const product = makeProduct();
  tagService.setProductTags(product.id, "alpha, beta");
  const res = await update(product, editBody(product, { name: "Renamed" }));
  assert.strictEqual(res.statusCode, 200);
  assert.deepStrictEqual(
    tagService
      .getTagsForProduct(product.id)
      .map((t) => t.name)
      .sort(),
    ["alpha", "beta"],
  );
});

test("bug 25: a failed update changes nothing and cleans up its uploads", async () => {
  const oldName = `test-card-${rand()}.png`;
  const newName = `test-card-${rand()}.png`;
  const oldFile = touch(path.join(UPLOADS, oldName));
  const newFile = touch(path.join(UPLOADS, newName));
  const product = makeProduct({ image: `/uploads/${oldName}` });

  const original = tagService.setProductTags;
  tagService.setProductTags = () => {
    throw new Error("tag write failed");
  };
  let res;
  try {
    res = await update(
      product,
      editBody(product, { name: "Renamed", tags: "x" }),
      {
        image: [{ filename: newName, path: newFile }],
      },
    );
  } finally {
    tagService.setProductTags = original;
  }
  await settle();
  try {
    assert.strictEqual(res.statusCode, 500);
    const row = productService.getProductById(product.id);
    assert.strictEqual(
      row.name,
      "Test Product",
      "product row changed although the update failed",
    );
    assert.strictEqual(row.image, `/uploads/${oldName}`);
    assert.ok(
      fs.existsSync(oldFile),
      "old card image deleted although the update failed",
    );
    assert.ok(
      !fs.existsSync(newFile),
      "uploaded file left on disk after the failure",
    );
  } finally {
    fs.rmSync(oldFile, { force: true });
    fs.rmSync(newFile, { force: true });
  }
});

test("bug 25: a successful update replaces the card image and deletes the old file", async () => {
  const oldName = `test-card-${rand()}.png`;
  const newName = `test-card-${rand()}.png`;
  const oldFile = touch(path.join(UPLOADS, oldName));
  const newFile = touch(path.join(UPLOADS, newName));
  const product = makeProduct({ image: `/uploads/${oldName}` });
  const res = await update(product, editBody(product), {
    image: [{ filename: newName, path: newFile }],
  });
  await settle();
  try {
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(
      productService.getProductById(product.id).image,
      `/uploads/${newName}`,
    );
    assert.ok(!fs.existsSync(oldFile));
    assert.ok(fs.existsSync(newFile));
  } finally {
    fs.rmSync(oldFile, { force: true });
    fs.rmSync(newFile, { force: true });
  }
});

test("bug 26: deleting a missing product touches no files", async () => {
  const ghost = `ghost-${rand()}`;
  const marker = touch(path.join(GALLERIES, ghost, "keep.png"));
  const res = fakeRes();
  controller.deleteProduct(
    fakeReq({ method: "DELETE", params: { id: ghost } }),
    res,
  );
  await settle();
  try {
    assert.strictEqual(res.statusCode, 404);
    assert.ok(
      fs.existsSync(marker),
      "gallery folder deleted for a product that does not exist",
    );
  } finally {
    fs.rmSync(path.join(GALLERIES, ghost), { recursive: true, force: true });
  }
});

test("bug 26: deleting a product removes its card image, thumbnails and download", async () => {
  const card = `test-card-${rand()}.png`;
  const shot = `test-shot-${rand()}.png`;
  const thumb = `test-thumb-${rand()}.png`;
  const dl = `test-dl-${rand()}.zip`;
  const files = [
    touch(path.join(UPLOADS, card)),
    touch(path.join(UPLOADS, shot)),
    touch(path.join(UPLOADS, thumb)),
    touch(path.join(DOWNLOADS, dl)),
  ];
  const product = makeProduct({ image: `/uploads/${card}`, filename: dl });
  productImageService.addImages(
    product.id,
    [`/uploads/${shot}`],
    [`/uploads/${thumb}`],
  );

  const res = fakeRes();
  controller.deleteProduct(
    fakeReq({ method: "DELETE", params: { id: product.id } }),
    res,
  );
  await settle();
  try {
    assert.strictEqual(res.statusCode, 200);
    for (const f of files)
      assert.ok(!fs.existsSync(f), `${path.basename(f)} left on disk`);
  } finally {
    for (const f of files) fs.rmSync(f, { force: true });
  }
});

test("bug 26: a download file shared with another product is kept", async () => {
  const dl = `test-shared-${rand()}.zip`;
  const file = touch(path.join(DOWNLOADS, dl));
  const a = makeProduct({ filename: dl });
  makeProduct({ filename: dl });
  controller.deleteProduct(
    fakeReq({ method: "DELETE", params: { id: a.id } }),
    fakeRes(),
  );
  await settle();
  try {
    assert.ok(
      fs.existsSync(file),
      "a file still used by another product was deleted",
    );
  } finally {
    fs.rmSync(file, { force: true });
  }
});

test("bug 27: reordering a subset swaps only those products' positions", () => {
  for (const p of productService.getAllProducts())
    productService.deleteProduct(p.id);
  const ids = ["A", "B", "C", "D"].map(
    (n) => makeProduct({ id: `r-${n}-${rand()}` }).id,
  );
  productService.reorderProducts(ids, 0);
  const [A, B, C, D] = ids;

  const res = fakeRes();
  controller.reorderProducts(
    fakeReq({ method: "POST", body: { order: [D, B], startIndex: 0 } }),
    res,
  );
  assert.strictEqual(res.statusCode, 200);
  assert.deepStrictEqual(
    productService.getAllProducts().map((p) => p.id),
    [A, D, C, B],
  );
});

test("bug 27: unknown or duplicate IDs are rejected", () => {
  const p = makeProduct();
  for (const order of [
    [p.id, "nope"],
    [p.id, p.id],
  ]) {
    const res = fakeRes();
    controller.reorderProducts(
      fakeReq({ method: "POST", body: { order } }),
      res,
    );
    assert.strictEqual(
      res.statusCode,
      400,
      `accepted ${JSON.stringify(order)}`,
    );
  }
});
