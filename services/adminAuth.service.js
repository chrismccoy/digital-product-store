const crypto = require("crypto");
const settings = require("./settings.service");

const SCRYPT_KEYLEN = 64;

function hashPassword(plain) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(plain), salt, SCRYPT_KEYLEN);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

function verifyPassword(plain, stored) {
  if (typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;

  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  if (salt.length === 0 || expected.length !== SCRYPT_KEYLEN) return false;

  const actual = crypto.scryptSync(String(plain), salt, SCRYPT_KEYLEN);
  return crypto.timingSafeEqual(actual, expected);
}

function safeEqualStr(a, b) {
  const da = crypto.createHash("sha256").update(String(a)).digest();
  const db = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(da, db);
}

function getUsername() {
  return settings.getString("admin_username", process.env.ADMIN_USERNAME || "");
}

function hasStoredPassword() {
  return settings.getRaw("admin_password_hash") !== undefined;
}

function getCredentialsVersion() {
  return settings.getString("admin_credentials_version", "0");
}

function checkLogin(username, password) {
  const expectedUser = getUsername();
  const userOk = safeEqualStr(username || "", expectedUser);

  let passOk;
  let passwordConfigured;
  const storedHash = settings.getRaw("admin_password_hash");
  if (storedHash !== undefined) {
    passwordConfigured = true;
    passOk = verifyPassword(password || "", storedHash);
  } else {
    const envPassword = process.env.ADMIN_PASSWORD || "";
    passwordConfigured = envPassword.length > 0;
    passOk = safeEqualStr(password || "", envPassword);
  }

  return expectedUser.length > 0 && passwordConfigured && userOk && passOk;
}

function changeCredentials({ currentPassword, newUsername, newPassword }) {
  if (!checkLogin(getUsername(), currentPassword)) {
    return { success: false, message: "Current password is incorrect." };
  }

  const trimmedUser = (newUsername || "").trim();
  const wantsUser = trimmedUser.length > 0;
  const wantsPass = (newPassword || "").length > 0;

  if (!wantsUser && !wantsPass) {
    return { success: false, message: "Nothing to change." };
  }
  if (wantsPass && newPassword.length < 8) {
    return {
      success: false,
      message: "New password must be at least 8 characters.",
    };
  }

  const updates = {};
  if (wantsUser) updates.admin_username = trimmedUser;
  if (wantsPass) updates.admin_password_hash = hashPassword(newPassword);
  updates.admin_credentials_version = String(
    Number(getCredentialsVersion()) + 1,
  );
  settings.setMany(updates);

  return {
    success: true,
    credentialsVersion: updates.admin_credentials_version,
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  getUsername,
  hasStoredPassword,
  getCredentialsVersion,
  checkLogin,
  changeCredentials,
};
