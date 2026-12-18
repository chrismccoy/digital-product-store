const paypalService = require("../services/paypal.service");
const completeSale = require("../services/sale.service");
const { pricesMatch } = require("./pricing");
const { saveSession } = require("./session");

const CURRENCY = "USD";

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

async function captureForProduct(req, res, orderID, product) {
  if (!paypalService.isValidOrderId(orderID)) {
    return fail(res, 400, "Invalid order ID.");
  }

  let order;
  try {
    order = await paypalService.getOrder(orderID);
  } catch (err) {
    console.error("Could not read PayPal order", orderID, err);
    return fail(
      res,
      502,
      "Could not verify your PayPal order. You have not been charged.",
    );
  }
  const amount =
    order && order.purchase_units && order.purchase_units[0]
      ? order.purchase_units[0].amount
      : null;
  if (
    !amount ||
    amount.currency_code !== CURRENCY ||
    !pricesMatch(amount.value, product.price)
  ) {
    console.warn(
      `SECURITY ALERT: order amount mismatch before capture. Product: ${product.id}, ` +
        `expected ${product.price} ${CURRENCY}, order has ` +
        `${amount ? `${amount.value} ${amount.currency_code}` : "no amount"}. OrderID: ${orderID}`,
    );
    return fail(
      res,
      400,
      "The order amount does not match the product price. You have not been charged.",
    );
  }

  let captureData;
  try {
    captureData = await paypalService.captureOrder(orderID);
  } catch (err) {
    console.error("Capture Order Error:", err);
    return fail(res, 502, "Failed to capture payment. Please try again.");
  }
  if (!captureData || captureData.status !== "COMPLETED") {
    console.error(
      "Capture not completed:",
      orderID,
      captureData && captureData.status,
    );
    return fail(res, 502, "The payment was not completed. Please try again.");
  }

  const capture = captureData.purchase_units[0].payments.captures[0];
  if (!pricesMatch(capture.amount.value, product.price)) {
    console.warn(
      `SECURITY ALERT: captured amount mismatch. Product: ${product.id}, ` +
        `expected ${product.price}, paid ${capture.amount.value}. ` +
        `OrderID: ${orderID}, capture: ${capture.id}`,
    );
  }

  const payer = captureData.payer || {};
  const name = payer.name || {};
  const transaction = {
    id: capture.id,
    orderId: orderID,
    purchaseDate: new Date().toISOString(),
    product: { id: product.id, name: product.name, price: product.price },
    payer: {
      email: payer.email_address || "",
      firstName: name.given_name || "",
      lastName: name.surname || "",
    },
  };

  try {
    completeSale(req, transaction);
  } catch (err) {
    console.error(
      `CRITICAL: payment captured but not recorded. Capture ${capture.id}, order ${orderID}:`,
      err,
    );
    return fail(
      res,
      500,
      `Your payment was received (transaction ID ${capture.id}) but could not be recorded. ` +
        "Please contact us with this ID and we will send your download.",
    );
  }

  req.session.lastPurchaseId = capture.id;
  try {
    await saveSession(req.session);
  } catch (err) {
    console.error("Could not save the session after a purchase:", err);
  }

  return res.json({ success: true, transactionId: capture.id });
}

module.exports = { captureForProduct };
