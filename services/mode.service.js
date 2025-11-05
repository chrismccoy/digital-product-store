const settings = require("./settings.service");
const productService = require("./product.service");

function isShopMode() {
  if (settings.getString("app_mode", "shop") !== "single") return true;
  const id = settings.getString("single_product_id", "");
  return !(id && productService.getProductById(id));
}

function product() {
  if (isShopMode()) return null;
  const id = settings.getString("single_product_id", "");
  return productService.getProductById(id) || null;
}

const LEGACY_SINGLE_ID = "single-product";

function resolveProductId(productId) {
  if (productId !== LEGACY_SINGLE_ID) return productId;
  return settings.getString("single_product_id", "") || productId;
}

module.exports = { isShopMode, product, resolveProductId };
