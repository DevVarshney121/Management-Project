const { getQuery, readJsonBody, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");
const { fetchStorageStatsSafe } = require("../lib/elitemind");

const MAX_AI_FILE_BYTES = 4 * 1024 * 1024; // 4 MB

/**
 * /api/storage
 * Admin-only Supabase Free-Tier Storage Monitor & AI-Generated File Manager
 * GET    -> Returns live File Storage (vs 1 GB free) & Postgres DB (vs 500 MB free) + AI files list
 * POST   -> Uploads AI-generated PDF or PNG chart directly into `mgmt-files` Storage bucket
 * PATCH  -> Restores soft-trashed AI file back to active status
 * DELETE -> Moves to trash or permanently removes file from Storage according to retention policy
 */
module.exports = async function handler(req, res) {
  try {
    const session = requireAuth(req, res, { adminOnly: true });
    if (!session) return;

    const { supabase, userId } = await signInStatelessAdmin();

    const getSettingsRetention = async () => {
      const { data } = await supabase
        .from("mgmt_settings")
        .select("ai_storage_retention")
        .eq("owner_id", userId)
        .maybeSingle();
      return data?.ai_storage_retention === "trash_7d" ? "trash_7d" : "immediate";
    };

    if (req.method === "GET") {
      const [stats, filesRes, retentionPolicy] = await Promise.all([
        fetchStorageStatsSafe(supabase, userId),
        supabase
          .from("mgmt_ai_files")
          .select("*")
          .eq("owner_id", userId)
          .order("created_at", { ascending: false })
          .limit(100),
        getSettingsRetention(),
      ]);

      if (filesRes.error) {
        return sendJson(res, 500, { error: filesRes.error.message });
      }

      const aiFiles = (filesRes.data || []).map((f) => ({
        ...f,
        view_url: `/api/file?path=${encodeURIComponent(f.storage_path)}`,
        download_url: `/api/file?path=${encodeURIComponent(f.storage_path)}&download=1`,
      }));

      return sendJson(res, 200, {
        ok: true,
        retentionPolicy,
        storageStats: stats,
        aiFiles,
      });
    }

    if (req.method === "POST") {
      const body = await readJsonBody(req);
      const fileType = body?.fileType === "png" ? "png" : body?.fileType === "pdf" ? "pdf" : null;
      if (!fileType) {
        return sendJson(res, 400, { error: "Invalid fileType. Only 'pdf' or 'png' allowed." });
      }

      const billingMonth = /^\d{4}-\d{2}$/.test(String(body?.billingMonth || "").trim())
        ? String(body.billingMonth).trim()
        : "2026-12";
      const title = String(body?.title || `EliteMind ${fileType.toUpperCase()} Report`).trim().slice(0, 120);
      const rawName = String(body?.fileName || `elitemind-report.${fileType}`).replace(/[^a-zA-Z0-9._-]/g, "_");
      const fileName = rawName.toLowerCase().endsWith(`.${fileType}`) ? rawName : `${rawName}.${fileType}`;

      const rawBase64 = String(body?.base64Data || "");
      if (!rawBase64 || (!rawBase64.includes("base64,") && !/^[A-Za-z0-9+/=\s]+$/.test(rawBase64.slice(0, 100)))) {
        return sendJson(res, 400, { error: "Invalid base64 payload." });
      }
      if (rawBase64.includes("base64,")) {
        const mimePrefix = rawBase64.split("base64,")[0].toLowerCase();
        const expectedMime = fileType === "pdf" ? "application/pdf" : "image/png";
        if (!mimePrefix.includes(expectedMime) && !mimePrefix.includes("application/octet-stream")) {
          return sendJson(res, 400, { error: `Payload MIME does not match ${fileType}.` });
        }
      }

      const cleanBase64 = rawBase64.includes(",") ? rawBase64.split(",")[1] : rawBase64;
      const buffer = Buffer.from(cleanBase64, "base64");
      if (!buffer.length || buffer.length > MAX_AI_FILE_BYTES) {
        return sendJson(res, 400, { error: "File is empty or exceeds 4 MB limit." });
      }

      // Magic header verification for safety
      if (fileType === "pdf" && buffer.slice(0, 4).toString("utf8") !== "%PDF") {
        return sendJson(res, 400, { error: "Invalid PDF file header." });
      }
      if (fileType === "png" && !(buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47)) {
        return sendJson(res, 400, { error: "Invalid PNG image header." });
      }

      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const safeUniqueName = `${stamp}-${fileName}`;
      const storagePath = `${userId}/ai-generated/${billingMonth}/${safeUniqueName}`;
      const contentType = fileType === "pdf" ? "application/pdf" : "image/png";

      const { error: uploadErr } = await supabase.storage
        .from("mgmt-files")
        .upload(storagePath, buffer, { contentType, upsert: true });

      if (uploadErr) {
        return sendJson(res, 500, { error: `Storage upload failed: ${uploadErr.message}` });
      }

      const { data: savedRow, error: dbErr } = await supabase
        .from("mgmt_ai_files")
        .insert({
          owner_id: userId,
          billing_month: billingMonth,
          title,
          file_name: safeUniqueName,
          file_type: fileType,
          storage_path: storagePath,
          size_bytes: buffer.length,
          status: "active",
        })
        .select("*")
        .single();

      if (dbErr) {
        await supabase.storage.from("mgmt-files").remove([storagePath]);
        return sendJson(res, 500, { error: dbErr.message });
      }

      const storageStats = await fetchStorageStatsSafe(supabase, userId);
      return sendJson(res, 201, {
        ok: true,
        file: {
          ...savedRow,
          view_url: `/api/file?path=${encodeURIComponent(storagePath)}`,
          download_url: `/api/file?path=${encodeURIComponent(storagePath)}&download=1`,
        },
        storageStats,
      });
    }

    if (req.method === "PATCH") {
      const body = await readJsonBody(req);
      const id = Number(body?.id);
      if (!id) return sendJson(res, 400, { error: "Missing file ID." });

      if (body?.action === "restore") {
        const { data: updated, error: uErr } = await supabase
          .from("mgmt_ai_files")
          .update({ status: "active", deleted_at: null })
          .eq("id", id)
          .eq("owner_id", userId)
          .select("*")
          .maybeSingle();

        if (uErr) return sendJson(res, 500, { error: uErr.message });
        if (!updated) return sendJson(res, 404, { error: "File not found." });
        const storageStats = await fetchStorageStatsSafe(supabase, userId);
        return sendJson(res, 200, { ok: true, file: updated, storageStats });
      }

      return sendJson(res, 400, { error: "Unsupported action." });
    }

    if (req.method === "DELETE") {
      const query = getQuery(req);
      const emptyTrash = query.get("empty_trash") === "1";

      if (emptyTrash) {
        const { data: trashed, error: tErr } = await supabase
          .from("mgmt_ai_files")
          .select("id, storage_path")
          .eq("owner_id", userId)
          .eq("status", "trashed");

        if (tErr) return sendJson(res, 500, { error: tErr.message });

        const paths = (trashed || []).map((x) => x.storage_path).filter(Boolean);
        if (paths.length > 0) {
          const { error: remErr } = await supabase.storage.from("mgmt-files").remove(paths);
          if (remErr) return sendJson(res, 500, { error: remErr.message });
        }

        const { error: delAllErr } = await supabase
          .from("mgmt_ai_files")
          .delete()
          .eq("owner_id", userId)
          .eq("status", "trashed");

        if (delAllErr) return sendJson(res, 500, { error: delAllErr.message });
        const storageStats = await fetchStorageStatsSafe(supabase, userId);
        return sendJson(res, 200, { ok: true, purgedCount: (trashed || []).length, storageStats });
      }

      const id = Number(query.get("id"));
      if (!id) return sendJson(res, 400, { error: "Missing file ID." });

      const forcePermanent = query.get("permanent") === "1";
      const forceTrash = query.get("trash") === "1";
      const retentionPolicy = await getSettingsRetention();

      const { data: existing, error: fErr } = await supabase
        .from("mgmt_ai_files")
        .select("*")
        .eq("id", id)
        .eq("owner_id", userId)
        .maybeSingle();

      if (fErr) return sendJson(res, 500, { error: fErr.message });
      if (!existing) return sendJson(res, 404, { error: "Generated file not found." });

      // Already in trash, OR retention is immediate (unless explicit soft-trash requested) -> permanently remove from Supabase Storage
      const shouldPurgeNow = forcePermanent || existing.status === "trashed" || (retentionPolicy === "immediate" && !forceTrash);

      if (shouldPurgeNow) {
        if (existing.storage_path) {
          const { error: remErr } = await supabase.storage.from("mgmt-files").remove([existing.storage_path]);
          if (remErr) {
            return sendJson(res, 500, { error: `Failed to remove object from Storage: ${remErr.message}` });
          }
        }
        const { error: delErr } = await supabase
          .from("mgmt_ai_files")
          .delete()
          .eq("id", id)
          .eq("owner_id", userId);

        if (delErr) return sendJson(res, 500, { error: delErr.message });
        const storageStats = await fetchStorageStatsSafe(supabase, userId);
        return sendJson(res, 200, { ok: true, actionTaken: "permanently_deleted", deletedId: id, storageStats });
      }

      // Move to Trash according to trash_7d retention policy
      const { data: trashedRow, error: uErr } = await supabase
        .from("mgmt_ai_files")
        .update({ status: "trashed", deleted_at: new Date().toISOString() })
        .eq("id", id)
        .eq("owner_id", userId)
        .select("*")
        .single();

      if (uErr) return sendJson(res, 500, { error: uErr.message });
      const storageStats = await fetchStorageStatsSafe(supabase, userId);
      return sendJson(res, 200, { ok: true, actionTaken: "moved_to_trash", file: trashedRow, storageStats });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Storage operation failed." });
  }
};
