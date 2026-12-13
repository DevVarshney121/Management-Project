const MAX_UPLOAD_BYTES = 200 * 1024; // 204,800 bytes (Exact 200 KB limit)

const IMAGE_LIMIT_ERROR =
  "Image size 200 KB se zyada nahi honi chahiye. Please 200 KB ya usse chhoti image upload karein.";
const PDF_LIMIT_ERROR =
  "PDF size 200 KB se zyada nahi honi chahiye. Please 200 KB ya usse chhoti PDF upload karein.";

function isPdfUpload({ mimeType = "", fileName = "", buffer = null } = {}) {
  const m = String(mimeType || "").toLowerCase();
  const fn = String(fileName || "").toLowerCase();
  if (m === "application/pdf" || fn.endsWith(".pdf")) return true;
  if (buffer && buffer.length >= 4 && buffer.slice(0, 4).toString("utf8") === "%PDF") return true;
  return false;
}

/**
 * Validates uploaded image or PDF buffer against the strict 200 KB (204,800 bytes) limit.
 * Exactly 204,800 bytes is allowed; 204,801+ bytes is rejected.
 */
function validateUploadSizeBytes(buffer, { mimeType = "", fileName = "" } = {}) {
  if (!buffer || !buffer.length) {
    return { ok: false, error: "Selected file is empty." };
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    const isPdf = isPdfUpload({ mimeType, fileName, buffer });
    return {
      ok: false,
      error: isPdf ? PDF_LIMIT_ERROR : IMAGE_LIMIT_ERROR,
    };
  }
  return { ok: true };
}

module.exports = {
  MAX_UPLOAD_BYTES,
  IMAGE_LIMIT_ERROR,
  PDF_LIMIT_ERROR,
  validateUploadSizeBytes,
};
