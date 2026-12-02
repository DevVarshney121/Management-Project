const crypto = require("node:crypto");
const { readJsonBody, sendJson } = require("../../lib/http");
const {
  cleanPhoneNumber,
  hashSecret,
  normalizeDob,
  verifySecretHash,
} = require("../../lib/auth");
const { sendOtpToOwnerPhone, signInStatelessAdmin } = require("../../lib/supabase");

function getResetSecret() {
  return process.env.SESSION_SECRET || `${process.env.SUPABASE_ADMIN_PASSWORD || "elite"}-reset`;
}

function createResetToken(userId, method) {
  const payload = {
    userId,
    method,
    exp: Date.now() + 5 * 60 * 1000, // 5-minute reset window
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getResetSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyResetToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  const expectedSig = crypto
    .createHmac("sha256", getResetSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!payload?.exp || Date.now() >= payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * POST /api/auth/forgot-password
 * Two verification options:
 * 1) Date of Birth verification (05-06-2006)
 * 2) Mobile OTP verification (8006234586)
 */
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  try {
    const body = await readJsonBody(req);
    const action = String(body?.action || "").trim();
    const { supabase, userId } = await signInStatelessAdmin();

    const { data: settings, error: settingsErr } = await supabase
      .from("mgmt_settings")
      .select("owner_phone, owner_dob_hash, admin_password_hash, client_password_hash, otp_hash, otp_expires_at, otp_attempts")
      .eq("owner_id", userId)
      .maybeSingle();

    if (settingsErr) {
      return sendJson(res, 500, { error: settingsErr.message });
    }

    const configuredPhone = cleanPhoneNumber(
      process.env.OWNER_PHONE || settings?.owner_phone || "918006234586"
    );

    // 1. Verify via Date of Birth (05-06-2006)
    if (action === "verify_dob") {
      const normalized = normalizeDob(body?.dob);
      if (!normalized) {
        return sendJson(res, 400, { error: "Please enter Date of Birth (DD-MM-YYYY)." });
      }

      const activeDobHash =
        settings?.owner_dob_hash || hashSecret(process.env.OWNER_DOB || "05-06-2006");

      if (!verifySecretHash(normalized, activeDobHash)) {
        return sendJson(res, 403, { error: "Date of Birth does not match owner record." });
      }

      const resetToken = createResetToken(userId, "dob");
      return sendJson(res, 200, {
        ok: true,
        resetToken,
        message: "Date of Birth verified! Choose a password to update below.",
      });
    }

    // 2. Send 6-digit OTP to registered owner number (8006234586)
    if (action === "send_otp") {
      const inputPhone = cleanPhoneNumber(body?.phone);
      if (!inputPhone || inputPhone.slice(-10) !== configuredPhone.slice(-10)) {
        return sendJson(res, 403, {
          error: "OTPs can only be sent to the registered owner number (8006234586).",
        });
      }

      const otp = String(crypto.randomInt(100000, 1000000));
      const channel = await sendOtpToOwnerPhone(configuredPhone, otp);

      if (!channel) {
        return sendJson(res, 400, {
          providerMissing: true,
          error:
            "Live SMS OTP key (FAST2SMS_API_KEY / Twilio) is not set yet. You can reset immediately using the Date of Birth option!",
        });
      }

      const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
      const { error: updateErr } = await supabase
        .from("mgmt_settings")
        .update({
          otp_hash: hashSecret(otp),
          otp_expires_at: expiresAt,
          otp_attempts: 0,
          updated_at: new Date().toISOString(),
        })
        .eq("owner_id", userId);

      if (updateErr) {
        return sendJson(res, 500, { error: updateErr.message });
      }

      return sendJson(res, 200, {
        ok: true,
        message: `6-digit OTP sent to +${configuredPhone.slice(0, 2)} ******${configuredPhone.slice(-4)} via ${channel}.`,
      });
    }

    // 3. Verify 6-digit OTP
    if (action === "verify_otp") {
      const otp = String(body?.otp || "").trim();
      if (!/^\d{6}$/.test(otp)) {
        return sendJson(res, 400, { error: "Please enter the 6-digit OTP." });
      }

      if (!settings?.otp_hash || !settings?.otp_expires_at) {
        return sendJson(res, 400, { error: "Please send an OTP first." });
      }
      if (new Date(settings.otp_expires_at).getTime() < Date.now()) {
        return sendJson(res, 400, { error: "OTP has expired. Please request a new OTP." });
      }
      if ((settings.otp_attempts || 0) >= 5) {
        return sendJson(res, 429, { error: "Too many wrong OTP attempts. Request a new OTP." });
      }

      if (!verifySecretHash(otp, settings.otp_hash)) {
        await supabase
          .from("mgmt_settings")
          .update({ otp_attempts: (settings.otp_attempts || 0) + 1 })
          .eq("owner_id", userId);
        return sendJson(res, 401, { error: "Incorrect OTP. Please check and try again." });
      }

      await supabase
        .from("mgmt_settings")
        .update({ otp_hash: null, otp_expires_at: null, otp_attempts: 0 })
        .eq("owner_id", userId);

      const resetToken = createResetToken(userId, "otp");
      return sendJson(res, 200, {
        ok: true,
        resetToken,
        message: "OTP verified! Set your new password below.",
      });
    }

    // 4. Complete password reset after DOB or OTP verification
    if (action === "reset_password") {
      const tokenData = verifyResetToken(body?.resetToken);
      if (!tokenData || tokenData.userId !== userId) {
        return sendJson(res, 401, {
          error: "Verification expired. Please verify DOB or OTP again.",
        });
      }

      const targetRole = body?.targetRole === "client" ? "client" : "admin";
      const newPassword = String(body?.newPassword || "").trim();
      if (newPassword.length < 4) {
        return sendJson(res, 400, {
          error: "New password must be at least 4 characters long.",
        });
      }

      const newHash = hashSecret(newPassword);
      const otherHash =
        targetRole === "admin"
          ? settings?.client_password_hash || hashSecret(process.env.CLIENT_PASSWORD || "client123")
          : settings?.admin_password_hash || hashSecret(process.env.ADMIN_PASSWORD || "admin123");

      if (newHash === otherHash) {
        return sendJson(res, 400, {
          error: "Admin and Client passwords must be different so the login screen knows which mode to open.",
        });
      }

      const updateFields =
        targetRole === "admin"
          ? { admin_password_hash: newHash, updated_at: new Date().toISOString() }
          : { client_password_hash: newHash, updated_at: new Date().toISOString() };

      const { error: saveErr } = await supabase
        .from("mgmt_settings")
        .update(updateFields)
        .eq("owner_id", userId);

      if (saveErr) {
        return sendJson(res, 500, { error: saveErr.message });
      }

      return sendJson(res, 200, {
        ok: true,
        message: `${targetRole === "admin" ? "Admin" : "Client"} password updated successfully! You can now log in.`,
      });
    }

    return sendJson(res, 400, { error: "Invalid recovery action." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Password recovery failed." });
  }
};
