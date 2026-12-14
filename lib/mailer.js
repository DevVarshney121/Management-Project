const { loadLocalEnv } = require("./supabase");

const DUMMY_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "test.com",
  "demo.local",
  "dummy.com",
  "localhost",
]);

function escapeHtml(raw) {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripMarkdownStars(raw) {
  return String(raw || "").replace(/\*([^*\n]+)\*/g, "$1");
}

function formatMessageToHtml(raw) {
  return escapeHtml(raw)
    .replace(/\*([^*\n]+)\*/g, "<strong>$1</strong>")
    .replace(/\n/g, "<br/>");
}

function isDummyOrInvalidEmail(email) {
  const clean = String(email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    return { invalid: true, dummy: false, clean: "" };
  }
  const domain = clean.split("@")[1] || "";
  if (
    DUMMY_EMAIL_DOMAINS.has(domain) ||
    domain.endsWith(".test") ||
    domain.endsWith(".invalid") ||
    domain.endsWith(".local")
  ) {
    return { invalid: false, dummy: true, clean };
  }
  return { invalid: false, dummy: false, clean };
}

function getEmailProviderStatus(settings = {}) {
  loadLocalEnv();
  if (process.env.BREVO_API_KEY || settings?.brevo_api_key) {
    return {
      configured: true,
      provider: "brevo",
      label: "Brevo Transactional Email Ready (300/day Free — Primary Inbox)",
    };
  }
  if (process.env.RESEND_API_KEY) {
    return {
      configured: true,
      provider: "resend",
      label: "Resend API Ready (100/day Free)",
    };
  }
  const hook = String(process.env.EMAIL_WEBHOOK_URL || settings?.google_backup_webhook || "").trim();
  if (hook && /^https:\/\//i.test(hook)) {
    return {
      configured: true,
      provider: "apps_script",
      label: "Google Apps Script Gmail Ready (100/day Free)",
    };
  }
  return {
    configured: false,
    provider: "preview_mailto",
    label: "Preview & mailto: Mode (Connect Brevo or Apps Script for Auto-Send)",
  };
}

function buildMailtoUrl(email, subject, textBody) {
  if (!email) return "";
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(textBody)}`;
}

function buildPaymentEmail({
  recipient,
  templateType,
  messageText,
  pgName,
  monthLabel,
  nextMonthLabel,
}) {
  const name = String(recipient?.full_name || "Resident").trim();
  const room = String(recipient?.room_number || "-").trim();
  const rent = Number(recipient?.monthly_rent || 0);
  const paid = Number(recipient?.amount_paid || 0);
  const isPaid =
    String(recipient?.payment_status || "").toLowerCase() === "paid" ||
    (rent > 0 && paid >= rent);
  const totalDue = isPaid ? 0 : Math.max(0, rent - paid);
  const dueDate = recipient?.due_date || `${recipient?.billing_month || "2026-12"}-05`;

  let subject = `${pgName} - Rent Statement (${monthLabel}) | Room ${room}`;
  let accentColor = "#0b2c5e";
  let badgeText = "RENT STATEMENT";

  if (templateType === "pre_month_2days") {
    subject = `${pgName} - Upcoming Month Rent Schedule (${nextMonthLabel}) | Room ${room}`;
    accentColor = "#0f8a5f";
    badgeText = "UPCOMING MONTH SCHEDULE";
  } else if (templateType === "paid_receipt" || (templateType === "auto" && isPaid)) {
    subject = `${pgName} - Payment Receipt (${monthLabel}) | Room ${room}`;
    accentColor = "#059669";
    badgeText = "PAYMENT RECEIPT";
  } else if (templateType === "custom") {
    subject = `${pgName} - Rent Notice (${monthLabel}) | Room ${room}`;
    accentColor = "#1d4ed8";
    badgeText = "RESIDENT NOTICE";
  }

  const cleanPlainText = stripMarkdownStars(messageText);
  const formattedMessageHtml = formatMessageToHtml(messageText);

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;background:#ffffff;">
      <div style="background:${accentColor};color:#ffffff;padding:16px 20px;">
        <div style="font-size:11px;font-weight:bold;letter-spacing:0.8px;opacity:0.9;">${badgeText}</div>
        <div style="font-size:18px;font-weight:bold;margin-top:3px;">${escapeHtml(pgName)}</div>
      </div>
      <div style="padding:18px 20px;color:#0f172a;font-size:14px;line-height:1.55;">
        <p style="margin:0 0 14px 0;">${formattedMessageHtml}</p>
        <table style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;font-size:13px;">
          <tr><td style="padding:8px 12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Resident &amp; Room</td><td style="padding:8px 12px;font-weight:bold;text-align:right;border-bottom:1px solid #e2e8f0;">${escapeHtml(name)} (Room ${escapeHtml(room)})</td></tr>
          <tr><td style="padding:8px 12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Month &amp; Due Date</td><td style="padding:8px 12px;font-weight:bold;text-align:right;border-bottom:1px solid #e2e8f0;">${escapeHtml(monthLabel)} &bull; ${escapeHtml(dueDate)}</td></tr>
          <tr><td style="padding:8px 12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Monthly Rent</td><td style="padding:8px 12px;font-weight:bold;text-align:right;border-bottom:1px solid #e2e8f0;">Rs. ${rent.toLocaleString("en-IN")}</td></tr>
          <tr><td style="padding:8px 12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Amount Paid</td><td style="padding:8px 12px;font-weight:bold;color:#059669;text-align:right;border-bottom:1px solid #e2e8f0;">Rs. ${paid.toLocaleString("en-IN")}</td></tr>
          <tr><td style="padding:9px 12px;font-weight:bold;color:#0f172a;">${totalDue === 0 ? "Remaining Balance Due" : "Total Payable Balance"}</td><td style="padding:9px 12px;font-weight:bold;font-size:15px;color:${totalDue > 0 ? "#b91c1c" : "#059669"};text-align:right;">Rs. ${totalDue.toLocaleString("en-IN")}${totalDue === 0 ? " (Paid)" : ""}</td></tr>
        </table>
      </div>
      <div style="background:#f1f5f9;padding:10px 20px;font-size:11px;color:#64748b;text-align:center;">
        ${escapeHtml(pgName)} Management Portal
      </div>
    </div>
  `.trim();

  const mailtoUrl = buildMailtoUrl(recipient?.email || "", subject, cleanPlainText);
  return { subject, html, text: cleanPlainText, mailtoUrl };
}

