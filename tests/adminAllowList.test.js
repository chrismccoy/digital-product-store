const { setupEnv, ROOT } = require("./helpers");
const TMP = setupEnv();
const BASE_ENV = { ...process.env };

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const net = require("net");
const http = require("http");
const path = require("path");
const { spawn } = require("child_process");

const SERVER = path.join(ROOT, "server.js");
const UPLOADS = path.join(ROOT, "public", "uploads");
const LOGIN = "/admin/login";
const ADMIN_FILES = ["/js/admin-dashboard.js", "/js/tag-input.js"];

const ADMIN_PATHS = [
  ["GET", "/admin", false],
  ["GET", "/admin/login", false],
  ["POST", "/admin/login", false],
  ["POST", "/admin/logout", false],
  ["GET", "/admin/dashboard", false],
  ["GET", "/admin/dashboard/page/2", false],
  ["GET", "/admin/products/add", false],
  ["GET", "/admin/products/1/edit", false],
  ["GET", "/admin/transactions", false],
  ["GET", "/admin/transactions/page/2", false],
  ["GET", "/admin/transactions/1", false],
  ["POST", "/admin/transactions/1/resend", false],
  ["GET", "/admin/categories", false],
  ["GET", "/admin/settings", false],
  ["POST", "/admin/api/categories", true],
  ["PUT", "/admin/api/categories/1", true],
  ["DELETE", "/admin/api/categories/1", true],
  ["POST", "/admin/api/settings", true],
  ["POST", "/admin/api/settings/default-thumbnail", true],
  ["POST", "/admin/api/settings/default-thumbnail/remove", true],
  ["POST", "/admin/api/settings/og-image", true],
  ["POST", "/admin/api/settings/og-image/remove", true],
  ["POST", "/admin/api/account", true],
  ["GET", "/admin/api/products/1", true],
  ["POST", "/admin/api/products", true],
  ["POST", "/admin/api/products/reorder", true],
  ["PUT", "/admin/api/products/1", true],
  ["DELETE", "/admin/api/products/1", true],
  ["POST", "/admin/api/products/1?_method=DELETE", true],
  ["PATCH", "/admin/settings", false],
  ["OPTIONS", "/admin/login", false],
  ["GET", "/js/admin-dashboard.js", false],
  ["GET", "/js/tag-input.js", false],
];

const PUBLIC_PATHS = [
  "/",
  "/purchase",
  "/redownload",
  "/cancel",
  "/contact",
  "/robots.txt",
  "/sitemap.xml",
  "/css/app.css",
  "/js/checkout.js",
  "/js/gallery-lightbox.js",
  "/images/placeholder.svg",
  "/no-such-page",
];

const restricted = { ADMIN_ALLOWED_IPS: "203.0.113.4", TRUST_PROXY: "1" };

const signature = (file) => {
  const text = fs.readFileSync(path.join(ROOT, "public", file), "utf8");
  return text
    .split("\n")
    .reduce((a, b) => (b.trim().length > a.length ? b.trim() : a), "");
};

