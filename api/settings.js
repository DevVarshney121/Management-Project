const { readJsonBody, sendJson } = require("../lib/http");
const { cleanPhoneNumber, hashSecret, requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");
const { sanitizeSettingsForClient } = require("../lib/mailer");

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
        .select("id, pg_name, owner_phone, client_phone, whatsapp_mode, google_backup_webhook, brevo_api_key, mail_from_email, expense_columns, expense_owners, payment_columns, payment_due_day, payment_penalty_per_day, visitor_sheet_csv_url, visitor_form_url, visitor_webhook_secret, ai_provider, ai_api_key, ai_model, ai_storage_retention, updated_at")
        .eq("owner_id", userId)
        .maybeSingle();

      if (error) return sendJson(res, 500, { error: error.message });
      return sendJson(res, 200, {
        ok: true,
        settings: sanitizeSettingsForClient(data),
      });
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
      if (body.visitor_sheet_csv_url !== undefined) {
        const csvUrl = String(body.visitor_sheet_csv_url || "").trim();
        if (csvUrl && !/^https:\/\//i.test(csvUrl)) {
          return sendJson(res, 400, { error: "Visitor Sheet CSV URL must start with https://" });
        }
        updates.visitor_sheet_csv_url = csvUrl;
      }
      if (body.brevo_api_key !== undefined) {
        const key = String(body.brevo_api_key || "").trim();
        if (key === "__CLEAR__") {
          updates.brevo_api_key = "";
        } else if (key) {
          updates.brevo_api_key = key;
        }
      }
      if (body.mail_from_email !== undefined) {
        const em = String(body.mail_from_email || "").trim().toLowerCase();
        if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
          return sendJson(res, 400, { error: "Invalid Sender From Email address." });
        }
        updates.mail_from_email = em;
      }

      if (body.expense_columns !== undefined) {
        if (body.expense_columns === null) {
          updates.expense_columns = null;
        } else if (typeof body.expense_columns === "object" && !Array.isArray(body.expense_columns)) {
          const cleanCols = {};
          for (const [grp, arr] of Object.entries(body.expense_columns)) {
            if (!Array.isArray(arr)) continue;
            const seen = new Set();
            cleanCols[String(grp).trim()] = arr
              .map((c) => String(c || "").trim())
              .filter((c) => {
                if (!c || seen.has(c.toLowerCase())) return false;
                seen.add(c.toLowerCase());
                return true;
              });
          }
          updates.expense_columns = cleanCols;
        }
      }

      if (body.expense_owners !== undefined) {
        if (body.expense_owners === null) {
          updates.expense_owners = null;
        } else if (Array.isArray(body.expense_owners)) {
          const seen = new Set();
          updates.expense_owners = body.expense_owners
            .map((o) => ({
              name: String(o?.name || "").trim(),
              email: String(o?.email || "").trim(),
            }))
            .filter((o) => {
              if (!o.name || seen.has(o.name.toLowerCase())) return false;
              seen.add(o.name.toLowerCase());
              return true;
            })
            .slice(0, 40);
        }
      }

      if (body.payment_columns !== undefined) {
        if (body.payment_columns === null) {
          updates.payment_columns = null;
        } else if (Array.isArray(body.payment_columns)) {
          const seen = new Set();
          updates.payment_columns = body.payment_columns
            .map((col) => ({
              key: String(col?.key || "").trim().replace(/[^a-zA-Z0-9_]/g, "_"),
              label: String(col?.label || "").trim(),
              type: ["text", "number", "date"].includes(col?.type) ? col.type : "text",
              custom: Boolean(col?.custom),
              locked: Boolean(col?.locked),
            }))
            .filter((col) => {
              if (!col.key || !col.label || seen.has(col.key.toLowerCase())) return false;
              seen.add(col.key.toLowerCase());
              return true;
            })
            .slice(0, 40);
        }
      }

      if (body.payment_due_day !== undefined) {
        const d = Math.floor(Number(body.payment_due_day));
        if (d >= 1 && d <= 28) updates.payment_due_day = d;
      }
      if (body.payment_penalty_per_day !== undefined) {
        const p = Number(body.payment_penalty_per_day);
        if (Number.isFinite(p) && p >= 0) updates.payment_penalty_per_day = Math.round(p * 100) / 100;
      }

      if (body.ai_provider !== undefined) {
        const p = String(body.ai_provider || "auto").toLowerCase().trim();
        if (["auto", "gemini", "groq", "openai", "builtin"].includes(p)) {
          updates.ai_provider = p;
        }
      }
      if (body.ai_api_key !== undefined) {
        const k = String(body.ai_api_key || "").trim();
        if (k === "__CLEAR__") updates.ai_api_key = "";
        else if (k) updates.ai_api_key = k;
      }
      if (body.ai_model !== undefined) {
        const m = String(body.ai_model || "").trim().replace(/[^a-zA-Z0-9._:/-]/g, "").slice(0, 64);
        if (m) updates.ai_model = m;
      }
      if (body.ai_storage_retention !== undefined) {
        const ret = String(body.ai_storage_retention || "immediate").trim();
        if (["immediate", "trash_7d"].includes(ret)) {
          updates.ai_storage_retention = ret;
        }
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
        .select("id, pg_name, owner_phone, client_phone, whatsapp_mode, google_backup_webhook, brevo_api_key, mail_from_email, expense_columns, expense_owners, payment_columns, payment_due_day, payment_penalty_per_day, visitor_sheet_csv_url, visitor_form_url, visitor_webhook_secret, ai_provider, ai_api_key, ai_model, ai_storage_retention, updated_at")
        .single();

      if (error) return sendJson(res, 500, { error: error.message });
      return sendJson(res, 200, {
        ok: true,
        settings: sanitizeSettingsForClient(data),
      });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Settings update failed." });
  }
};
