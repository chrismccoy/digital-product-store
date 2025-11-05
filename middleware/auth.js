const adminAuth = require("../services/adminAuth.service");

function requireAuth(req, res, next) {
  const session = req.session;
  if (session && session.isLoggedIn) {
    const version = session.credentialsVersion || "0";
    if (version === adminAuth.getCredentialsVersion()) return next();
    session.isLoggedIn = false;
  }
  const url = req.originalUrl || req.path || "";
  if (url.startsWith("/admin/api/") || req.method !== "GET") {
    return res.status(401).json({
      success: false,
      message: "Your session has expired. Reload the page and sign in again.",
    });
  }
  return res.redirect("/admin/login");
}

module.exports = requireAuth;
