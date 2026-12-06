const { getQuery, readJsonBody, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");
const { syncProfilesToGoogleSheet } = require("../lib/googleSync");

const ALLOWED_FREQ = new Set([
  "Daily Expense",
  "Monthly Expense",
  "All Bills & Receipts",
]);

function normalizeFrequency(raw) {
  const s = String(raw || "").trim();
  if (/monthly/i.test(s)) return "Monthly Expense";
  if (/bill|utility|receipt/i.test(s)) return "All Bills & Receipts";
  return ALLOWED_FREQ.has(s) ? s : "Daily Expense";
}

function cleanDate(val, fallbackMonth) {
  const s = String(val || "").trim();
  if (s) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      return `${yyyy}-${mm}-${dd}`;
    }
  }
  return `${fallbackMonth || "2026-12"}-01`;
}

function getWeekFromDate(dateStr, explicitWeek) {
  const w = Number(explicitWeek);
  if (w >= 1 && w <= 4) return w;
  const day = Number(String(dateStr || "").split("-")[2] || 1);
  if (day <= 7) return 1;
  if (day <= 14) return 2;
  if (day <= 21) return 3;
  return 4;
}

function cleanCategoryAmounts(raw) {
  const out = {};
  let total = 0;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) {
      const key = String(k || "").trim();
      const n = Number(v);
      if (key && Number.isFinite(n) && n > 0) {
        out[key] = Math.round(n * 100) / 100;
        total += out[key];
      }
    }
  }
  return { category_amounts: out, total_amount: Math.round(total * 100) / 100 };
}

function cleanBillFiles(raw) {
  const out = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) {
      const key = String(k || "").trim();
      const val = String(v || "").trim();
      if (key && val) out[key] = val;
    }
  }
  return out;
}

function mapExpensePayload(item, userId, fallbackMonth) {
  const rawTimestamp = item?.expense_timestamp ? new Date(item.expense_timestamp) : new Date();
  const validTs = Number.isNaN(rawTimestamp.getTime()) ? new Date() : rawTimestamp;

  const billingMonth = /^\d{4}-\d{2}$/.test(String(item?.billing_month || ""))
    ? String(item.billing_month)
    : `${validTs.getFullYear()}-${String(validTs.getMonth() + 1).padStart(2, "0")}`;

  const targetMonth = /^\d{4}-\d{2}$/.test(billingMonth) ? billingMonth : fallbackMonth;
  const expenseDate = cleanDate(item?.expense_date || validTs.toISOString(), targetMonth);
  const weekNumber = getWeekFromDate(expenseDate, item?.week_number);
  const freq = normalizeFrequency(item?.expense_frequency);

  const { category_amounts, total_amount } = cleanCategoryAmounts(item?.category_amounts);
  const bill_files = cleanBillFiles(item?.bill_files);
  const receiptUrl = String(item?.receipt_url || "").trim() || Object.values(bill_files)[0] || "";
  const submittedBy = String(item?.submitted_by || "").trim() || "Admin";

  const hasBillFiles = Object.keys(bill_files).length > 0 || Boolean(receiptUrl);
  if (freq === "All Bills & Receipts") {
    if (!hasBillFiles && total_amount <= 0) return null;
  } else if (total_amount <= 0 && !hasBillFiles) {
    return null;
  }

  return {
    owner_id: userId,
    billing_month: targetMonth,
    expense_timestamp: validTs.toISOString(),
    expense_date: expenseDate,
    week_number: weekNumber,
    email: String(item?.email || "").trim(),
    expense_frequency: freq,
    submitted_by: submittedBy,
    category_amounts,
    bill_files,
    total_amount,
    receipt_url: receiptUrl,
    notes: String(item?.notes || "").trim(),
    updated_at: new Date().toISOString(),
  };
}

/**
 * /api/expenses
 * GET    -> Read expenses for month (Admin + Client)
 * POST   -> Add 1 or batch expenses (Admin only)
 * PATCH  -> Update expense (Admin only)
 * DELETE -> Delete expense (Admin only)
 */