const freePort = () =>
  new Promise((resolve) => {
    const probe = net.createServer();
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const childEnv = (port, env) => ({
  ...BASE_ENV,
  PORT: String(port),
  ADMIN_ALLOWED_IPS: "",
  TRUST_PROXY: "",
  ...env,
});

const spawnServer = (port, env) =>
  spawn(process.execPath, [SERVER], {
    cwd: TMP,
    env: childEnv(port, env),
    stdio: ["ignore", "ignore", "pipe"],
  });

const startApp = async (env) => {
  const port = await freePort();
  const child = spawnServer(port, env);
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const exited = new Promise((resolve) =>
    child.on("exit", (code) => resolve(code)),
  );
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15000;
  for (;;) {
    const code = await Promise.race([
      exited,
      new Promise((r) => setTimeout(() => r("tick"), 100)),
    ]);
    if (code !== "tick")
      throw new Error(`server exited early (${code}): ${stderr}`);
    try {
      await fetch(`${base}/robots.txt`);
      break;
    } catch {
      if (Date.now() > deadline) throw new Error("server did not start");
    }
  }
  const send = (method, url, { xff, headers = {}, json = false, body } = {}) =>
    fetch(base + url, {
      method,
      redirect: "manual",
      body,
      headers: {
        ...(xff === undefined ? {} : { "X-Forwarded-For": xff }),
        ...(json ? { Accept: "application/json" } : {}),
        ...headers,
      },
    });
  const raw = (rawPath, { method = "GET", xff } = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          method,
          path: rawPath,
          headers: xff === undefined ? {} : { "X-Forwarded-For": xff },
        },
        (res) => {
          let text = "";
          res.setEncoding("utf8");
          res.on("data", (d) => (text += d));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: text,
            }),
          );
        },
      );
      req.on("error", reject);
      req.end();
    });
  const stop = async () => {
    child.kill("SIGKILL");
    await exited;
  };
  return { send, raw, stop };
};

const runWithApp = async (env, fn) => {
  const app = await startApp(env);
  try {
    return await fn(app);
  } finally {
    await app.stop();
  }
};

const withApp = (env, fn) => () => runWithApp(env, fn);

const startFailure = async (env) => {
  const port = await freePort();
  return new Promise((resolve) => {
    const child = spawnServer(port, env);
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    const killer = setTimeout(() => child.kill("SIGKILL"), 15000);
    child.on("exit", (code) => {
      clearTimeout(killer);
      resolve({ code, stderr });
    });
  });
};

const hasLoginForm = (html) =>
  /name="password"|name="username"|login-form|Welcome back/.test(html);

const config = () => require("../config/config");

test("C1: list unset gives an empty list", () => {
  assert.deepStrictEqual(config().checkAdminAllowedIps(undefined, false), []);
  assert.deepStrictEqual(config().checkAdminAllowedIps("", false), []);
});

test("C2: entries are trimmed and blanks dropped", () => {
  assert.deepStrictEqual(
    config().checkAdminAllowedIps(" 203.0.113.4 ,, 198.51.100.7,", 1),
    ["203.0.113.4", "198.51.100.7"],
  );
});

test("C3: IPv6 is lowercased", () => {
  assert.deepStrictEqual(config().checkAdminAllowedIps("2001:DB8::1", 1), [
    "2001:db8::1",
  ]);
});

test("C4: IPv4-mapped IPv6 is stored as IPv4", () => {
  assert.deepStrictEqual(
    config().checkAdminAllowedIps("::ffff:203.0.113.4", 1),
    ["203.0.113.4"],
  );
});

test("C5: CIDR entries are masked to their network", () => {
  assert.deepStrictEqual(
    config().checkAdminAllowedIps("192.168.1.77/24, 2001:db8::/32", 1),
    ["192.168.1.0/24", "2001:db8::/32"],
  );
});

test("C6: bad entries fail the check naming ADMIN_ALLOWED_IPS", () => {
  for (const bad of ["203.0.113.4, nonsense", "192.168.1.0/33"]) {
    assert.throws(
      () => config().checkAdminAllowedIps(bad, 1),
      /ADMIN_ALLOWED_IPS/,
      bad,
    );
  }
});

test("C6: a bad entry stops the server at startup", async () => {
  for (const bad of ["203.0.113.4, nonsense", "192.168.1.0/33"]) {
    const { code, stderr } = await startFailure({
      TRUST_PROXY: "1",
      ADMIN_ALLOWED_IPS: bad,
    });
    assert.notStrictEqual(code, 0, bad);
    assert.match(stderr, /ADMIN_ALLOWED_IPS/, bad);
  }
});

