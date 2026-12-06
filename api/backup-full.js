const { sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");

/**
 * GET /api/backup-full
 * Strictly Admin-only. Exports a complete JSON snapshot of the entire
 * Management Project database across all months for 1-click ZIP / JSON backup.
 */
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const session = requireAuth(req, res, { adminOnly: true });
  if (!session) return;

  try {
    const { supabase, userId } = await signInStatelessAdmin();

    const [settingsRes, profilesRes, expensesRes, paymentsRes, notifRes, backupsRes] = await Promise.all([
      supabase
        .from("mgmt_settings")
        .select("pg_name, owner_phone, client_phone, whatsapp_mode, google_backup_webhook, expense_columns, expense_owners, payment_columns, payment_due_day, payment_penalty_per_day")
        .eq("owner_id", userId)
        .maybeSingle(),
      supabase
        .from("mgmt_profiles")
        .select("*")
        .eq("owner_id", userId)
        .eq("is_active", true)
        .order("billing_month", { ascending: true })
        .order("id", { ascending: true }),
      supabase
        .from("mgmt_expenses")
        .select("*")
        .eq("owner_id", userId)
        .order("billing_month", { ascending: true })
        .order("expense_date", { ascending: true })
        .order("id", { ascending: true }),
      supabase
        .from("mgmt_payments")
        .select("*")
        .eq("owner_id", userId)
        .order("billing_month", { ascending: true })
        .order("payment_timestamp", { ascending: true })
        .order("id", { ascending: true }),
      supabase
        .from("mgmt_notifications")
        .select("billing_month, title, message, target_role, category, created_at")
        .eq("owner_id", userId)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("mgmt_pdf_backups")
        .select("module, billing_month, record_count, total_monthly_rent, file_name, trigger_event, created_at")
        .eq("owner_id", userId)
        .order("created_at", { ascending: false })
        .limit(100),
    ]);

    const firstErr =
      settingsRes.error || profilesRes.error || expensesRes.error || paymentsRes.error || notifRes.error || backupsRes.error;
    if (firstErr) {
      return sendJson(res, 500, { error: firstErr.message });
    }

    return sendJson(res, 200, {
      ok: true,
      backupVersion: "1.2",
      project: "The Elite Stay PG — Management Project",
      exportedAt: new Date().toISOString(),
      settings: settingsRes.data || {},
      profiles: profilesRes.data || [],
      expenses: expensesRes.data || [],
      payments: paymentsRes.data || [],
      notifications: notifRes.data || [],
      pdfBackups: backupsRes.data || [],
    });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Full backup export failed." });
  }
};
