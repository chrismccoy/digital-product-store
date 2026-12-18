const crypto = require("crypto");
const multer = require("multer");
const path = require("path");

const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".avif",
]);

function extensionOf(file) {
  return path.extname(String(file.originalname || "")).toLowerCase();
}

const storage = multer.diskStorage({
  destination: (_req, file, cb) => {
    if (file.fieldname === "image" || file.fieldname === "gallery") {
      cb(null, path.join(__dirname, "../public/uploads"));
    } else if (file.fieldname === "productfile") {
      cb(null, path.join(__dirname, "../private_downloads"));
    }
  },
  filename: (_req, file, cb) => {
    if (file.fieldname === "image") {
      cb(null, `product-${Date.now()}${extensionOf(file)}`);
    } else if (file.fieldname === "gallery") {
      cb(
        null,
        `gallery-${Date.now()}-${Math.round(Math.random() * 1e9)}${extensionOf(file)}`,
      );
    } else {
      const unique = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
      cb(null, `${unique}-${path.basename(file.originalname)}`);
    }
  },
});

const fileFilter = (_req, file, cb) => {
  if (file.fieldname === "image" || file.fieldname === "gallery") {
    const isImage =
      String(file.mimetype || "").startsWith("image/") &&
      IMAGE_EXTENSIONS.has(extensionOf(file));
    if (isImage) cb(null, true);
    else {
      const err = new Error(
        "Only PNG, JPEG, GIF, WebP or AVIF images are allowed for images and gallery screenshots.",
      );
      err.status = 400;
      err.expose = true;
      cb(err);
    }
  } else {
    cb(null, true);
  }
};

const MAX_UPLOAD_BYTES =
  parseInt(process.env.UPLOAD_MAX_BYTES, 10) || 500 * 1024 * 1024;

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter,
});

module.exports = upload;
