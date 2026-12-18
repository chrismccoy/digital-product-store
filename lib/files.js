const fs = require("fs");
const path = require("path");

const PUBLIC_DIR = path.join(__dirname, "..", "public");
const GALLERIES_DIR = path.join(PUBLIC_DIR, "galleries");
const DELETABLE_DIRS = [path.join(PUBLIC_DIR, "uploads"), GALLERIES_DIR];
const PRIVATE_DIR = path.join(__dirname, "..", "private_downloads");
const STORED_PREFIX_RE = /^\d{13}-[0-9a-f]{8}-/;

function deletePublicUpload(webPath) {
  if (!webPath || typeof webPath !== "string") return;
  const filePath = path.resolve(
    PUBLIC_DIR,
    "." + path.posix.normalize("/" + webPath),
  );
  const inside = DELETABLE_DIRS.some((dir) =>
    filePath.startsWith(dir + path.sep),
  );
  if (!inside) {
    console.warn(
      "Refused to delete a path outside the upload folders:",
      webPath,
    );
    return;
  }
  fs.unlink(filePath, (err) => {
    if (err) console.error("Failed to delete upload:", err);
  });
}

function galleryDirFor(productId) {
  const safeId = path.basename(String(productId));
  if (!safeId || safeId === "." || safeId === "..") {
    throw new Error(`Unsafe product id for gallery path: ${productId}`);
  }
  return path.join(GALLERIES_DIR, safeId);
}

function moveGalleryFiles(productId, files) {
  const dir = galleryDirFor(productId);
  fs.mkdirSync(dir, { recursive: true });
  const safeId = path.basename(String(productId));
  return files.map((file) => {
    const dest = path.join(dir, file.filename);
    fs.renameSync(file.path, dest);
    return `/galleries/${safeId}/${file.filename}`;
  });
}

function deleteGalleryDir(productId) {
  let dir;
  try {
    dir = galleryDirFor(productId);
  } catch (err) {
    console.error(err.message);
    return;
  }
  fs.rm(dir, { recursive: true, force: true }, (err) => {
    if (err) console.error("Failed to delete gallery directory:", err);
  });
}

function displayFileName(storedName) {
  const base = path.basename(String(storedName || ""));
  const stripped = base.replace(STORED_PREFIX_RE, "");
  return stripped || base;
}

function privateDownloadPath(storedName) {
  return path.join(PRIVATE_DIR, path.basename(String(storedName || "")));
}

function deletePrivateDownload(storedName) {
  const base = path.basename(String(storedName || ""));
  if (!base || base === "." || base === "..") return;
  fs.unlink(privateDownloadPath(base), (err) => {
    if (err) console.error("Failed to delete product file:", err);
  });
}

function discardUploads(files) {
  if (!files) return;
  const list = Array.isArray(files) ? files : Object.values(files).flat();
  for (const file of list) {
    if (file && file.path) {
      try {
        fs.rmSync(file.path, { force: true });
      } catch (err) {
        console.error("Failed to remove upload:", err);
      }
    }
  }
}

module.exports = {
  deletePublicUpload,
  moveGalleryFiles,
  deleteGalleryDir,
  deletePrivateDownload,
  discardUploads,
  displayFileName,
  privateDownloadPath,
};
