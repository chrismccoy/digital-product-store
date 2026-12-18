const config = require("../../config/config");
const transactionService = require("../../services/transaction.service");
const productService = require("../../services/product.service");
const mode = require("../../services/mode.service");
const grant = require("../../lib/downloadGrant");
const downloadInfo = require("../../lib/downloadInfo");
const { buildSeo } = require("../../lib/seo");
const { saveSession } = require("../../lib/session");
const {
  readRedownloadInput,
  isFree,
  sendProductFile,
} = require("../../lib/downloads");

async function renderSuccessPage(req, res) {
  const { transactionId } = req.query;
  if (!transactionId || typeof transactionId !== "string")
    return res.redirect("/");
  if (req.session.lastPurchaseId !== transactionId)
    return res.redirect("/redownload");

  try {
    const transaction = transactionService.findTransactionById(transactionId);
    if (!transaction || !transaction.product)
      return res.redirect("/redownload");

    const productId = mode.resolveProductId(transaction.product.id);
    grant.issue(req.session, productId);

    const liveProduct = productService.getProductById(productId);
    const { hasFile, serviceMessage } = downloadInfo(
      liveProduct,
      config.site.defaultServiceMessage,
    );

    res.render("shop/success", {
      transaction,
      hasFile,
      serviceMessage,
      seo: buildSeo({
        req,
        path: "/purchase/success",
        title: config.site.siteTitle,
        noindex: true,
      }),
      siteTitle: config.site.siteTitle,
      homeURL: config.site.homeURL,
      homeText: config.site.homeText,
      footerDomain: config.site.footerDomain,
    });
  } catch (error) {
    console.error("Error rendering success page:", error);
    res.redirect("/");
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
    const transaction = transactionService.findTransactionByIdAndEmail(
      input.transactionId,
      input.email,
    );
    if (!transaction || !transaction.product) {
      return res
        .status(404)
        .json({ success: false, message: "No matching purchase found." });
    }

    const productId = mode.resolveProductId(transaction.product.id);
    grant.issue(req.session, productId);

    const liveProduct = productService.getProductById(productId);
    const { hasFile, serviceMessage } = downloadInfo(
      liveProduct,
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
  const authorizedId = grant.peek(req.session);
  if (!authorizedId) return res.redirect("/redownload");

  const product = productService.getProductById(
    mode.resolveProductId(authorizedId),
  );
  if (!product) {
    return res.status(404).send("Product configuration not found.");
  }
  return sendProductFile(req, res, product, { backText: "Return to the shop" });
}

function serveFreeFile(req, res) {
  const product = productService.getProductById(req.params.productId);
  if (!product) return res.redirect("/");
  if (!isFree(product)) {
    return res.redirect(`/product/${encodeURIComponent(product.id)}`);
  }
  return sendProductFile(req, res, product, {
    useGrant: false,
    backText: "Return to the shop",
  });
}

module.exports = {
  renderSuccessPage,
  verifyAndAuthorizeRedownload,
  serveProductFile,
  serveFreeFile,
};
