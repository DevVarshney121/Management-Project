const { readJsonBody, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");
const { syncProfilesToGoogleSheet } = require("../lib/googleSync");

/**
 * POST /api/google-sync
 * Saves optional Google Apps Script Web App URL and immediately syncs
 * all profiles across all months into the user's Google Sheet backup.
 */
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const session = requireAuth(req, res, { adminOnly: true });
  if (!session) return;

  try {
    const body = await readJsonBody(req);
    const { supabase, userId } = await signInStatelessAdmin();

    if (body?.webhookUrl !== undefined) {
      const hook = String(body.webhookUrl || "").trim();
      if (hook && !/^https:\/\//i.test(hook)) {
        return sendJson(res, 400, { error: "Google Web App URL must start with https://" });
      }
      const { error: saveErr } = await supabase
        .from("mgmt_settings")
        .update({ google_backup_webhook: hook, updated_at: new Date().toISOString() })
        .eq("owner_id", userId);
      if (saveErr) return sendJson(res, 500, { error: saveErr.message });
    }

    const result = await syncProfilesToGoogleSheet(supabase, userId);
    if (!result.synced) {
      return sendJson(res, 400, {
        error:
          result.reason === "webhook_not_configured"
            ? "Please paste your Google Apps Script Web App URL first."
            : result.reason,
      });
    }

    return sendJson(res, 200, {
      ok: true,
      syncedCount: result.count,
      message: `Synced ${result.count} resident profiles to your Google Sheet!`,
    });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Google sync failed." });
  }
};
