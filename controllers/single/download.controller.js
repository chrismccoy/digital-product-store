const config = require("../../config/config");
const mode = require("../../services/mode.service");
const transactionService = require("../../services/transaction.service");
const grant = require("../../lib/downloadGrant");
const downloadInfo = require("../../lib/downloadInfo");
const { buildSeo } = require("../../lib/seo");
const { saveSession } = require("../../lib/session");
const { readRedownloadInput, sendProductFile } = require("../../lib/downloads");

function boughtSingleProduct(transaction, product) {
  return Boolean(
    product &&
      transaction &&
      transaction.product &&
      mode.resolveProductId(transaction.product.id) === product.id,
  );
}

async function renderSuccessPage(req, res) {
  const { transactionId } = req.query;
  if (!transactionId || typeof transactionId !== "string")
    return res.redirect("/purchase");
  if (req.session.lastPurchaseId !== transactionId)
    return res.redirect("/redownload");

  try {
    const product = mode.product();
    const transaction = transactionService.findTransactionById(transactionId);
    if (!boughtSingleProduct(transaction, product))
      return res.redirect("/redownload");

    grant.issue(req.session, product.id);
    const { hasFile, serviceMessage } = downloadInfo(
      product,
      config.site.defaultServiceMessage,
    );

    res.render("single/success", {
      transaction,
      product,
      hasFile,
      serviceMessage,
      seo: buildSeo({
        req,
        path: "/purchase/success",
        title: config.site.siteTitle,
        noindex: true,
      }),
      homeURL: config.site.homeURL,
      homeText: config.site.homeText,
      footerDomain: config.site.footerDomain,
    });
  } catch (error) {
    console.error("Error rendering success page:", error);
    res.redirect("/purchase");
  }
}

async function verifyAndAuthorizeRedownload(req, res) {
  const input = readRedownloadInput(req.body);
  if (!input) {
    return res.status(400).json({
      success: false,
      message:
        "Enter both your Transaction ID and the email address you paid with.",
    });
  }

  try {
    const product = mode.product();
    const transaction = transactionService.findTransactionByIdAndEmail(
      input.transactionId,
      input.email,
    );
    if (!boughtSingleProduct(transaction, product)) {
      return res
        .status(404)
        .json({ success: false, message: "No matching purchase found." });
    }

    grant.issue(req.session, product.id);
    const { hasFile, serviceMessage } = downloadInfo(
      product,
      config.site.defaultServiceMessage,
    );
    await saveSession(req.session);
    res.json({ success: true, transaction, hasFile, serviceMessage });
  } catch (error) {
    console.error("Verification Error:", error);
    res
      .status(500)
      .json({ success: false, message: "Error verifying your request." });
  }
}

function serveProductFile(req, res) {
  const product = mode.product();
  const authorizedId = grant.peek(req.session);
  if (
    !product ||
    !authorizedId ||
    mode.resolveProductId(authorizedId) !== product.id
  ) {
    return res.redirect("/redownload");
  }
  return sendProductFile(req, res, product, { backText: "Return" });
}

module.exports = {
  renderSuccessPage,
  verifyAndAuthorizeRedownload,
  serveProductFile,
};
