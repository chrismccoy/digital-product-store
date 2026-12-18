const FIFTEEN_MINUTES_IN_MS = 15 * 60 * 1000;

function envPositiveInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || String(raw).trim() === "") return fallback;
  const text = String(raw).trim();
  if (/^\d+$/.test(text) && Number(text) >= 1) return Number(text);
  console.warn(
    `${name}="${raw}" is not a whole number of 1 or more; using ${fallback}.`,
  );
  return fallback;
}

const authLimiterConfig = {
  windowMs: envPositiveInt("AUTH_RATE_LIMIT_WINDOW_MS", FIFTEEN_MINUTES_IN_MS),

  max: envPositiveInt("AUTH_RATE_LIMIT_MAX", 5),

  message: {
    success: false,
    message: "Too many login attempts. Please try again later.",
  },

  statusCode: 429,
};

const downloadLimiterConfig = {
  windowMs: envPositiveInt(
    "DOWNLOAD_RATE_LIMIT_WINDOW_MS",
    FIFTEEN_MINUTES_IN_MS,
  ),

  max: envPositiveInt("DOWNLOAD_RATE_LIMIT_MAX", 10),

  message: {
    success: false,
    message: "Too many download requests. Please try again later.",
  },

  statusCode: 429,
};

const contactLimiterConfig = {
  windowMs: envPositiveInt(
    "CONTACT_RATE_LIMIT_WINDOW_MS",
    FIFTEEN_MINUTES_IN_MS,
  ),

  max: envPositiveInt("CONTACT_RATE_LIMIT_MAX", 5),

  message: {
    success: false,
    message: "Too many messages sent. Please try again later.",
  },

  statusCode: 429,
};

module.exports = {
  authLimiterConfig,
  downloadLimiterConfig,
  contactLimiterConfig,
};
