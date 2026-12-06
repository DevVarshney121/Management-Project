const path = require("node:path");
const { getQuery, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");

const MIME_BY_EXT = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};

/**
 * GET /api/file?path=...&download=1
 * Authenticated proxy to stream private Supabase Storage documents (IDs, Receipts, Backup PDFs).
 */
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const session = requireAuth(req, res);
  if (!session) return;

  try {
    const query = getQuery(req);
    const filePath = String(query.get("path") || "").trim();
    const download = query.get("download") === "1";

    if (!filePath || filePath.includes("..") || !filePath.startsWith(`${session.userId}/`)) {
      return sendJson(res, 403, { error: "Access denied for requested file path." });
    }

    // Monthly PDF backups and AI-generated financial files are strictly Admin-only
    const isBackupFile = filePath.startsWith(`${session.userId}/backups/`);
    const isAiFile = filePath.startsWith(`${session.userId}/ai-generated/`);
    if ((isBackupFile || isAiFile) && session.role !== "admin") {
      return sendJson(res, 403, { error: "Only Admin can download PDF reports, AI exports, and backups." });
    }

    const { supabase } = await signInStatelessAdmin();
    const { data, error } = await supabase.storage.from("mgmt-files").download(filePath);

    if (error || !data) {
      return sendJson(res, 404, { error: error?.message || "File not found." });
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_BY_EXT[ext] || data.type || "application/octet-stream";
    const fileName = path.basename(filePath);
    const buffer = Buffer.from(await data.arrayBuffer());

    res.statusCode = 200;
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Length", buffer.length);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader(
      "Content-Disposition",
      `${download ? "attachment" : "inline"}; filename="${fileName.replace(/"/g, "")}"`
    );
    res.end(buffer);
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Could not load file." });
  }
};