test("C7: a list without trust proxy fails the check naming both variables", () => {
  for (const trust of [undefined, false, 0, -1]) {
    assert.throws(
      () => config().checkAdminAllowedIps("203.0.113.4", trust),
      (error) =>
        /ADMIN_ALLOWED_IPS/.test(error.message) &&
        /TRUST_PROXY/.test(error.message),
      String(trust),
    );
  }
  for (const trust of [1, 2, true, "loopback"]) {
    assert.deepStrictEqual(
      config().checkAdminAllowedIps("203.0.113.4", trust),
      ["203.0.113.4"],
    );
  }
});

test("C7: a list without TRUST_PROXY stops the server at startup", async () => {
  for (const trust of ["", "0", "false", "-1"]) {
    const { code, stderr } = await startFailure({
      ADMIN_ALLOWED_IPS: "203.0.113.4",
      TRUST_PROXY: trust,
    });
    assert.notStrictEqual(code, 0, `TRUST_PROXY=${trust}`);
    assert.match(stderr, /ADMIN_ALLOWED_IPS/, `TRUST_PROXY=${trust}`);
    assert.match(stderr, /TRUST_PROXY/, `TRUST_PROXY=${trust}`);
  }
});

test("C7: live mode with TRUST_PROXY unset and a list stops the server at startup", async () => {
  const { code, stderr } = await startFailure({
    PAYPAL_API_MODE: "live",
    ADMIN_ALLOWED_IPS: "203.0.113.4",
    TRUST_PROXY: "",
  });
  assert.notStrictEqual(code, 0);
  assert.match(stderr, /ADMIN_ALLOWED_IPS/);
  assert.match(stderr, /TRUST_PROXY/);
});

test(
  "C8: live mode with explicit TRUST_PROXY=1 and a list starts",
  withApp(
    {
      PAYPAL_API_MODE: "live",
      ADMIN_ALLOWED_IPS: "203.0.113.4",
      TRUST_PROXY: "1",
    },
    async ({ send }) => {
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "203.0.113.4" })).status,
        200,
      );
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "198.51.100.9" })).status,
        403,
      );
    },
  ),
);

test("C8: TRUST_PROXY with no list is fine", () => {
  assert.deepStrictEqual(config().checkAdminAllowedIps(undefined, 1), []);
});

test(
  "C8: TRUST_PROXY with no list starts",
  withApp({ TRUST_PROXY: "1" }, async ({ send }) => {
    assert.strictEqual((await send("GET", LOGIN)).status, 200);
  }),
);

test("T1: TRUST_PROXY parsing", () => {
  const { parseTrustProxy } = config();
  assert.strictEqual(parseTrustProxy(undefined, false), false);
  assert.strictEqual(parseTrustProxy("", false), false);
  assert.strictEqual(parseTrustProxy("   ", false), false);
  assert.strictEqual(parseTrustProxy("", true), 1);
  assert.strictEqual(parseTrustProxy("true", false), true);
  assert.strictEqual(parseTrustProxy(" TRUE ", false), true);
  assert.strictEqual(parseTrustProxy("False", true), false);
  assert.strictEqual(parseTrustProxy("1", false), 1);
  assert.strictEqual(parseTrustProxy(" 2 ", false), 2);
  assert.strictEqual(parseTrustProxy("+1", false), 1);
  assert.strictEqual(parseTrustProxy("-1", false), -1);
  assert.strictEqual(parseTrustProxy("0", true), 0);
  assert.strictEqual(
    parseTrustProxy("loopback, 10.0.0.0/8", false),
    "loopback, 10.0.0.0/8",
  );
});

test(
  "T2: TRUST_PROXY=true with a list starts and honours X-Forwarded-For",
  withApp(
    { ADMIN_ALLOWED_IPS: "203.0.113.4", TRUST_PROXY: "TRUE" },
    async ({ send }) => {
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "203.0.113.4" })).status,
        200,
      );
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "198.51.100.9" })).status,
        403,
      );
    },
  ),
);

