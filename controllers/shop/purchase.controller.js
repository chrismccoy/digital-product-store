const productService = require("../../services/product.service");
const { captureForProduct } = require("../../lib/checkout");

async function captureOrder(req, res) {
  const { orderID, productID } = req.body || {};

  if (!orderID || !productID || typeof productID !== "string") {
    return res.status(400).json({
      success: false,
      message: "Order ID and Product ID are required.",
    });
  }

  const product = productService.getProductById(productID);
  if (!product) {
    return res
      .status(404)
      .json({ success: false, message: "Product not found." });
  }

  return captureForProduct(req, res, orderID, product);
}

module.exports = { captureOrder };
