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
  if (process.env.BREVO_API_KEY) {
    return {
      configured: true,
      provider: "brevo",
      label: "Brevo API Ready (300/day Free)",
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
    label: "Preview & mailto: Mode (Add Brevo / Resend / Apps Script URL for 1-Click Auto-Send)",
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
  const balance = Math.max(0, rent - paid);
  const penalty = Number(recipient?.penalty_amount || 0);
  const delayDays = Number(recipient?.delay_days || 0);
  const totalDue = balance + penalty;
  const dueDate = recipient?.due_date || `${recipient?.billing_month || "2026-12"}-05`;

  let subject = `${pgName} — Rent Payment Reminder (${monthLabel}) | Room ${room}`;
  let accentColor = "#0b2c5e";
  let badgeText = "PAYMENT REMINDER";

  if (templateType === "pre_month_2days") {
    subject = `${pgName} — Upcoming Month Rent Alert (${nextMonthLabel}) | Room ${room}`;
    accentColor = "#0f8a5f";
    badgeText = "NEW MONTH ALERT (2 DAYS PRIOR)";
  } else if (templateType === "penalty" || (templateType === "auto" && (penalty > 0 || delayDays > 0))) {
    subject = `${pgName} — Urgent Late Rent & Penalty Alert (${monthLabel}) | Room ${room}`;
    accentColor = "#dc2626";
    badgeText = "DELAY & LATE PENALTY NOTICE";
  } else if (templateType === "paid_receipt" || (templateType === "auto" && balance <= 0)) {
    subject = `${pgName} — Rent Paid Receipt Confirmation (${monthLabel}) | Room ${room}`;
    accentColor = "#059669";
    badgeText = "PAYMENT PAID CONFIRMATION";
  } else if (templateType === "custom") {
    subject = `${pgName} — Payment Notice (${monthLabel}) | Room ${room}`;
    accentColor = "#1d4ed8";
    badgeText = "RESIDENT NOTICE";
  }

  const formattedMessageHtml = escapeHtml(messageText).replace(/\n/g, "<br/>");
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;background:#ffffff;">
      <div style="background:${accentColor};color:#ffffff;padding:18px 22px;">
        <div style="font-size:11px;font-weight:bold;letter-spacing:1px;opacity:0.9;">${badgeText}</div>
        <div style="font-size:19px;font-weight:bold;margin-top:4px;">${escapeHtml(pgName)}</div>
      </div>
      <div style="padding:20px 22px;color:#0f172a;font-size:14px;line-height:1.55;">
        <p style="margin:0 0 14px 0;">${formattedMessageHtml}</p>
        <table style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;">
          <tr><td style="padding:8px 12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Resident &amp; Room</td><td style="padding:8px 12px;font-weight:bold;text-align:right;border-bottom:1px solid #e2e8f0;">${escapeHtml(name)} (Rm ${escapeHtml(room)})</td></tr>
          <tr><td style="padding:8px 12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Billing Month &amp; Due Date</td><td style="padding:8px 12px;font-weight:bold;text-align:right;border-bottom:1px solid #e2e8f0;">${escapeHtml(monthLabel)} • ${escapeHtml(dueDate)}</td></tr>
          <tr><td style="padding:8px 12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Monthly Rent</td><td style="padding:8px 12px;font-weight:bold;text-align:right;border-bottom:1px solid #e2e8f0;">Rs. ${rent.toLocaleString("en-IN")}</td></tr>
          <tr><td style="padding:8px 12px;color:#64748b;border-bottom:1px solid #e2e8f0;">Paid So Far</td><td style="padding:8px 12px;font-weight:bold;color:#059669;text-align:right;border-bottom:1px solid #e2e8f0;">Rs. ${paid.toLocaleString("en-IN")}</td></tr>
          ${penalty > 0 ? `<tr><td style="padding:8px 12px;color:#dc2626;border-bottom:1px solid #e2e8f0;">Late Penalty (${delayDays} days)</td><td style="padding:8px 12px;font-weight:bold;color:#dc2626;text-align:right;border-bottom:1px solid #e2e8f0;">Rs. ${penalty.toLocaleString("en-IN")}</td></tr>` : ""}
          <tr><td style="padding:9px 12px;font-weight:bold;color:#0f172a;">Total Payable Balance</td><td style="padding:9px 12px;font-weight:bold;font-size:15px;color:${totalDue > 0 ? "#dc2626" : "#059669"};text-align:right;">Rs. ${totalDue.toLocaleString("en-IN")}</td></tr>
        </table>
      </div>
      <div style="background:#f1f5f9;padding:12px 22px;font-size:11px;color:#64748b;text-align:center;">
        Sent via ${escapeHtml(pgName)} Management Portal • Please ignore if already paid.
      </div>
    </div>
  `.trim();

  const mailtoUrl = buildMailtoUrl(recipient?.email || "", subject, messageText);
  return { subject, html, text: messageText, mailtoUrl };
}

/**
 * Sends bulk personalized emails via Brevo (300/day free), Resend (100/day free),
 * or Google Apps Script Gmail webhook (100/day free) in timeout-safe chunks.
 */
async function sendBulkPaymentEmails({ jobs, settings, pgName }) {
  const status = getEmailProviderStatus(settings);
  const outcomes = new Map();

  if (!status.configured || !jobs.length) {
    for (const j of jobs) {
      outcomes.set(j.key, { sent: false, reason: "provider_not_configured" });
    }
    return { status, sentCount: 0, outcomes };
  }

  let sentCount = 0;

  if (status.provider === "brevo") {
    const senderEmail =
      process.env.MAIL_FROM_EMAIL ||
      process.env.BREVO_SENDER_EMAIL ||
      process.env.SUPABASE_ADMIN_EMAIL ||
      "";
    if (!senderEmail) {
      for (const j of jobs) outcomes.set(j.key, { sent: false, reason: "missing_sender_email" });
      return { status, sentCount: 0, outcomes };
    }

    for (let i = 0; i < jobs.length; i += 10) {
      const chunk = jobs.slice(i, i + 10);
      await Promise.allSettled(
        chunk.map(async (j) => {
          try {
            const res = await fetch("https://api.brevo.com/v3/smtp/email", {
              method: "POST",
              headers: {
                "api-key": process.env.BREVO_API_KEY,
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
    return { status, sentCount, outcomes };
  }

  if (status.provider === "resend") {
    const fromEmail = process.env.MAIL_FROM_EMAIL || "onboarding@resend.dev";
    const fromHeader = `${pgName || "The Elite Stay PG"} <${fromEmail}>`;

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
    return { status, sentCount, outcomes };
  }

  if (status.provider === "apps_script") {
    const hook = String(process.env.EMAIL_WEBHOOK_URL || settings?.google_backup_webhook || "").trim();
    for (let i = 0; i < jobs.length; i += 25) {
      const chunk = jobs.slice(i, i + 25);
      try {
        const res = await fetch(hook, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "send_emails",
            emails: chunk.map((j) => ({ to: j.to, subject: j.subject, html: j.html, text: j.text })),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.ok) {
          const errorSet = new Set((data.errors || []).map((e) => String(e.to || "").toLowerCase()));
          for (const j of chunk) {
            if (errorSet.has(j.to.toLowerCase())) {
              outcomes.set(j.key, { sent: false, reason: "apps_script_send_failed" });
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
    return { status, sentCount, outcomes };
  }

  return { status, sentCount: 0, outcomes };
}

module.exports = {
  isDummyOrInvalidEmail,
  getEmailProviderStatus,
  buildPaymentEmail,
  sendBulkPaymentEmails,
};