test("T3: signed TRUST_PROXY values do not crash the server", async () => {
  await runWithApp({ TRUST_PROXY: "-1" }, async ({ send }) => {
    assert.strictEqual((await send("GET", LOGIN)).status, 200);
  });
  await runWithApp(
    { TRUST_PROXY: "+1", ADMIN_ALLOWED_IPS: "203.0.113.4" },
    async ({ send }) => {
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "203.0.113.4" })).status,
        200,
      );
    },
  );
});

test("R5: a list of only separators means no restriction and needs no proxy", async () => {
  assert.deepStrictEqual(config().checkAdminAllowedIps(" , ,", false), []);
  await runWithApp(
    { ADMIN_ALLOWED_IPS: " , ,", TRUST_PROXY: "0" },
    async ({ send }) => {
      assert.strictEqual((await send("GET", LOGIN)).status, 200);
    },
  );
});

test(
  "O1: the old ADMIN_IP_ALLOWLIST name is no longer read",
  withApp(
    { ADMIN_IP_ALLOWLIST: "198.51.100.7", TRUST_PROXY: "1" },
    async ({ send }) => {
      const res = await send("GET", LOGIN, { xff: "203.0.113.9" });
      assert.strictEqual(res.status, 200);
      assert.ok(hasLoginForm(await res.text()));
    },
  ),
);

test(
  "O2: loopback is not exempt when trust proxy is on",
  withApp(
    { ADMIN_ALLOWED_IPS: "198.51.100.7", TRUST_PROXY: "1" },
    async ({ send }) => {
      assert.strictEqual((await send("GET", LOGIN)).status, 403);
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "127.0.0.1" })).status,
        403,
      );
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "::1" })).status,
        403,
      );
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "::ffff:127.0.0.1" })).status,
        403,
      );
    },
  ),
);

test("O3: the old middleware file is gone", () => {
  assert.strictEqual(
    fs.existsSync(path.join(ROOT, "middleware", "ipAllowlist.js")),
    false,
  );
});

test(
  "A1: list unset leaves the login open",
  withApp({}, async ({ send }) => {
    const res = await send("GET", LOGIN);
    assert.strictEqual(res.status, 200);
    assert.match(await res.text(), /name="password"/);
  }),
);

test(
  "A2: the direct address is allowed when listed",
  withApp(
    { ADMIN_ALLOWED_IPS: "203.0.113.4, 127.0.0.1", TRUST_PROXY: "1" },
    async ({ send }) => {
      assert.strictEqual((await send("GET", LOGIN)).status, 200);
    },
  ),
);

test(
  "A3: a mapped IPv4 address matches its IPv4 entry",
  withApp(
    { ADMIN_ALLOWED_IPS: "198.51.100.7", TRUST_PROXY: "1" },
    async ({ send }) => {
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "::ffff:198.51.100.7" })).status,
        200,
      );
    },
  ),
);

test(
  "A4: loopback range allows the local address",
  withApp(
    { ADMIN_ALLOWED_IPS: "127.0.0.0/8", TRUST_PROXY: "1" },
    async ({ send }) => {
      assert.strictEqual((await send("GET", LOGIN)).status, 200);
    },
  ),
);

test(
  "A5: a range that excludes the address is refused",
  withApp(
    { ADMIN_ALLOWED_IPS: "10.0.0.0/8", TRUST_PROXY: "1" },
    async ({ send }) => {
      assert.strictEqual((await send("GET", LOGIN)).status, 403);
    },
  ),
);

test(
  "A6: IPv4 range edges",
  withApp(
    { ADMIN_ALLOWED_IPS: "203.0.113.0/24", TRUST_PROXY: "1" },
    async ({ send }) => {
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "203.0.113.99" })).status,
        200,
      );
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "203.0.114.1" })).status,
        403,
      );
    },
  ),
);

test(
  "A7: IPv6 range edges",
  withApp(
    { ADMIN_ALLOWED_IPS: "2001:db8::/32", TRUST_PROXY: "1" },
    async ({ send }) => {
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "2001:db8:5::9" })).status,
        200,
      );
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "2001:db9::9" })).status,
        403,
      );
    },
  ),
);

