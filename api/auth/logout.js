const { sendJson } = require("../../lib/http");
const { buildClearSessionCookie } = require("../../lib/auth");

/**
 * POST /api/auth/logout
 * Locks the app immediately and clears the session cookie.
 */
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  return sendJson(
    res,
    200,
    { ok: true },
    { "Set-Cookie": buildClearSessionCookie() }
  );
};
