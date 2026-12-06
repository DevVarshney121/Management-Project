const { getQuery, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");

const ALLOWED_MONTHS = [
  "2026-12",
  "2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06",
  "2027-07", "2027-08", "2027-09", "2027-10", "2027-11", "2027-12",
];

/**
 * GET /api/dashboard?month=2026-12
 * Returns settings (safe fields only), active month profiles, cross-month chart trends,
 * monthly PDF backup history, and notifications.
 */
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const session = requireAuth(req, res);
  if (!session) return;

  try {
    const query = getQuery(req);
    const requestedMonth = query.get("month") || "2026-12";
    const month = /^\d{4}-\d{2}$/.test(requestedMonth) ? requestedMonth : "2026-12";

    const { supabase, userId } = await signInStatelessAdmin();

    const [settingsRes, profilesRes, trendRes, expensesRes, expenseTrendRes, backupsRes, notifRes] = await Promise.all([
      supabase
        .from("mgmt_settings")
        .select("id, pg_name, owner_phone, client_phone, whatsapp_mode, google_backup_webhook, expense_columns, expense_owners, updated_at")
        .eq("owner_id", userId)
        .maybeSingle(),
      supabase
        .from("mgmt_profiles")
        .select("*")
        .eq("owner_id", userId)
        .eq("billing_month", month)
        .eq("is_active", true)
        .order("form_timestamp", { ascending: false })
        .order("id", { ascending: false }),
      supabase
        .from("mgmt_profiles")
        .select("billing_month, resident_type, monthly_rent, booking_amount, registration_fee, security_deposit")
        .eq("owner_id", userId)
        .eq("is_active", true),
      supabase
        .from("mgmt_expenses")
        .select("*")
        .eq("owner_id", userId)
        .eq("billing_month", month)
        .order("expense_date", { ascending: true })
        .order("id", { ascending: true }),
      supabase
        .from("mgmt_expenses")
        .select("billing_month, week_number, expense_frequency, total_amount")
        .eq("owner_id", userId),
      session.role === "admin"
        ? supabase
            .from("mgmt_pdf_backups")
            .select("*")
            .eq("owner_id", userId)
            .order("created_at", { ascending: false })
            .limit(120)
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from("mgmt_notifications")
        .select("*")
        .eq("owner_id", userId)
        .order("created_at", { ascending: false })
        .limit(35),
    ]);

    const firstError =
      settingsRes.error ||
      profilesRes.error ||
      trendRes.error ||
      expensesRes.error ||
      expenseTrendRes.error ||
      backupsRes.error ||
      notifRes.error;

    if (firstError) {
      return sendJson(res, 500, { error: firstError.message });
    }

    // Build 13-month summary for Charts (Dec 2026 -> Dec 2027)
    const monthlyMap = {};
    for (const m of ALLOWED_MONTHS) {
      monthlyMap[m] = {
        month: m,
        count: 0,
        students: 0,
        employees: 0,
        totalRent: 0,
        totalDeposit: 0,
        totalBooking: 0,
      };
    }

    for (const row of trendRes.data || []) {
      const m = row.billing_month;
      if (!monthlyMap[m]) {
        monthlyMap[m] = {
          month: m,
          count: 0,
          students: 0,
          employees: 0,
          totalRent: 0,
          totalDeposit: 0,
          totalBooking: 0,
        };
      }
      monthlyMap[m].count += 1;
      if (row.resident_type === "Employee") {
        monthlyMap[m].employees += 1;
      } else {
        monthlyMap[m].students += 1;
      }
      monthlyMap[m].totalRent += Number(row.monthly_rent || 0);
      monthlyMap[m].totalDeposit += Number(row.security_deposit || 0);
      monthlyMap[m].totalBooking +=
        Number(row.booking_amount || 0) + Number(row.registration_fee || 0);
    }

    // Build 13-month Expense trend summary
    const expenseMonthlyMap = {};
    for (const m of ALLOWED_MONTHS) {
      expenseMonthlyMap[m] = { month: m, totalExpense: 0, count: 0 };
    }
    for (const erow of expenseTrendRes.data || []) {
      const m = erow.billing_month;
      if (!expenseMonthlyMap[m]) {
        expenseMonthlyMap[m] = { month: m, totalExpense: 0, count: 0 };
      }
      expenseMonthlyMap[m].totalExpense += Number(erow.total_amount || 0);
      expenseMonthlyMap[m].count += 1;
    }

    const backups = (backupsRes.data || []).map((b) => ({
      ...b,
      download_url: `/api/file?path=${encodeURIComponent(b.storage_path)}&download=1`,
      view_url: `/api/file?path=${encodeURIComponent(b.storage_path)}`,
    }));

    return sendJson(res, 200, {
      ok: true,
      role: session.role,
      remainingSeconds: session.remainingSeconds,
      expiresAt: session.exp,
      month,
      settings: settingsRes.data || {
        pg_name: "The Elite Stay PG",
        owner_phone: "918006234586",
        client_phone: "",
        whatsapp_mode: "web",
      },
      profiles: profilesRes.data || [],
      monthlyTrends: Object.values(monthlyMap),
      expenses: expensesRes.data || [],
      expenseTrends: Object.values(expenseMonthlyMap),
      backups,
      notifications: notifRes.data || [],
    });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Failed to load dashboard." });
  }
};
