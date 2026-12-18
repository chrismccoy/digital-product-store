const { setupEnv, touch, rand, ROOT } = require("./helpers");
const tmpDir = setupEnv();

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const net = require("net");
const path = require("path");
const { spawnSync } = require("child_process");

const productService = require("../services/product.service");
const productImageService = require("../services/productImage.service");
const settings = require("../services/settings.service");

const UPLOADS = path.join(ROOT, "public", "uploads");
const DOWNLOADS = path.join(ROOT, "private_downloads");

function run(script, args, input = "") {
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd: ROOT,
    env: process.env,
    input,
    encoding: "utf8",
    timeout: 20000,
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function manage(args, input) {
  return run("scripts/manageProducts.js", args, input);
}

function listing(dir) {
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
}

test("bug 54: flag values keep everything after the first '='", () => {
  const id = `cli-${rand()}`;
  const r = manage([
    `--id=${id}`,
    "--name=Q",
    "--price=1.00",
    "--site-url=https://x.example/?a=b&c=d",
  ]);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(
    productService.getProductById(id).site_url,
    "https://x.example/?a=b&c=d",
  );
});

test("bug 54: an --id with path characters is refused", () => {
  const r = manage(["--id=../../escape", "--name=X", "--price=1.00"]);
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /ID/);
  assert.strictEqual(productService.getProductById("../../escape"), undefined);
});

test("bug 54: a name with no letters or digits needs an explicit --id", () => {
  const r = manage(["--name=!!!", "--price=1.00"]);
  assert.strictEqual(r.status, 1);
  assert.strictEqual(
    productService.getProductById(""),
    undefined,
    "product saved with an empty ID",
  );
});

test("bug 54: a flag that needs a value reports it instead of crashing", () => {
  const product = productService.createProduct({
    id: `p-${rand()}`,
    name: "G",
    price: "1.00",
  });
  for (const args of [
    [`--grant=${product.id}`, "--email", "--first=A", "--last=B"],
    ["--name=X", "--price=1.00", "--filename"],
  ]) {
    const r = manage(args);
    assert.strictEqual(r.status, 1, `${args.join(" ")} did not fail`);
    assert.ok(!/TypeError|is not a function/.test(r.stderr), r.stderr);
    assert.match(r.stderr, /needs a value/);
  }
});

test("bug 54: a grant with an invalid email is refused", () => {
  const product = productService.createProduct({
    id: `p-${rand()}`,
    name: "G",
    price: "1.00",
  });
  const r = manage([
    `--grant=${product.id}`,
    "--email=not-an-email",
    "--first=A",
    "--last=B",
  ]);
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /email/i);
});

test("bug 54: --delete= with no ID is an error, not a new product", () => {
  const before = productService.getAllProducts().length;
  const r = manage(["--delete="]);
  assert.strictEqual(r.status, 1);
  assert.strictEqual(productService.getAllProducts().length, before);
});

test("bug 54: a failed add leaves no copied files behind", () => {
  const image = touch(path.join(tmpDir, `card-${rand()}.png`));
  const uploadsBefore = listing(UPLOADS);
  const id = `cli-${rand()}`;
  const r = manage([
    `--id=${id}`,
    "--name=Broken",
    "--price=1.00",
    `--image=${image}`,
    `--gallery=${path.join(tmpDir, "missing.png")}`,
  ]);
  assert.strictEqual(r.status, 1);
  assert.strictEqual(
    productService.getProductById(id),
    undefined,
    "product saved",
  );
  assert.deepStrictEqual(
    listing(UPLOADS),
    uploadsBefore,
    "copied image left in public/uploads",
  );
  assert.ok(
    !fs.existsSync(path.join(ROOT, "public", "galleries", id)),
    "gallery folder left",
  );
});

