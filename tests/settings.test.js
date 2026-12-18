const {
  setupEnv,
  fakeReq,
  fakeRes,
  touch,
  settle,
  rand,
  ROOT,
} = require("./helpers");
setupEnv({ SMTP_PASS: "from-env" });

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const settings = require("../services/settings.service");
const config = require("../config/config");
const controller = require("../controllers/admin/settings.controller");

function validBody(extra = {}) {
  return {
    app_mode: "shop",
    items_per_page: "6",
    admin_items_per_page: "15",
    transactions_per_page: "20",
    email_transport: "sendmail",
    email_sendmail_path: "/usr/sbin/sendmail",
    ...extra,
  };
}

function save(body) {
  const res = fakeRes();
  controller.updateSettings(fakeReq({ method: "POST", body }), res);
  return res;
}

test("baseline: a valid settings form saves", () => {
  const res = save(validBody());
  assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
});

test("bug 1: an arbitrary sendmail path is rejected", () => {
  const res = save(validBody({ email_sendmail_path: "/bin/sh" }));
  assert.strictEqual(res.statusCode, 400);
  assert.notStrictEqual(settings.getString("email_sendmail_path"), "/bin/sh");
});

test("bug 1: a disallowed path already in the database is never used", () => {
  settings.setMany({ email_sendmail_path: "/tmp/evil" });
  assert.strictEqual(config.email.sendmailPath, "/usr/sbin/sendmail");
});

test("bug 16: SMTP_PASS from the environment overrides the stored password", () => {
  settings.setMany({ email_pass: "from-db" });
  assert.strictEqual(config.email.pass, "from-env");
});

test("bug 17: javascript: URLs are rejected in URL fields", () => {
  for (const field of ["home_url", "contact_url", "seo_base_url"]) {
    const res = save(validBody({ [field]: "javascript:alert(1)" }));
    assert.strictEqual(
      res.statusCode,
      400,
      `${field} accepted a javascript: URL`,
    );
  }
  assert.strictEqual(save(validBody({ home_url: "/" })).statusCode, 200);
  assert.strictEqual(
    save(
      validBody({
        home_url: "https://example.com/",
        seo_base_url: "https://shop.example.com",
      }),
    ).statusCode,
    200,
  );
});

test("bug 29: a failed save keeps the old thumbnail and removes the new upload", async () => {
  const oldName = `test-old-${rand()}.png`;
  const newName = `test-new-${rand()}.png`;
  const oldFile = touch(path.join(ROOT, "public", "uploads", oldName));
  const newFile = touch(path.join(ROOT, "public", "uploads", newName));
  settings.setMany({ default_thumbnail: `/uploads/${oldName}` });

  const originalSetMany = settings.setMany;
  settings.setMany = () => {
    throw new Error("disk full");
  };
  const res = fakeRes();
  try {
    controller.updateDefaultThumbnail(
      fakeReq({
        method: "POST",
        files: { image: [{ filename: newName, path: newFile }] },
      }),
      res,
    );
  } finally {
    settings.setMany = originalSetMany;
  }
  await settle();
  try {
    assert.strictEqual(res.statusCode, 500);
    assert.ok(
      fs.existsSync(oldFile),
      "old thumbnail was deleted before the save",
    );
    assert.ok(!fs.existsSync(newFile), "the orphaned upload was left on disk");
  } finally {
    fs.rmSync(oldFile, { force: true });
    fs.rmSync(newFile, { force: true });
  }
});
