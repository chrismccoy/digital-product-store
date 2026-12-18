const { setupEnv, fakeReq, fakeRes, rand } = require("./helpers");
setupEnv();

const test = require("node:test");
const assert = require("node:assert");

const settings = require("../services/settings.service");
const productService = require("../services/product.service");
const transactionService = require("../services/transaction.service");
const paypalService = require("../services/paypal.service");
const emailService = require("../services/email.service");
const { pricesMatch } = require("../lib/pricing");
const shopPurchase = require("../controllers/shop/purchase.controller");
const singlePurchase = require("../controllers/single/purchase.controller");

emailService.sendPurchaseReceipt = async () => false;

function makeProduct(price = "49.00") {
  return productService.createProduct({
    id: `p-${rand()}`,
    name: "Test Product",
    price,
    text: "",
    filename: "",
    image: "",
    description: "",
  });
}

function order(value) {
  return {
    id: "ORDER123",
    status: "APPROVED",
    purchase_units: [{ amount: { currency_code: "USD", value } }],
  };
}

function capture(value, payer) {
  return {
    status: "COMPLETED",
    purchase_units: [
      {
        payments: {
          captures: [{ id: `CAP${rand().toUpperCase()}`, amount: { value } }],
        },
      },
    ],
    payer: payer || {
      email_address: "buyer@example.com",
      name: { given_name: "Ann", surname: "Buyer" },
    },
  };
}

function stubPaypal({ orderValue, captureData, captureError }) {
  const calls = { getOrder: 0, capture: 0 };
  paypalService.getOrder = async () => {
    calls.getOrder += 1;
    return order(orderValue);
  };
  paypalService.captureOrder = async () => {
    calls.capture += 1;
    if (captureError) throw captureError;
    return captureData;
  };
  return calls;
}

test("bug 21: pricesMatch rejects junk and extra decimals", () => {
  assert.strictEqual(pricesMatch("49.00", "49.00"), true);
  assert.strictEqual(pricesMatch("49", "49.00"), true);
  assert.strictEqual(pricesMatch("49.00abc", "49.00"), false);
  assert.strictEqual(pricesMatch("49.004", "49.00"), false);
});

test("bug 19: a wrong order amount is refused before the payment is captured", async () => {
  const product = makeProduct("49.00");
  const calls = stubPaypal({
    orderValue: "1.00",
    captureData: capture("1.00"),
  });
  const res = fakeRes();
  await shopPurchase.captureOrder(
    fakeReq({
      method: "POST",
      body: { orderID: "ORDER123", productID: product.id },
    }),
    res,
  );
  assert.strictEqual(
    calls.capture,
    0,
    "the payment was captured before the price check",
  );
  assert.strictEqual(res.statusCode, 400);
});

test("bug 19: a missing payer name does not lose a captured sale", async () => {
  const product = makeProduct("49.00");
  const data = capture("49.00", { email_address: "buyer@example.com" });
  stubPaypal({ orderValue: "49.00", captureData: data });
  const res = fakeRes();
  await shopPurchase.captureOrder(
    fakeReq({
      method: "POST",
      body: { orderID: "ORDER123", productID: product.id },
    }),
    res,
  );
  assert.strictEqual(res.body.success, true, JSON.stringify(res.body));
  const id = data.purchase_units[0].payments.captures[0].id;
  assert.ok(
    transactionService.findTransactionById(id),
    "sale was not recorded",
  );
});

test("bug 19: a sale that cannot be recorded tells the buyer the capture ID", async () => {
  const product = makeProduct("49.00");
  const data = capture("49.00");
  const id = data.purchase_units[0].payments.captures[0].id;
  stubPaypal({ orderValue: "49.00", captureData: data });
  const original = transactionService.appendTransaction;
  transactionService.appendTransaction = () => {
    throw new Error("database is locked");
  };
  const res = fakeRes();
  try {
    await shopPurchase.captureOrder(
      fakeReq({
        method: "POST",
        body: { orderID: "ORDER123", productID: product.id },
      }),
      res,
    );
  } finally {
    transactionService.appendTransaction = original;
  }
  assert.strictEqual(res.statusCode, 500);
  assert.ok(
    res.body.message.includes(id),
    "the buyer is not given the capture ID",
  );
  assert.ok(
    !res.body.message.includes("database is locked"),
    "internal error text leaked",
  );
});

test("bug 13: PayPal error text is not sent to the browser", async () => {
  const product = makeProduct("49.00");
  stubPaypal({
    orderValue: "49.00",
    captureError: new Error("INTERNAL_SERVER_ERROR debug_id=abc123"),
  });
  const res = fakeRes();
  await shopPurchase.captureOrder(
    fakeReq({
      method: "POST",
      body: { orderID: "ORDER123", productID: product.id },
    }),
    res,
  );
  assert.ok(res.statusCode >= 500, `status ${res.statusCode}`);
  assert.ok(!res.body.message.includes("debug_id"), "PayPal error text leaked");
});

test("bug 8: an orderID with path characters is rejected before any PayPal call", async () => {
  const fetchCalls = [];
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    fetchCalls.push(String(url));
    return {
      ok: true,
      json: async () => ({ access_token: "t", expires_in: 3600 }),
    };
  };
  try {
    delete require.cache[require.resolve("../services/paypal.service")];
    const realPaypal = require("../services/paypal.service");
    await assert.rejects(() =>
      realPaypal.captureOrder("../../v1/reporting/transactions"),
    );
    assert.ok(
      !fetchCalls.some((u) => u.includes("..")),
      `a crafted path reached PayPal: ${fetchCalls.join(", ")}`,
    );
  } finally {
    global.fetch = originalFetch;
    delete require.cache[require.resolve("../services/paypal.service")];
  }

  const product = makeProduct("49.00");
  const calls = stubPaypal({
    orderValue: "49.00",
    captureData: capture("49.00"),
  });
  const res = fakeRes();
  await shopPurchase.captureOrder(
    fakeReq({
      method: "POST",
      body: { orderID: "../x", productID: product.id },
    }),
    res,
  );
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(calls.capture, 0);
});

test("bug 20: single mode without a product refuses before capturing", async () => {
  settings.setMany({ app_mode: "single", single_product_id: "does-not-exist" });
  const calls = stubPaypal({
    orderValue: "49.00",
    captureData: capture("49.00"),
  });
  const res = fakeRes();
  await singlePurchase.captureOrder(
    fakeReq({ method: "POST", body: { orderID: "ORDER123" } }),
    res,
  );
  assert.strictEqual(
    calls.capture,
    0,
    "payment captured with no product to sell",
  );
  assert.ok(
    res.statusCode >= 400 && res.statusCode < 500,
    `status ${res.statusCode}`,
  );
  settings.setMany({ app_mode: "shop", single_product_id: "" });
});

test("bug 22: single-mode sales store the real product ID", async () => {
  const product = makeProduct("49.00");
  settings.setMany({ app_mode: "single", single_product_id: product.id });
  const data = capture("49.00");
  stubPaypal({ orderValue: "49.00", captureData: data });
  const res = fakeRes();
  await singlePurchase.captureOrder(
    fakeReq({ method: "POST", body: { orderID: "ORDER123" } }),
    res,
  );
  settings.setMany({ app_mode: "shop", single_product_id: "" });
  assert.strictEqual(res.body.success, true, JSON.stringify(res.body));
  const saved = transactionService.findTransactionById(res.body.transactionId);
  assert.strictEqual(saved.product.id, product.id);
});