test(
  "A8: single address and range together",
  withApp(
    { ADMIN_ALLOWED_IPS: "198.51.100.7, 203.0.113.0/24", TRUST_PROXY: "1" },
    async ({ send }) => {
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "198.51.100.7" })).status,
        200,
      );
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "203.0.113.8" })).status,
        200,
      );
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "198.51.100.8" })).status,
        403,
      );
    },
  ),
);

test(
  "R3: uppercase IPv6 from the proxy matches",
  withApp(
    { ADMIN_ALLOWED_IPS: "2001:db8::1", TRUST_PROXY: "1" },
    async ({ send }) => {
      assert.strictEqual(
        (await send("GET", LOGIN, { xff: "2001:DB8::1" })).status,
        200,
      );
    },
  ),
);

test(
  "D1 D2 D3 D6 R1 R2 R4: refusal for an address not on the list",
  withApp(restricted, async ({ send }) => {
    const res = await send("GET", LOGIN);
    assert.strictEqual(res.status, 403);
    const body = await res.text();
    assert.ok(!hasLoginForm(body));
    assert.doesNotMatch(body, /name="password"/);
    assert.match(body, /<h1[^>]*>\s*Access denied\s*<\/h1>/);
    assert.match(body, /<title>Access denied<\/title>/);
    assert.ok(
      body.includes("This address is not on the allow list for this install."),
    );
    assert.ok(!body.includes("127.0.0.1"));
    assert.ok(!body.includes("ADMIN_ALLOWED_IPS"));
    assert.match(res.headers.get("content-type"), /text\/html/);
    assert.strictEqual(res.headers.get("cache-control"), "no-store");
    assert.strictEqual(res.headers.get("x-robots-tag"), "noindex");
    assert.strictEqual(res.headers.get("set-cookie"), null);

    for (const url of ["/ADMIN/login", "/Admin/login", "/ADMIN", "/Admin"]) {
      const upper = await send("GET", url);
      assert.strictEqual(upper.status, 403, url);
      assert.ok(!hasLoginForm(await upper.text()), url);
    }

    assert.strictEqual(
      (await send("GET", LOGIN, { xff: "203.0.113.4, 10.0.0.9" })).status,
      403,
    );

    const head = await send("HEAD", LOGIN);
    assert.strictEqual(head.status, 403);

    const owner = await send("GET", LOGIN, { xff: "203.0.113.4" });
    assert.strictEqual(owner.status, 200);
    assert.match(await owner.text(), /name="password"/);
  }),
);

test(
  "D4: every admin path is refused, admin APIs with JSON",
  withApp(restricted, async ({ send }) => {
    for (const [method, url, wantsJson] of ADMIN_PATHS) {
      const res = await send(method, url, {
        headers:
          method === "GET" || method === "OPTIONS"
            ? {}
            : { "Content-Type": "application/x-www-form-urlencoded" },
        body: method === "GET" || method === "OPTIONS" ? undefined : "a=1",
      });
      assert.strictEqual(res.status, 403, `${method} ${url}`);
      assert.strictEqual(
        res.headers.get("cache-control"),
        "no-store",
        `${method} ${url}`,
      );
      assert.strictEqual(
        res.headers.get("x-robots-tag"),
        "noindex",
        `${method} ${url}`,
      );
      if (wantsJson) {
        assert.deepStrictEqual(
          await res.json(),
          { error: "Forbidden" },
          `${method} ${url}`,
        );
      } else {
        const text = await res.text();
        assert.ok(!hasLoginForm(text), `${method} ${url}`);
        if (url.startsWith("/admin"))
          assert.match(text, /Access denied/, `${method} ${url}`);
      }
    }
  }),
);

test(
  "D4: a JSON login attempt is refused with JSON",
  withApp(restricted, async ({ send }) => {
    const res = await send("POST", LOGIN, {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "a", password: "b" }),
    });
    assert.strictEqual(res.status, 403);
    assert.deepStrictEqual(await res.json(), { error: "Forbidden" });
  }),
);

