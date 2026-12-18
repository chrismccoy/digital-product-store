const { setupEnv, fakeReq, fakeRes, rand, ROOT } = require("./helpers");
setupEnv({
  AUTH_RATE_LIMIT_MAX: "0",
  AUTH_RATE_LIMIT_WINDOW_MS: "15m",
  DOWNLOAD_RATE_LIMIT_MAX: "10abc",
  CONTACT_RATE_LIMIT_WINDOW_MS: "60000",
});

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const multer = require("multer");

const settings = require("../services/settings.service");
const config = require("../config/config");
const { paginate } = require("../lib/paginate");
const transactionService = require("../services/transaction.service");
const tagService = require("../services/tag.service");
const productService = require("../services/product.service");
const emailService = require("../services/email.service");

function sale(firstName) {
  transactionService.appendTransaction({
    id: `CAP${rand().toUpperCase()}`,
    orderId: "O",
    purchaseDate: new Date().toISOString(),
    product: { id: "p", name: "P", price: "1.00" },
    payer: { email: `${rand()}@example.com`, firstName, lastName: "X" },
  });
}

test("bug 32: upload errors become JSON 400/413 responses for API requests", () => {
  const errorHandler = require("../middleware/errorHandler");
  const tooBig = fakeRes();
  errorHandler(
    new multer.MulterError("LIMIT_FILE_SIZE", "productfile"),
    { ...fakeReq({ method: "POST" }), originalUrl: "/admin/api/products" },
    tooBig,
    () => {},
  );
  assert.strictEqual(tooBig.statusCode, 413);
  assert.strictEqual(tooBig.body.success, false);
  assert.match(tooBig.body.message, /too large/i);

  const rejected = new Error(
    "Only PNG, JPEG, GIF, WebP or AVIF images are allowed.",
  );
  rejected.status = 400;
  rejected.expose = true;
  const badType = fakeRes();
  errorHandler(
    rejected,
    { ...fakeReq({ method: "POST" }), originalUrl: "/admin/api/products" },
    badType,
    () => {},
  );
  assert.strictEqual(badType.statusCode, 400);
  assert.match(badType.body.message, /PNG/);
});

test("bug 32: unexpected errors hide their details from the client", () => {
  const errorHandler = require("../middleware/errorHandler");
  const res = fakeRes();
  const originalError = console.error;
  console.error = () => {};
  try {
    errorHandler(
      new Error("SQLITE_CORRUPT: database disk image is malformed at /srv/db"),
      { ...fakeReq({ method: "POST" }), originalUrl: "/admin/api/settings" },
      res,
      () => {},
    );
  } finally {
    console.error = originalError;
  }
  assert.strictEqual(res.statusCode, 500);
  assert.ok(
    !JSON.stringify(res.body).includes("SQLITE"),
    "internal error text leaked",
  );
});

test("bug 32: the upload filter error carries a 400 status", async () => {
  const upload = require("../middleware/upload");
  const err = await new Promise((r) =>
    upload.fileFilter(
      {},
      { fieldname: "image", originalname: "x.exe", mimetype: "image/png" },
      r,
    ),
  );
  assert.strictEqual(err.status, 400);
  assert.strictEqual(err.expose, true);
});

test("bug 33: an expired session gets 401 JSON on admin API calls", () => {
  const requireAuth = require("../middleware/auth");
  const res = fakeRes();
  requireAuth(
    { ...fakeReq({ method: "POST" }), originalUrl: "/admin/api/settings" },
    res,
    () => assert.fail("next() called"),
  );
  assert.strictEqual(res.statusCode, 401);
  assert.strictEqual(res.body.success, false);
  assert.match(res.body.message, /sign in/i);
});

test("bug 33: admin pages still redirect to the login page", () => {
  const requireAuth = require("../middleware/auth");
  const res = fakeRes();
  requireAuth({ ...fakeReq({}), originalUrl: "/admin/settings" }, res, () =>
    assert.fail(),
  );
  assert.strictEqual(res.redirectedTo, "/admin/login");
});

