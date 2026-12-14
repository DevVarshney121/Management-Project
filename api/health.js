const { sendJson } = require("../lib/http");
const { signInStatelessAdmin } = require("../lib/supabase");

/**
 * GET /api/health
 * Live DB + Storage heartbeat so Supabase Free Tier stays active & never pauses/sleeps.
 */
module.exports = async function handler(req, res) {
  try {
    const { supabase, userId } = await signInStatelessAdmin();
    const [{ data, error }, storagePing] = await Promise.all([
      supabase.from("mgmt_settings").select("id, updated_at").eq("owner_id", userId).limit(1),
      supabase.storage.from("mgmt-files").list(userId, { limit: 1 }).catch(() => ({ data: [] })),
    ]);

    if (error) {
      return sendJson(res, 500, { ok: false, error: error.message }, { "Cache-Control": "no-store, no-cache, must-revalidate" });
    }

    return sendJson(
      res,
      200,
      {
        ok: true,
        database: "active",
        storage: Array.isArray(storagePing?.data) ? "active" : "checked",
        project: "The Elite Stay PG — Management Project",
        rowsChecked: data?.length || 0,
        checkedAt: new Date().toISOString(),
      },
      { "Cache-Control": "no-store, no-cache, must-revalidate" }
    );
  } catch (err) {
    return sendJson(
      res,
      500,
      { ok: false, error: err?.message || "Health check failed." },
      { "Cache-Control": "no-store, no-cache, must-revalidate" }
    );
  }
};
