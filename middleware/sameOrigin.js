const config = require("../config/config");

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function hostOf(value) {
  try {
    return new URL(value).host.toLowerCase();
  } catch {
    return null;
  }
}

function ownHosts(req) {
  const hosts = new Set();
  const header = req.get("host");
  if (header) hosts.add(header.toLowerCase());
  if (req.host) hosts.add(String(req.host).toLowerCase());
  const configured = config.seo.baseUrl && hostOf(config.seo.baseUrl);
  if (configured) hosts.add(configured);
  return hosts;
}

function sameOrigin(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.get("origin");
  const referer = req.get("referer");
  if (origin === undefined && referer === undefined) return next();

  const source = origin !== undefined ? hostOf(origin) : hostOf(referer);
  if (source && ownHosts(req).has(source)) return next();

  console.warn(
    `Blocked cross-site ${req.method} ${req.originalUrl || req.path} from ${origin || referer}`,
  );
  return res
    .status(403)
    .json({ success: false, message: "Cross-site request refused." });
}

module.exports = sameOrigin;