function buildBrandedAlertEmail({
  pgName = "The Elite Stay PG",
  title = "Portal Update",
  message = "",
  billingMonth = "",
  portalUrl = "https://management-project-gold.vercel.app/",
  recipientEmail = "theelitestaypghostel@gmail.com",
}) {
  const cleanTitle = String(title || "Portal Update").trim();
  const cleanPlainText = stripMarkdownStars(message);
  const formattedMsgHtml = formatMessageToHtml(message);
  const subject = `${pgName} — ${cleanTitle}${billingMonth ? ` (${billingMonth})` : ""}`;
  const sentIst = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  const html = `
    <div style="font-family:'Plus Jakarta Sans',Arial,Helvetica,sans-serif;max-width:580px;margin:0 auto;border:1px solid #d1fae5;border-radius:16px;overflow:hidden;background:#ffffff;box-shadow:0 8px 24px rgba(15,138,95,0.12);">
      <div style="background:linear-gradient(135deg,#0f8a5f 0%,#0b2c5e 100%);color:#ffffff;padding:22px 24px;">
        <div style="display:inline-block;background:rgba(255,255,255,0.18);border:1px solid rgba(255,255,255,0.3);padding:4px 10px;border-radius:999px;font-size:10px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;">
          Portal Notification
        </div>
        <div style="font-size:21px;font-weight:800;margin-top:8px;letter-spacing:-0.2px;">${escapeHtml(pgName)}</div>
        <div style="font-size:12px;opacity:0.88;margin-top:2px;">Management Portal • Official Update</div>
      </div>

      <div style="padding:22px 24px;background:#fcfbf8;color:#14181f;">
        <div style="font-size:16px;font-weight:800;color:#0b2c5e;margin-bottom:10px;">${escapeHtml(cleanTitle)}</div>
        <div style="background:#ffffff;border:1px solid #e2e8f0;border-left:4px solid #0f8a5f;border-radius:10px;padding:15px 16px;font-size:14px;line-height:1.6;color:#1e293b;">
          ${formattedMsgHtml}
        </div>

        <table style="width:100%;margin-top:16px;border-collapse:collapse;font-size:12px;color:#475569;">
          ${billingMonth ? `<tr><td style="padding:5px 0;"><strong>Period:</strong></td><td style="padding:5px 0;text-align:right;">${escapeHtml(billingMonth)}</td></tr>` : ""}
          <tr><td style="padding:5px 0;"><strong>Sent At (IST):</strong></td><td style="padding:5px 0;text-align:right;">${escapeHtml(sentIst)}</td></tr>
        </table>

        <div style="text-align:center;margin-top:20px;">
          <a href="${escapeHtml(portalUrl)}" target="_blank" style="display:inline-block;background:linear-gradient(135deg,#16a36e,#0a6847);color:#ffffff;text-decoration:none;font-weight:700;font-size:13px;padding:11px 24px;border-radius:999px;">
            Open ${escapeHtml(pgName)} Portal →
          </a>
        </div>
      </div>

      <div style="background:#0b2c5e;color:#cbd5e1;padding:12px 20px;font-size:11px;text-align:center;">
        © ${escapeHtml(pgName)} • Automated Notification Service
      </div>
    </div>
  `.trim();

  const text = `${pgName} — ${cleanTitle}\n${billingMonth ? `Month: ${billingMonth}\n` : ""}Sent: ${sentIst}\n\n${cleanPlainText}\n\nPortal: ${portalUrl}`;
  const mailtoUrl = buildMailtoUrl(recipientEmail, subject, text);
  return { subject, html, text, mailtoUrl };
}

