const fs = require("node:fs");
const path = require("node:path");
const { getQuery, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");

const ROOT_FILES = ["package.json", "vercel.json", "server.js", ".env.example"];
const CODE_DIRS = ["api", "lib", "public", "supabase", "google-apps-script"];
const MEDIA_FOLDERS = ["resident-docs", "payment-receipts", "expense-receipts", "pg-showcase", "docs"];

function collectSourceFiles(rootDir) {
  const files = [];
  const binaryExts = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".pdf", ".woff", ".woff2"]);

  const pushFile = (absPath, relPath) => {
    try {
      const base = path.basename(relPath);
      if (base.startsWith(".env") && base !== ".env.example") return;
      const stat = fs.statSync(absPath);
      if (!stat.isFile() || stat.size > 1024 * 1024) return;
      const ext = path.extname(base).toLowerCase();
      if (binaryExts.has(ext)) {
        files.push({
          path: relPath.replace(/\\/g, "/"),
          encoding: "base64",
          content: fs.readFileSync(absPath).toString("base64"),
        });
      } else {
        files.push({
          path: relPath.replace(/\\/g, "/"),
          encoding: "utf8",
          content: fs.readFileSync(absPath, "utf8"),
        });
      }
    } catch {
      // ignore unreadable file
    }
  };

  for (const rf of ROOT_FILES) {
    const abs = path.join(rootDir, rf);
    if (fs.existsSync(abs)) pushFile(abs, rf);
  }

  const walk = (absDir, relDir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === "node_modules" || ent.name === ".git" || ent.name === ".vercel") continue;
      const absChild = path.join(absDir, ent.name);
      const relChild = path.join(relDir, ent.name);
      if (ent.isDirectory()) walk(absChild, relChild);
      else if (ent.isFile()) pushFile(absChild, relChild);
    }
  };

  for (const dir of CODE_DIRS) {
    const abs = path.join(rootDir, dir);
    if (fs.existsSync(abs)) walk(abs, dir);
  }
  return files;
}

async function walkStoragePrefix(supabase, baseFolder, prefix, outList, depth = 0) {
  if (depth > 4) return;
  try {
    const { data: items } = await supabase.storage.from("mgmt-files").list(prefix, { limit: 1000 });
    for (const it of items || []) {
      if (!it?.name) continue;
      const fullPath = `${prefix}/${it.name}`;
      if (!it.metadata || it.id === null) {
        await walkStoragePrefix(supabase, baseFolder, fullPath, outList, depth + 1);
        continue;
      }
      const relInBucket = fullPath.split(`${baseFolder}/`)[1] || it.name;
      outList.push({
        folder: baseFolder,
        name: relInBucket,
        storagePath: fullPath,
        mimeType: it.metadata?.mimetype || "application/octet-stream",
        sizeBytes: Number(it.metadata?.size || 0),
        proxyUrl: `/api/file?path=${encodeURIComponent(fullPath)}`,
      });
    }
  } catch {
    // ignore folder read issue
  }
}

async function listBucketMediaFiles(supabase, userId) {
  const mediaList = [];
  for (const folder of MEDIA_FOLDERS) {
    await walkStoragePrefix(supabase, folder, `${userId}/${folder}`, mediaList, 0);
  }
  return mediaList;
}

