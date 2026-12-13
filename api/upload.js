const { readJsonBody, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");
const { validateUploadSizeBytes } = require("../lib/uploadValidator");

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

/**
 * POST /api/upload
 * Admin uploads an image or PDF (Aadhaar Front/Back, Payment Receipt, Your ID)
 * to the private Supabase Storage bucket (`mgmt-files`).
 */
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const session = requireAuth(req, res, { adminOnly: true });
  if (!session) return;

  try {
    const body = await readJsonBody(req);
    const filename = String(body?.filename || "document").replace(/[^a-zA-Z0-9._-]/g, "_");
    const mimeType = String(body?.mimeType || "").toLowerCase();
    const folder = String(body?.folder || "docs").replace(/[^a-zA-Z0-9_-]/g, "");
    const rawBase64 = String(body?.base64Data || "");

    if (!ALLOWED_MIME.has(mimeType)) {
      return sendJson(res, 400, {
        error: "Only JPG, PNG, WEBP, GIF images or PDF files are allowed.",
      });
    }

    const cleanBase64 = rawBase64.includes(",") ? rawBase64.split(",")[1] : rawBase64;
    const buffer = Buffer.from(cleanBase64, "base64");

    const sizeCheck = validateUploadSizeBytes(buffer, { mimeType, fileName: filename });
    if (!sizeCheck.ok) {
      return sendJson(res, 400, {
        error: sizeCheck.error,
      });
    }

    const { supabase, userId } = await signInStatelessAdmin();
    const storagePath = `${userId}/${folder}/${Date.now()}-${filename}`;

    const { error: uploadErr } = await supabase.storage
      .from("mgmt-files")
      .upload(storagePath, buffer, {
        contentType: mimeType,
        upsert: true,
      });

    if (uploadErr) {
      return sendJson(res, 500, { error: uploadErr.message });
    }

    return sendJson(res, 201, {
      ok: true,
      storagePath,
      url: `/api/file?path=${encodeURIComponent(storagePath)}`,
    });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Upload failed." });
  }
};