async function dispatchBrevoEmails({ apiKey, senderEmail, jobs, pgName }) {
  const outcomes = new Map();
  let sentCount = 0;

  if (!senderEmail) {
    for (const j of jobs) outcomes.set(j.key, { sent: false, reason: "missing_sender_email" });
    return { sentCount: 0, outcomes };
  }

  for (let i = 0; i < jobs.length; i += 10) {
    const chunk = jobs.slice(i, i + 10);
    await Promise.allSettled(
      chunk.map(async (j) => {
        try {
          const res = await fetch("https://api.brevo.com/v3/smtp/email", {
            method: "POST",
            headers: {
              "api-key": apiKey,
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({
              sender: { name: pgName || "The Elite Stay PG", email: senderEmail },
              to: [{ email: j.to, name: j.name || "Resident" }],
              subject: j.subject,
              htmlContent: j.html,
              textContent: j.text,
            }),
          });
          if (res.ok) {
            sentCount += 1;
            outcomes.set(j.key, { sent: true, reason: "sent_brevo" });
          } else {
            const errJson = await res.json().catch(() => ({}));
            outcomes.set(j.key, { sent: false, reason: errJson?.message || `brevo_http_${res.status}` });
          }
        } catch (err) {
          outcomes.set(j.key, { sent: false, reason: err?.message || "brevo_network_error" });
        }
      })
    );
  }
  return { sentCount, outcomes };
}

async function dispatchResendEmails({ fromHeader, jobs }) {
  const outcomes = new Map();
  let sentCount = 0;

  for (let i = 0; i < jobs.length; i += 50) {
    const chunk = jobs.slice(i, i + 50);
    try {
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          chunk.map((j) => ({
            from: fromHeader,
            to: [j.to],
            subject: j.subject,
            html: j.html,
            text: j.text,
          }))
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        for (const j of chunk) {
          sentCount += 1;
          outcomes.set(j.key, { sent: true, reason: "sent_resend" });
        }
      } else {
        const msg = data?.message || `resend_http_${res.status}`;
        for (const j of chunk) outcomes.set(j.key, { sent: false, reason: msg });
      }
    } catch (err) {
      for (const j of chunk) outcomes.set(j.key, { sent: false, reason: err?.message || "resend_network_error" });
    }
  }
  return { sentCount, outcomes };
}

