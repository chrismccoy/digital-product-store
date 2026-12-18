const multer = require("multer");

const MULTER_MESSAGES = {
  LIMIT_FILE_SIZE: "The file is too large.",
  LIMIT_FILE_COUNT: "Too many files were uploaded.",
  LIMIT_UNEXPECTED_FILE: "An unexpected file field was uploaded.",
  LIMIT_PART_COUNT: "The form has too many parts.",
  LIMIT_FIELD_COUNT: "The form has too many fields.",
};

function wantsJson(req) {
  const url = req.originalUrl || req.url || req.path || "";
  if (url.includes("/api/")) return true;
  const type = (req.get && req.get("content-type")) || "";
  const accept = (req.get && req.get("accept")) || "";
  return (
    type.includes("application/json") || accept.includes("application/json")
  );
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  let status;
  let message;
  if (err instanceof multer.MulterError) {
    status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    message = MULTER_MESSAGES[err.code] || "The upload was rejected.";
  } else {
    const declared = Number(err && (err.status || err.statusCode));
    status = declared >= 400 && declared < 600 ? declared : 500;
    message =
      status < 500 && err.expose !== false && err.message
        ? err.message
        : "Something went wrong. Please try again.";
  }
  if (status === 413 && !(err instanceof multer.MulterError)) {
    message = "The request is too large.";
  }
  if (status >= 500) {
    console.error(
      `Unhandled error on ${req.method} ${req.originalUrl || req.path}:`,
      err,
    );
  }

  res.status(status);
  if (wantsJson(req)) return res.json({ success: false, message });
  return res.send(message);
}

module.exports = errorHandler;
module.exports.wantsJson = wantsJson;
