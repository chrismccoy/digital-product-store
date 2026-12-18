require("dotenv").config();

require("./db/database");

const fs = require("fs");
const path = require("path");

const dirsToEnsure = [
  path.join(__dirname, "public/uploads"),
  path.join(__dirname, "private_downloads"),
];

for (const dir of dirsToEnsure) {
  if (!fs.existsSync(dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      console.log(`Created directory: ${dir}`);
    } catch (err) {
      console.error(`Failed to create directory ${dir}: ${err.message}`);
      process.exit(1);
    }
  }
}

const express = require("express");
const session = require("express-session");
const FileStore = require("session-file-store")(session);
const methodOverride = require("method-override");
const config = require("./config/config");
const { adminAllowList, guardPaths } = require("./middleware/adminAllowList");
const { wantsJson } = require("./middleware/errorHandler");

const shopRoutes = require("./routes/shop.routes");
const singleRoutes = require("./routes/single.routes");
const mode = require("./services/mode.service");

const SESSION_MAX_AGE_MS =
  parseInt(process.env.SESSION_MAX_AGE_MS, 10) || 1000 * 60 * 60 * 24;

console.log(
  `Application starting in ${mode.isShopMode() ? "SHOP" : "SINGLE PRODUCT"} mode (switchable at runtime).`,
);

const app = express();

if (!config.sessionSecret) {
  console.error(
    "SESSION_SECRET is not set. Set it in .env (see .env.example) and restart.",
  );
  process.exit(1);
}

let adminAllowedIps;
try {
  adminAllowedIps = config.checkAdminAllowedIps(
    process.env.ADMIN_ALLOWED_IPS,
    config.parseTrustProxy(process.env.TRUST_PROXY, false),
  );
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

app.set("trust proxy", config.trustProxy);

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

const refuseAdmin = (req, res) => {
  if (wantsJson(req)) return res.json({ error: "Forbidden" });
  return res.render("admin/forbidden");
};

const adminGuard = adminAllowList(adminAllowedIps, { refuse: refuseAdmin });

app.use("/admin", adminGuard);

app.use(guardPaths(["/js/admin-dashboard.js", "/js/tag-input.js"], adminGuard));

app.use(
  express.static(path.join(__dirname, "public"), {
    setHeaders(res, filePath) {
      const rel = path.relative(path.join(__dirname, "public"), filePath);
      if (rel.startsWith("uploads") || rel.startsWith("galleries")) {
        res.setHeader("X-Content-Type-Options", "nosniff");
      }
    },
  }),
);

app.use(require("./middleware/sameOrigin"));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(methodOverride("_method"));

app.use(
  session({
    store: new FileStore({
      path: path.join(__dirname, "sessions"),
      logFn: function () {},
    }),
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: "auto",
      sameSite: "lax",
      maxAge: SESSION_MAX_AGE_MS,
    },
  }),
);

app.use((req, res, next) => {
  res.locals.siteTitle = config.site.siteTitle;
  res.locals.homeURL = config.site.homeURL;
  res.locals.homeText = config.site.homeText;
  res.locals.contactURL = config.site.contactURL;
  res.locals.footerDomain = config.site.footerDomain;
  res.locals.headerNavLabel = config.site.headerNavLabel;
  res.locals.footerRights = config.site.footerRights;
  res.locals.currentYear = new Date().getFullYear();
  res.locals.currentPath = req.path;
  next();
});

const adminRoutes = require("./routes/admin.routes");

app.use("/admin", adminRoutes);

app.use(require("./routes/seo.routes"));

app.use(require("./middleware/maintenance"));

app.use("/contact", require("./routes/contact.routes"));

app.use("/", (req, res, next) => {
  return (mode.isShopMode() ? shopRoutes : singleRoutes)(req, res, next);
});

app.use((req, res) => {
  res.status(404).render("404", { siteTitle: config.site.siteTitle });
});

app.use(require("./middleware/errorHandler"));

app.listen(config.port, () => {
  console.log(`Server running on http://localhost:${config.port}`);
  if (config.isProduction && !config.seo.baseUrl) {
    console.warn(
      "Warning: set the Site base URL in Admin > Settings > SEO, so links in pages and " +
        "receipt emails do not depend on the request's Host header.",
    );
  }
  if (mode.isShopMode()) {
    console.log(
      `Admin panel available at http://localhost:${config.port}/admin/login`,
    );
  }
});
