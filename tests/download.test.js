const { setupEnv, fakeReq, fakeRes, touch, rand, ROOT } = require("./helpers");
setupEnv();

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const settings = require("../services/settings.service");
const productService = require("../services/product.service");
const transactionService = require("../services/transaction.service");
const grant = require("../lib/downloadGrant");
const shopDownload = require("../controllers/shop/download.controller");
const singleDownload = require("../controllers/single/download.controller");
const shopPage = require("../controllers/shop/page.controller");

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

function makeSale(productId, email = "buyer@example.com") {
  const id = `CAP${rand().toUpperCase()}`;
  transactionService.appendTransaction({
    id,
    orderId: "ORDER",
    purchaseDate: new Date().toISOString(),
    product: { id: productId, name: "Test Product", price: "49.00" },
    payer: { email, firstName: "Ann", lastName: "Buyer" },
  });
  return id;
}

async function verify(controller, body) {
  const req = fakeReq({ method: "POST", body });
  const res = fakeRes();
  await controller.verifyAndAuthorizeRedownload(req, res);
  return { req, res };
}

test("bug 7: an email alone no longer grants a download", async () => {
  const product = makeProduct();
  makeSale(product.id, "victim@example.com");
  const { req, res } = await verify(shopDownload, {
    email: "victim@example.com",
  });
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(req.session.authorizedProduct, undefined);
});

test("bug 7: a transaction ID alone no longer grants a download", async () => {
  const product = makeProduct();
  const id = makeSale(product.id);
  const { req, res } = await verify(shopDownload, { transactionId: id });
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(req.session.authorizedProduct, undefined);
});

test("bug 7: ID and email must belong to the same purchase", async () => {
  const product = makeProduct();
  const id = makeSale(product.id, "ann@example.com");
  const wrong = await verify(shopDownload, {
    transactionId: id,
    email: "eve@example.com",
  });
  assert.strictEqual(wrong.res.statusCode, 404);
  assert.strictEqual(wrong.req.session.authorizedProduct, undefined);

  const right = await verify(shopDownload, {
    transactionId: ` ${id} `,
    email: "ANN@example.com",
  });
  assert.strictEqual(right.res.body.success, true);
  assert.strictEqual(right.req.session.authorizedProduct.id, product.id);
});

test("bug 7: non-string input is a 400, not a crash", async () => {
  const { res } = await verify(shopDownload, {
    transactionId: 5,
    email: ["a"],
  });
  assert.strictEqual(res.statusCode, 400);
});

test("bug 7: the success page only grants the purchase made in this session", async () => {
  const product = makeProduct();
  const id = makeSale(product.id);

  const stranger = fakeReq({ query: { transactionId: id } });
  const strangerRes = fakeRes();
  await shopDownload.renderSuccessPage(stranger, strangerRes);
  assert.strictEqual(
    stranger.session.authorizedProduct,
    undefined,
    "ID in a URL granted a download",
  );
  assert.strictEqual(strangerRes.redirectedTo, "/redownload");

  const buyer = fakeReq({
    query: { transactionId: id },
    session: { lastPurchaseId: id },
  });
  const buyerRes = fakeRes();
  await shopDownload.renderSuccessPage(buyer, buyerRes);
  assert.strictEqual(buyerRes.rendered.view, "shop/success");
  assert.strictEqual(buyer.session.authorizedProduct.id, product.id);
});

test("bug 22: single mode only grants purchases of the single product", async () => {
  const single = makeProduct();
  const other = makeProduct();
  settings.setMany({ app_mode: "single", single_product_id: single.id });
  const otherSale = makeSale(other.id);
  const singleSale = makeSale(single.id);
  const legacySale = makeSale("single-product");

  const bad = await verify(singleDownload, {
    transactionId: otherSale,
    email: "buyer@example.com",
  });
  assert.strictEqual(
    bad.res.statusCode,
    404,
    "a shop purchase unlocked the single product",
  );

  const good = await verify(singleDownload, {
    transactionId: singleSale,
    email: "buyer@example.com",
  });
  assert.strictEqual(good.res.body.success, true);
  assert.strictEqual(good.req.session.authorizedProduct.id, single.id);

  const legacy = await verify(singleDownload, {
    transactionId: legacySale,
    email: "buyer@example.com",
  });
  assert.strictEqual(
    legacy.res.body.success,
    true,
    "old single-mode sales stopped working",
  );
  settings.setMany({ app_mode: "shop" });
});

