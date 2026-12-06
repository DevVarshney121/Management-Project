const { readJsonBody, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");

/**
 * POST /api/favorites
 * Toggles the Amazon-style Save / Bookmark state on a resident profile card.
 */
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const session = requireAuth(req, res);
  if (!session) return;

  try {
    const body = await readJsonBody(req);
    const id = Number(body?.id);
    const isFavorite = Boolean(body?.is_favorite);
    const targetTable =
      body?.type === "expense"
        ? "mgmt_expenses"
        : body?.type === "payment"
        ? "mgmt_payments"
        : "mgmt_profiles";

    if (!id) {
      return sendJson(res, 400, { error: "Missing record ID." });
    }

    const { supabase, userId } = await signInStatelessAdmin();
    const selectCols =
      targetTable === "mgmt_expenses" ? "id, submitted_by, is_favorite" : "id, full_name, is_favorite";
    const { data, error } = await supabase
      .from(targetTable)
      .update({
        is_favorite: isFavorite,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("owner_id", userId)
      .select(selectCols)
      .single();

    if (error) {
      return sendJson(res, 500, { error: error.message });
    }

    return sendJson(res, 200, {
      ok: true,
      id: data.id,
      full_name: data.full_name || data.submitted_by || "",
      is_favorite: data.is_favorite,
    });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Failed to update bookmark." });
  }
};
