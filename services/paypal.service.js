const config = require("../config/config");

const paypalAuthToken = {
  value: null,
  expiresAt: null,
};

let tokenRequest = null;

const TIMEOUT_MS = 15000;

function paypalFetch(url, init = {}) {
  return fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
}

async function readBody(response) {
  try {
    return await response.json();
  } catch {
    try {
      return {
        raw: typeof response.text === "function" ? await response.text() : "",
      };
    } catch {
      return {};
    }
  }
}

async function fetchAccessToken() {
  const { clientId, clientSecret, apiBase } = config.paypal;
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

  const response = await paypalFetch(`${apiBase}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${auth}`,
    },
    body: "grant_type=client_credentials",
  });

  if (!response.ok) {
    console.error(
      "PayPal Auth Error:",
      response.status,
      await readBody(response),
    );
    throw new Error("Failed to get PayPal access token");
  }

  const data = await response.json();

  paypalAuthToken.value = data.access_token;
  paypalAuthToken.expiresAt = Date.now() + (data.expires_in - 60) * 1000;

  return paypalAuthToken.value;
}

function getAccessToken() {
  if (paypalAuthToken.value && paypalAuthToken.expiresAt > Date.now()) {
    return Promise.resolve(paypalAuthToken.value);
  }
  if (!tokenRequest) {
    tokenRequest = fetchAccessToken().finally(() => {
      tokenRequest = null;
    });
  }
  return tokenRequest;
}

function isValidOrderId(orderID) {
  return typeof orderID === "string" && /^[A-Za-z0-9]{1,64}$/.test(orderID);
}

async function getOrder(orderID) {
  if (!isValidOrderId(orderID)) throw new Error("Invalid PayPal order ID.");
  const accessToken = await getAccessToken();

  const url = `${config.paypal.apiBase}/v2/checkout/orders/${encodeURIComponent(orderID)}`;
  const response = await paypalFetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await readBody(response);

  if (!response.ok) {
    console.error("PayPal Get Order Error:", response.status, data);
    throw new Error("Failed to read PayPal order.");
  }
  return data;
}

async function captureOrder(orderID) {
  if (!isValidOrderId(orderID)) throw new Error("Invalid PayPal order ID.");
  const accessToken = await getAccessToken();

  const url = `${config.paypal.apiBase}/v2/checkout/orders/${encodeURIComponent(orderID)}/capture`;

  const response = await paypalFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    const data = await readBody(response);
    console.error("PayPal Capture Error:", response.status, data);
    throw new Error(
      (data && data.message) ||
        `Failed to capture PayPal order (HTTP ${response.status}).`,
    );
  }

  return response.json();
}

module.exports = { getOrder, captureOrder, isValidOrderId };
