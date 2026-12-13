const { getQuery, readJsonBody, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { sendCloudWhatsAppMessage, signInStatelessAdmin } = require("../lib/supabase");
const { syncProfilesToGoogleSheet } = require("../lib/googleSync");

function num(val) {
  const parsed = Number(val);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function cleanDate(val) {
  const s = String(val || "").trim();
  if (!s) return null;
  // Accepts YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function mapProfilePayload(item, userId, fallbackMonth) {
  const billingMonth = /^\d{4}-\d{2}$/.test(String(item?.billing_month || ""))
    ? String(item.billing_month)
    : fallbackMonth;

  const fullName = String(item?.full_name || "").trim();
  const mobileNumber = String(item?.mobile_number || "").trim();

  if (!fullName || !mobileNumber) {
    return null;
  }

  return {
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
    is_active: true,
    updated_at: new Date().toISOString(),
  };
}

async function createUpdateNotification(supabase, userId, { month, title, message, category }) {
  const { data: settings } = await supabase
    .from("mgmt_settings")
    .select("owner_phone, client_phone")
    .eq("owner_id", userId)
    .maybeSingle();

  let sentAdmin = false;
  let sentClient = false;

  if (settings?.owner_phone) {
    const r = await sendCloudWhatsAppMessage(settings.owner_phone, `${title}\n${message}`);
    sentAdmin = r.sent;
  }
  if (settings?.client_phone) {
    const r = await sendCloudWhatsAppMessage(settings.client_phone, `${title}\n${message}`);
    sentClient = r.sent;
  }

  await supabase.from("mgmt_notifications").insert({
    owner_id: userId,
    billing_month: month,
    title,
    message,
    target_role: "both",
    category: category || "profile",
    whatsapp_sent_admin: sentAdmin,
    whatsapp_sent_client: sentClient,
  });
}

/**
 * /api/profiles
 * GET    -> Read profiles (Admin + Client)
 * POST   -> Add 1 or many profiles (Admin only)
 * PATCH  -> Update a profile (Admin only)
 * DELETE -> Delete a profile (Admin only)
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
        .from("mgmt_profiles")
        .select("*")
        .eq("owner_id", userId)
        .eq("billing_month", month)
        .eq("is_active", true)
        .order("form_timestamp", { ascending: false })
        .order("id", { ascending: false });

      if (error) return sendJson(res, 500, { error: error.message });
      return sendJson(res, 200, { ok: true, profiles: data || [] });
    }

    if (req.method === "POST") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const body = await readJsonBody(req);
      const fallbackMonth = /^\d{4}-\d{2}$/.test(String(body?.billing_month || ""))
        ? String(body.billing_month)
        : "2026-12";
      const rawList = Array.isArray(body?.profiles) ? body.profiles : [body];

      const { supabase, userId } = await signInStatelessAdmin();
      const rows = rawList
        .map((item) => mapProfilePayload(item, userId, fallbackMonth))
        .filter(Boolean);

      if (rows.length === 0) {
        return sendJson(res, 400, {
          error: "Full Name and Mobile Number are required for every profile.",
        });
      }

      const { data, error } = await supabase
        .from("mgmt_profiles")
        .insert(rows)
        .select("*");

      if (error) return sendJson(res, 500, { error: error.message });

      const title =
        rows.length === 1
          ? `New Resident Added: ${rows[0].full_name}`
          : `${rows.length} Resident Profiles Added`;
      const message =
        rows.length === 1
          ? `${rows[0].full_name} (Room ${rows[0].room_number || "-"}, ${rows[0].resident_type}) added for ${fallbackMonth}. Your updated report is ready.`
          : `${rows.length} new profiles imported for ${fallbackMonth}. Your updated report is ready.`;

      await createUpdateNotification(supabase, userId, {
        month: fallbackMonth,
        title,
        message,
        category: "profile",
      });
      await syncProfilesToGoogleSheet(supabase, userId);

      return sendJson(res, 201, {
        ok: true,
        inserted: data.length,
        profiles: data,
        notificationTitle: title,
      });
    }

    if (req.method === "PATCH") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const body = await readJsonBody(req);
      const id = Number(body?.id);
      if (!id) {
        return sendJson(res, 400, { error: "Missing profile ID." });
      }

      const { supabase, userId } = await signInStatelessAdmin();
      const mapped = mapProfilePayload(body, userId, body?.billing_month || "2026-12");
      if (!mapped) {
        return sendJson(res, 400, { error: "Full Name and Mobile Number cannot be empty." });
      }

      delete mapped.owner_id;
      const { data, error } = await supabase
        .from("mgmt_profiles")
        .update(mapped)
        .eq("id", id)
        .eq("owner_id", userId)
        .select("*")
        .single();

      if (error) return sendJson(res, 500, { error: error.message });

      await createUpdateNotification(supabase, userId, {
        month: data.billing_month,
        title: `Profile Updated: ${data.full_name}`,
        message: `Details for ${data.full_name} (Room ${data.room_number || "-"}) in ${data.billing_month} were updated. Report synced.`,
        category: "profile",
      });
      await syncProfilesToGoogleSheet(supabase, userId);

      return sendJson(res, 200, { ok: true, profile: data });
    }

    if (req.method === "DELETE") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const query = getQuery(req);
      const id = Number(query.get("id"));
      if (!id) {
        return sendJson(res, 400, { error: "Missing profile ID." });
      }

      const { supabase, userId } = await signInStatelessAdmin();
      const { data: existing } = await supabase
        .from("mgmt_profiles")
        .select("full_name, billing_month, room_number")
        .eq("id", id)
        .eq("owner_id", userId)
        .maybeSingle();

      const { error } = await supabase
        .from("mgmt_profiles")
        .delete()
        .eq("id", id)
        .eq("owner_id", userId);

      if (error) return sendJson(res, 500, { error: error.message });

      if (existing) {
        await createUpdateNotification(supabase, userId, {
          month: existing.billing_month,
          title: `Profile Removed: ${existing.full_name}`,
          message: `${existing.full_name} (Room ${existing.room_number || "-"}) was removed from ${existing.billing_month}. Backup PDF remains safely stored.`,
          category: "profile",
        });
      }
      await syncProfilesToGoogleSheet(supabase, userId);

      return sendJson(res, 200, { ok: true, deletedId: id });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Profiles API error." });
  }
};
