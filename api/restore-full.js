const { readJsonBody, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");

function num(val) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function cleanDate(val) {
  const s = String(val || "").trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/**
 * POST /api/restore-full
 * Strictly Admin-only. Restores resident profiles & safe settings from a
 * previously exported JSON or ZIP backup into the current or brand-new database.
 */
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const session = requireAuth(req, res, { adminOnly: true });
  if (!session) return;

  try {
    const body = await readJsonBody(req);
    const mode = body?.mode === "replace" ? "replace" : "merge";
    const incomingProfiles = Array.isArray(body?.profiles) ? body.profiles : [];
    const incomingExpenses = Array.isArray(body?.expenses) ? body.expenses : [];
    const incomingPayments = Array.isArray(body?.payments) ? body.payments : [];
    const incomingSettings = body?.settings || null;

    if (incomingProfiles.length === 0 && incomingExpenses.length === 0 && incomingPayments.length === 0 && !incomingSettings) {
      return sendJson(res, 400, { error: "Backup file contains no records or settings to restore." });
    }

    const { supabase, userId } = await signInStatelessAdmin();

    // Optionally restore safe settings if provided
    if (incomingSettings && typeof incomingSettings === "object") {
      const settingsUpdate = { updated_at: new Date().toISOString() };
      if (incomingSettings.pg_name) settingsUpdate.pg_name = String(incomingSettings.pg_name).trim();
      if (incomingSettings.owner_phone) settingsUpdate.owner_phone = String(incomingSettings.owner_phone).trim();
      if (incomingSettings.client_phone !== undefined) {
        settingsUpdate.client_phone = String(incomingSettings.client_phone || "").trim();
      }
      if (incomingSettings.whatsapp_mode === "web" || incomingSettings.whatsapp_mode === "desktop") {
        settingsUpdate.whatsapp_mode = incomingSettings.whatsapp_mode;
      }
      if (incomingSettings.google_backup_webhook !== undefined) {
        settingsUpdate.google_backup_webhook = String(incomingSettings.google_backup_webhook || "").trim();
      }
      if (incomingSettings.expense_columns !== undefined) {
        settingsUpdate.expense_columns = incomingSettings.expense_columns;
      }
      if (incomingSettings.expense_owners !== undefined) {
        settingsUpdate.expense_owners = incomingSettings.expense_owners;
      }
      if (incomingSettings.payment_due_day !== undefined) {
        settingsUpdate.payment_due_day = Number(incomingSettings.payment_due_day || 5);
      }
      if (incomingSettings.payment_penalty_per_day !== undefined) {
        settingsUpdate.payment_penalty_per_day = Number(incomingSettings.payment_penalty_per_day || 100);
      }
      await supabase.from("mgmt_settings").update(settingsUpdate).eq("owner_id", userId);
    }

    // Build deduplication set when merging
    let existingKeys = new Set();
    if (mode === "merge") {
      const { data: existingRows, error: exErr } = await supabase
        .from("mgmt_profiles")
        .select("billing_month, full_name, mobile_number")
        .eq("owner_id", userId);
      if (exErr) return sendJson(res, 500, { error: exErr.message });

      existingKeys = new Set(
        (existingRows || []).map(
          (r) => `${r.billing_month}|${String(r.full_name).trim().toLowerCase()}|${String(r.mobile_number).trim()}`
        )
      );
    } else {
      // Replace mode: clear active rows cleanly before inserting backup
      const { error: delErr } = await supabase
        .from("mgmt_profiles")
        .delete()
        .eq("owner_id", userId);
      if (delErr) return sendJson(res, 500, { error: delErr.message });
    }

    const rowsToInsert = [];
    let skipped = 0;

    for (const item of incomingProfiles) {
      const billingMonth = /^\d{4}-\d{2}$/.test(String(item?.billing_month || ""))
        ? String(item.billing_month)
        : "2026-12";
      const fullName = String(item?.full_name || "").trim();
      const mobileNumber = String(item?.mobile_number || "").trim();
      if (!fullName || !mobileNumber) {
        skipped += 1;
        continue;
      }

      const key = `${billingMonth}|${fullName.toLowerCase()}|${mobileNumber}`;
      if (mode === "merge" && existingKeys.has(key)) {
        skipped += 1;
        continue;
      }
      existingKeys.add(key);

      rowsToInsert.push({
        owner_id: userId,
        billing_month: billingMonth,
        form_timestamp: item?.form_timestamp
          ? new Date(item.form_timestamp).toISOString()
          : new Date().toISOString(),
        email: String(item?.email || "").trim(),
        resident_type: item?.resident_type === "Employee" ? "Employee" : "Student",
        full_name: fullName,
        mobile_number: mobileNumber,
        college_name: String(item?.college_name || "").trim(),
        course_program: String(item?.course_program || "").trim(),
        study_year: String(item?.study_year || "").trim(),
        guardian_name: String(item?.guardian_name || "").trim(),
        guardian_mobile: String(item?.guardian_mobile || "").trim(),
        home_address: String(item?.home_address || "").trim(),
        booking_date: cleanDate(item?.booking_date),
        shifting_date: cleanDate(item?.shifting_date),
        room_number: String(item?.room_number || "").trim(),
        room_type: String(item?.room_type || "Three sharing").trim(),
        booking_amount: num(item?.booking_amount),
        registration_fee: num(item?.registration_fee),
        monthly_rent: num(item?.monthly_rent),
        security_deposit: num(item?.security_deposit),
        payment_mode: String(item?.payment_mode || "Online").trim(),
        payment_receipt_url: String(item?.payment_receipt_url || "").trim(),
        aadhaar_front_url: String(item?.aadhaar_front_url || "").trim(),
        aadhaar_back_url: String(item?.aadhaar_back_url || "").trim(),
        your_id_url: String(item?.your_id_url || "").trim(),
        emp_contact_name: String(item?.emp_contact_name || "").trim(),
        emp_contact_mobile: String(item?.emp_contact_mobile || "").trim(),
        company_name: String(item?.company_name || "").trim(),
        company_address: String(item?.company_address || "").trim(),
        notes: String(item?.notes || "").trim(),
        is_favorite: Boolean(item?.is_favorite),
        is_active: true,
        updated_at: new Date().toISOString(),
      });
    }

    let inserted = 0;
    if (rowsToInsert.length > 0) {
      // Insert in safe batches of 50
      for (let i = 0; i < rowsToInsert.length; i += 50) {
        const chunk = rowsToInsert.slice(i, i + 50);
        const { error: insErr } = await supabase.from("mgmt_profiles").insert(chunk);
        if (insErr) return sendJson(res, 500, { error: insErr.message });
        inserted += chunk.length;
      }
    }

    // Restore Expenses cleanly (if present in backup)
    let insertedExpenses = 0;
    if (incomingExpenses.length > 0 || mode === "replace") {
      let existingExpKeys = new Set();
      if (mode === "merge") {
        const { data: exRows } = await supabase
          .from("mgmt_expenses")
          .select("billing_month, expense_date, submitted_by, total_amount")
          .eq("owner_id", userId);
        existingExpKeys = new Set(
          (exRows || []).map(
            (r) => `${r.billing_month}|${r.expense_date}|${String(r.submitted_by).trim().toLowerCase()}|${Number(r.total_amount)}`
          )
        );
      } else {
        await supabase.from("mgmt_expenses").delete().eq("owner_id", userId);
      }

      const expInsertRows = [];
      for (const eItem of incomingExpenses) {
        const bm = /^\d{4}-\d{2}$/.test(String(eItem?.billing_month || ""))
          ? String(eItem.billing_month)
          : "2026-12";
        const eDate = cleanDate(eItem?.expense_date) || `${bm}-01`;
        const subBy = String(eItem?.submitted_by || "Admin").trim();
        const totalAmt = num(eItem?.total_amount);
        const billFiles = eItem?.bill_files && typeof eItem.bill_files === "object" ? eItem.bill_files : {};
        const hasBills = Object.keys(billFiles).length > 0 || Boolean(eItem?.receipt_url);
        if (totalAmt <= 0 && !hasBills) continue;

        const key = `${bm}|${eDate}|${subBy.toLowerCase()}|${totalAmt}|${Object.keys(billFiles).length}`;
        if (mode === "merge" && existingExpKeys.has(key)) continue;
        existingExpKeys.add(key);

        expInsertRows.push({
          owner_id: userId,
          billing_month: bm,
          expense_timestamp: eItem?.expense_timestamp
            ? new Date(eItem.expense_timestamp).toISOString()
            : new Date().toISOString(),
          expense_date: eDate,
          week_number: Number(eItem?.week_number) >= 1 && Number(eItem?.week_number) <= 4 ? Number(eItem.week_number) : 1,
          email: String(eItem?.email || "").trim(),
          expense_frequency: String(eItem?.expense_frequency || "Daily Expense"),
          submitted_by: subBy,
          category_amounts: eItem?.category_amounts || {},
          bill_files: billFiles,
          total_amount: totalAmt,
          receipt_url: String(eItem?.receipt_url || "").trim(),
          notes: String(eItem?.notes || "").trim(),
          is_favorite: Boolean(eItem?.is_favorite),
          updated_at: new Date().toISOString(),
        });
      }

      for (let i = 0; i < expInsertRows.length; i += 50) {
        const chunk = expInsertRows.slice(i, i + 50);
        const { error: exInsErr } = await supabase.from("mgmt_expenses").insert(chunk);
        if (exInsErr) return sendJson(res, 500, { error: exInsErr.message });
        insertedExpenses += chunk.length;
      }
    }

    // Restore Payments cleanly (if present in backup)
    let insertedPayments = 0;
    if (incomingPayments.length > 0 || mode === "replace") {
      let existingPayKeys = new Set();
      if (mode === "merge") {
        const { data: pyRows } = await supabase
          .from("mgmt_payments")
          .select("billing_month, full_name, mobile_number, amount_type")
          .eq("owner_id", userId);
        existingPayKeys = new Set(
          (pyRows || []).map(
            (r) => `${r.billing_month}|${String(r.full_name).trim().toLowerCase()}|${String(r.mobile_number).trim()}|${String(r.amount_type || "")}`
          )
        );
      } else {
        await supabase.from("mgmt_payments").delete().eq("owner_id", userId);
      }

      const payInsertRows = [];
      for (const pItem of incomingPayments) {
        const bm = /^\d{4}-\d{2}$/.test(String(pItem?.billing_month || ""))
          ? String(pItem.billing_month)
          : "2026-12";
        const fName = String(pItem?.full_name || "").trim();
        const mob = String(pItem?.mobile_number || "").trim();
        if (!fName || !mob) continue;
        const aType = String(pItem?.amount_type || "Monthly Rent");
        const key = `${bm}|${fName.toLowerCase()}|${mob}|${aType}`;
        if (mode === "merge" && existingPayKeys.has(key)) continue;
        existingPayKeys.add(key);

        payInsertRows.push({
          owner_id: userId,
          billing_month: bm,
          payment_timestamp: pItem?.payment_timestamp ? new Date(pItem.payment_timestamp).toISOString() : new Date().toISOString(),
          email: String(pItem?.email || "").trim(),
          resident_type: pItem?.resident_type === "Employee" ? "Employee" : "Student",
          full_name: fName,
          mobile_number: mob,
          room_number: String(pItem?.room_number || "").trim(),
          room_type: String(pItem?.room_type || "Three sharing").trim(),
          fee_month_label: String(pItem?.fee_month_label || "").trim(),
          monthly_rent: num(pItem?.monthly_rent),
          amount_type: aType,
          amount_paid: num(pItem?.amount_paid),
          payment_date: cleanDate(pItem?.payment_date),
          due_date: cleanDate(pItem?.due_date) || `${bm}-05`,
          payment_mode: String(pItem?.payment_mode || "UPI"),
          payment_status: pItem?.payment_status === "Overdue" ? "Unpaid" : String(pItem?.payment_status || "Paid"),
          penalty_amount: 0,
          penalty_per_day: 0,
          delay_days: 0,
          receipt_url: String(pItem?.receipt_url || "").trim(),
          rating: Math.min(5, Math.max(0, Number(pItem?.rating || 0))),
          notes: String(pItem?.notes || "").trim(),
          custom_fields: pItem?.custom_fields && typeof pItem.custom_fields === "object" && !Array.isArray(pItem.custom_fields) ? pItem.custom_fields : {},
          is_favorite: Boolean(pItem?.is_favorite),
          updated_at: new Date().toISOString(),
        });
      }

      for (let i = 0; i < payInsertRows.length; i += 50) {
        const chunk = payInsertRows.slice(i, i + 50);
        const { error: pyInsErr } = await supabase.from("mgmt_payments").insert(chunk);
        if (pyInsErr) return sendJson(res, 500, { error: pyInsErr.message });
        insertedPayments += chunk.length;
      }
    }

    await supabase.from("mgmt_notifications").insert({
      owner_id: userId,
      billing_month: "",
      title: "Backup Restored Successfully",
      message: `Restored ${inserted} profile(s), ${insertedPayments} payment(s) & ${insertedExpenses} expense(s) (${mode} mode, ${skipped} skipped).`,
      target_role: "admin",
      category: "backup",
    });

    return sendJson(res, 200, {
      ok: true,
      mode,
      inserted,
      insertedPayments,
      insertedExpenses,
      skipped,
    });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Restore failed." });
  }
};
