const { setupEnv } = require("./helpers");
const dir = setupEnv();

const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const Database = require("better-sqlite3");

test("bug 31: a migration that fails partway leaves the schema unchanged", () => {
  const oldPath = path.join(dir, "old.db");
  const old = new Database(oldPath);
  old.exec(`
    CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT NOT NULL, price TEXT NOT NULL,
      text TEXT NOT NULL DEFAULT '', filename TEXT NOT NULL DEFAULT '',
      image TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '');
    CREATE TABLE product_images (id TEXT PRIMARY KEY, product_id TEXT NOT NULL,
      path TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT '');
    CREATE TABLE transactions (id TEXT PRIMARY KEY, orderId TEXT NOT NULL,
      purchaseDate TEXT NOT NULL, productId TEXT NOT NULL, productName TEXT NOT NULL,
      productPrice TEXT NOT NULL, payerEmail TEXT NOT NULL, payerFirstName TEXT NOT NULL,
      payerLastName TEXT NOT NULL);
  `);
  const columnsBefore = old.prepare("PRAGMA table_info(products)").all().length;

  const { migrate } = require("../db/database");
  assert.strictEqual(
    typeof migrate,
    "function",
    "db/database.js exports no migrate()",
  );

  const realExec = old.exec.bind(old);
  let alters = 0;
  old.exec = (sql) => {
    if (/ALTER TABLE/i.test(sql) && ++alters === 3)
      throw new Error("simulated crash");
    return realExec(sql);
  };
  assert.throws(() => migrate(old), /simulated crash/);
  old.exec = realExec;

  const columnsAfter = old.prepare("PRAGMA table_info(products)").all().length;
  assert.strictEqual(
    columnsAfter,
    columnsBefore,
    "a partial migration was committed",
  );

  migrate(old);
  const names = old
    .prepare("PRAGMA table_info(products)")
    .all()
    .map((c) => c.name);
  for (const col of [
    "sticky",
    "sort_order",
    "service_message",
    "category_id",
    "noindex",
  ]) {
    assert.ok(names.includes(col), `${col} missing after migration`);
  }
  old.close();
});
