const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..");

function setupEnv(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "store-test-"));
  const defaults = {
    DB_PATH: path.join(dir, "store.db"),
    PORT: "0",
    SESSION_SECRET: "test-secret",
    ADMIN_USERNAME: "",
    ADMIN_PASSWORD: "",
    ADMIN_ALLOWED_IPS: "",
    PAYPAL_CLIENT_ID: "test-client",
    PAYPAL_CLIENT_SECRET: "test-secret",
    PAYPAL_API_MODE: "sandbox",
    TRUST_PROXY: "",
    SMTP_PASS: "",
    DOTENV_CONFIG_QUIET: "true",
  };
  Object.assign(process.env, defaults, overrides);
  return dir;
}

function makeSession(req, data = {}) {
  const session = {
    id: `sess-${Math.random().toString(36).slice(2)}`,
    ...data,
    save(cb) {
      cb && cb();
    },
    regenerate(cb) {
      session.regenerated = true;
      req.session = makeSession(req);
      cb && cb();
    },
    destroy(cb) {
      cb && cb();
    },
  };
  return session;
}

function fakeReq(opts = {}) {
  const headers = { host: "shop.example.com", ...(opts.headers || {}) };
  const appSettings = opts.appSettings || {};
  const req = {
    body: opts.body,
    query: opts.query || {},
    params: opts.params || {},
    method: opts.method || "GET",
    ip: opts.ip || "203.0.113.9",
    files: opts.files,
    protocol: "https",
    headers,
    path: opts.path || "/",
    get(name) {
      return headers[String(name).toLowerCase()];
    },
    app: {
      get(key) {
        return appSettings[key];
      },
    },
  };
  req.host = headers.host;
  req.session = makeSession(req, opts.session || {});
  return req;
}

function fakeRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    redirectedTo: null,
    rendered: null,
    downloaded: null,
    headersSent: false,
    locals: {},
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(body) {
      res.body = body;
      res.headersSent = true;
      return res;
    },
    send(body) {
      res.body = body;
      res.headersSent = true;
      return res;
    },
    redirect(a, b) {
      if (b === undefined) {
        res.statusCode = 302;
        res.redirectedTo = a;
      } else {
        res.statusCode = a;
        res.redirectedTo = b;
      }
      res.headersSent = true;
      return res;
    },
    render(view, locals) {
      res.rendered = { view, locals };
      res.headersSent = true;
    },
    set(name, value) {
      res.headers[String(name).toLowerCase()] = value;
      return res;
    },
    setHeader(name, value) {
      res.headers[String(name).toLowerCase()] = value;
    },
    download(filePath, name, cb) {
      res.downloaded = { path: filePath, name };
      res.headersSent = true;
      if (cb) cb();
    },
  };
  return res;
}

function touch(filePath, content = "x") {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
  return filePath;
}

function settle(ms = 50) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rand() {
  return Math.random().toString(36).slice(2, 10);
}

module.exports = {
  ROOT,
  setupEnv,
  makeSession,
  fakeReq,
  fakeRes,
  touch,
  settle,
  rand,
};
