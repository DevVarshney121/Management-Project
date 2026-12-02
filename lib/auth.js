const crypto = require("node:crypto");
const { sendJson } = require("./http");

/**
 * Security & Session Helper
 * - Enforces a strict 15-minute (900 seconds) session expiry for auto re-login.
 * - Signs cookies using HMAC-SHA256 so sessions work seamlessly on Vercel & locally.
 */
const SESSION_COOKIE_NAME = "elite_mgmt_session";
const SESSION_TTL_SECONDS = 15 * 60; // 15 minutes

function getSigningSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  // Deterministic fallback derived from server credentials if SESSION_SECRET is not set
  const base = `${process.env.SUPABASE_URL || "local"}:${process.env.SUPABASE_ADMIN_PASSWORD || "elite"}`;
  return crypto.createHash("sha256").update(base).digest("hex");
}

function hashSecret(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function verifySecretHash(plainValue, expectedHash) {
  if (!plainValue || !expectedHash) return false;
  const inputBuf = Buffer.from(hashSecret(plainValue), "utf8");
  const expectedBuf = Buffer.from(String(expectedHash), "utf8");
  if (inputBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(inputBuf, expectedBuf);
}

/**
 * Normalizes DOB inputs ("2006-06-05", "05/06/2006", "05-06-2006") -> "05-06-2006".
 */
function normalizeDob(raw) {
  const clean = String(raw || "").trim();
  if (!clean) return "";

  // Format: YYYY-MM-DD (from <input type="date">)
  const isoMatch = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const [, yyyy, mm, dd] = isoMatch;
    return `${dd.padStart(2, "0")}-${mm.padStart(2, "0")}-${yyyy}`;
  }

  // Format: DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const [, dd, mm, yyyy] = dmyMatch;
    return `${dd.padStart(2, "0")}-${mm.padStart(2, "0")}-${yyyy}`;
  }

  return clean;
}

/**
 * Cleans phone numbers into 91XXXXXXXXXX format for Indian numbers.
 */
function cleanPhoneNumber(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
}

function signPayload(encodedPayload) {
  return crypto
    .createHmac("sha256", getSigningSecret())
    .update(encodedPayload)
    .digest("base64url");
}

function createSessionToken({ role, userId }) {
  const now = Date.now();
  const payload = {
    role, // "admin" | "client"
    userId,
    iat: now,
    exp: now + SESSION_TTL_SECONDS * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayload(encoded);
  return { token: `${encoded}.${sig}`, payload };
}

function verifySessionToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;

  const expectedSig = signPayload(encoded);
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!payload || !payload.exp || Date.now() >= payload.exp) {
      return null;
    }
    if (payload.role !== "admin" && payload.role !== "client") {
      return null;
    }
    return {
      ...payload,
      remainingSeconds: Math.max(0, Math.floor((payload.exp - Date.now()) / 1000)),
    };
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers?.cookie || "";
  const cookies = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function buildSessionCookie(token) {
  const isProd = process.env.VERCEL === "1" || process.env.NODE_ENV === "production";
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isProd) parts.push("Secure");
  return parts.join("; ");
}

function buildClearSessionCookie() {
  const isProd = process.env.VERCEL === "1" || process.env.NODE_ENV === "production";
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (isProd) parts.push("Secure");
  return parts.join("; ");
}

function getSessionFromRequest(req) {
  const cookies = parseCookies(req);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME]);
}

function requireAuth(req, res, { adminOnly = false } = {}) {
  const session = getSessionFromRequest(req);
  if (!session) {
    sendJson(
      res,
      401,
      {
        error: "Session locked or expired (15-minute security timer). Please enter your password.",
        locked: true,
      },
      { "Set-Cookie": buildClearSessionCookie() }
    );
    return null;
  }

  if (adminOnly && session.role !== "admin") {
    sendJson(res, 403, {
      error: "View-only mode: only Admin can add, update, or delete records.",
    });
    return null;
  }

  return session;
}

module.exports = {
  SESSION_TTL_SECONDS,
  hashSecret,
  verifySecretHash,
  normalizeDob,
  cleanPhoneNumber,
  createSessionToken,
  verifySessionToken,
  buildSessionCookie,
  buildClearSessionCookie,
  getSessionFromRequest,
  requireAuth,
};