module.exports = async function handler(req, res) {
  try {
    if (req.method === "GET") {
      const session = requireAuth(req, res);
      if (!session) return;

      const query = getQuery(req);
      const month = query.get("month") || "2026-12";
      const { supabase, userId } = await signInStatelessAdmin();

      const { data, error } = await supabase
        .from("mgmt_expenses")
        .select("*")
        .eq("owner_id", userId)
        .eq("billing_month", month)
        .order("expense_date", { ascending: true })
        .order("id", { ascending: true });

      if (error) return sendJson(res, 500, { error: error.message });
      return sendJson(res, 200, { ok: true, expenses: data || [] });
    }

    if (req.method === "POST") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const body = await readJsonBody(req);
      const fallbackMonth = /^\d{4}-\d{2}$/.test(String(body?.billing_month || ""))
        ? String(body.billing_month)
        : "2026-12";
      const rawList = Array.isArray(body?.expenses) ? body.expenses : [body];

      const { supabase, userId } = await signInStatelessAdmin();
      const rows = rawList
        .map((item) => mapExpensePayload(item, userId, fallbackMonth))
        .filter(Boolean);

      if (rows.length === 0) {
        return sendJson(res, 400, {
          error: "Please enter an expense amount or upload at least one Bill / Receipt.",
        });
      }

      const { data, error } = await supabase
        .from("mgmt_expenses")
        .insert(rows)
        .select("*");

      if (error) return sendJson(res, 500, { error: error.message });

      const sumAdded = rows.reduce((s, r) => s + Number(r.total_amount || 0), 0);
      const firstBillsCount = Object.keys(rows[0].bill_files || {}).length;
      const singleTitle =
        sumAdded > 0
          ? `Expense Added: Rs. ${sumAdded.toLocaleString("en-IN")} (${rows[0].submitted_by})`
          : `Bills Uploaded (${firstBillsCount || 1} file) by ${rows[0].submitted_by}`;

      await supabase.from("mgmt_notifications").insert({
        owner_id: userId,
        billing_month: rows[0].billing_month,
        title:
          rows.length === 1
            ? singleTitle
            : `${rows.length} Entries Imported (Rs. ${sumAdded.toLocaleString("en-IN")})`,
        message: `Week ${rows[0].week_number} (${rows[0].expense_frequency}) updated for ${rows[0].billing_month}. Owner Expense Report is ready.`,
        target_role: "both",
        category: "report",
      });
      await syncProfilesToGoogleSheet(supabase, userId);

      return sendJson(res, 201, {
        ok: true,
        inserted: data.length,
        expenses: data,
      });
    }

    if (req.method === "PATCH") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const body = await readJsonBody(req);
      const id = Number(body?.id);
      if (!id) return sendJson(res, 400, { error: "Missing expense ID." });

      const { supabase, userId } = await signInStatelessAdmin();
      const mapped = mapExpensePayload(body, userId, body?.billing_month || "2026-12");
      if (!mapped) {
        return sendJson(res, 400, {
          error: "Please enter an expense amount or upload at least one Bill / Receipt.",
        });
      }

      delete mapped.owner_id;
      const { data, error } = await supabase
        .from("mgmt_expenses")
        .update(mapped)
        .eq("id", id)
        .eq("owner_id", userId)
        .select("*")
        .single();

      if (error) return sendJson(res, 500, { error: error.message });

      await supabase.from("mgmt_notifications").insert({
        owner_id: userId,
        billing_month: data.billing_month,
        title: `Expense Updated: Rs. ${Number(data.total_amount || 0).toLocaleString("en-IN")}`,
        message: `Week ${data.week_number} entry by ${data.submitted_by} in ${data.billing_month} was updated.`,
        target_role: "both",
        category: "report",
      });
      await syncProfilesToGoogleSheet(supabase, userId);

      return sendJson(res, 200, { ok: true, expense: data });
    }

    if (req.method === "DELETE") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const query = getQuery(req);
      const id = Number(query.get("id"));
      if (!id) return sendJson(res, 400, { error: "Missing expense ID." });

      const { supabase, userId } = await signInStatelessAdmin();
      const { data: existing } = await supabase
        .from("mgmt_expenses")
        .select("billing_month, submitted_by, total_amount, week_number")
        .eq("id", id)
        .eq("owner_id", userId)
        .maybeSingle();

      const { error } = await supabase
        .from("mgmt_expenses")
        .delete()
        .eq("id", id)
        .eq("owner_id", userId);

      if (error) return sendJson(res, 500, { error: error.message });

      if (existing) {
        await supabase.from("mgmt_notifications").insert({
          owner_id: userId,
          billing_month: existing.billing_month,
          title: `Expense Removed: Rs. ${Number(existing.total_amount || 0).toLocaleString("en-IN")}`,
          message: `Week ${existing.week_number} entry by ${existing.submitted_by} removed from ${existing.billing_month}.`,
          target_role: "both",
          category: "report",
        });
      }
      await syncProfilesToGoogleSheet(supabase, userId);

      return sendJson(res, 200, { ok: true, deletedId: id });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Expenses API error." });
  }
};
