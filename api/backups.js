const { getQuery, readJsonBody, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");

/**
 * /api/backups
 * GET  -> List auto-saved Monthly Complete PDF Safety Backups
 * POST -> Save/Update Monthly Complete PDF Snapshot into Supabase Storage + DB
 */
module.exports = async function handler(req, res) {
  try {
    if (req.method === "GET") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const query = getQuery(req);
      const month = query.get("month");
      const { supabase, userId } = await signInStatelessAdmin();

      let q = supabase
        .from("mgmt_pdf_backups")
        .select("*")
        .eq("owner_id", userId)
        .order("created_at", { ascending: false })
        .limit(100);

      if (month && /^\d{4}-\d{2}$/.test(month)) {
        q = q.eq("billing_month", month);
      }

      const { data, error } = await q;
      if (error) return sendJson(res, 500, { error: error.message });

      const backups = (data || []).map((b) => ({
        ...b,
        download_url: `/api/file?path=${encodeURIComponent(b.storage_path)}&download=1`,
        view_url: `/api/file?path=${encodeURIComponent(b.storage_path)}`,
      }));

      return sendJson(res, 200, { ok: true, backups });
    }

    if (req.method === "POST") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const body = await readJsonBody(req);
      const billingMonth = String(body?.billingMonth || "").trim();
      if (!/^\d{4}-\d{2}$/.test(billingMonth)) {
        return sendJson(res, 400, { error: "Invalid billing month." });
      }

      const cleanBase64 = String(body?.base64Pdf || "").includes(",")
        ? String(body.base64Pdf).split(",")[1]
        : String(body?.base64Pdf || "");
      const pdfBuffer = Buffer.from(cleanBase64, "base64");

      if (!pdfBuffer.length || pdfBuffer.length > 4 * 1024 * 1024) {
        return sendJson(res, 400, { error: "PDF backup is empty or too large." });
      }

      const { supabase, userId } = await signInStatelessAdmin();
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const mod =
        body?.module === "expenses"
          ? "expenses"
          : body?.module === "payments"
          ? "payments"
          : "profiles";
      const reportType = String(body?.reportType || "").trim();
      const prefix =
        mod === "expenses"
          ? reportType === "excel"
            ? "EliteStay-Expenses-ExcelSheet"
            : reportType === "detailed"
            ? "EliteStay-Expenses-Detailed"
            : "EliteStay-Expenses"
          : mod === "payments"
          ? reportType === "excel"
            ? "EliteStay-Payments-ExcelSheet"
            : reportType === "detailed"
            ? "EliteStay-Payments-Detailed"
            : "EliteStay-Payments"
          : "EliteStay-Profiles";
      const fileName = `${prefix}-${billingMonth}-${stamp}.pdf`;
      const storagePath = `${userId}/backups/${mod}/${billingMonth}/${fileName}`;

      const { error: uploadErr } = await supabase.storage
        .from("mgmt-files")
        .upload(storagePath, pdfBuffer, {
          contentType: "application/pdf",
          upsert: true,
        });

      if (uploadErr) {
        return sendJson(res, 500, { error: uploadErr.message });
      }

      const { data: savedRow, error: dbErr } = await supabase
        .from("mgmt_pdf_backups")
        .insert({
          owner_id: userId,
          module: mod,
          billing_month: billingMonth,
          record_count: Number(body?.recordCount || 0),
          total_monthly_rent: Number(body?.totalMonthlyRent || 0),
          file_name: fileName,
          storage_path: storagePath,
          trigger_event: String(body?.triggerEvent || "auto_sync"),
        })
        .select("*")
        .single();

      if (dbErr) {
        return sendJson(res, 500, { error: dbErr.message });
      }

      return sendJson(res, 201, {
        ok: true,
        backup: {
          ...savedRow,
          download_url: `/api/file?path=${encodeURIComponent(storagePath)}&download=1`,
          view_url: `/api/file?path=${encodeURIComponent(storagePath)}`,
        },
      });
    }

    if (req.method === "DELETE") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const query = getQuery(req);
      const id = Number(query.get("id"));
      if (!id) {
        return sendJson(res, 400, { error: "Missing backup ID." });
      }

      const { supabase, userId } = await signInStatelessAdmin();
      const { data: existing, error: fetchErr } = await supabase
        .from("mgmt_pdf_backups")
        .select("id, storage_path")
        .eq("id", id)
        .eq("owner_id", userId)
        .maybeSingle();

      if (fetchErr) return sendJson(res, 500, { error: fetchErr.message });
      if (!existing) return sendJson(res, 404, { error: "Backup not found." });

      if (existing.storage_path) {
        await supabase.storage.from("mgmt-files").remove([existing.storage_path]);
      }

      const { error: delErr } = await supabase
        .from("mgmt_pdf_backups")
        .delete()
        .eq("id", id)
        .eq("owner_id", userId);

      if (delErr) return sendJson(res, 500, { error: delErr.message });
      return sendJson(res, 200, { ok: true, deletedId: id });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Backup API failed." });
  }
};
