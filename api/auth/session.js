const { sendJson } = require("../../lib/http");
const { buildClearSessionCookie, getSessionFromRequest } = require("../../lib/auth");
const { loadLocalEnv } = require("../../lib/supabase");

/**
 * GET /api/auth/session
 * Returns active login status, role ("admin" | "client"), and remaining seconds before 15-min auto-lock.
 */
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  loadLocalEnv();
  const session = getSessionFromRequest(req);

  if (!session) {
    return sendJson(
      res,
      200,
      { authenticated: false, role: null, remainingSeconds: 0 },
      { "Set-Cookie": buildClearSessionCookie() }
    );
  }

  return sendJson(res, 200, {
    authenticated: true,
    role: session.role,
    remainingSeconds: session.remainingSeconds,
    expiresAt: session.exp,
  });
};
