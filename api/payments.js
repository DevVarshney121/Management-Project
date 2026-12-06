const { getQuery, readJsonBody, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");
const { syncProfilesToGoogleSheet } = require("../lib/googleSync");

const ALLOWED_STATUS = new Set(["Paid", "Partial", "Unpaid", "Overdue"]);
const MONTH_SHORT_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function num(val) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
}

function cleanDate(val) {
  const s = String(val || "").trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getFeeShort(monthStr) {
  const m = Number(String(monthStr || "").split("-")[1] || 12);
  return MONTH_SHORT_NAMES[(m - 1 + 12) % 12] || "Dec";
}

function computeDelayAndStatus({
  billingMonth,
  dueDate,
  paymentDate,
  monthlyRent,
  amountPaid,
  penaltyPerDay,
  manualPenalty,
  explicitStatus,
}) {
  const due = cleanDate(dueDate) || `${billingMonth}-05`;
  const paidAmt = num(amountPaid);
  const rentAmt = num(monthlyRent);
  const balance = Math.max(0, rentAmt - paidAmt);

  // Determine comparison date (payment_date if paid, else today)
  const compareRef = paymentDate ? new Date(`${paymentDate}T00:00:00`) : new Date();
  const dueRef = new Date(`${due}T00:00:00`);
  const diffDaysRaw = Math.floor((compareRef.getTime() - dueRef.getTime()) / (1000 * 60 * 60 * 24));
  const computedDelay = balance > 0 && diffDaysRaw > 0 ? diffDaysRaw : 0;

  let status = explicitStatus && ALLOWED_STATUS.has(explicitStatus) ? explicitStatus : null;
  if (!status) {
    if (rentAmt > 0 && paidAmt >= rentAmt) status = "Paid";
    else if (paidAmt > 0 && paidAmt < rentAmt) status = "Partial";
    else if (computedDelay > 0) status = "Overdue";
    else status = "Unpaid";
  }

  const perDay = num(penaltyPerDay);
  const penaltyAmt =
    manualPenalty !== undefined && manualPenalty !== null && manualPenalty !== ""
      ? num(manualPenalty)
      : status === "Paid"
      ? 0
      : Math.round(computedDelay * perDay);

  return {
    due_date: due,
    payment_status: status,
    delay_days: computedDelay,
    penalty_per_day: perDay || 100,
    penalty_amount: penaltyAmt,
  };
}

function mapPaymentPayload(item, userId, fallbackMonth, defaultDueDay = 5, defaultPenaltyPerDay = 100) {
  const billingMonth = /^\d{4}-\d{2}$/.test(String(item?.billing_month || ""))
    ? String(item.billing_month)
    : fallbackMonth;

  const fullName = String(item?.full_name || "").trim();
  const mobileNumber = String(item?.mobile_number || "").trim();
  if (!fullName || !mobileNumber) return null;

  const dueDayPadded = String(Math.min(28, Math.max(1, Number(defaultDueDay || 5)))).padStart(2, "0");
  const defaultDueDate = `${billingMonth}-${dueDayPadded}`;
  const rawPaymentDate = cleanDate(item?.payment_date);
  const monthlyRent = num(item?.monthly_rent);
  const amountPaid = num(item?.amount_paid);

  const calc = computeDelayAndStatus({
    billingMonth,
    dueDate: item?.due_date || defaultDueDate,
    paymentDate: rawPaymentDate,
    monthlyRent,
    amountPaid,
    penaltyPerDay: item?.penalty_per_day ?? defaultPenaltyPerDay,
    manualPenalty: item?.penalty_amount,
    explicitStatus: item?.payment_status,
  });

  const delayDays =
    item?.delay_days !== undefined && item?.delay_days !== null && item?.delay_days !== ""
      ? Math.max(0, Math.floor(Number(item.delay_days) || 0))
      : calc.delay_days;

  const ratingVal = Math.min(5, Math.max(0, Number(item?.rating || 0)));

  return {
    owner_id: userId,
    billing_month: billingMonth,
    payment_timestamp: item?.payment_timestamp
      ? new Date(item.payment_timestamp).toISOString()
      : new Date().toISOString(),
    email: String(item?.email || "").trim(),
    resident_type: item?.resident_type === "Employee" ? "Employee" : "Student",
    full_name: fullName,
    mobile_number: mobileNumber,
    room_number: String(item?.room_number || "").trim(),
    room_type: String(item?.room_type || "Three sharing").trim(),
    fee_month_label: String(item?.fee_month_label || getFeeShort(billingMonth)).trim(),
    monthly_rent: monthlyRent,
    amount_type: String(item?.amount_type || "Monthly Rent").trim(),
    amount_paid: amountPaid,
    payment_date: calc.payment_status === "Paid" && !rawPaymentDate ? new Date().toISOString().slice(0, 10) : rawPaymentDate,
    due_date: calc.due_date,
    payment_mode: String(item?.payment_mode || (calc.payment_status === "Paid" ? "UPI" : "Pending")).trim(),
    payment_status: calc.payment_status,
    penalty_amount: calc.penalty_amount,
    penalty_per_day: calc.penalty_per_day,
    delay_days: delayDays,
    receipt_url: String(item?.receipt_url || "").trim(),
    rating: Math.round(ratingVal * 10) / 10,
    notes: String(item?.notes || "").trim(),
    updated_at: new Date().toISOString(),
  };
}

/**
 * /api/payments
 * GET    -> Read payments for a billing month (Admin + Client)
 * POST   -> Add payment entry OR batch import OR auto-sync from Profiles / calculate penalties (Admin only)
 * PATCH  -> Edit payment or 1-click Mark Paid / Add Penalty (Admin only)
 * DELETE -> Delete payment entry (Admin only)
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
        .from("mgmt_payments")
        .select("*")
        .eq("owner_id", userId)
        .eq("billing_month", month)
        .order("payment_timestamp", { ascending: false })
        .order("id", { ascending: false });

      if (error) return sendJson(res, 500, { error: error.message });
      return sendJson(res, 200, { ok: true, payments: data || [] });
    }

    if (req.method === "POST") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const body = await readJsonBody(req);
      const fallbackMonth = /^\d{4}-\d{2}$/.test(String(body?.billing_month || ""))
        ? String(body.billing_month)
        : "2026-12";

      const { supabase, userId } = await signInStatelessAdmin();
      const { data: settings } = await supabase
        .from("mgmt_settings")
        .select("payment_due_day, payment_penalty_per_day")
        .eq("owner_id", userId)
        .maybeSingle();

      const dueDay = Number(settings?.payment_due_day || 5);
      const penaltyRate = Number(settings?.payment_penalty_per_day || 100);

      // Action A: Auto-generate Unpaid Rent Sheet from active Resident Profiles for selected month
      if (body?.action === "sync_from_profiles") {
        const [{ data: profs }, { data: existing }] = await Promise.all([
          supabase
            .from("mgmt_profiles")
            .select("*")
            .eq("owner_id", userId)
            .eq("billing_month", fallbackMonth)
            .eq("is_active", true),
          supabase
            .from("mgmt_payments")
            .select("full_name, mobile_number")
            .eq("owner_id", userId)
            .eq("billing_month", fallbackMonth),
        ]);

        const seen = new Set(
          (existing || []).map((x) => `${String(x.full_name).trim().toLowerCase()}|${String(x.mobile_number).trim()}`)
        );
        const dueStr = `${fallbackMonth}-${String(dueDay).padStart(2, "0")}`;
        const toInsert = [];

        for (const p of profs || []) {
          const key = `${String(p.full_name).trim().toLowerCase()}|${String(p.mobile_number).trim()}`;
          if (seen.has(key)) continue;
          seen.add(key);

          toInsert.push({
            owner_id: userId,
            billing_month: fallbackMonth,
            payment_timestamp: new Date().toISOString(),
            email: p.email || "",
            resident_type: p.resident_type || "Student",
            full_name: p.full_name,
            mobile_number: p.mobile_number,
            room_number: p.room_number || "",
            room_type: p.room_type || "Three sharing",
            fee_month_label: getFeeShort(fallbackMonth),
            monthly_rent: num(p.monthly_rent),
            amount_type: "Monthly Rent",
            amount_paid: 0,
            payment_date: null,
            due_date: dueStr,
            payment_mode: "Pending",
            payment_status: "Unpaid",
            penalty_amount: 0,
            penalty_per_day: penaltyRate,
            delay_days: 0,
            receipt_url: "",
            rating: 0,
            notes: "Auto-added from Resident Profiles",
          });
        }

        if (toInsert.length === 0) {
          return sendJson(res, 200, { ok: true, inserted: 0, message: "All residents for this month are already listed." });
        }

        const { data: insertedRows, error: insErr } = await supabase
          .from("mgmt_payments")
          .insert(toInsert)
          .select("*");
        if (insErr) return sendJson(res, 500, { error: insErr.message });

        await syncProfilesToGoogleSheet(supabase, userId);
        return sendJson(res, 201, { ok: true, inserted: insertedRows.length, payments: insertedRows });
      }

      // Action B: Auto-Calculate Delay Days & Penalty for all Unpaid/Overdue/Partial rows in month
      if (body?.action === "apply_penalties") {
        const refDate = cleanDate(body?.as_of_date) || new Date().toISOString().slice(0, 10);
        const rate = num(body?.penalty_per_day ?? penaltyRate);
        const { data: rows, error: rErr } = await supabase
          .from("mgmt_payments")
          .select("*")
          .eq("owner_id", userId)
          .eq("billing_month", fallbackMonth);

        if (rErr) return sendJson(res, 500, { error: rErr.message });

        let updatedCount = 0;
        for (const r of rows || []) {
          if (r.payment_status === "Paid" || Number(r.amount_paid || 0) >= Number(r.monthly_rent || 0)) continue;
          const due = r.due_date || `${fallbackMonth}-${String(dueDay).padStart(2, "0")}`;
          const diffDays = Math.max(
            0,
            Math.floor((new Date(`${refDate}T00:00:00`).getTime() - new Date(`${due}T00:00:00`).getTime()) / 86400000)
          );
          if (diffDays <= 0) continue;

          const newPenalty = Math.round(diffDays * rate);
          await supabase
            .from("mgmt_payments")
            .update({
              delay_days: diffDays,
              penalty_per_day: rate,
              penalty_amount: newPenalty,
              payment_status: Number(r.amount_paid || 0) > 0 ? "Partial" : "Overdue",
              updated_at: new Date().toISOString(),
            })
            .eq("id", r.id)
            .eq("owner_id", userId);
          updatedCount += 1;
        }

        if (updatedCount > 0) {
          await syncProfilesToGoogleSheet(supabase, userId);
        }
        return sendJson(res, 200, { ok: true, updatedCount });
      }

      // Action C: Create 1 or Batch Payments
      const rawList = Array.isArray(body?.payments) ? body.payments : [body];
      const rows = rawList
        .map((item) => mapPaymentPayload(item, userId, fallbackMonth, dueDay, penaltyRate))
        .filter(Boolean);

      if (rows.length === 0) {
        return sendJson(res, 400, { error: "Full Name and Mobile Number are required." });
      }

      const { data, error } = await supabase
        .from("mgmt_payments")
        .insert(rows)
        .select("*");

      if (error) return sendJson(res, 500, { error: error.message });

      const sumPaid = rows.reduce((s, r) => s + Number(r.amount_paid || 0), 0);
      await supabase.from("mgmt_notifications").insert({
        owner_id: userId,
        billing_month: rows[0].billing_month,
        title:
          rows.length === 1
            ? `Payment Recorded: ${rows[0].full_name} (${rows[0].payment_status})`
            : `${rows.length} Payment Records Added`,
        message: `${rows.length} payment(s) totaling Rs. ${sumPaid.toLocaleString("en-IN")} updated for ${rows[0].billing_month}.`,
        target_role: "both",
        category: "payment",
      });

      await syncProfilesToGoogleSheet(supabase, userId);
      return sendJson(res, 201, { ok: true, inserted: data.length, payments: data });
    }

    if (req.method === "PATCH") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const body = await readJsonBody(req);
      const id = Number(body?.id);
      if (!id) return sendJson(res, 400, { error: "Missing payment ID." });

      const { supabase, userId } = await signInStatelessAdmin();
      const { data: settings } = await supabase
        .from("mgmt_settings")
        .select("payment_due_day, payment_penalty_per_day")
        .eq("owner_id", userId)
        .maybeSingle();

      // Quick 1-click Mark Paid shortcut
      if (body?.quickMarkPaid) {
        const { data: existing } = await supabase
          .from("mgmt_payments")
          .select("*")
          .eq("id", id)
          .eq("owner_id", userId)
          .single();

        if (!existing) return sendJson(res, 404, { error: "Payment record not found." });

        const targetPaid =
          body.amount_paid !== undefined ? num(body.amount_paid) : num(existing.monthly_rent) + num(existing.penalty_amount);
        const { data: updated, error: uErr } = await supabase
          .from("mgmt_payments")
          .update({
            amount_paid: targetPaid,
            payment_status: "Paid",
            payment_date: cleanDate(body?.payment_date) || new Date().toISOString().slice(0, 10),
            payment_mode: String(body?.payment_mode || (existing.payment_mode === "Pending" ? "UPI" : existing.payment_mode)),
            updated_at: new Date().toISOString(),
          })
          .eq("id", id)
          .eq("owner_id", userId)
          .select("*")
          .single();

        if (uErr) return sendJson(res, 500, { error: uErr.message });

        await supabase.from("mgmt_notifications").insert({
          owner_id: userId,
          billing_month: updated.billing_month,
          title: `Rent Marked Paid: ${updated.full_name}`,
          message: `${updated.full_name} (Room ${updated.room_number}) marked PAID (Rs. ${Number(updated.amount_paid || 0).toLocaleString("en-IN")}).`,
          target_role: "both",
          category: "payment",
        });
        await syncProfilesToGoogleSheet(supabase, userId);
        return sendJson(res, 200, { ok: true, payment: updated });
      }

      const mapped = mapPaymentPayload(
        body,
        userId,
        body?.billing_month || "2026-12",
        settings?.payment_due_day || 5,
        settings?.payment_penalty_per_day || 100
      );
      if (!mapped) {
        return sendJson(res, 400, { error: "Full Name and Mobile Number are required." });
      }

      delete mapped.owner_id;
      const { data, error } = await supabase
        .from("mgmt_payments")
        .update(mapped)
        .eq("id", id)
        .eq("owner_id", userId)
        .select("*")
        .single();

      if (error) return sendJson(res, 500, { error: error.message });

      await supabase.from("mgmt_notifications").insert({
        owner_id: userId,
        billing_month: data.billing_month,
        title: `Payment Updated: ${data.full_name}`,
        message: `${data.full_name} (Room ${data.room_number}) status: ${data.payment_status} • Paid: Rs. ${Number(data.amount_paid || 0).toLocaleString("en-IN")}.`,
        target_role: "both",
        category: "payment",
      });
      await syncProfilesToGoogleSheet(supabase, userId);
      return sendJson(res, 200, { ok: true, payment: data });
    }

    if (req.method === "DELETE") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const query = getQuery(req);
      const id = Number(query.get("id"));
      if (!id) return sendJson(res, 400, { error: "Missing payment ID." });

      const { supabase, userId } = await signInStatelessAdmin();
      const { data: existing } = await supabase
        .from("mgmt_payments")
        .select("full_name, billing_month, amount_paid")
        .eq("id", id)
        .eq("owner_id", userId)
        .maybeSingle();

      const { error } = await supabase
        .from("mgmt_payments")
        .delete()
        .eq("id", id)
        .eq("owner_id", userId);

      if (error) return sendJson(res, 500, { error: error.message });

      if (existing) {
        await supabase.from("mgmt_notifications").insert({
          owner_id: userId,
          billing_month: existing.billing_month,
          title: `Payment Removed: ${existing.full_name}`,
          message: `Payment entry for ${existing.full_name} (${existing.billing_month}) deleted.`,
          target_role: "both",
          category: "payment",
        });
      }
      await syncProfilesToGoogleSheet(supabase, userId);
      return sendJson(res, 200, { ok: true, deletedId: id });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Payments API error." });
  }
};