test(
  "D4: a refused upload writes no file",
  withApp(restricted, async ({ send }) => {
    const before = fs.readdirSync(UPLOADS).sort();
    const form = new FormData();
    form.append("name", "x");
    form.append(
      "image",
      new Blob(["fake image"], { type: "image/png" }),
      "x.png",
    );
    form.append(
      "productfile",
      new Blob(["fake zip"], { type: "application/zip" }),
      "x.zip",
    );
    const res = await send("POST", "/admin/api/products", { body: form });
    assert.strictEqual(res.status, 403);
    assert.deepStrictEqual(await res.json(), { error: "Forbidden" });
    const thumb = new FormData();
    thumb.append(
      "image",
      new Blob(["fake image"], { type: "image/png" }),
      "y.png",
    );
    assert.strictEqual(
      (await send("POST", "/admin/api/settings/og-image", { body: thumb }))
        .status,
      403,
    );
    assert.deepStrictEqual(fs.readdirSync(UPLOADS).sort(), before);
  }),
);

test(
  "D4: admin script path variants are refused with 403 for a refused address",
  withApp(restricted, async ({ raw }) => {
    for (const file of ADMIN_FILES) {
      const sig = signature(file);
      const dir = path.posix.dirname(file);
      const base = path.posix.basename(file);
      const variants = [
        file,
        `${dir}//${base}`,
        `${dir}/%${base.charCodeAt(0).toString(16)}${base.slice(1)}`,
        `${dir}/${base.replace(".js", "%2ejs")}`,
        `${dir}/%2e/${base}`,
        `${dir}/./${base}`,
        `${dir}/x/../${base}`,
        file.toUpperCase(),
        `${file}/`,
        `/${file}`,
        `${file}//`,
      ];
      for (const url of variants) {
        const res = await raw(url);
        assert.strictEqual(res.status, 403, url);
        assert.ok(!res.body.includes(sig), url);
        assert.strictEqual(res.headers["cache-control"], "no-store", url);
      }
      for (const url of variants.slice(0, 3)) {
        const res = await raw(url, { xff: "127.0.0.1" });
        assert.strictEqual(res.status, 403, `${url} with XFF 127.0.0.1`);
      }
      const head = await raw(file, { method: "HEAD" });
      assert.strictEqual(head.status, 403);
    }
  }),
);

test(
  "D4: a double encoded admin script is not served to a refused address",
  withApp(restricted, async ({ raw }) => {
    for (const file of ADMIN_FILES) {
      const sig = signature(file);
      const dir = path.posix.dirname(file);
      const base = path.posix.basename(file);
      for (const url of [
        `${dir}/%25${base.charCodeAt(0).toString(16)}${base.slice(1)}`,
        `${dir}/${base.replace(".js", "%252ejs")}`,
      ]) {
        const res = await raw(url);
        assert.notStrictEqual(res.status, 200, url);
        assert.ok(!res.body.includes(sig), url);
      }
    }
  }),
);

test(
  "D5: public scripts and styles are still served to a refused address",
  withApp(restricted, async ({ send }) => {
    for (const url of [
      "/js/checkout.js",
      "/js/gallery-lightbox.js",
      "/js/contact-handler.js",
      "/js/redownload-handler.js",
      "/css/app.css",
    ]) {
      const res = await send("GET", url);
      assert.strictEqual(res.status, 200, url);
    }
  }),
);

test(
  "D6: an allowed address still gets the admin scripts",
  withApp(restricted, async ({ send }) => {
    for (const file of ADMIN_FILES) {
      const res = await send("GET", file, { xff: "203.0.113.4" });
      assert.strictEqual(res.status, 200, file);
      assert.match(res.headers.get("content-type"), /javascript/, file);
      assert.strictEqual(
        await res.text(),
        fs.readFileSync(path.join(ROOT, "public", file), "utf8"),
        file,
      );
    }
  }),
);

