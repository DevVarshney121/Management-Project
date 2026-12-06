const { readJsonBody, sendJson } = require("../lib/http");
const { cleanPhoneNumber, requireAuth } = require("../lib/auth");
const { sendCloudWhatsAppMessage, signInStatelessAdmin } = require("../lib/supabase");
const {
  isDummyOrInvalidEmail,
  getEmailProviderStatus,
  buildPaymentEmail,
  sendBulkPaymentEmails,
} = require("../lib/mailer");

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

function getIstDateKey(isoStr) {
  const d = isoStr ? new Date(isoStr) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  // Shift to IST (+05:30) so daily duplicate check matches Indian calendar days
  return new Date(d.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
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
 * Supports:
 * - channel: "whatsapp" | "email" | "both"
 * - templates: "pre_month_2days" | "unpaid" | "penalty" | "paid_receipt" | "custom" | "auto"
 * - No-Repeat check: skips students already reminded today (unless overridden for single resident)
 * - Free-Tier Batch cap: max 50 emails per 1-click run (configurable up to 100)
 */
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const session = requireAuth(req, res, { adminOnly: true });
  if (!session) return;

  try {
    const body = await readJsonBody(req);
    const rawRecipients = Array.isArray(body?.recipients)
      ? body.recipients
      : body?.recipient
      ? [body.recipient]
      : [];
    const templateType = String(body?.templateType || "auto").trim();
    const customText = String(body?.customMessage || "").trim();
    const channel = ["email", "whatsapp", "both"].includes(String(body?.channel || "").toLowerCase())
      ? String(body.channel).toLowerCase()
      : "whatsapp";
    const wantsEmail = channel === "email" || channel === "both";
    const wantsWhatsApp = channel === "whatsapp" || channel === "both";
    const notifyOwnerToo = Boolean(body?.notifyOwnerToo);
    const skipAlreadyRemindedToday =
      body?.skipAlreadyRemindedToday !== undefined
        ? Boolean(body.skipAlreadyRemindedToday)
        : rawRecipients.length > 1;
    const maxBatchSize = Math.min(100, Math.max(1, Number(body?.maxBatchSize || 50)));

    if (rawRecipients.length === 0) {
      return sendJson(res, 400, { error: "No resident selected for notification." });
    }

    const { supabase, userId } = await signInStatelessAdmin();
    const { data: settings } = await supabase
      .from("mgmt_settings")
      .select("pg_name, owner_phone, client_phone, whatsapp_mode, google_backup_webhook, brevo_api_key, mail_from_email")
      .eq("owner_id", userId)
      .maybeSingle();

    const pgName = settings?.pg_name || "The Elite Stay PG";
    const mode = settings?.whatsapp_mode || "web";
    const nowIso = new Date().toISOString();
    const todayKey = getIstDateKey(nowIso);

    // Deduplicate recipients within the same payload by id or mobile/email
    const deduped = [];
    const seenKeys = new Set();
    for (const r of rawRecipients) {
      const k = r.id ? `id:${r.id}` : `re:${String(r.mobile_number || "")}:${String(r.email || "").toLowerCase()}`;
      if (seenKeys.has(k)) continue;
      seenKeys.add(k);
      deduped.push(r);
    }

    // Load live last_reminded_at timestamps from DB to enforce strict No-Repeat across page reloads
    const idsToCheck = deduped.map((r) => Number(r.id)).filter((n) => Number.isFinite(n) && n > 0);
    const remindedTodayIds = new Set();
    if (skipAlreadyRemindedToday && idsToCheck.length > 0) {
      const { data: existingTimestamps } = await supabase
        .from("mgmt_payments")
        .select("id, last_reminded_at")
        .eq("owner_id", userId)
        .in("id", idsToCheck);

      for (const row of existingTimestamps || []) {
        if (row.last_reminded_at && getIstDateKey(row.last_reminded_at) === todayKey) {
          remindedTodayIds.add(row.id);
        }
      }
    }

    const eligibleList = [];
    let skippedAlreadyRemindedCount = 0;
    for (const r of deduped) {
      const numId = Number(r.id);
      const localRemindedToday = r.last_reminded_at && getIstDateKey(r.last_reminded_at) === todayKey;
      if (skipAlreadyRemindedToday && (remindedTodayIds.has(numId) || localRemindedToday)) {
        skippedAlreadyRemindedCount += 1;
        continue;
      }
      eligibleList.push(r);
    }

    const batchLimit = wantsEmail ? maxBatchSize : 500;
    const activeBatch = eligibleList.slice(0, batchLimit);
    const deferredBatchCount = Math.max(0, eligibleList.length - activeBatch.length);

    if (activeBatch.length === 0) {
      return sendJson(res, 200, {
        ok: true,
        count: 0,
        emailProvider: getEmailProviderStatus(settings).provider,
        emailSentCount: 0,
        emailSkippedDummyCount: 0,
        skippedAlreadyRemindedCount,
        deferredBatchCount: 0,
        cloudSentCount: 0,
        results: [],
        message: "All selected students were already reminded today (No Repeat filter active).",
      });
    }

    // Prepare Email payloads & WhatsApp links
    const emailJobs = [];
    const prepared = activeBatch.map((r, idx) => {
      const messageText = formatPaymentMessage(r, templateType, customText, pgName);
      const billingMonth = String(r?.billing_month || "2026-12");
      const monthLabel = getMonthDisplay(billingMonth);
      const nextMonthLabel = getNextMonthDisplay(billingMonth);
      const phone = wantsWhatsApp || channel === "whatsapp" ? cleanPhoneNumber(r.mobile_number) : "";
      const whatsappUrl = phone ? buildWhatsAppUrl(phone, messageText, mode) : "";

      const emailInfo = isDummyOrInvalidEmail(r.email);
      const emailPayload = buildPaymentEmail({
        recipient: r,
        templateType,
        messageText,
        pgName,
        monthLabel,
        nextMonthLabel,
      });

      const jobKey = String(r.id || `idx_${idx}`);
      if (wantsEmail && !emailInfo.invalid && !emailInfo.dummy) {
        emailJobs.push({
          key: jobKey,
          to: emailInfo.clean,
          name: r.full_name,
          subject: emailPayload.subject,
          html: emailPayload.html,
          text: emailPayload.text,
        });
      }

      return {
        r,
        jobKey,
        phone,
        messageText,
        whatsappUrl,
        emailInfo,
        emailPayload,
      };
    });

    // Dispatch Emails (if requested) + optional Cloud WhatsApp (batches of 10 if configured)
    let emailDispatch = {
      status: getEmailProviderStatus(settings),
      sentCount: 0,
      outcomes: new Map(),
    };
    if (wantsEmail) {
      emailDispatch = await sendBulkPaymentEmails({
        jobs: emailJobs,
        settings,
        pgName,
      });
    }

    const cloudOutcomes = new Map();
    if (wantsWhatsApp && process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
      for (let i = 0; i < prepared.length; i += 10) {
        const chunk = prepared.slice(i, i + 10);
        await Promise.allSettled(
          chunk.map(async (item) => {
            if (!item.phone) return;
            const resWa = await sendCloudWhatsAppMessage(item.phone, item.messageText);
            cloudOutcomes.set(item.jobKey, Boolean(resWa?.sent));
          })
        );
      }
    }

    let emailSkippedDummyCount = 0;
    const remindedIdsToStamp = [];
    const results = prepared.map((item) => {
      const { r, jobKey, phone, messageText, whatsappUrl, emailInfo, emailPayload } = item;
      const cloudSent = Boolean(cloudOutcomes.get(jobKey));

      let emailStatus = "not_requested";
      if (wantsEmail) {
        if (emailInfo.invalid) {
          emailStatus = "invalid_email";
        } else if (emailInfo.dummy) {
          emailStatus = "skipped_dummy";
          emailSkippedDummyCount += 1;
        } else {
          const out = emailDispatch.outcomes.get(jobKey);
          if (out?.sent) {
            emailStatus = "sent";
          } else if (!emailDispatch.status.configured) {
            emailStatus = "preview_mailto";
          } else {
            emailStatus = `failed:${out?.reason || "unknown"}`;
          }
        }
      }

      const shouldStamp =
        (r.id && wantsWhatsApp && Boolean(phone)) ||
        (r.id && wantsEmail && emailStatus === "sent");
      if (shouldStamp) {
        remindedIdsToStamp.push(Number(r.id));
      }

      return {
        id: r.id || null,
        full_name: r.full_name,
        mobile_number: r.mobile_number,
        email: r.email || "",
        phone_cleaned: phone,
        messageText,
        whatsappUrl,
        cloudSent,
        emailSubject: emailPayload.subject,
        mailtoUrl: emailInfo.clean ? emailPayload.mailtoUrl : "",
        emailStatus,
      };
    });

    // Single bulk timestamp update (prevents timeout on 50–1000 rows)
    const uniqueStampIds = Array.from(new Set(remindedIdsToStamp)).filter((n) => Number.isFinite(n) && n > 0);
    if (uniqueStampIds.length > 0) {
      await supabase
        .from("mgmt_payments")
        .update({ last_reminded_at: nowIso, updated_at: nowIso })
        .in("id", uniqueStampIds)
        .eq("owner_id", userId);
    }

    let sentAdmin = false;
    let sentClient = false;
    const labelMap = {
      pre_month_2days: "2-Day New Month Alert",
      unpaid: "Rent Pending Reminder",
      penalty: "Late Penalty Notice",
      paid_receipt: "Paid Receipt Confirmation",
      custom: "Custom Payment Notice",
      auto: "Smart Payment Alert",
    };
    const chanText = channel === "both" ? "Email + WhatsApp" : channel === "email" ? "1-Click Email" : "WhatsApp";
    const namesSummary =
      results
        .map((x) => x.full_name)
        .slice(0, 5)
        .join(", ") + (results.length > 5 ? ` +${results.length - 5} more` : "");
    const notifTitle = `${chanText}: ${labelMap[templateType] || "Payment Alert"} (${results.length})`;
    const notifMsg =
      results.length === 1
        ? results[0].messageText
        : `${chanText} prepared for ${namesSummary}. Emails sent: ${emailDispatch.sentCount}, Dummy skipped: ${emailSkippedDummyCount}, Already reminded today skipped: ${skippedAlreadyRemindedCount}.`;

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
        billing_month: String(activeBatch[0]?.billing_month || ""),
        title: notifTitle,
        message: notifMsg,
        target_role: "both",
        category: wantsEmail && !wantsWhatsApp ? "payment" : "whatsapp",
        whatsapp_sent_admin: sentAdmin || results.some((x) => x.cloudSent),
        whatsapp_sent_client: sentClient,
      })
      .select("*")
      .single();

    return sendJson(res, 200, {
      ok: true,
      channel,
      count: results.length,
      emailProvider: emailDispatch.status.provider,
      emailProviderLabel: emailDispatch.status.label,
      emailFallbackUsed: emailDispatch.fallbackUsed || null,
      emailPrimaryError: emailDispatch.primaryError || "",
      emailSentCount: emailDispatch.sentCount,
      emailQuotaLeft: emailDispatch.quotaLeft ?? null,
      emailSkippedDummyCount,
      skippedAlreadyRemindedCount,
      deferredBatchCount,
      cloudSentCount: results.filter((x) => x.cloudSent).length,
      results,
      notification: savedNotif || null,
    });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Payment reminder failed." });
  }
};
