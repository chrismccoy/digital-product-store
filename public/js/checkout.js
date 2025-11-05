document.addEventListener("DOMContentLoaded", () => {
  const paymentForm = document.getElementById("payment-form");
  if (!paymentForm) return;

  const productPrice = paymentForm.dataset.price;
  const productDescription = paymentForm.dataset.description;
  const productID = paymentForm.dataset.productId;

  const paypalButtonContainer = document.querySelector(
    "#paypal-button-container",
  );
  const paymentMessages = document.querySelector("#payment-messages");

  if (paypalButtonContainer && paymentMessages) {
    if (typeof paypal === "undefined" || typeof paypal.Buttons !== "function") {
      paymentMessages.textContent =
        "PayPal could not be loaded. Please check your connection, turn off content " +
        "blockers for this site, and reload the page.";
      return;
    }

    paypal
      .Buttons({
        createOrder: (data, actions) => {
          return actions.order.create({
            purchase_units: [
              {
                description: productDescription,
                amount: {
                  value: productPrice,
                },
              },
            ],
          });
        },
        onApprove: async (data, actions) => {
          paymentMessages.textContent = "Processing your payment...";
          try {
            const body = productID
              ? { orderID: data.orderID, productID }
              : { orderID: data.orderID };

            const response = await fetch("/api/capture-order", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            });
            const orderDetails = await response.json().catch(() => null);
            if (response.ok && orderDetails && orderDetails.success) {
              window.location.href = `/purchase/success?transactionId=${encodeURIComponent(orderDetails.transactionId)}`;
            } else {
              paymentMessages.textContent = `Error: ${
                (orderDetails && orderDetails.message) ||
                "Could not finalize payment. Please try again or contact us."
              }`;
            }
          } catch (error) {
            console.error("Approval Error:", error);
            paymentMessages.textContent =
              "We could not reach the store to finish your payment. Please check your " +
              "connection and contact us before trying again, so you are not charged twice.";
          }
        },
        onCancel: (data) => {
          window.location.href = productID
            ? `/cancel?productId=${encodeURIComponent(productID)}`
            : "/cancel";
        },
        onError: (err) => {
          console.error("PayPal Button Error:", err);
          paymentMessages.textContent =
            "An error occurred with PayPal. Please try again.";
        },
      })
      .render(paypalButtonContainer);
  }
});