test("bug 34: tag names that are not strings do not crash", () => {
  const product = productService.createProduct({
    id: `p-${rand()}`,
    name: "T",
    price: "1.00",
  });
  assert.doesNotThrow(() =>
    tagService.setProductTags(product.id, ["ok", 5, null, { a: 1 }]),
  );
  assert.ok(
    tagService.getTagsForProduct(product.id).some((t) => t.id === "ok"),
  );
});

test("bug 34: login and contact handlers survive a missing body", async () => {
  const account = require("../controllers/admin/account.controller");
  const loginRes = fakeRes();
  await account.handleLogin(
    fakeReq({ method: "POST", body: undefined }),
    loginRes,
  );
  assert.strictEqual(loginRes.statusCode, 401);

  const contact = require("../controllers/contact.controller");
  const contactRes = fakeRes();
  await contact.submitContact(
    fakeReq({ method: "POST", body: undefined }),
    contactRes,
  );
  assert.strictEqual(contactRes.statusCode, 400);
});

test("bug 35: invalid per-page settings fall back to the default", () => {
  settings.setMany({ items_per_page: "0" });
  assert.strictEqual(config.itemsPerPage, 6);
  settings.setMany({ items_per_page: "-3" });
  assert.strictEqual(config.itemsPerPage, 6);
  settings.setMany({ items_per_page: "12px" });
  assert.strictEqual(config.itemsPerPage, 6);
  settings.setMany({ items_per_page: "12" });
  assert.strictEqual(config.itemsPerPage, 12);
});

test("bug 35: paginate never divides by zero", () => {
  for (const perPage of [0, -1, NaN, undefined]) {
    const page = paginate({ total: 10, perPage, page: "1" });
    assert.ok(
      Number.isFinite(page.totalPages),
      `perPage ${perPage} gave ${page.totalPages}`,
    );
    assert.ok(Number.isFinite(page.startIndex));
  }
});

test("bug 36: % and _ in the admin search match literally", () => {
  sale("Ann_Literal");
  sale("AnnXLiteral");
  sale("100%Sure");
  sale("100Sure");
  assert.strictEqual(transactionService.countTransactions("Ann_Literal"), 1);
  assert.strictEqual(transactionService.countTransactions("100%Sure"), 1);
  const page = transactionService.getTransactionsPage({
    q: "Ann_L",
    limit: 10,
    offset: 0,
  });
  assert.deepStrictEqual(
    page.map((t) => t.payer.firstName),
    ["Ann_Literal"],
  );
});

test("bug 37: sitemap <loc> values are XML-escaped", () => {
  settings.setMany({ seo_base_url: "https://shop.example.com/a?x=1&y=2" });
  const seoController = require("../controllers/seo.controller");
  const res = fakeRes();
  res.type = () => res;
  seoController.sitemap(fakeReq({}), res);
  settings.setMany({ seo_base_url: "" });
  assert.ok(
    !/&(?!amp;|lt;|gt;|quot;|apos;)/.test(res.body),
    "raw & in sitemap XML",
  );
});

test("bug 38: concurrent PayPal calls share one token request and use a timeout", async () => {
  const urls = [];
  const signals = [];
  const originalFetch = global.fetch;
  global.fetch = async (url, init = {}) => {
    urls.push(String(url));
    signals.push(init.signal);
    await new Promise((r) => setTimeout(r, 20));
    if (String(url).endsWith("/v1/oauth2/token")) {
      return {
        ok: true,
        json: async () => ({ access_token: "t", expires_in: 3600 }),
      };
    }
    return { ok: true, json: async () => ({ id: "ORDER1" }) };
  };
  try {
    delete require.cache[require.resolve("../services/paypal.service")];
    const paypal = require("../services/paypal.service");
    await Promise.all([paypal.getOrder("ORDER1"), paypal.getOrder("ORDER2")]);
  } finally {
    global.fetch = originalFetch;
  }
  assert.strictEqual(
    urls.filter((u) => u.endsWith("/v1/oauth2/token")).length,
    1,
  );
  assert.ok(
    signals.every((s) => s && typeof s.aborted === "boolean"),
    "a call had no timeout",
  );
});

