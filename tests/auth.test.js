const { setupEnv, fakeReq, fakeRes } = require("./helpers");
setupEnv();

const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");

const settings = require("../services/settings.service");
const adminAuth = require("../services/adminAuth.service");
const account = require("../controllers/admin/account.controller");
const requireAuth = require("../middleware/auth");

test("bug 2: empty credentials never log in when nothing is configured", () => {
  assert.strictEqual(adminAuth.checkLogin("", ""), false);
  assert.strictEqual(adminAuth.checkLogin(undefined, undefined), false);
});

test("bug 14: username comparison runs timingSafeEqual even when lengths differ", () => {
  settings.setMany({ admin_username: "administrator" });
  const original = crypto.timingSafeEqual;
  let calls = 0;
  crypto.timingSafeEqual = (a, b) => {
    calls += 1;
    return original(a, b);
  };
  try {
    adminAuth.checkLogin("a", "x");
  } finally {
    crypto.timingSafeEqual = original;
  }
  assert.ok(calls >= 2, `expected constant-time compares, got ${calls}`);
});

test("bug 9: a successful login regenerates the session", async () => {
  settings.setMany({
    admin_username: "admin",
    admin_password_hash: adminAuth.hashPassword("correct horse"),
  });
  const req = fakeReq({
    method: "POST",
    body: { username: "admin", password: "correct horse" },
  });
  const before = req.session;
  const res = fakeRes();
  await account.handleLogin(req, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(before.regenerated, true, "session was not regenerated");
  assert.notStrictEqual(req.session, before);
  assert.strictEqual(req.session.isLoggedIn, true);
});

test("bug 15: changing credentials ends other admin sessions", async () => {
  settings.setMany({
    admin_username: "admin",
    admin_password_hash: adminAuth.hashPassword("correct horse"),
  });

  const reqA = fakeReq({
    method: "POST",
    body: { username: "admin", password: "correct horse" },
  });
  await account.handleLogin(reqA, fakeRes());
  const sessionA = reqA.session;

  const reqB = fakeReq({
    method: "POST",
    body: { username: "admin", password: "correct horse" },
  });
  await account.handleLogin(reqB, fakeRes());
  const change = fakeReq({
    method: "POST",
    body: {
      current_password: "correct horse",
      new_password: "battery staple",
      confirm_password: "battery staple",
    },
  });
  change.session = reqB.session;
  const changeRes = fakeRes();
  await account.updateAdminCredentials(change, changeRes);
  assert.strictEqual(changeRes.body.success, true);

  const resA = fakeRes();
  let nextCalled = false;
  const checkA = fakeReq({});
  checkA.session = sessionA;
  requireAuth(checkA, resA, () => {
    nextCalled = true;
  });
  assert.strictEqual(
    nextCalled,
    false,
    "stale session still passed requireAuth",
  );
  assert.strictEqual(resA.redirectedTo, "/admin/login");

  let nextB = false;
  const checkB = fakeReq({});
  checkB.session = change.session;
  requireAuth(checkB, fakeRes(), () => {
    nextB = true;
  });
  assert.strictEqual(
    nextB,
    true,
    "the session that changed credentials was logged out",
  );
});
