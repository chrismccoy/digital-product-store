const { setupEnv, ROOT } = require("./helpers");
setupEnv();

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const net = require("net");
const path = require("path");
const { spawn } = require("child_process");

function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function startServer(env = {}) {
  const port = await freePort();
  let output = "";
  const child = spawn(process.execPath, ["server.js"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), ...env },
  });
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  return { child, port, output: () => output };
}

async function waitUp(port, ms = 10000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      await fetch(`http://127.0.0.1:${port}/robots.txt`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error("server did not start");
}

function exitCode(child, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
}

test("bug 18: the server refuses to start without SESSION_SECRET", async () => {
  const { child, output } = await startServer({ SESSION_SECRET: "" });
  const code = await exitCode(child, 5000);
  if (code === null) child.kill();
  assert.strictEqual(
    code,
    1,
    `server kept running without a secret:\n${output()}`,
  );
});

test("bugs 3 and 10: running server enforces same-origin writes and nosniff uploads", async () => {
  const upload = `test-static-${process.pid}.png`;
  const uploadPath = path.join(ROOT, "public", "uploads", upload);
  fs.writeFileSync(uploadPath, "not really a png");
  const { child, port, output } = await startServer();
  try {
    await waitUp(port);

    const cross = await fetch(`http://127.0.0.1:${port}/contact/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example",
      },
      body: JSON.stringify({
        name: "a",
        email: "a@example.com",
        message: "hi",
      }),
    });
    assert.strictEqual(cross.status, 403, output());

    const file = await fetch(`http://127.0.0.1:${port}/uploads/${upload}`);
    assert.strictEqual(file.status, 200);
    assert.strictEqual(file.headers.get("x-content-type-options"), "nosniff");
  } finally {
    child.kill();
    fs.rmSync(uploadPath, { force: true });
  }
});