test("bug 38: a non-JSON PayPal error is reported by status, not as a parse error", async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).endsWith("/v1/oauth2/token")) {
      return {
        ok: true,
        json: async () => ({ access_token: "t", expires_in: 3600 }),
      };
    }
    return {
      ok: false,
      status: 503,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
      text: async () => "<html>down</html>",
    };
  };
  const originalError = console.error;
  console.error = () => {};
  try {
    delete require.cache[require.resolve("../services/paypal.service")];
    const paypal = require("../services/paypal.service");
    await assert.rejects(paypal.captureOrder("ORDER1"), (err) => {
      assert.ok(
        !(err instanceof SyntaxError),
        "parse error instead of the HTTP failure",
      );
      return true;
    });
  } finally {
    global.fetch = originalFetch;
    console.error = originalError;
  }
});

test("bug 39: no receipt is sent while no sender address is configured", async () => {
  settings.setMany({ email_from_email: "" });
  let sent = false;
  const nodemailer = require("nodemailer");
  const originalCreate = nodemailer.createTransport;
  nodemailer.createTransport = () => ({
    sendMail: async () => {
      sent = true;
    },
  });
  const originalError = console.error;
  console.error = () => {};
  let result;
  try {
    result = await emailService.sendPurchaseReceipt(
      {
        id: "CAP1",
        product: { id: "p", name: "P", price: "1.00" },
        payer: { email: "a@example.com", firstName: "A", lastName: "B" },
      },
      "https://shop.example.com/redownload",
    );
  } finally {
    nodemailer.createTransport = originalCreate;
    console.error = originalError;
  }
  assert.strictEqual(result, false);
  assert.strictEqual(
    sent,
    false,
    "a receipt went out with an empty From address",
  );
});

test("bug 40: malformed rate-limit values fall back instead of being half-parsed", () => {
  const {
    authLimiterConfig,
    downloadLimiterConfig,
    contactLimiterConfig,
  } = require("../config/rateLimit.config");
  assert.strictEqual(authLimiterConfig.windowMs, 15 * 60 * 1000);
  assert.strictEqual(downloadLimiterConfig.max, 10);
  assert.strictEqual(authLimiterConfig.max, 5);
  assert.strictEqual(contactLimiterConfig.windowMs, 60000);
});

test("bug 42: every admin controller catch block logs the error", () => {
  const dir = path.join(ROOT, "controllers", "admin");
  for (const file of fs.readdirSync(dir)) {
    const src = fs.readFileSync(path.join(dir, file), "utf8");
    const re = /catch \((\w+)\) \{([\s\S]*?)\n {2,4}\}/g;
    let m;
    while ((m = re.exec(src))) {
      const line = src.slice(0, m.index).split("\n").length;
      assert.ok(
        /console\.(error|warn)\(/.test(m[2]),
        `${file}:${line} swallows the error`,
      );
    }
  }
});

test("bug 43: settings written by another process are seen without a restart", () => {
  settings.setMany({ site_title: "Before" });
  assert.strictEqual(settings.getString("site_title"), "Before");
  const other = new Database(process.env.DB_PATH);
  other
    .prepare(
      "INSERT INTO settings (key, value) VALUES ('site_title', 'After') " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run();
  other.close();
  assert.strictEqual(settings.getString("site_title"), "After");
});

test("bug 44: buyers can still redownload during maintenance", () => {
  settings.setMany({ maintenance_mode: "1" });
  const maintenance = require("../middleware/maintenance");
  try {
    for (const p of [
      "/redownload",
      "/api/verify-transaction",
      "/download/product",
    ]) {
      let passed = false;
      const res = fakeRes();
      maintenance(fakeReq({ path: p }), res, () => {
        passed = true;
      });
      assert.ok(passed, `${p} blocked during maintenance`);
    }
    let shopPassed = false;
    maintenance(fakeReq({ path: "/" }), fakeRes(), () => {
      shopPassed = true;
    });
    assert.strictEqual(shopPassed, false, "the shop itself should stay closed");
  } finally {
    settings.setMany({ maintenance_mode: "0" });
  }
});