test("bug 54: a copied product file never overwrites an existing download", () => {
  const name = `book-${rand()}.pdf`;
  const existing = touch(path.join(DOWNLOADS, name), "original");
  const source = touch(path.join(tmpDir, "src", name), "new upload");
  const id = `cli-${rand()}`;
  try {
    const r = manage([
      `--id=${id}`,
      "--name=Book",
      "--price=1.00",
      `--filename=${source}`,
    ]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(
      fs.readFileSync(existing, "utf8"),
      "original",
      "existing download overwritten",
    );
    const stored = productService.getProductById(id).filename;
    assert.notStrictEqual(stored, name);
    fs.rmSync(path.join(DOWNLOADS, stored), { force: true });
  } finally {
    fs.rmSync(existing, { force: true });
  }
});

test("bug 54: --delete-file keeps a download another product still uses", () => {
  const name = `shared-${rand()}.zip`;
  const file = touch(path.join(DOWNLOADS, name));
  const a = productService.createProduct({
    id: `p-${rand()}`,
    name: "A",
    price: "1.00",
    filename: name,
  });
  productService.createProduct({
    id: `p-${rand()}`,
    name: "B",
    price: "1.00",
    filename: name,
  });
  try {
    const r = manage(["--delete", a.id, "--delete-file"], "y\n");
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(productService.getProductById(a.id), undefined);
    assert.ok(
      fs.existsSync(file),
      "a download still used by another product was deleted",
    );
  } finally {
    fs.rmSync(file, { force: true });
  }
});

test("bug 54: deleting removes gallery thumbnails under /uploads too", () => {
  const shot = `test-shot-${rand()}.png`;
  const thumb = `test-thumb-${rand()}.png`;
  const files = [
    touch(path.join(UPLOADS, shot)),
    touch(path.join(UPLOADS, thumb)),
  ];
  const p = productService.createProduct({
    id: `p-${rand()}`,
    name: "C",
    price: "1.00",
  });
  productImageService.addImages(
    p.id,
    [`/uploads/${shot}`],
    [`/uploads/${thumb}`],
  );
  try {
    const r = manage(["--delete", p.id], "y\n");
    assert.strictEqual(r.status, 0, r.stderr);
    for (const f of files)
      assert.ok(!fs.existsSync(f), `${path.basename(f)} left on disk`);
  } finally {
    for (const f of files) fs.rmSync(f, { force: true });
  }
});

test("bug 54: the script uses DB_PATH from .env-style config and the help says so", () => {
  const help = manage(["--help"]);
  assert.strictEqual(help.status, 0);
  assert.match(help.stdout, /DB_PATH/);
  assert.match(
    help.stdout,
    /node scripts\/manageProducts\.js|npm run products/,
  );
  const src = fs.readFileSync(
    path.join(ROOT, "scripts", "manageProducts.js"),
    "utf8",
  );
  const dotenv = src.indexOf('require("dotenv").config()');
  const firstService = src.indexOf('require("../services/');
  assert.ok(
    dotenv !== -1 && dotenv < firstService,
    ".env is not loaded before the database opens",
  );
});

function closedPort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

test("bug 55: a failed send exits 1 and prints only the error summary", async () => {
  settings.setMany({
    email_use_sendmail: "0",
    email_host: "127.0.0.1",
    email_port: String(await closedPort()),
    email_user: "secret-user",
    email_from_email: "shop@example.com",
  });
  const r = run("scripts/test-email.js", ["someone@example.com"]);
  assert.strictEqual(r.status, 1, `exit ${r.status}\n${r.stderr}`);
  assert.ok(!/\n\s+at /.test(r.stderr), "a stack trace was printed");
  assert.ok(
    !r.stderr.includes("secret-user"),
    "SMTP account details were printed",
  );
});

test("bug 55: no From address means no send and exit 1", () => {
  settings.setMany({ email_from_email: "" });
  const r = run("scripts/test-email.js", ["someone@example.com"]);
  assert.strictEqual(r.status, 1);
  assert.ok(
    !r.stdout.includes("Attempting to send"),
    "it tried to send without a From address",
  );
});

test("bug 55: the preview URL is labeled for Ethereal only", () => {
  const src = fs.readFileSync(
    path.join(ROOT, "scripts", "test-email.js"),
    "utf8",
  );
  assert.ok(!src.includes("Mailtrap"));
});
