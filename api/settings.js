const { readJsonBody, sendJson } = require("../lib/http");
const { cleanPhoneNumber, hashSecret, requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");

/**
 * /api/settings
 * GET   -> Safe settings view
 * PATCH -> Admin updates PG name, Admin/Client WhatsApp numbers, mode, or passwords
 */
module.exports = async function handler(req, res) {
  try {
    if (req.method === "GET") {
      const session = requireAuth(req, res);
      if (!session) return;

      const { supabase, userId } = await signInStatelessAdmin();
      const { data, error } = await supabase
        .from("mgmt_settings")
        .select("id, pg_name, owner_phone, client_phone, whatsapp_mode, google_backup_webhook, updated_at")
        .eq("owner_id", userId)
        .maybeSingle();

      if (error) return sendJson(res, 500, { error: error.message });
      return sendJson(res, 200, { ok: true, settings: data });
    }

    if (req.method === "PATCH") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const body = await readJsonBody(req);
      const { supabase, userId } = await signInStatelessAdmin();

      const { data: current } = await supabase
        .from("mgmt_settings")
        .select("admin_password_hash, client_password_hash")
        .eq("owner_id", userId)
        .maybeSingle();

      const updates = { updated_at: new Date().toISOString() };

      if (body.pg_name !== undefined) {
        const name = String(body.pg_name).trim();
        if (name) updates.pg_name = name;
      }
      if (body.owner_phone !== undefined) {
        const cleaned = cleanPhoneNumber(body.owner_phone);
        if (cleaned.length >= 10) updates.owner_phone = cleaned;
      }
      if (body.client_phone !== undefined) {
        updates.client_phone = body.client_phone ? cleanPhoneNumber(body.client_phone) : "";
      }
      if (body.whatsapp_mode === "web" || body.whatsapp_mode === "desktop") {
        updates.whatsapp_mode = body.whatsapp_mode;
      }
      if (body.google_backup_webhook !== undefined) {
        const hook = String(body.google_backup_webhook || "").trim();
        if (hook && !/^https:\/\/script\.google\.com\//i.test(hook) && !/^https:\/\//i.test(hook)) {
          return sendJson(res, 400, { error: "Google Backup Webhook must start with https://" });
        }
        updates.google_backup_webhook = hook;
      }

      if (body.new_admin_password) {
        const pw = String(body.new_admin_password).trim();
        if (pw.length < 4) {
          return sendJson(res, 400, { error: "Admin password must be at least 4 characters." });
        }
        const h = hashSecret(pw);
        if (h === current?.client_password_hash) {
          return sendJson(res, 400, { error: "Admin and Client passwords cannot be identical." });
        }
        updates.admin_password_hash = h;
      }

      if (body.new_client_password) {
        const pw = String(body.new_client_password).trim();
        if (pw.length < 4) {
          return sendJson(res, 400, { error: "Client password must be at least 4 characters." });
        }
        const h = hashSecret(pw);
        if (h === (updates.admin_password_hash || current?.admin_password_hash)) {
          return sendJson(res, 400, { error: "Client and Admin passwords cannot be identical." });
        }
        updates.client_password_hash = h;
      }

      const { data, error } = await supabase
        .from("mgmt_settings")
        .update(updates)
        .eq("owner_id", userId)
        .select("id, pg_name, owner_phone, client_phone, whatsapp_mode, google_backup_webhook, updated_at")
        .single();

      if (error) return sendJson(res, 500, { error: error.message });
      return sendJson(res, 200, { ok: true, settings: data });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Settings update failed." });
  }
};