test("bug 22: old 'single-product' sales still work after switching to shop mode", async () => {
  const single = makeProduct();
  settings.setMany({ app_mode: "shop", single_product_id: single.id });
  const legacySale = makeSale("single-product");
  const { req, res } = await verify(shopDownload, {
    transactionId: legacySale,
    email: "buyer@example.com",
  });
  assert.strictEqual(res.body.success, true, JSON.stringify(res.body));
  assert.strictEqual(req.session.authorizedProduct.id, single.id);
});

test("bug 28: a missing file does not use up the download grant", () => {
  const product = makeProduct({ filename: `missing-${rand()}.zip` });
  const req = fakeReq({});
  grant.issue(req.session, product.id);
  const res = fakeRes();
  shopDownload.serveProductFile(req, res);
  assert.strictEqual(res.statusCode, 404);
  assert.ok(
    req.session.authorizedProduct,
    "grant consumed although nothing was sent",
  );
});

test("bug 28: no grant redirects to /redownload with a plain redirect", () => {
  const res = fakeRes();
  shopDownload.serveProductFile(fakeReq({}), res);
  assert.strictEqual(res.redirectedTo, "/redownload");
  assert.strictEqual(res.statusCode, 302);
});

test("bug 23: downloads use the original file name, not the stored one", () => {
  const stored = `1700000000000-0a1b2c3d-book-${rand()}.pdf`;
  const file = touch(path.join(ROOT, "private_downloads", stored));
  try {
    const product = makeProduct({ filename: stored });
    const req = fakeReq({});
    grant.issue(req.session, product.id);
    const res = fakeRes();
    shopDownload.serveProductFile(req, res);
    assert.ok(res.downloaded, "file was not sent");
    assert.strictEqual(
      res.downloaded.name,
      stored.replace(/^\d{13}-[0-9a-f]{8}-/, ""),
    );
    assert.strictEqual(
      req.session.authorizedProduct,
      undefined,
      "grant not consumed after send",
    );
  } finally {
    fs.rmSync(file, { force: true });
  }
});

test("bug 30: viewing a free product page writes nothing to the session", () => {
  const product = makeProduct({ price: "0.00", filename: "free.zip" });
  const req = fakeReq({ params: { productId: product.id } });
  const res = fakeRes();
  shopPage.renderProductPage(req, res);
  assert.strictEqual(
    req.session.authorizedProduct,
    undefined,
    "GET wrote a download grant",
  );
  assert.strictEqual(
    res.rendered.locals.downloadUrl,
    `/download/free/${product.id}`,
  );
});

test("bug 30: the free download route serves free products only", () => {
  const stored = `free-${rand()}.zip`;
  const file = touch(path.join(ROOT, "private_downloads", stored));
  try {
    const free = makeProduct({ price: "0.00", filename: stored });
    const paid = makeProduct({ price: "9.00", filename: stored });

    const okRes = fakeRes();
    shopDownload.serveFreeFile(
      fakeReq({ params: { productId: free.id } }),
      okRes,
    );
    assert.ok(okRes.downloaded, "free file was not served");

    const paidRes = fakeRes();
    shopDownload.serveFreeFile(
      fakeReq({ params: { productId: paid.id } }),
      paidRes,
    );
    assert.strictEqual(
      paidRes.downloaded,
      null,
      "a paid file was served for free",
    );
  } finally {
    fs.rmSync(file, { force: true });
  }
});
