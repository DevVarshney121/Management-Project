const { readJsonBody, sendJson } = require("../lib/http");
const { cleanPhoneNumber, requireAuth } = require("../lib/auth");
const { sendCloudWhatsAppMessage, signInStatelessAdmin } = require("../lib/supabase");

function buildWhatsAppUrl(phone, text, mode = "web") {
  const cleaned = cleanPhoneNumber(phone);
  if (!cleaned) return "";
  const encoded = encodeURIComponent(text);
  return mode === "desktop"
    ? `whatsapp://send?phone=${cleaned}&text=${encoded}`
    : `https://wa.me/${cleaned}?text=${encoded}`;
}

function getMonthDisplay(monthStr) {
  const parts = String(monthStr || "2026-12").split("-");
  const yr = Number(parts[0] || 2026);
  const mo = Number(parts[1] || 12) - 1;
  const d = new Date(yr, mo, 1);
  return d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

function getNextMonthDisplay(monthStr) {
  const parts = String(monthStr || "2026-12").split("-");
  const yr = Number(parts[0] || 2026);
  const mo = Number(parts[1] || 12);
  const d = new Date(yr, mo, 1);
  return d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

function formatPaymentMessage(recipient, templateType, customText, pgName) {
  const name = String(recipient?.full_name || "Resident").trim();
  const room = String(recipient?.room_number || "-").trim();
  const billingMonth = String(recipient?.billing_month || "2026-12");
  const monthLabel = getMonthDisplay(billingMonth);
  const nextMonthLabel = getNextMonthDisplay(billingMonth);
  const rent = Number(recipient?.monthly_rent || 0);
  const paid = Number(recipient?.amount_paid || 0);
  const balance = Math.max(0, rent - paid);
  const penalty = Number(recipient?.penalty_amount || 0);
  const delayDays = Number(recipient?.delay_days || 0);
  const totalDue = balance + penalty;
  const dueDate = recipient?.due_date || `${billingMonth}-05`;

  if (templateType === "custom" && customText) {
    return customText
      .replace(/\{name\}/gi, name)
      .replace(/\{room\}/gi, room)
      .replace(/\{month\}/gi, monthLabel)
      .replace(/\{next_month\}/gi, nextMonthLabel)
      .replace(/\{rent\}/gi, rent.toLocaleString("en-IN"))
      .replace(/\{paid\}/gi, paid.toLocaleString("en-IN"))
      .replace(/\{balance\}/gi, balance.toLocaleString("en-IN"))
      .replace(/\{penalty\}/gi, penalty.toLocaleString("en-IN"))
      .replace(/\{total_due\}/gi, totalDue.toLocaleString("en-IN"))
      .replace(/\{delay_days\}/gi, String(delayDays))
      .replace(/\{due_date\}/gi, dueDate)
      .replace(/\{pg_name\}/gi, pgName);
  }

  if (templateType === "pre_month_2days") {
    return `*${pgName} — Upcoming Month Reminder*\n\nNamaste ${name} (Room ${room}),\nAapka naya mahina *${nextMonthLabel}* 2 din mein start ho raha hai! 📅\nMonthly Rent: ₹${rent.toLocaleString("en-IN")}\nKripya samay par apna rent clear karke receipt share karein.\nDhanyawad! 🙏`;
  }

  if (templateType === "penalty" || (templateType === "auto" && (penalty > 0 || delayDays > 0))) {
    return `*${pgName} — Urgent Rent Delay & Penalty Alert*\n\nHello ${name} (Room ${room}),\nAapka *${monthLabel}* ka PG Rent *${delayDays} din* delay ho chuka hai (Due Date: ${dueDate}). ⚠️\n\n• Monthly Rent: ₹${rent.toLocaleString("en-IN")}\n• Paid So Far: ₹${paid.toLocaleString("en-IN")}\n• Pending Balance: ₹${balance.toLocaleString("en-IN")}\n• Late Penalty: ₹${penalty.toLocaleString("en-IN")}\n• *Total Payable Now: ₹${totalDue.toLocaleString("en-IN")}*\n\nKripya aaj hi payment clear karein taaki rozana ka extra penalty na bade. 🙏`;
  }

  if (templateType === "paid_receipt" || (templateType === "auto" && balance <= 0)) {
    return `*${pgName} — Payment Receipt Confirmation* ✅\n\nThank you ${name} (Room ${room})!\nAapka *${monthLabel}* ka payment *₹${paid.toLocaleString("en-IN")}* (${recipient?.payment_mode || "UPI"}) receive ho gaya hai.\nStatus: *PAID*.\nHave a great stay! 😊`;
  }

  return `*${pgName} — Rent Payment Reminder*\n\nHello ${name} (Room ${room}),\nAapka *${monthLabel}* ka PG Rent *₹${balance.toLocaleString("en-IN")}* abhi pending hai${penalty > 0 ? ` (+ ₹${penalty.toLocaleString("en-IN")} penalty = ₹${totalDue.toLocaleString("en-IN")})` : ""}.\nDue Date: ${dueDate}\nKripya jaldi payment karke screenshot share karein. 🙏`;
}

/**
 * POST /api/payment-reminder
 * Strictly Admin-only.
 * Sends 1-click Cloud WhatsApp / generates wa.me links per resident number,
 * updates last_reminded_at in mgmt_payments, and logs into mgmt_notifications.
 */
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const session = requireAuth(req, res, { adminOnly: true });
  if (!session) return;

  try {
    const body = await readJsonBody(req);
    const recipients = Array.isArray(body?.recipients) ? body.recipients : body?.recipient ? [body.recipient] : [];
    const templateType = String(body?.templateType || "auto").trim();
    const customText = String(body?.customMessage || "").trim();
    const notifyOwnerToo = Boolean(body?.notifyOwnerToo);

    if (recipients.length === 0) {
      return sendJson(res, 400, { error: "No resident selected for notification." });
    }

    const { supabase, userId } = await signInStatelessAdmin();
    const { data: settings } = await supabase
      .from("mgmt_settings")
      .select("pg_name, owner_phone, client_phone, whatsapp_mode")
      .eq("owner_id", userId)
      .maybeSingle();

    const pgName = settings?.pg_name || "The Elite Stay PG";
    const mode = settings?.whatsapp_mode || "web";
    const results = [];
    const nowIso = new Date().toISOString();

    for (const r of recipients) {
      const phone = cleanPhoneNumber(r.mobile_number);
      const messageText = formatPaymentMessage(r, templateType, customText, pgName);
      const cloudRes = phone ? await sendCloudWhatsAppMessage(phone, messageText) : { sent: false, reason: "invalid_phone" };

      if (r.id) {
        await supabase
          .from("mgmt_payments")
          .update({ last_reminded_at: nowIso, updated_at: nowIso })
          .eq("id", Number(r.id))
          .eq("owner_id", userId);
      }

      results.push({
        id: r.id || null,
        full_name: r.full_name,
        mobile_number: r.mobile_number,
        phone_cleaned: phone,
        messageText,
        whatsappUrl: phone ? buildWhatsAppUrl(phone, messageText, mode) : "",
        cloudSent: Boolean(cloudRes?.sent),
      });
    }

    // Optional summary alert to Admin + Client Owner numbers & Bell Notification
    let sentAdmin = false;
    let sentClient = false;
    const namesSummary = results.map((x) => x.full_name).slice(0, 5).join(", ") + (results.length > 5 ? ` +${results.length - 5} more` : "");
    const labelMap = {
      pre_month_2days: "2-Day Before New Month Reminder",
      unpaid: "Rent Pending / Unpaid Reminder",
      penalty: "Late Payment Penalty Notice",
      paid_receipt: "Payment Paid Confirmation",
      custom: "Custom Payment Notice",
      auto: "Smart Payment Notification",
    };
    const notifTitle = `${labelMap[templateType] || "Payment Alert"} (${results.length} Resident${results.length === 1 ? "" : "s"})`;
    const notifMsg =
      results.length === 1
        ? results[0].messageText
        : `Sent reminder (${labelMap[templateType] || "Notice"}) to: ${namesSummary}.`;

    if (notifyOwnerToo) {
      const adminPhone = cleanPhoneNumber(settings?.owner_phone || "918006234586");
      const clientPhone = cleanPhoneNumber(settings?.client_phone || "");
      if (adminPhone) sentAdmin = (await sendCloudWhatsAppMessage(adminPhone, `*${pgName}*\n${notifTitle}\n\n${notifMsg}`)).sent;
      if (clientPhone) sentClient = (await sendCloudWhatsAppMessage(clientPhone, `*${pgName}*\n${notifTitle}\n\n${notifMsg}`)).sent;
    }

    const { data: savedNotif } = await supabase
      .from("mgmt_notifications")
      .insert({
        owner_id: userId,
        billing_month: String(recipients[0]?.billing_month || ""),
        title: notifTitle,
        message: notifMsg,
        target_role: "both",
        category: "whatsapp",
        whatsapp_sent_admin: sentAdmin || results.some((x) => x.cloudSent),
        whatsapp_sent_client: sentClient,
      })
      .select("*")
      .single();

    return sendJson(res, 200, {
      ok: true,
      count: results.length,
      cloudSentCount: results.filter((x) => x.cloudSent).length,
      results,
      notification: savedNotif || null,
    });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Payment reminder failed." });
  }
};