async function dispatchAppsScriptEmails({ hook, jobs, pgName }) {
  const outcomes = new Map();
  let sentCount = 0;
  let quotaLeft = null;

  for (let i = 0; i < jobs.length; i += 25) {
    const chunk = jobs.slice(i, i + 25);
    try {
      const res = await fetch(hook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_emails",
          emails: chunk.map((j) => ({
            to: j.to,
            subject: j.subject,
            html: j.html,
            text: j.text,
            senderName: pgName || "The Elite Stay PG",
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (typeof data?.quotaLeft === "number") quotaLeft = data.quotaLeft;

      if (res.ok && data?.ok) {
        const errorMap = new Map(
          (data.errors || []).map((e) => [String(e.to || "").toLowerCase(), String(e.error || "apps_script_send_failed")])
        );
        const reportedSent = Number(data.sent || 0);
        for (const j of chunk) {
          const errMsg = errorMap.get(j.to.toLowerCase());
          if (errMsg) {
            outcomes.set(j.key, { sent: false, reason: errMsg });
          } else if (reportedSent === 0) {
            outcomes.set(j.key, { sent: false, reason: "apps_script_returned_0_sent" });
          } else {
            sentCount += 1;
            outcomes.set(j.key, { sent: true, reason: "sent_apps_script" });
          }
        }
      } else {
        const reason = data?.error || `apps_script_http_${res.status}`;
        for (const j of chunk) outcomes.set(j.key, { sent: false, reason });
      }
    } catch (err) {
      for (const j of chunk) outcomes.set(j.key, { sent: false, reason: err?.message || "apps_script_network_error" });
    }
  }
  return { sentCount, quotaLeft, outcomes };
}

/**
 * Sends bulk personalized emails via Brevo (300/day free), Resend (100/day free),
 * or Google Apps Script Gmail webhook (100/day free) with automatic fallback to Apps Script
 * if Brevo/Resend rejects an unrecognized cloud IP.
 */
async function sendBulkPaymentEmails({ jobs, settings, pgName }) {
  const status = getEmailProviderStatus(settings);
  const outcomes = new Map();

  if (!status.configured || !jobs.length) {
    for (const j of jobs) {
      outcomes.set(j.key, { sent: false, reason: "provider_not_configured" });
    }
    return { status, sentCount: 0, quotaLeft: null, fallbackUsed: null, primaryError: "", outcomes };
  }

  const hook = String(process.env.EMAIL_WEBHOOK_URL || settings?.google_backup_webhook || "").trim();
  const hasAppsScriptHook = Boolean(hook && /^https:\/\//i.test(hook));

  if (status.provider === "brevo") {
    const apiKey = process.env.BREVO_API_KEY || settings?.brevo_api_key || "";
    const senderEmail =
      process.env.MAIL_FROM_EMAIL ||
      settings?.mail_from_email ||
      process.env.BREVO_SENDER_EMAIL ||
      process.env.SUPABASE_ADMIN_EMAIL ||
      "";
    const brevoRes = await dispatchBrevoEmails({ apiKey, senderEmail, jobs, pgName });
    for (const [k, v] of brevoRes.outcomes.entries()) outcomes.set(k, v);

    const failedJobs = jobs.filter((j) => !brevoRes.outcomes.get(j.key)?.sent);
    let primaryError = "";
    if (failedJobs.length > 0) {
      primaryError = brevoRes.outcomes.get(failedJobs[0].key)?.reason || "brevo_failed";
    }

    if (failedJobs.length > 0 && hasAppsScriptHook) {
      const fb = await dispatchAppsScriptEmails({ hook, jobs: failedJobs, pgName });
      for (const [k, v] of fb.outcomes.entries()) outcomes.set(k, v);
      const totalSent = brevoRes.sentCount + fb.sentCount;
      return {
        status: fb.sentCount > 0
          ? { configured: true, provider: "apps_script", label: "Google Apps Script Backup Used (Brevo IP blocked)" }
          : status,
        sentCount: totalSent,
        quotaLeft: fb.quotaLeft,
        fallbackUsed: fb.sentCount > 0 ? "apps_script" : null,
        primaryError,
        outcomes,
      };
    }

    return { status, sentCount: brevoRes.sentCount, quotaLeft: null, fallbackUsed: null, primaryError, outcomes };
  }

  if (status.provider === "resend") {
    const fromEmail = process.env.MAIL_FROM_EMAIL || settings?.mail_from_email || "onboarding@resend.dev";
    const fromHeader = `${pgName || "The Elite Stay PG"} <${fromEmail}>`;
    const rRes = await dispatchResendEmails({ fromHeader, jobs });
    for (const [k, v] of rRes.outcomes.entries()) outcomes.set(k, v);

    const failedJobs = jobs.filter((j) => !rRes.outcomes.get(j.key)?.sent);
    const primaryError = failedJobs.length > 0 ? (rRes.outcomes.get(failedJobs[0].key)?.reason || "") : "";
    if (failedJobs.length > 0 && hasAppsScriptHook) {
      const fb = await dispatchAppsScriptEmails({ hook, jobs: failedJobs, pgName });
      for (const [k, v] of fb.outcomes.entries()) outcomes.set(k, v);
      return {
        status: fb.sentCount > 0
          ? { configured: true, provider: "apps_script", label: "Google Apps Script Backup Used" }
          : status,
        sentCount: rRes.sentCount + fb.sentCount,
        quotaLeft: fb.quotaLeft,
        fallbackUsed: fb.sentCount > 0 ? "apps_script" : null,
        primaryError,
        outcomes,
      };
    }
    return { status, sentCount: rRes.sentCount, quotaLeft: null, fallbackUsed: null, primaryError, outcomes };
  }

  if (status.provider === "apps_script") {
    const aRes = await dispatchAppsScriptEmails({ hook, jobs, pgName });
    return { status, sentCount: aRes.sentCount, quotaLeft: aRes.quotaLeft, fallbackUsed: null, primaryError: "", outcomes: aRes.outcomes };
  }

  return { status, sentCount: 0, quotaLeft: null, fallbackUsed: null, primaryError: "", outcomes };
}

const { getAiProviderStatus } = require("./elitemind");

function sanitizeSettingsForClient(settingsRow) {
  if (!settingsRow) return null;
  const emailProvider = getEmailProviderStatus(settingsRow);
  const aiStatus = getAiProviderStatus(settingsRow);
  const { _secretKey, ...safeAiStatus } = aiStatus;
  const { brevo_api_key: brevoKey, ai_api_key: aiKey, visitor_webhook_secret: visitorSecret, ...safe } = settingsRow;
  return {
    ...safe,
    brevo_configured: Boolean(process.env.BREVO_API_KEY || brevoKey),
    mail_from_email: String(settingsRow.mail_from_email || process.env.MAIL_FROM_EMAIL || ""),
    email_provider: emailProvider,
    ai_configured: Boolean(aiStatus.configured || aiKey),
    ai_provider: String(settingsRow.ai_provider || "auto"),
    ai_model: String(settingsRow.ai_model || aiStatus.model || "gemini-2.5-flash"),
    ai_storage_retention: String(settingsRow.ai_storage_retention || "immediate"),
    ai_provider_status: safeAiStatus,
    visitor_webhook_configured: Boolean(visitorSecret),
    visitor_form_url: String(settingsRow.visitor_form_url || "https://forms.gle/sQusQkz8KfgMtGpJ9"),
  };
}

module.exports = {
  isDummyOrInvalidEmail,
  getEmailProviderStatus,
  sanitizeSettingsForClient,
  buildPaymentEmail,
  buildBrandedAlertEmail,
  sendBulkPaymentEmails,
};
