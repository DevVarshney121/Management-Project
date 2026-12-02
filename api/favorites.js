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

    if (!id) {
      return sendJson(res, 400, { error: "Missing profile ID." });
    }

    const { supabase, userId } = await signInStatelessAdmin();
    const { data, error } = await supabase
      .from("mgmt_profiles")
      .update({
        is_favorite: isFavorite,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("owner_id", userId)
      .select("id, full_name, is_favorite")
      .single();

    if (error) {
      return sendJson(res, 500, { error: error.message });
    }

    return sendJson(res, 200, {
      ok: true,
      id: data.id,
      full_name: data.full_name,
      is_favorite: data.is_favorite,
    });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Failed to update bookmark." });
  }
};