test(
  "D6: an allowed address reaches admin routes past the guard",
  withApp(restricted, async ({ send }) => {
    const dash = await send("GET", "/admin/dashboard", { xff: "203.0.113.4" });
    assert.strictEqual(dash.status, 302);
    assert.strictEqual(dash.headers.get("location"), "/admin/login");
    const api = await send("GET", "/admin/api/products/1", {
      xff: "203.0.113.4",
    });
    assert.strictEqual(api.status, 401);
  }),
);

test("G1: guardPaths guards only the listed paths after normalizing", () => {
  const { guardPaths } = require("../middleware/adminAllowList");
  const guard = (req, res, next) => next("guarded");
  const mw = guardPaths(["/js/Admin-Dashboard.js"], guard);
  const run = (reqPath) => {
    let out;
    mw({ path: reqPath }, {}, (arg) => {
      out = arg;
    });
    return out;
  };
  for (const p of [
    "/js/admin-dashboard.js",
    "/js//admin-dashboard.js",
    "/js/./admin-dashboard.js",
    "/js/x/../admin-dashboard.js",
    "/js/%61dmin-dashboard.js",
    "/js/admin-dashboard%2ejs",
    "/js/%2e/admin-dashboard.js",
    "/JS/ADMIN-DASHBOARD.JS",
    "/js/admin-dashboard.js/",
    "/js/admin-dashboard.js//",
  ]) {
    assert.strictEqual(run(p), "guarded", p);
  }
  for (const p of [
    "/",
    "/js/checkout.js",
    "/js/%2561dmin-dashboard.js",
    "/js/admin-dashboard.js.map",
    "/js/admin-dashboard",
  ]) {
    assert.strictEqual(run(p), undefined, p);
  }
});

test("G2: guardPaths calls next on a decode error and keeps the root path", () => {
  const { guardPaths } = require("../middleware/adminAllowList");
  const guard = (req, res, next) => next("guarded");
  const mw = guardPaths(["/"], guard);
  let out = "unset";
  mw({ path: "/js/%E0%A4%A" }, {}, (arg) => {
    out = arg;
  });
  assert.strictEqual(out, undefined);
  out = "unset";
  mw({ path: "/" }, {}, (arg) => {
    out = arg;
  });
  assert.strictEqual(out, "guarded");
});

test("M1: adminAllowList refuses with both headers and never passes the address to the view", () => {
  const { adminAllowList } = require("../middleware/adminAllowList");
  const { fakeReq, fakeRes } = require("./helpers");
  const seen = [];
  const mw = adminAllowList(["198.51.100.1"], {
    refuse: (req, res) => {
      seen.push(res.statusCode);
      res.send("refused");
    },
  });
  const res = fakeRes();
  let passed = false;
  mw(fakeReq({ ip: "127.0.0.1" }), res, () => {
    passed = true;
  });
  assert.strictEqual(passed, false);
  assert.deepStrictEqual(seen, [403]);
  assert.strictEqual(res.headers["cache-control"], "no-store");
  assert.strictEqual(res.headers["x-robots-tag"], "noindex");
  let allowed = false;
  mw(fakeReq({ ip: "::ffff:198.51.100.1" }), fakeRes(), () => {
    allowed = true;
  });
  assert.ok(allowed);
  let open = false;
  adminAllowList([])(fakeReq({ ip: "127.0.0.1" }), fakeRes(), () => {
    open = true;
  });
  assert.ok(open);
});

test("D5: public paths behave as with no list", async () => {
  const statuses = async (env) =>
    runWithApp(env, async ({ send }) => {
      const out = [];
      for (const url of PUBLIC_PATHS) out.push((await send("GET", url)).status);
      return out;
    });
  const open = await statuses({});
  const limited = await statuses(restricted);
  assert.ok(open.includes(200));
  assert.deepStrictEqual(limited, open);
});
