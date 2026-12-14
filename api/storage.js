const { getQuery, readJsonBody, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");
const { fetchStorageStatsSafe } = require("../lib/elitemind");
const { validateUploadSizeBytes } = require("../lib/uploadValidator");

const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB (AI/system reports)
const ALLOWED_IMAGE_MIME = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"]);
const ALLOWED_PERIOD_TYPES = new Set(["daily", "weekly", "monthly"]);

function computeWeekFromDate(dateStr) {
  const m = String(dateStr || "").match(/^\d{4}-\d{2}-(\d{2})$/);
  if (!m) return 1;
  const day = Number(m[1]);
  if (day <= 7) return 1;
  if (day <= 14) return 2;
  if (day <= 21) return 3;
  return 4;
}

function validateMagicBytes(buffer, kind, mimeType = "") {
  if (!buffer || !buffer.length) return false;
  if (kind === "pdf") {
    return buffer.slice(0, 4).toString("utf8") === "%PDF";
  }
  const m = String(mimeType || "").toLowerCase();
  if (m.includes("png")) return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  if (m.includes("jpeg") || m.includes("jpg")) return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (m.includes("gif")) return buffer.slice(0, 4).toString("utf8") === "GIF8";
  if (m.includes("webp")) return buffer.slice(0, 4).toString("utf8") === "RIFF" && buffer.slice(8, 12).toString("utf8") === "WEBP";
  return (
    (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) ||
    (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) ||
    buffer.slice(0, 4).toString("utf8") === "GIF8" ||
    (buffer.slice(0, 4).toString("utf8") === "RIFF" && buffer.slice(8, 12).toString("utf8") === "WEBP")
  );
}

/**
 * /api/storage
 * 1) Default scope (Admin only): Supabase Free-Tier Storage Monitor & AI-Generated Files
 * 2) scope=showcase:
 *    - GET  -> Both Admin & Client (Owner Showcase): Daily / Weekly / Monthly PG Photos & PDFs
 *    - POST / PATCH / DELETE -> Admin only
 */
module.exports = async function handler(req, res) {
  try {
    const query = getQuery(req);
    const scopeParam = query.get("scope") || "";

    // GET scope=showcase is readable by both Admin and Client (Owner presentation view)
    if (req.method === "GET" && scopeParam === "showcase") {
      const session = requireAuth(req, res);
      if (!session) return;

      const month = String(query.get("month") || "").trim();
      const includePortal = query.get("includePortal") === "1" && session.role === "admin";
      const { supabase, userId } = await signInStatelessAdmin();

      let q = supabase
        .from("mgmt_showcase_items")
        .select("*")
        .eq("owner_id", userId)
        .order("entry_date", { ascending: false })
        .order("id", { ascending: false })
        .limit(500);

      if (month && month !== "all" && /^\d{4}-\d{2}$/.test(month)) {
        q = q.eq("billing_month", month);
      }

      const { data: rows, error } = await q;
      if (error) return sendJson(res, 500, { error: error.message });

      const storagePaths = Array.from(new Set((rows || []).map((r) => r.storage_path).filter(Boolean)));
      const signedMap = {};
      if (storagePaths.length > 0) {
        const { data: signedList } = await supabase.storage
          .from("mgmt-files")
          .createSignedUrls(storagePaths, 3600);
        for (const s of signedList || []) {
          if (s?.path && s?.signedUrl) signedMap[s.path] = s.signedUrl;
        }
      }

      const items = (rows || []).map((it) => {
        const proxyView = `/api/file?path=${encodeURIComponent(it.storage_path)}`;
        return {
          ...it,
          source: "showcase",
          view_url: signedMap[it.storage_path] || proxyView,
          fallback_url: proxyView,
          download_url: `${proxyView}&download=1`,
        };
      });

      let portalItems = [];
      if (includePortal) {
        let bQ = supabase
          .from("mgmt_pdf_backups")
          .select("id, module, billing_month, file_name, storage_path, trigger_event, created_at")
          .eq("owner_id", userId)
          .order("created_at", { ascending: false })
          .limit(80);
        let aQ = supabase
          .from("mgmt_ai_files")
          .select("id, billing_month, title, file_name, file_type, storage_path, size_bytes, created_at")
          .eq("owner_id", userId)
          .eq("status", "active")
          .order("created_at", { ascending: false })
          .limit(50);
        let eQ = supabase
          .from("mgmt_expenses")
          .select("id, billing_month, expense_date, week_number, submitted_by, total_amount, receipt_url, notes, created_at")
          .eq("owner_id", userId)
          .neq("receipt_url", "")
          .order("expense_date", { ascending: false })
          .limit(80);

        if (month && month !== "all" && /^\d{4}-\d{2}$/.test(month)) {
          bQ = bQ.eq("billing_month", month);
          aQ = aQ.eq("billing_month", month);
          eQ = eQ.eq("billing_month", month);
        }

        const [bRes, aRes, eRes] = await Promise.all([bQ, aQ, eQ]);
        for (const b of bRes.data || []) {
          const dStr = String(b.created_at || "").slice(0, 10) || `${b.billing_month}-01`;
          portalItems.push({
            id: `b-${b.id}`,
            rawId: b.id,
            source: "portal_backup",
            billing_month: b.billing_month,
            entry_date: dStr,
            week_number: computeWeekFromDate(dStr),
            period_type: /excel|detailed/i.test(b.file_name || "") ? "monthly" : "weekly",
            media_type: "pdf",
            category: "Portal Backup PDF",
            title: `${String(b.module || "report").toUpperCase()} — ${b.file_name}`,
            description: `Trigger: ${b.trigger_event || "auto_sync"}`,
            file_name: b.file_name,
            storage_path: b.storage_path,
            size_bytes: 0,
            view_url: `/api/file?path=${encodeURIComponent(b.storage_path)}`,
            download_url: `/api/file?path=${encodeURIComponent(b.storage_path)}&download=1`,
            created_at: b.created_at,
          });
        }
        for (const a of aRes.data || []) {
          const dStr = String(a.created_at || "").slice(0, 10) || `${a.billing_month || "2026-12"}-01`;
          portalItems.push({
            id: `a-${a.id}`,
            rawId: a.id,
            source: "portal_ai",
            billing_month: a.billing_month || "2026-12",
            entry_date: dStr,
            week_number: computeWeekFromDate(dStr),
            period_type: "monthly",
            media_type: a.file_type === "png" ? "image" : "pdf",
            category: "AI Generated Report",
            title: a.title || a.file_name,
            description: "Generated via EliteMind AI",
            file_name: a.file_name,
            storage_path: a.storage_path,
            size_bytes: Number(a.size_bytes || 0),
            view_url: `/api/file?path=${encodeURIComponent(a.storage_path)}`,
            download_url: `/api/file?path=${encodeURIComponent(a.storage_path)}&download=1`,
            created_at: a.created_at,
          });
        }
        for (const ex of eRes.data || []) {
          if (!ex.receipt_url) continue;
          const isPdf = /\.pdf/i.test(ex.receipt_url);
          portalItems.push({
            id: `e-${ex.id}`,
            rawId: ex.id,
            source: "portal_expense",
            billing_month: ex.billing_month,
            entry_date: ex.expense_date || `${ex.billing_month}-01`,
            week_number: Number(ex.week_number || 1),
            period_type: "daily",
            media_type: isPdf ? "pdf" : "image",
            category: "Expense Bill Receipt",
            title: `Expense Bill (Rs. ${Number(ex.total_amount || 0).toLocaleString("en-IN")}) — ${ex.submitted_by || "Staff"}`,
            description: ex.notes || "Auto-linked from Expenses",
            file_name: `expense-${ex.id}.${isPdf ? "pdf" : "jpg"}`,
            storage_path: "",
            size_bytes: 0,
            view_url: ex.receipt_url,
            download_url: ex.receipt_url.includes("/api/file") ? `${ex.receipt_url}&download=1` : ex.receipt_url,
            created_at: ex.created_at,
          });
        }
      }

      res.setHeader("Cache-Control", "private, max-age=15, stale-while-revalidate=60");
      return sendJson(res, 200, {
        ok: true,
        role: session.role,
        items,
        portalItems,
      });
    }

    // Storage GET stats readable by both Admin and Client (read-only); mutations below require Admin
    if (req.method === "GET") {
      const session = requireAuth(req, res);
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

    // All remaining endpoints (POST / PATCH / DELETE) require Admin role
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

    if (req.method === "POST") {
      const body = await readJsonBody(req);
      const isShowcase = body?.scope === "showcase" || scopeParam === "showcase";

      // Showcase Photo / PDF Upload (supports direct upload OR publishing existing portal file)
      if (isShowcase) {
        const entryDateRaw = String(body?.entryDate || new Date().toISOString().slice(0, 10)).trim();
        const entryDate = /^\d{4}-\d{2}-\d{2}$/.test(entryDateRaw) ? entryDateRaw : new Date().toISOString().slice(0, 10);
        const billingMonth = /^\d{4}-\d{2}$/.test(String(body?.billingMonth || "").trim())
          ? String(body.billingMonth).trim()
          : entryDate.slice(0, 7);
        const weekNum = Math.min(4, Math.max(1, Math.floor(Number(body?.weekNumber || computeWeekFromDate(entryDate)))));
        const periodType = ALLOWED_PERIOD_TYPES.has(String(body?.periodType || "").toLowerCase())
          ? String(body.periodType).toLowerCase()
          : "daily";
        const category = String(body?.category || "PG Campus & Rooms").trim().slice(0, 60) || "PG Campus & Rooms";
        const description = String(body?.description || "").trim().slice(0, 500);

        // Publish existing storagePath safely by copying into pg-showcase folder
        if (body?.action === "publish_existing" && body?.sourcePath) {
          const sourcePath = String(body.sourcePath || "").trim();
          if (!sourcePath || sourcePath.includes("..") || !sourcePath.startsWith(`${userId}/`)) {
            return sendJson(res, 403, { error: "Invalid source path." });
          }
          const { data: dlData, error: dlErr } = await supabase.storage.from("mgmt-files").download(sourcePath);
          if (dlErr || !dlData) return sendJson(res, 404, { error: dlErr?.message || "Source file not found." });

          const buf = Buffer.from(await dlData.arrayBuffer());
          const rawName = String(body?.fileName || sourcePath.split("/").pop() || "report.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
          const isPdf = rawName.toLowerCase().endsWith(".pdf") || validateMagicBytes(buf, "pdf");
          const mediaType = isPdf ? "pdf" : "image";
          const contentType = isPdf ? "application/pdf" : dlData.type || "image/png";
          const title = String(body?.title || rawName).trim().slice(0, 120);
          const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
          const safeName = `${stamp}-${rawName}`;
          const destPath = `${userId}/pg-showcase/${billingMonth}/${safeName}`;

          const { error: upErr } = await supabase.storage.from("mgmt-files").upload(destPath, buf, { contentType, upsert: true });
          if (upErr) return sendJson(res, 500, { error: upErr.message });

          const { data: savedRow, error: insErr } = await supabase
            .from("mgmt_showcase_items")
            .insert({
              owner_id: userId,
              billing_month: billingMonth,
              entry_date: entryDate,
              week_number: weekNum,
              period_type: periodType,
              media_type: mediaType,
              category,
              title,
              description,
              file_name: safeName,
              storage_path: destPath,
              size_bytes: buf.length,
            })
            .select("*")
            .single();

          if (insErr) {
            await supabase.storage.from("mgmt-files").remove([destPath]);
            return sendJson(res, 500, { error: insErr.message });
          }
          return sendJson(res, 201, {
            ok: true,
            item: {
              ...savedRow,
              source: "showcase",
              view_url: `/api/file?path=${encodeURIComponent(destPath)}`,
              download_url: `/api/file?path=${encodeURIComponent(destPath)}&download=1`,
            },
          });
        }

        // Standard direct base64 upload
        const mimeType = String(body?.mimeType || "").toLowerCase();
        const isPdfMime = mimeType === "application/pdf";
        const isImgMime = ALLOWED_IMAGE_MIME.has(mimeType);
        if (!isPdfMime && !isImgMime) {
          return sendJson(res, 400, { error: "Only JPG, PNG, WEBP, GIF images or PDF reports are allowed." });
        }

        const rawBase64 = String(body?.base64Data || "");
        const cleanBase64 = rawBase64.includes(",") ? rawBase64.split(",")[1] : rawBase64;
        const buffer = Buffer.from(cleanBase64, "base64");
        const sizeCheck = validateUploadSizeBytes(buffer, { mimeType, fileName: body?.fileName || "" });
        if (!sizeCheck.ok) {
          return sendJson(res, 400, { error: sizeCheck.error });
        }

        const mediaType = isPdfMime ? "pdf" : "image";
        if (!validateMagicBytes(buffer, mediaType, mimeType)) {
          return sendJson(res, 400, { error: `Invalid ${mediaType.toUpperCase()} file header.` });
        }

        const rawName = String(body?.fileName || `pg-item.${isPdfMime ? "pdf" : "jpg"}`).replace(/[^a-zA-Z0-9._-]/g, "_");
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        const safeName = `${stamp}-${rawName}`;
        const title = String(body?.title || rawName.replace(/\.[^.]+$/, "")).trim().slice(0, 120) || safeName;
        const storagePath = `${userId}/pg-showcase/${billingMonth}/${safeName}`;

        const { error: uploadErr } = await supabase.storage
          .from("mgmt-files")
          .upload(storagePath, buffer, { contentType: mimeType, upsert: true });

        if (uploadErr) {
          return sendJson(res, 500, { error: `Storage upload failed: ${uploadErr.message}` });
        }

        const { data: savedRow, error: dbErr } = await supabase
          .from("mgmt_showcase_items")
          .insert({
            owner_id: userId,
            billing_month: billingMonth,
            entry_date: entryDate,
            week_number: weekNum,
            period_type: periodType,
            media_type: mediaType,
            category,
            title,
            description,
            file_name: safeName,
            storage_path: storagePath,
            size_bytes: buffer.length,
          })
          .select("*")
          .single();

        if (dbErr) {
          await supabase.storage.from("mgmt-files").remove([storagePath]);
          return sendJson(res, 500, { error: dbErr.message });
        }

        const { data: signedSingle } = await supabase.storage
          .from("mgmt-files")
          .createSignedUrl(storagePath, 3600);
        const proxyView = `/api/file?path=${encodeURIComponent(storagePath)}`;
        return sendJson(res, 201, {
          ok: true,
          item: {
            ...savedRow,
            source: "showcase",
            view_url: signedSingle?.signedUrl || proxyView,
            fallback_url: proxyView,
            download_url: `${proxyView}&download=1`,
          },
        });
      }

      // Default AI Report Upload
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
      if (!buffer.length || buffer.length > MAX_FILE_BYTES) {
        return sendJson(res, 400, { error: "File is empty or exceeds 4 MB limit." });
      }

      if (!validateMagicBytes(buffer, fileType, fileType === "pdf" ? "application/pdf" : "image/png")) {
        return sendJson(res, 400, { error: `Invalid ${fileType.toUpperCase()} file header.` });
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
      if (!id) return sendJson(res, 400, { error: "Missing ID." });

      if (body?.scope === "showcase" || scopeParam === "showcase") {
        const updates = {};
        if (body.title !== undefined) {
          const t = String(body.title || "").trim().slice(0, 120);
          if (t) updates.title = t;
        }
        if (body.description !== undefined) {
          updates.description = String(body.description || "").trim().slice(0, 500);
        }
        if (body.entryDate !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(String(body.entryDate))) {
          updates.entry_date = String(body.entryDate);
          updates.week_number = Math.min(4, Math.max(1, Math.floor(Number(body.weekNumber || computeWeekFromDate(body.entryDate)))));
        } else if (body.weekNumber !== undefined) {
          updates.week_number = Math.min(4, Math.max(1, Math.floor(Number(body.weekNumber))));
        }
        if (body.billingMonth !== undefined && /^\d{4}-\d{2}$/.test(String(body.billingMonth))) {
          updates.billing_month = String(body.billingMonth);
        }
        if (body.periodType !== undefined && ALLOWED_PERIOD_TYPES.has(String(body.periodType).toLowerCase())) {
          updates.period_type = String(body.periodType).toLowerCase();
        }
        if (body.category !== undefined) {
          const c = String(body.category || "").trim().slice(0, 60);
          if (c) updates.category = c;
        }
        const { data: updated, error: uErr } = await supabase
          .from("mgmt_showcase_items")
          .update(updates)
          .eq("id", id)
          .eq("owner_id", userId)
          .select("*")
          .maybeSingle();

        if (uErr) return sendJson(res, 500, { error: uErr.message });
        if (!updated) return sendJson(res, 404, { error: "Showcase item not found." });
        return sendJson(res, 200, {
          ok: true,
          item: {
            ...updated,
            source: "showcase",
            view_url: `/api/file?path=${encodeURIComponent(updated.storage_path)}`,
            download_url: `/api/file?path=${encodeURIComponent(updated.storage_path)}&download=1`,
          },
        });
      }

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
      if (scopeParam === "showcase") {
        const id = Number(query.get("id"));
        if (!id) return sendJson(res, 400, { error: "Missing showcase item ID." });

        const { data: existing, error: fErr } = await supabase
          .from("mgmt_showcase_items")
          .select("id, storage_path")
          .eq("id", id)
          .eq("owner_id", userId)
          .maybeSingle();

        if (fErr) return sendJson(res, 500, { error: fErr.message });
        if (!existing) return sendJson(res, 404, { error: "Showcase item not found." });

        if (existing.storage_path) {
          const { error: remErr } = await supabase.storage.from("mgmt-files").remove([existing.storage_path]);
          if (remErr) return sendJson(res, 500, { error: `Storage delete failed: ${remErr.message}` });
        }

        const { error: delErr } = await supabase
          .from("mgmt_showcase_items")
          .delete()
          .eq("id", id)
          .eq("owner_id", userId);

        if (delErr) return sendJson(res, 500, { error: delErr.message });
        return sendJson(res, 200, { ok: true, deletedId: id });
      }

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
