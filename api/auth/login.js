const { readJsonBody, sendJson } = require("../../lib/http");
const {
  SESSION_TTL_SECONDS,
  buildSessionCookie,
  createSessionToken,
  hashSecret,
  verifySecretHash,
} = require("../../lib/auth");
const { signInStatelessAdmin } = require("../../lib/supabase");

/**
 * POST /api/auth/login
 * Common single login endpoint ("Please enter your password").
 * Checks password against Admin and Client hashes and opens the matching interface.
 */
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  try {
    const body = await readJsonBody(req);
    const submittedPassword = String(body?.password || "").trim();

    if (!submittedPassword) {
      return sendJson(res, 400, { error: "Please enter your password." });
    }

    const { supabase, userId } = await signInStatelessAdmin();

    // Load or auto-initialize mgmt_settings for this owner
    let { data: settings, error: settingsErr } = await supabase
      .from("mgmt_settings")
      .select("admin_password_hash, client_password_hash, owner_dob_hash, pg_name")
      .eq("owner_id", userId)
      .maybeSingle();

    if (settingsErr) {
      return sendJson(res, 500, { error: settingsErr.message });
    }

    const defaultAdminHash = hashSecret(process.env.ADMIN_PASSWORD || "admin123");
    const defaultClientHash = hashSecret(process.env.CLIENT_PASSWORD || "client123");
    const defaultDobHash = hashSecret(process.env.OWNER_DOB || "05-06-2006");

    if (!settings) {
      const { data: created, error: createErr } = await supabase
        .from("mgmt_settings")
        .insert({
          owner_id: userId,
          admin_password_hash: defaultAdminHash,
          client_password_hash: defaultClientHash,
          owner_dob_hash: defaultDobHash,
        })
        .select("admin_password_hash, client_password_hash, owner_dob_hash, pg_name")
        .single();

      if (createErr) {
        return sendJson(res, 500, { error: createErr.message });
      }
      settings = created;
    }

    const activeAdminHash = settings.admin_password_hash || defaultAdminHash;
    const activeClientHash = settings.client_password_hash || defaultClientHash;

    let role = null;
    if (verifySecretHash(submittedPassword, activeAdminHash)) {
      role = "admin";
    } else if (verifySecretHash(submittedPassword, activeClientHash)) {
      role = "client";
    }

    if (!role) {
      return sendJson(res, 401, {
        error: "Incorrect password. Please enter a valid password.",
      });
    }

    const { token, payload } = createSessionToken({ role, userId });

    return sendJson(
      res,
      200,
      {
        ok: true,
        role,
        pgName: settings.pg_name || "The Elite Stay PG",
        remainingSeconds: SESSION_TTL_SECONDS,
        expiresAt: payload.exp,
      },
      { "Set-Cookie": buildSessionCookie(token) }
    );
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Login failed." });
  }
};