/**
 * GET /api/backup-full
 * Strictly Admin-only. Exports a complete live JSON snapshot of EVERY table in the database,
 * plus optional sourceFiles (?includeCode=1) and all uploaded bucket media paths for Full Recovery ZIP.
 */
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const session = requireAuth(req, res, { adminOnly: true });
  if (!session) return;

  try {
    const query = getQuery(req);
    const includeCode = query.get("includeCode") === "1";
    const { supabase, userId } = await signInStatelessAdmin();

    const [
      settingsRes,
      profilesRes,
      expensesRes,
      paymentsRes,
      staffEmpRes,
      staffPayrollRes,
      staffPayTxRes,
      staffChangesRes,
      staffAttRes,
      staffLeavesRes,
      staffSettleRes,
      staffPolicyRes,
      visitorsRes,
      showcaseRes,
      notifRes,
      mediaFiles,
    ] = await Promise.all([
      supabase
        .from("mgmt_settings")
        .select("pg_name, owner_phone, client_phone, whatsapp_mode, google_backup_webhook, visitor_form_url, visitor_sheet_csv_url, expense_columns, expense_owners, payment_columns, payment_due_day, payment_penalty_per_day")
        .eq("owner_id", userId)
        .maybeSingle(),
      supabase
        .from("mgmt_profiles")
        .select("*")
        .eq("owner_id", userId)
        .eq("is_active", true)
        .order("billing_month", { ascending: true })
        .order("id", { ascending: true }),
      supabase
        .from("mgmt_expenses")
        .select("*")
        .eq("owner_id", userId)
        .order("billing_month", { ascending: true })
        .order("expense_date", { ascending: true })
        .order("id", { ascending: true }),
      supabase
        .from("mgmt_payments")
        .select("*")
        .eq("owner_id", userId)
        .order("billing_month", { ascending: true })
        .order("payment_timestamp", { ascending: true })
        .order("id", { ascending: true }),
      supabase.from("mgmt_staff_employees").select("*").eq("owner_id", userId).order("emp_code", { ascending: true }),
      supabase.from("mgmt_staff_payroll").select("*").eq("owner_id", userId).order("billing_month", { ascending: true }).order("emp_code", { ascending: true }),
      supabase.from("mgmt_staff_payments").select("*").eq("owner_id", userId).order("payment_date", { ascending: true }),
      supabase.from("mgmt_staff_salary_changes").select("*").eq("owner_id", userId).order("effective_from", { ascending: true }),
      supabase.from("mgmt_staff_attendance").select("*").eq("owner_id", userId).order("attendance_date", { ascending: true }),
      supabase.from("mgmt_staff_leaves").select("*").eq("owner_id", userId).order("from_date", { ascending: true }),
      supabase.from("mgmt_staff_settlements").select("*").eq("owner_id", userId),
      supabase.from("mgmt_staff_policy").select("*").eq("owner_id", userId).maybeSingle(),
      supabase.from("mgmt_visitors").select("*").eq("owner_id", userId).eq("is_deleted", false).order("visit_timestamp", { ascending: true }),
      supabase.from("mgmt_showcase_items").select("*").eq("owner_id", userId).order("entry_date", { ascending: true }),
      supabase
        .from("mgmt_notifications")
        .select("billing_month, title, message, target_role, category, created_at")
        .eq("owner_id", userId)
        .order("created_at", { ascending: false })
        .limit(100),
      includeCode ? listBucketMediaFiles(supabase, userId) : Promise.resolve([]),
    ]);

    const firstErr =
      settingsRes.error ||
      profilesRes.error ||
      expensesRes.error ||
      paymentsRes.error ||
      staffEmpRes.error ||
      staffPayrollRes.error ||
      visitorsRes.error ||
      showcaseRes.error ||
      notifRes.error;
    if (firstErr) {
      return sendJson(res, 500, { error: firstErr.message });
    }

    const sourceFiles = includeCode ? collectSourceFiles(process.cwd()) : [];

    return sendJson(res, 200, {
      ok: true,
      backupVersion: "2.0",
      project: "The Elite Stay PG — Complete Code + Database + Media Recovery",
      exportedAt: new Date().toISOString(),
      settings: settingsRes.data || {},
      profiles: profilesRes.data || [],
      expenses: expensesRes.data || [],
      payments: paymentsRes.data || [],
      staffEmployees: staffEmpRes.data || [],
      staffPayroll: staffPayrollRes.data || [],
      staffPayments: staffPayTxRes.data || [],
      staffSalaryChanges: staffChangesRes.data || [],
      staffAttendance: staffAttRes.data || [],
      staffLeaves: staffLeavesRes.data || [],
      staffSettlements: staffSettleRes.data || [],
      staffPolicy: staffPolicyRes.data || null,
      visitors: visitorsRes.data || [],
      showcaseItems: showcaseRes.data || [],
      notifications: notifRes.data || [],
      mediaFiles,
      sourceFiles,
    });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Full backup export failed." });
  }
};
