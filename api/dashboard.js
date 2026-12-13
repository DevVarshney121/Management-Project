const { getQuery, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");
const { getEmailProviderStatus, sanitizeSettingsForClient } = require("../lib/mailer");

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

    const [settingsRes, profilesRes, trendRes, expensesRes, expenseTrendRes, paymentsRes, paymentTrendRes, backupsRes, notifRes, visitorsSummaryRes, staffEmpRes, staffPayRes] = await Promise.all([
      supabase
        .from("mgmt_settings")
        .select("id, pg_name, owner_phone, client_phone, whatsapp_mode, google_backup_webhook, brevo_api_key, mail_from_email, expense_columns, expense_owners, payment_columns, payment_due_day, payment_penalty_per_day, visitor_sheet_csv_url, visitor_form_url, visitor_webhook_secret, ai_provider, ai_api_key, ai_model, ai_storage_retention, updated_at")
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
      supabase
        .from("mgmt_payments")
        .select("*")
        .eq("owner_id", userId)
        .eq("billing_month", month)
        .order("payment_timestamp", { ascending: false })
        .order("id", { ascending: false }),
      supabase
        .from("mgmt_payments")
        .select("billing_month, monthly_rent, amount_paid, penalty_amount, payment_status")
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
      supabase
        .from("mgmt_visitors")
        .select("billing_month, visit_status, room_required")
        .eq("owner_id", userId)
        .eq("is_deleted", false),
      supabase
        .from("mgmt_staff_employees")
        .select("employment_status, joining_date, leaving_date, current_salary")
        .eq("owner_id", userId),
      supabase
        .from("mgmt_staff_payroll")
        .select("final_salary, base_salary, paid_amount, payment_status")
        .eq("owner_id", userId)
        .eq("billing_month", month),
    ]);

    const firstError =
      settingsRes.error ||
      profilesRes.error ||
      trendRes.error ||
      expensesRes.error ||
      expenseTrendRes.error ||
      paymentsRes.error ||
      paymentTrendRes.error ||
      backupsRes.error ||
      notifRes.error ||
      visitorsSummaryRes.error ||
      staffEmpRes.error ||
      staffPayRes.error;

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

    // Build 13-month Payment trend summary
    const paymentMonthlyMap = {};
    for (const m of ALLOWED_MONTHS) {
      paymentMonthlyMap[m] = { month: m, collected: 0, expectedRent: 0, penalty: 0, paidCount: 0, unpaidCount: 0, count: 0 };
    }
    for (const prow of paymentTrendRes.data || []) {
      const m = prow.billing_month;
      if (!paymentMonthlyMap[m]) {
        paymentMonthlyMap[m] = { month: m, collected: 0, expectedRent: 0, penalty: 0, paidCount: 0, unpaidCount: 0, count: 0 };
      }
      paymentMonthlyMap[m].collected += Number(prow.amount_paid || 0);
      paymentMonthlyMap[m].expectedRent += Number(prow.monthly_rent || 0);
      paymentMonthlyMap[m].penalty += Number(prow.penalty_amount || 0);
      paymentMonthlyMap[m].count += 1;
      if (prow.payment_status === "Paid") paymentMonthlyMap[m].paidCount += 1;
      else paymentMonthlyMap[m].unpaidCount += 1;
    }

    const backups = (backupsRes.data || []).map((b) => ({
      ...b,
      download_url: `/api/file?path=${encodeURIComponent(b.storage_path)}&download=1`,
      view_url: `/api/file?path=${encodeURIComponent(b.storage_path)}`,
    }));

    const vRows = visitorsSummaryRes.data || [];
    const vMonthRows = vRows.filter((v) => v.billing_month === month);
    const visitorSummary = {
      totalAll: vRows.length,
      monthCount: vMonthRows.length,
      newCount: vMonthRows.filter((v) => v.visit_status === "New").length,
      convertedCount: vMonthRows.filter((v) => v.visit_status === "Converted").length,
    };

    const [yStr, mStr] = month.split("-");
    const lastDay = new Date(Date.UTC(Number(yStr), Number(mStr), 0)).getUTCDate();
    const monthStart = `${yStr}-${mStr}-01`;
    const monthEnd = `${yStr}-${mStr}-${String(lastDay).padStart(2, "0")}`;
    const sEmps = (staffEmpRes.data || []).filter((e) => {
      const join = e.joining_date ? String(e.joining_date).slice(0, 10) : "";
      return !join || join <= monthEnd;
    });
    const sActive = sEmps.filter((e) => e.employment_status !== "Left" || (e.leaving_date && String(e.leaving_date).slice(0, 10) >= monthStart));
    const sPays = staffPayRes.data || [];
    const sEntered = sPays.filter((p) => p.base_salary !== null && p.base_salary !== undefined);
    const staffSummary = {
      totalEmployees: sEmps.length,
      activeEmployees: sActive.filter((e) => e.employment_status === "Active").length,
      onLeaveEmployees: sActive.filter((e) => e.employment_status === "On Leave").length,
      leftEmployees: sEmps.filter((e) => e.employment_status === "Left" && (!e.leaving_date || String(e.leaving_date).slice(0, 10) <= monthEnd)).length,
      paidTotal: sEntered.reduce((a, p) => a + Number(p.paid_amount ?? (p.payment_status === "Paid" ? p.final_salary || 0 : 0)), 0),
      payrollTotal: sEntered.reduce((a, p) => a + Number(p.final_salary || 0), 0),
      rosterSalaryTotal: sActive.reduce((a, e) => a + Number(e.current_salary || 0), 0),
      hasPayrollEntries: sEntered.length > 0,
    };

    return sendJson(res, 200, {
      ok: true,
      role: session.role,
      remainingSeconds: session.remainingSeconds,
      expiresAt: session.exp,
      month,
      settings: sanitizeSettingsForClient(settingsRes.data) || {
        pg_name: "The Elite Stay PG",
        owner_phone: "918006234586",
        client_phone: "",
        whatsapp_mode: "web",
        payment_due_day: 5,
        payment_penalty_per_day: 100,
        brevo_configured: false,
        mail_from_email: "",
        email_provider: getEmailProviderStatus({}),
      },
      profiles: profilesRes.data || [],
      monthlyTrends: Object.values(monthlyMap),
      expenses: expensesRes.data || [],
      expenseTrends: Object.values(expenseMonthlyMap),
      payments: paymentsRes.data || [],
      paymentTrends: Object.values(paymentMonthlyMap),
      backups,
      notifications: notifRes.data || [],
      visitorSummary,
      staffSummary,
    });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Failed to load dashboard." });
  }
};
