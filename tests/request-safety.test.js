const { setupEnv, fakeReq, fakeRes, rand } = require("./helpers");
setupEnv({ TRUST_PROXY: "1" });

const test = require("node:test");
const assert = require("node:assert");

const settings = require("../services/settings.service");
const config = require("../config/config");
const emailService = require("../services/email.service");
const completeSale = require("../services/sale.service");

function run(mw, req) {
  const res = fakeRes();
  let nextCalled = false;
  mw(req, res, () => {
    nextCalled = true;
  });
  return { res, nextCalled };
}

test("bug 10: cross-site POSTs are rejected", () => {
  const sameOrigin = require("../middleware/sameOrigin");
  const evil = run(
    sameOrigin,
    fakeReq({ method: "POST", headers: { origin: "https://evil.example" } }),
  );
  assert.strictEqual(evil.nextCalled, false);
  assert.strictEqual(evil.res.statusCode, 403);

  const nullOrigin = run(
    sameOrigin,
    fakeReq({ method: "DELETE", headers: { origin: "null" } }),
  );
  assert.strictEqual(nullOrigin.nextCalled, false);

  const badReferer = run(
    sameOrigin,
    fakeReq({
      method: "PUT",
      headers: { referer: "https://evil.example/page" },
    }),
  );
  assert.strictEqual(badReferer.nextCalled, false);
});

test("bug 10: same-site requests, GETs and non-browser clients pass", () => {
  const sameOrigin = require("../middleware/sameOrigin");
  assert.ok(
    run(
      sameOrigin,
      fakeReq({
        method: "POST",
        headers: { origin: "https://shop.example.com" },
      }),
    ).nextCalled,
  );
  assert.ok(
    run(
      sameOrigin,
      fakeReq({
        method: "POST",
        headers: { referer: "https://shop.example.com/admin/settings" },
      }),
    ).nextCalled,
  );
  assert.ok(
    run(
      sameOrigin,
      fakeReq({ method: "GET", headers: { origin: "https://evil.example" } }),
    ).nextCalled,
  );
  assert.ok(run(sameOrigin, fakeReq({ method: "POST" })).nextCalled);
});

test("bug 11: receipt links use the configured base URL, not the Host header", async () => {
  settings.setMany({ seo_base_url: "https://shop.example.com" });
  let link;
  emailService.sendPurchaseReceipt = async (_tx, url) => {
    link = url;
    return false;
  };
  completeSale(fakeReq({ headers: { host: "attacker.example" } }), {
    id: `CAP${rand()}`,
    orderId: "O",
    purchaseDate: new Date().toISOString(),
    product: { id: "p", name: "P", price: "1.00" },
    payer: { email: "a@example.com", firstName: "A", lastName: "B" },
  });
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(link, "https://shop.example.com/redownload");
  settings.setMany({ seo_base_url: "" });
});

test("bug 12: TRUST_PROXY sets trust proxy independently of the PayPal mode", () => {
  assert.strictEqual(config.isProduction, false);
  assert.strictEqual(config.trustProxy, 1);
});

test("bug 12: loopback is not exempt from the allowlist, with or without trust proxy", () => {
  const { adminAllowList } = require("../middleware/adminAllowList");
  const allowlist = adminAllowList(["198.51.100.1"], {
    refuse: (req, res) => res.send("Forbidden"),
  });
  for (const trust of [false, 1]) {
    const local = run(
      allowlist,
      fakeReq({ ip: "127.0.0.1", appSettings: { "trust proxy": trust } }),
    );
    assert.strictEqual(
      local.nextCalled,
      false,
      "loopback bypassed the allowlist",
    );
    assert.strictEqual(local.res.statusCode, 403);
  }

  const listed = run(allowlist, fakeReq({ ip: "198.51.100.1" }));
  assert.ok(listed.nextCalled);
});
