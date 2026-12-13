const fs = require("node:fs");
const path = require("node:path");
const { createClient } = require("@supabase/supabase-js");

let envLoaded = false;

/**
 * Loads .env.local automatically when running locally with node server.js.
 */
function loadLocalEnv() {
  if (envLoaded) return;
  envLoaded = true;

  const envPath = path.join(__dirname, "..", ".env.local");
  if (!fs.existsSync(envPath)) return;

  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

let cachedAdminSession = null;
let inFlightAdminLogin = null;

/**
 * Connects cleanly to Supabase using the server-side admin account.
 * Caches the short-lived JWT in memory so warm serverless/local requests skip
 * redundant signInWithPassword round-trips (eliminates ~400ms latency & auth rate limits).
 * Never exposes Supabase keys or passwords to the browser.
 */
async function signInStatelessAdmin() {
  loadLocalEnv();

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  const email = process.env.SUPABASE_ADMIN_EMAIL;
  const password = process.env.SUPABASE_ADMIN_PASSWORD;

  if (!supabaseUrl || !supabaseKey || !email || !password) {
    throw new Error("Missing Supabase environment variables in .env.local or Vercel.");
  }

  const now = Date.now();
  if (cachedAdminSession && now < cachedAdminSession.expiresAt - 120_000) {
    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${cachedAdminSession.accessToken}` } },
    });
    return { supabase, userId: cachedAdminSession.userId };
  }

  if (!inFlightAdminLogin) {
    inFlightAdminLogin = (async () => {
      try {
        const authClient = createClient(supabaseUrl, supabaseKey, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });
        const { data, error } = await authClient.auth.signInWithPassword({ email, password });
        if (error || !data?.user || !data?.session?.access_token) {
          cachedAdminSession = null;
          throw new Error(error?.message || "Supabase admin authentication failed.");
        }
        const expiresInMs = Number(data.session.expires_in || 3600) * 1000;
        cachedAdminSession = {
          accessToken: data.session.access_token,
          userId: data.user.id,
          expiresAt: Date.now() + expiresInMs,
        };
        return cachedAdminSession;
      } finally {
        inFlightAdminLogin = null;
      }
    })();
  }

  const sess = await inFlightAdminLogin;
  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${sess.accessToken}` } },
  });
  return { supabase, userId: sess.userId };
}

/**
 * Sends a 6-digit OTP to the owner's mobile number (8006234586) via whichever
 * SMS / WhatsApp API provider is configured in environment variables.
 */
async function sendOtpToOwnerPhone(ownerPhone, otp) {
  loadLocalEnv();
  const tenDigit = String(ownerPhone || "").slice(-10);

  if (process.env.FAST2SMS_API_KEY) {
    const res = await fetch("https://www.fast2sms.com/dev/bulkV2", {
      method: "POST",
      headers: {
        authorization: process.env.FAST2SMS_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        route: "q",
        message: `The Elite Stay PG Management Password Reset OTP: ${otp}. Valid for 5 minutes.`,
        language: "english",
        flash: 0,
        numbers: tenDigit,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.return === false) {
      throw new Error(data?.message?.[0] || data?.message || "Fast2SMS delivery failed.");
    }
    return "SMS (Fast2SMS)";
  }

  if (
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER
  ) {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");
    const body = new URLSearchParams({
      To: `+${ownerPhone}`,
      From: process.env.TWILIO_FROM_NUMBER,
      Body: `The Elite Stay PG Management Password Reset OTP: ${otp}. Valid for 5 minutes.`,
    });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.message || "Twilio SMS delivery failed.");
    }
    return "SMS (Twilio)";
  }

  if (process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
    const templateName = process.env.WHATSAPP_OTP_TEMPLATE || "pin_reset_otp";
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_CLOUD_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: ownerPhone,
          type: "template",
          template: {
            name: templateName,
            language: { code: "en" },
            components: [
              {
                type: "body",
                parameters: [{ type: "text", text: otp }],
              },
            ],
          },
        }),
      }
    );
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || "WhatsApp Cloud API delivery failed.");
    }
    return "WhatsApp Cloud API";
  }

  return null;
}

/**
 * Optional server-side WhatsApp Cloud API notification sender (for automatic alerts).
 * If WHATSAPP_CLOUD_TOKEN is not set, frontend still provides 1-tap WhatsApp Web / App links!
 */
async function sendCloudWhatsAppMessage(toPhone, textMessage) {
  loadLocalEnv();
  if (!toPhone || !process.env.WHATSAPP_CLOUD_TOKEN || !process.env.WHATSAPP_PHONE_NUMBER_ID) {
    return { sent: false, reason: "cloud_not_configured" };
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_CLOUD_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: toPhone,
          type: "text",
          text: { body: textMessage },
        }),
      }
    );
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return { sent: false, reason: errData?.error?.message || "send_failed" };
    }
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err?.message || "network_error" };
  }
}

module.exports = {
  loadLocalEnv,
  signInStatelessAdmin,
  sendOtpToOwnerPhone,
  sendCloudWhatsAppMessage,
};
