const { sendJson } = require("../lib/http");
const { signInStatelessAdmin } = require("../lib/supabase");

/**
 * GET /api/health
 * Lightweight DB ping so Supabase stays active & never pauses.
 */
module.exports = async function handler(req, res) {
  try {
    const { supabase, userId } = await signInStatelessAdmin();
    const { data, error } = await supabase
      .from("mgmt_settings")
      .select("id")
      .eq("owner_id", userId)
      .limit(1);

    if (error) {
      return sendJson(res, 500, { ok: false, error: error.message });
    }

    return sendJson(res, 200, {
      ok: true,
      database: "active",
      project: "Management Project",
      rowsChecked: data?.length || 0,
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err?.message || "Health check failed." });
  }
};
