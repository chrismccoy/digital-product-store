const mode = require("../../services/mode.service");
const { captureForProduct } = require("../../lib/checkout");

async function captureOrder(req, res) {
  const { orderID } = req.body || {};

  if (!orderID) {
    return res
      .status(400)
      .json({ success: false, message: "Order ID is required." });
  }

  const product = mode.product();
  if (!product) {
    return res.status(404).json({
      success: false,
      message: "This product is not available right now.",
    });
  }

  return captureForProduct(req, res, orderID, product);
}

module.exports = { captureOrder };
