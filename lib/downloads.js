const fs = require("fs");
const config = require("../config/config");
const grant = require("./downloadGrant");
const { noFileDownloadPage } = require("./render");
const { displayFileName, privateDownloadPath } = require("./files");

function readRedownloadInput(body) {
  const { transactionId, email } = body || {};
  if (typeof transactionId !== "string" || typeof email !== "string")
    return null;
  const id = transactionId.trim();
  const mail = email.trim();
  if (!id || !mail || id.length > 100 || mail.length > 254) return null;
  return { transactionId: id, email: mail };
}

function isFree(product) {
  return parseFloat(product.price) === 0;
}

function sendProductFile(
  req,
  res,
  product,
  { useGrant = true, backText = "Return" } = {},
) {
  if (!product.filename) {
    if (useGrant) grant.consume(req.session);
    const message =
      product.service_message || config.site.defaultServiceMessage;
    return res
      .status(200)
      .send(noFileDownloadPage(product.name, message, "/", backText));
  }

  const filePath = privateDownloadPath(product.filename);
  if (!fs.existsSync(filePath)) {
    console.error("Product file missing on disk:", filePath);
    return res.status(404).send("File not found. Please contact us.");
  }

  if (useGrant) grant.consume(req.session);
  res.download(filePath, displayFileName(product.filename), (err) => {
    if (err) {
      console.error("File download error:", err);
      if (!res.headersSent) {
        res.status(404).send("File not found or an error occurred.");
      }
    }
  });
}

module.exports = { readRedownloadInput, isFree, sendProductFile };
