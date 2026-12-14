/* ==========================================================================
   1-CLICK FULL BACKUP & RESTORE CENTER (ADMIN-ONLY)
   - Full Recovery .ZIP (JSON + Excel CSV + Original ID/Aadhaar Photos + Monthly PDFs)
   - 1-Click Restore from .ZIP or .JSON into any new website/database
   - Free Google Sheets Live Auto-Sync Webhook
   ========================================================================== */

window.AppBackupCenter = {
  GOOGLE_APPS_SCRIPT_CODE: `function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents || "{}");
    if (payload.action === "send_emails") {
      var emails = payload.emails || [];
      var quotaBefore = MailApp.getRemainingDailyQuota();
      if (quotaBefore <= 0 && emails.length > 0) {
        return ContentService.createTextOutput(JSON.stringify({ ok: false, error: "Gmail daily quota (100/day) reached.", quotaLeft: 0 }))
          .setMimeType(ContentService.MimeType.JSON);
      }
      var sent = 0;
      var errors = [];
      for (var k = 0; k < emails.length; k++) {
        var em = emails[k];
        if (!em || !em.to) continue;
        try {
          MailApp.sendEmail({
            to: String(em.to).trim(),
            name: String(em.senderName || "The Elite Stay PG"),
            subject: String(em.subject || "The Elite Stay PG - Rent Notification"),
            body: String(em.text || ""),
            htmlBody: String(em.html || "")
          });
          sent += 1;
        } catch (mailErr) {
          errors.push({ to: em.to, error: String(mailErr) });
        }
      }
      return ContentService.createTextOutput(JSON.stringify({ ok: true, sent: sent, quotaLeft: MailApp.getRemainingDailyQuota(), errors: errors }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var profiles = payload.profiles || [];
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName("Backup_Profiles") || ss.insertSheet("Backup_Profiles");
    sheet.clearContents();
    var headers = [
      "Billing Month","Timestamp","Email Address","Student or Employee","Full Name",
      "Mobile Number","College/University Name","Course / Program","Which Year",
      "Father / Guardian Name","Parent / Guardian Mobile Number","Home Address",
      "Booking Date","Shifting Date","Room Number","Room Type",
      "Booking Amount","Registration Fee","Monthly Rent","Security Deposit",
      "Payment Mode","Payment Receipt","Aadhaar Card - Front","Aadhaar Card - Back",
      "Your ID","Emp / Ref Name","Emp / Ref Mobile","Company Name","Company Address",
      "Bookmarked","Last Synced At"
    ];
    var rows = [headers];
    var syncedAt = payload.syncedAt || new Date().toISOString();
    for (var i = 0; i < profiles.length; i++) {
      var p = profiles[i];
      rows.push([
        p.billing_month || "", p.form_timestamp || "", p.email || "", p.resident_type || "",
        p.full_name || "", p.mobile_number || "", p.college_name || "", p.course_program || "",
        p.study_year || "", p.guardian_name || "", p.guardian_mobile || "", p.home_address || "",
        p.booking_date || "", p.shifting_date || "", p.room_number || "", p.room_type || "",
        Number(p.booking_amount || 0), Number(p.registration_fee || 0),
        Number(p.monthly_rent || 0), Number(p.security_deposit || 0),
        p.payment_mode || "", p.payment_receipt_url || "", p.aadhaar_front_url || "",
        p.aadhaar_back_url || "", p.your_id_url || "", p.emp_contact_name || "",
        p.emp_contact_mobile || "", p.company_name || "", p.company_address || "",
        p.is_favorite ? "YES" : "NO", syncedAt
      ]);
    }
    sheet.getRange(1, 1, rows.length, headers.length).setValues(rows);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#0f8a5f").setFontColor("#ffffff");
    var expenses = payload.expenses || [];
    if (expenses.length > 0) {
      var expSheet = ss.getSheetByName("Backup_Expenses") || ss.insertSheet("Backup_Expenses");
      expSheet.clearContents();
      var expHeaders = ["Billing Month","Date","Week","Timestamp","Email","Frequency","Submitted By","Total (Rs)","Categories","Receipt","Notes"];
      var expRows = [expHeaders];
      for (var j = 0; j < expenses.length; j++) {
        var ex = expenses[j];
        expRows.push([
          ex.billing_month || "", ex.expense_date || "", ex.week_number || 1, ex.expense_timestamp || "",
          ex.email || "", ex.expense_frequency || "", ex.submitted_by || "", Number(ex.total_amount || 0),
          JSON.stringify(ex.category_amounts || {}), ex.receipt_url || "", ex.notes || ""
        ]);
      }
      expSheet.getRange(1, 1, expRows.length, expHeaders.length).setValues(expRows);
      expSheet.getRange(1, 1, 1, expHeaders.length).setFontWeight("bold").setBackground("#0b2c5e").setFontColor("#ffffff");
    }
    var payments = payload.payments || [];
    if (payments.length > 0) {
      var paySheet = ss.getSheetByName("Backup_Payments") || ss.insertSheet("Backup_Payments");
      paySheet.clearContents();
      var payHeaders = ["Billing Month","Timestamp","Email Address","Are you a Student or Employee","Full Name","Mobile Number","Room Number","Room Type","Fee Month","Monthly Rent","Amount Type","Amount Paid","Balance Due","Status","Payment Date","Payment Mode","Payment Screenshot / Receipt","Rating","Custom Fields","Notes"];
      var payRows = [payHeaders];
      for (var pi = 0; pi < payments.length; pi++) {
        var py = payments[pi];
        var bal = Math.max(0, Number(py.monthly_rent || 0) - Number(py.amount_paid || 0));
        payRows.push([
          py.billing_month || "", py.payment_timestamp || "", py.email || "", py.resident_type || "",
          py.full_name || "", py.mobile_number || "", py.room_number || "", py.room_type || "",
          py.fee_month_label || "", Number(py.monthly_rent || 0), py.amount_type || "",
          Number(py.amount_paid || 0), bal, py.payment_status === "Overdue" ? "Unpaid" : (py.payment_status || ""),
          py.payment_date || "", py.payment_mode || "",
          py.receipt_url || "", Number(py.rating || 0), JSON.stringify(py.custom_fields || {}), py.notes || ""
        ]);
      }
      paySheet.getRange(1, 1, payRows.length, payHeaders.length).setValues(payRows);
      paySheet.getRange(1, 1, 1, payHeaders.length).setFontWeight("bold").setBackground("#1d4ed8").setFontColor("#ffffff");
    }
    return ContentService.createTextOutput(JSON.stringify({ ok: true, rows: profiles.length }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`,

  csvCell(val) {
    const str = String(val ?? "");
    return `"${str.replace(/"/g, '""')}"`;
  },

  buildExcelCsv(profiles) {
    const headers = [
      "Billing Month",
      "Timestamp",
      "Email Address",
      "Are you a Student or Employee",
      "Full Name",
      "Mobile Number",
      "College/University Name",
      "Course / Program",
      "Which Year",
      "Father / Guardian Name",
      "Parent / Guardian Mobile Number",
      "Home Address",
      "Booking Date",
      "Shifting Date",
      "Room Number",
      "Room Type",
      "Booking Amount",
      "Registration Fee",
      "Monthly Rent",
      "Security Deposit",
      "Payment Mode",
      "Payment Receipt",
      "Aadhaar Card - Front",
      "Aadhaar Card - Back",
      "Your ID",
      "Emp / Ref Full Name",
      "Emp / Ref Mobile Number",
      "Company Name",
      "Company Address",
      "Bookmarked",
    ];

    const lines = [headers.map((h) => this.csvCell(h)).join(",")];
    for (const p of profiles) {
      lines.push(
        [
          p.billing_month,
          p.form_timestamp,
          p.email,
          p.resident_type,
          p.full_name,
          p.mobile_number,
          p.college_name,
          p.course_program,
          p.study_year,
          p.guardian_name,
          p.guardian_mobile,
          p.home_address,
          p.booking_date,
          p.shifting_date,
          p.room_number,
          p.room_type,
          p.booking_amount,
          p.registration_fee,
          p.monthly_rent,
          p.security_deposit,
          p.payment_mode,
          p.payment_receipt_url,
          p.aadhaar_front_url,
          p.aadhaar_back_url,
          p.your_id_url,
          p.emp_contact_name,
          p.emp_contact_mobile,
          p.company_name,
          p.company_address,
          p.is_favorite ? "YES" : "NO",
        ]
          .map((v) => this.csvCell(v))
          .join(",")
      );
    }
    return "\uFEFF" + lines.join("\r\n");
  },

  triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  },

  guessExt(mime, rawUrl) {
    const m = String(mime || "").toLowerCase();
    if (m.includes("pdf")) return ".pdf";
    if (m.includes("png")) return ".png";
    if (m.includes("webp")) return ".webp";
    if (m.includes("svg")) return ".svg";
    if (m.includes("jpeg") || m.includes("jpg")) return ".jpg";
    const clean = String(rawUrl || "").split("?")[0];
    const dot = clean.lastIndexOf(".");
    if (dot !== -1 && clean.length - dot <= 5) return clean.slice(dot);
    return ".bin";
  },

  async fetchLocalDocBlob(rawUrl) {
    const u = String(rawUrl || "").trim();
    if (!u) return null;
    // Only fetch internal portal URLs (/api/file or /assets/) to avoid CORS errors on external links
    if (!u.startsWith("/")) return null;
    try {
      const res = await fetch(u, { credentials: "same-origin" });
      if (!res.ok) return null;
      const blob = await res.blob();
      return { blob, mime: res.headers.get("content-type") || blob.type };
    } catch {
      return null;
    }
  },

  async downloadExcelCsv() {
    if (window.AppState.role !== "admin") return;
    try {
      const dump = await window.apiFetch("/api/backup-full");
      const csv = this.buildExcelCsv(dump.profiles || []);
      const stamp = new Date().toISOString().slice(0, 10);
      this.triggerBlobDownload(
        new Blob([csv], { type: "text/csv;charset=utf-8;" }),
        `EliteStay-All-Residents-${stamp}.csv`
      );
      window.AppNotifications.showToast("Excel CSV Saved", `Exported ${dump.profiles.length} residents across all months.`, "success");
    } catch (err) {
      window.AppNotifications.showToast("Export Error", err.message, "danger");
    }
  },

  async downloadJsonBackup() {
    if (window.AppState.role !== "admin") return;
    try {
      const dump = await window.apiFetch("/api/backup-full");
      const stamp = new Date().toISOString().slice(0, 10);
      this.triggerBlobDownload(
        new Blob([JSON.stringify(dump, null, 2)], { type: "application/json" }),
        `EliteStay-Database-Restore-${stamp}.json`
      );
      window.AppNotifications.showToast("JSON Backup Saved", "Ready for 1-click restore anytime.", "success");
    } catch (err) {
      window.AppNotifications.showToast("Backup Error", err.message, "danger");
    }
  },

  async downloadFullZip(statusEl) {
    if (window.AppState.role !== "admin") return;
    if (typeof JSZip === "undefined") {
      window.AppNotifications.showToast("Error", "JSZip library could not load.", "danger");
      return;
    }

    const setStatus = (msg) => {
      if (statusEl) {
        statusEl.textContent = msg;
        statusEl.classList.remove("d-none");
      }
    };

    try {
      setStatus("Fetching complete source code, database tables & media...");
      const dump = await window.apiFetch("/api/backup-full?includeCode=1");
      const profiles = dump.profiles || [];
      const zip = new JSZip();

      // 0. Pack complete Frontend + Backend + Supabase SQL Schema + Config source code
      const sourceFiles = Array.isArray(dump.sourceFiles) ? dump.sourceFiles : [];
      if (sourceFiles.length > 0) {
        setStatus(`Packing source code (${sourceFiles.length} frontend/backend files)...`);
        for (const sf of sourceFiles) {
          if (!sf?.path || sf.content === undefined) continue;
          if (sf.encoding === "base64") {
            zip.file(`source-code/${sf.path}`, sf.content, { base64: true });
          } else {
            zip.file(`source-code/${sf.path}`, String(sf.content));
          }
        }
      }

      // 1. Add Excel CSVs for ALL modules inside database/excel/
      zip.file("database/excel/residents-excel.csv", this.buildExcelCsv(profiles));
      zip.file("residents-excel.csv", this.buildExcelCsv(profiles));
      const expenses = dump.expenses || [];
      if (expenses.length > 0) {
        const expHeaders = [
          "Billing Month", "Date", "Week", "Timestamp", "Email", "Frequency",
          "Submitted By", "Total Amount", "Categories (JSON)", "Bill Files (JSON)", "Receipt URL", "Notes",
        ];
        const expLines = [expHeaders.map((h) => this.csvCell(h)).join(",")];
        for (const ex of expenses) {
          expLines.push(
            [
              ex.billing_month, ex.expense_date, ex.week_number, ex.expense_timestamp,
              ex.email, ex.expense_frequency, ex.submitted_by, ex.total_amount,
              JSON.stringify(ex.category_amounts || {}), JSON.stringify(ex.bill_files || {}), ex.receipt_url, ex.notes,
            ]
              .map((v) => this.csvCell(v))
              .join(",")
          );
        }
        zip.file("database/excel/expenses-excel.csv", "\uFEFF" + expLines.join("\r\n"));
      }

      const payments = dump.payments || [];
      if (payments.length > 0) {
        const payHeaders = [
          "Billing Month", "Timestamp", "Email Address", "Are you a Student or Employee", "Full Name",
          "Mobile Number", "Room Number", "Room Type", "Fee Month", "Monthly Rent",
          "Amount Type", "Amount Paid", "Balance Due",
          "Status", "Payment Date", "Payment Mode", "Payment Screenshot / Receipt", "Rating", "Custom Fields", "Notes",
        ];
        const payLines = [payHeaders.map((h) => this.csvCell(h)).join(",")];
        for (const py of payments) {
          const bal = Math.max(0, Number(py.monthly_rent || 0) - Number(py.amount_paid || 0));
          payLines.push(
            [
              py.billing_month, py.payment_timestamp, py.email, py.resident_type, py.full_name,
              py.mobile_number, py.room_number, py.room_type, py.fee_month_label, py.monthly_rent,
              py.amount_type, py.amount_paid, bal,
              py.payment_status === "Overdue" ? "Unpaid" : py.payment_status, py.payment_date, py.payment_mode, py.receipt_url, py.rating, JSON.stringify(py.custom_fields || {}), py.notes,
            ]
              .map((v) => this.csvCell(v))
              .join(",")
          );
        }
        zip.file("database/excel/payments-excel.csv", "\uFEFF" + payLines.join("\r\n"));
      }

      const visitors = dump.visitors || [];
      if (visitors.length > 0) {
        const vHeaders = ["Billing Month", "Timestamp", "Full Name", "Mobile", "Room Required", "Source", "Status", "Notes"];
        const vLines = [vHeaders.map((h) => this.csvCell(h)).join(",")];
        for (const v of visitors) {
          vLines.push([v.billing_month, v.visit_timestamp, v.full_name, v.mobile_number, v.room_required, v.referral_source, v.visit_status, v.notes].map((c) => this.csvCell(c)).join(","));
        }
        zip.file("database/excel/visitors-excel.csv", "\uFEFF" + vLines.join("\r\n"));
      }

      const staffEmp = dump.staffEmployees || [];
      if (staffEmp.length > 0) {
        const sHeaders = ["Emp Code", "Full Name", "Role", "Mobile", "Joining Date", "Leaving Date", "Status", "Current Salary"];
        const sLines = [sHeaders.map((h) => this.csvCell(h)).join(",")];
        for (const e of staffEmp) {
          sLines.push([e.emp_code, e.full_name, e.role, e.mobile_number, e.joining_date, e.leaving_date, e.employment_status, e.current_salary].map((c) => this.csvCell(c)).join(","));
        }
        zip.file("database/excel/staff-employees.csv", "\uFEFF" + sLines.join("\r\n"));
      }

      const showcaseItems = dump.showcaseItems || [];
      if (showcaseItems.length > 0) {
        const gHeaders = ["Month", "Date", "Period Type", "Media Type", "Category", "Title", "Description", "Storage Path"];
        const gLines = [gHeaders.map((h) => this.csvCell(h)).join(",")];
        for (const g of showcaseItems) {
          gLines.push([g.billing_month, g.entry_date, g.period_type, g.media_type, g.category, g.title, g.description, g.storage_path].map((c) => this.csvCell(c)).join(","));
        }
        zip.file("database/excel/pg-gallery-items.csv", "\uFEFF" + gLines.join("\r\n"));
      }

      // 2. Pack ALL Uploaded Images & PDFs across Storage Bucket into media/ + Resident docs/
      const bucketMedia = Array.isArray(dump.mediaFiles) ? dump.mediaFiles : [];
      let mediaPackedCount = 0;
      for (let mIdx = 0; mIdx < bucketMedia.length; mIdx++) {
        const mf = bucketMedia[mIdx];
        setStatus(`Downloading media/PDFs (${mIdx + 1}/${bucketMedia.length}): ${mf.name}...`);
        const fileData = await this.fetchLocalDocBlob(mf.proxyUrl);
        if (fileData) {
          zip.file(`media/${mf.folder}/${mf.name}`, fileData.blob);
          mediaPackedCount += 1;
        }
      }

      const docFields = [
        ["your_id_url", "Your_ID"],
        ["aadhaar_front_url", "Aadhaar_Front"],
        ["aadhaar_back_url", "Aadhaar_Back"],
        ["payment_receipt_url", "Payment_Receipt"],
      ];
      const enrichedProfiles = JSON.parse(JSON.stringify(profiles));
      let fetchedCount = 0;
      for (let i = 0; i < enrichedProfiles.length; i++) {
        const p = enrichedProfiles[i];
        const safeName = String(p.full_name || `Resident_${p.id}`).replace(/[^a-zA-Z0-9_-]/g, "_");
        const safeRoom = String(p.room_number || "NoRoom").replace(/[^a-zA-Z0-9_-]/g, "_");
        const folder = `documents/${p.billing_month || "other"}/${safeRoom}_${safeName}`;
        p._zipDocs = {};
        for (const [field, label] of docFields) {
          const url = p[field];
          if (!url) continue;
          const fileData = await this.fetchLocalDocBlob(url);
          if (fileData) {
            const ext = this.guessExt(fileData.mime, url);
            const zipPath = `${folder}/${label}${ext}`;
            zip.file(zipPath, fileData.blob);
            p._zipDocs[field] = { zipPath, mimeType: fileData.mime || "application/octet-stream" };
            fetchedCount += 1;
          }
        }
      }

      // 3. Pack complete machine-readable Database JSON (for 1-Click Restore & AI Reconstruction)
      const { sourceFiles: _omitSrc, mediaFiles: _omitMedia, ...dbTablesOnly } = dump;
      const fullRestorePayload = {
        ...dbTablesOnly,
        profiles: enrichedProfiles,
      };
      const restoreJsonText = JSON.stringify(fullRestorePayload, null, 2);
      zip.file("database-restore.json", restoreJsonText);
      zip.file("database/database-restore.json", restoreJsonText);

      // 4. Add AI Rebuild + Disaster Recovery Guide
      zip.file(
        "AI-REBUILD-INSTRUCTIONS.md",
        [
          "# THE ELITE STAY PG — COMPLETE DISASTER RECOVERY & AI REBUILD ARCHIVE",
          `Exported At: ${new Date().toLocaleString("en-IN")}`,
          "",
          "## What Is Inside This ZIP",
          `- **source-code/**: Complete Frontend (HTML/CSS/JS), Backend API routes (/api/*), Shared libraries (/lib/*), Database SQL schemas (supabase/*.sql), & Vercel/Node config (${sourceFiles.length} files).`,
          `- **database/database-restore.json**: Live export of ALL tables (Profiles: ${profiles.length}, Expenses: ${expenses.length}, Payments: ${payments.length}, Staff: ${staffEmp.length}, Visitors: ${visitors.length}, PG Gallery: ${showcaseItems.length}).`,
          "- **database/excel/*.csv**: Excel-ready CSV sheets for every module.",
          `- **media/** & **documents/**: All uploaded images & PDFs from Supabase Storage (${mediaPackedCount} bucket files + ${fetchedCount} profile docs).`,
          "",
          "## How To Rebuild Identical Website + New Database Using AI",
          "1. Extract this ZIP into a project folder (`source-code/` has the full working app).",
          "2. Create a new Supabase project and run the SQL files inside `source-code/supabase/` in SQL Editor.",
          "3. Configure `.env` from `source-code/.env.example` with the new Supabase URL, anon/admin credentials, and deploy to Vercel.",
          "4. Open the new portal -> Settings -> Backup & Restore -> upload `database-restore.json` (or this `.ZIP`) to restore all data & documents cleanly.",
        ].join("\n")
      );

      setStatus("Compressing full code + DB + media .ZIP archive...");
      const zipBlob = await zip.generateAsync({ type: "blob" });
      const stamp = new Date().toISOString().slice(0, 10);
      this.triggerBlobDownload(zipBlob, `EliteStay-Complete-System-Backup-${stamp}.zip`);

      setStatus(`Completed! Code (${sourceFiles.length} files), DB (${profiles.length} profiles, ${expenses.length} expenses, ${staffEmp.length} staff, ${visitors.length} visitors, ${showcaseItems.length} gallery), ${mediaPackedCount} media files packed.`);
      window.AppNotifications.showToast("Full Recovery ZIP Downloaded!", `Code + DB + ${mediaPackedCount} media files packed.`, "success");
    } catch (err) {
      setStatus(`Backup error: ${err.message}`);
      window.AppNotifications.showToast("ZIP Backup Failed", err.message, "danger");
    }
  },

  openModal(initialTab = "backup") {
    if (window.AppState.role !== "admin") {
      window.AppNotifications.showToast("Admin Only", "Backup & Restore Center is strictly Admin-only.", "warning");
      return;
    }

    const s = window.AppState.settings || {};
    const isGoogle = initialTab === "google";
    const isRestore = initialTab === "restore";
    const isBackup = !isGoogle && !isRestore;

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h5 class="fw-bold mb-0"><i class="bi bi-cloud-check-fill text-accent me-2"></i>Full Backup &amp; Restore Center</h5>
            <div class="small text-secondary">Export ZIP/Excel, 1-Click Restore, Google Sheet Sync &amp; Free Gmail Sender</div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>

        <ul class="nav nav-pills nav-fill glass-inset p-1 mb-3" role="tablist">
          <li class="nav-item">
            <button class="nav-link ${isBackup ? "active" : ""} rounded-4 fw-bold small py-2" data-bs-toggle="pill" data-bs-target="#bkDownloadPane" type="button">
              <i class="bi bi-download me-1"></i>Backup
            </button>
          </li>
          <li class="nav-item">
            <button class="nav-link ${isRestore ? "active" : ""} rounded-4 fw-bold small py-2" data-bs-toggle="pill" data-bs-target="#bkRestorePane" type="button">
              <i class="bi bi-arrow-counterclockwise me-1"></i>Restore
            </button>
          </li>
          <li class="nav-item">
            <button class="nav-link ${isGoogle ? "active" : ""} rounded-4 fw-bold small py-2" data-bs-toggle="pill" data-bs-target="#bkGooglePane" type="button">
              <i class="bi bi-file-earmark-spreadsheet me-1"></i>Google Sync &amp; Gmail
            </button>
          </li>
        </ul>

        <div class="tab-content">
          <!-- TAB 1: FULL BACKUP EXPORT -->
          <div class="tab-pane fade ${isBackup ? "show active" : ""}" id="bkDownloadPane">
            <div class="glass-card p-3 mb-2">
              <h6 class="fw-bold mb-1"><i class="bi bi-file-earmark-zip-fill text-accent me-1"></i>Complete Recovery Archive (.ZIP)</h6>
              <p class="small text-secondary mb-2">
                Downloads one single <strong>.ZIP</strong> file containing:
              </p>
              <ul class="small text-secondary mb-3 ps-3">
                <li><strong>source-code/</strong> (Complete Frontend, Backend APIs, Libraries &amp; Supabase SQL schemas)</li>
                <li><strong>database/</strong> (Full live JSON snapshot + Excel CSVs of ALL modules)</li>
                <li><strong>media/ &amp; documents/</strong> (All uploaded Photos &amp; PDFs from Supabase Storage)</li>
                <li><strong>AI-REBUILD-INSTRUCTIONS.md</strong> (Ready for any AI to rebuild website + new DB)</li>
              </ul>
              <div id="zipStatusBox" class="alert alert-info py-2 px-3 small rounded-4 d-none mb-2"></div>
              <button type="button" id="btnDownloadFullZip" class="btn btn-glass-emerald w-100 py-2">
                <i class="bi bi-file-earmark-zip-fill me-1"></i>Download Complete Recovery .ZIP
              </button>
            </div>

            <div class="row g-2">
              <div class="col-6">
                <button type="button" id="btnDownloadCsv" class="btn btn-glass-soft w-100 py-2 small">
                  <i class="bi bi-filetype-csv text-success me-1"></i>Excel (.CSV)
                </button>
              </div>
              <div class="col-6">
                <button type="button" id="btnDownloadJson" class="btn btn-glass-soft w-100 py-2 small">
                  <i class="bi bi-filetype-json text-primary me-1"></i>Restore (.JSON)
                </button>
              </div>
            </div>
          </div>

          <!-- TAB 2: 1-CLICK RESTORE -->
          <div class="tab-pane fade ${isRestore ? "show active" : ""}" id="bkRestorePane">
            <div class="glass-card p-3">
              <h6 class="fw-bold mb-1"><i class="bi bi-upload text-accent me-1"></i>1-Click Restore from Backup (.ZIP or .JSON)</h6>
              <p class="small text-secondary mb-2">
                Select your saved <code>EliteStay-Full-Backup-*.zip</code> or <code>.json</code> file to restore profiles &amp; offline ID photos automatically.
              </p>

              <input type="file" id="restoreFileInput" accept=".zip,.json" class="form-control form-control-sm glass-input mb-2" />
              <div id="restorePreviewBox" class="glass-inset p-2 small mb-2 d-none"></div>

              <div class="mb-2">
                <label class="form-label small fw-bold mb-1">Restore Mode</label>
                <select id="restoreModeSelect" class="form-select form-select-sm glass-input">
                  <option value="merge">Merge Safely (Add missing records, keep existing)</option>
                  <option value="replace">Replace All Profiles (Reset &amp; restore exact backup)</option>
                </select>
              </div>

              <button type="button" id="btnRunRestore" class="btn btn-glass-dark w-100 py-2" disabled>
                <i class="bi bi-cloud-arrow-up-fill me-1"></i>Restore Data Now
              </button>
            </div>
          </div>

          <!-- TAB 3: GOOGLE SHEETS + FREE GMAIL SENDER -->
          <div class="tab-pane fade ${isGoogle ? "show active" : ""}" id="bkGooglePane">
            <div class="glass-card p-3 mb-2">
              <h6 class="fw-bold mb-1"><i class="bi bi-google text-accent me-1"></i>Google Sheet Sync &amp; 1-Click Free Gmail (100/day)</h6>
              <p class="small text-secondary mb-2">
                Connect once: har entry par Google Sheet backup sync hoga + <strong>1-Click Email Reminders (100/day FREE)</strong> seedhe Gmail se auto-send honge!
              </p>

              <label class="form-label small fw-bold mb-1">Google Apps Script Web App URL</label>
              <input type="url" id="googleWebhookInput" class="form-control form-control-sm glass-input mb-2" value="${window.AppUtils.escapeHtml(s.google_backup_webhook || "")}" placeholder="https://script.google.com/macros/s/.../exec" />

              <button type="button" id="btnSyncGoogleNow" class="btn btn-glass-emerald w-100 py-2 mb-2">
                <i class="bi bi-arrow-repeat me-1"></i>Save URL &amp; Sync All Profiles Now
              </button>
              <div id="googleSyncMsg" class="small text-center d-none"></div>
            </div>

            <div class="glass-inset p-3 small mb-2">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="fw-bold">4-Step Setup Guide (2 Minutes)</span>
                <button type="button" id="btnCopyGasCode" class="btn btn-glass-soft btn-sm py-1 px-2" style="font-size:11px;">
                  <i class="bi bi-clipboard me-1"></i>Copy Script Code
                </button>
              </div>
              <ol class="mb-0 ps-3 text-secondary" style="font-size:11px;">
                <li>Open <strong>sheets.new</strong> → create a Google Sheet named <em>EliteStay Backup</em>.</li>
                <li>Click <strong>Extensions → Apps Script</strong>, clear existing code, paste copied code &amp; Save.</li>
                <li>Click <strong>Deploy → New deployment → Web app</strong> (Execute as: <em>Me</em>, Access: <em>Anyone</em>).</li>
                <li>Copy the <strong>Web app URL</strong>, paste above, and click <strong>Save URL &amp; Sync</strong>!</li>
              </ol>
            </div>

            <!-- BREVO TRANSACTIONAL EMAIL (300/DAY FREE — BEST PRIMARY INBOX DELIVERY) -->
            <div class="glass-card p-3">
              <div class="d-flex align-items-center justify-content-between gap-2 mb-1">
                <h6 class="fw-bold mb-0"><i class="bi bi-shield-fill-check text-primary me-1"></i>Brevo Direct Inbox Email (300/day Free)</h6>
                <span class="pill-badge ${s.brevo_configured ? "pill-emerald" : "pill-amber"}" style="font-size:10px;">
                  ${s.brevo_configured ? "Connected" : "Optional Upgrade"}
                </span>
              </div>
              <p class="small text-secondary mb-2" style="font-size:11px;">
                Personal Gmail (Apps Script) kabhi-kabhi students ke <strong>Spam / Updates</strong> mein chala jata hai. <strong>Brevo Free (300/day)</strong> direct Primary Inbox mein bhejta hai! (Agar <em>unrecognized IP</em> error aaye toh Brevo → <strong>Settings → Security → Authorized IPs → Deactivate Blocking</strong> OFF karein.)
              </p>
              <div class="row g-2 mb-2">
                <div class="col-12 col-sm-6">
                  <label class="form-label small fw-bold mb-1" style="font-size:11px;">Verified Sender Email</label>
                  <input type="email" id="brevoFromEmailInput" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(s.mail_from_email || "")}" placeholder="e.g. theelitestaypghostel@gmail.com" />
                </div>
                <div class="col-12 col-sm-6">
                  <label class="form-label small fw-bold mb-1" style="font-size:11px;">Brevo API Key</label>
                  <input type="password" id="brevoApiKeyInput" class="form-control form-control-sm glass-input" placeholder="${s.brevo_configured ? "Saved (leave blank to keep)" : "xkeysib-..."}" />
                </div>
              </div>
              <div class="d-flex gap-2">
                <button type="button" id="btnSaveBrevoEmail" class="btn btn-glass-dark btn-sm flex-grow-1 py-2">
                  <i class="bi bi-envelope-check-fill me-1"></i>Save Brevo Setup
                </button>
                ${
                  s.brevo_configured
                    ? `<button type="button" id="btnClearBrevoEmail" class="btn btn-glass-soft btn-sm px-3 py-2 text-danger" title="Remove Brevo Key &amp; fall back to Apps Script">
                        <i class="bi bi-trash3-fill"></i>
                      </button>`
                    : ""
                }
              </div>
              <div id="brevoSaveMsg" class="small text-center mt-2 d-none"></div>
            </div>
          </div>
        </div>
      </div>
    `);

    this.bindModalEvents();
  },

  bindModalEvents() {
    document.getElementById("btnDownloadFullZip")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const statusBox = document.getElementById("zipStatusBox");
      btn.disabled = true;
      await this.downloadFullZip(statusBox);
      btn.disabled = false;
    });

    document.getElementById("btnDownloadCsv")?.addEventListener("click", () => this.downloadExcelCsv());
    document.getElementById("btnDownloadJson")?.addEventListener("click", () => this.downloadJsonBackup());

    // Restore File Parser
    let parsedBackup = null;
    let loadedZipObj = null;

    document.getElementById("restoreFileInput")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      const preview = document.getElementById("restorePreviewBox");
      const restoreBtn = document.getElementById("btnRunRestore");
      parsedBackup = null;
      loadedZipObj = null;
      restoreBtn.disabled = true;

      if (!file) return;
      try {
        if (file.name.toLowerCase().endsWith(".zip")) {
          if (typeof JSZip === "undefined") throw new Error("JSZip not loaded.");
          loadedZipObj = await JSZip.loadAsync(file);
          const jsonFile = loadedZipObj.file("database-restore.json");
          if (!jsonFile) throw new Error("database-restore.json not found inside this ZIP.");
          const jsonText = await jsonFile.async("string");
          parsedBackup = JSON.parse(jsonText);
        } else {
          const text = await file.text();
          parsedBackup = JSON.parse(text);
        }

        const count = (parsedBackup.profiles || []).length;
        const offlineDocs = Object.keys(loadedZipObj?.files || {}).filter((k) =>
          k.startsWith("documents/") && !loadedZipObj.files[k].dir
        ).length;

        preview.innerHTML = `
          <div class="fw-bold text-accent"><i class="bi bi-check-circle-fill me-1"></i>Backup Validated!</div>
          <div>Profiles found: <strong>${count}</strong> • Offline docs in ZIP: <strong>${offlineDocs}</strong></div>
          <div class="text-muted">Exported: ${window.AppUtils.formatDateTime(parsedBackup.exportedAt)}</div>
        `;
        preview.classList.remove("d-none");
        restoreBtn.disabled = false;
      } catch (err) {
        preview.innerHTML = `<span class="text-danger fw-bold">${window.AppUtils.escapeHtml(err.message)}</span>`;
        preview.classList.remove("d-none");
      }
    });

    document.getElementById("btnRunRestore")?.addEventListener("click", async (e) => {
      if (!parsedBackup) return;
      const mode = document.getElementById("restoreModeSelect").value;
      if (
        mode === "replace" &&
        !window.confirm("Replace All will delete current profiles and restore only the backup. Continue?")
      ) {
        return;
      }

      const btn = e.currentTarget;
      const preview = document.getElementById("restorePreviewBox");
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Restoring...`;

      try {
        const profilesToRestore = JSON.parse(JSON.stringify(parsedBackup.profiles || []));

        // If ZIP includes offline document files, re-upload them to the current Supabase Storage
        if (loadedZipObj) {
          for (let i = 0; i < profilesToRestore.length; i++) {
            const p = profilesToRestore[i];
            if (!p._zipDocs) continue;
            for (const field of Object.keys(p._zipDocs)) {
              const info = p._zipDocs[field];
              const zEntry = loadedZipObj.file(info.zipPath);
              if (!zEntry) continue;
              preview.innerHTML = `Re-uploading saved documents (${i + 1}/${profilesToRestore.length})...`;
              const base64 = await zEntry.async("base64");
              const upRes = await window.apiFetch("/api/upload", {
                method: "POST",
                body: JSON.stringify({
                  filename: info.zipPath.split("/").pop(),
                  mimeType: info.mimeType || "image/png",
                  folder: "resident-docs",
                  base64Data: base64,
                }),
              });
              if (upRes?.url) p[field] = upRes.url;
            }
            delete p._zipDocs;
          }
        }

        const res = await window.apiFetch("/api/restore-full", {
          method: "POST",
          body: JSON.stringify({
            mode,
            settings: parsedBackup.settings || null,
            profiles: profilesToRestore,
          }),
        });

        await window.AppMain.loadDashboard();
        await window.AppExport.syncMonthlyPdfBackup(
          window.AppState.month,
          window.AppState.profiles,
          window.AppState.settings?.pg_name,
          "auto_restore"
        );
        window.AppModal.close();
        window.AppProfiles.render();
        window.AppNotifications.showToast(
          "Restore Complete!",
          `Restored ${res.inserted} profile(s) (${res.skipped} skipped).`,
          "success"
        );
      } catch (err) {
        window.AppNotifications.showToast("Restore Failed", err.message, "danger");
        btn.disabled = false;
        btn.innerHTML = `<i class="bi bi-cloud-arrow-up-fill me-1"></i>Restore Data Now`;
      }
    });

    // Google Sync Handlers
    document.getElementById("btnCopyGasCode")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(this.GOOGLE_APPS_SCRIPT_CODE);
        window.AppNotifications.showToast("Copied!", "Google Apps Script copied to clipboard.", "success");
      } catch {
        window.AppNotifications.showToast("Copy Failed", "Please copy from google-apps-script/Code.gs file.", "warning");
      }
    });

    document.getElementById("btnSyncGoogleNow")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const msg = document.getElementById("googleSyncMsg");
      const webhookUrl = document.getElementById("googleWebhookInput").value.trim();

      btn.disabled = true;
      btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Syncing...`;
      msg.classList.add("d-none");

      try {
        const res = await window.apiFetch("/api/google-sync", {
          method: "POST",
          body: JSON.stringify({ webhookUrl }),
        });
        window.AppState.settings.google_backup_webhook = webhookUrl;
        if (webhookUrl && !window.AppState.settings?.brevo_configured) {
          window.AppState.settings.email_provider = {
            configured: true,
            provider: "apps_script",
            label: "Google Apps Script Gmail Ready (100/day Free)",
          };
        }
        if (window.AppState.activeTab === "payments" && window.AppPayments?.render) {
          window.AppPayments.render();
        }
        msg.className = "small text-center text-accent fw-bold";
        msg.textContent = res.message;
        msg.classList.remove("d-none");
        window.AppNotifications.showToast("Google Sheet Synced!", res.message, "success");
      } catch (err) {
        msg.className = "small text-center text-danger fw-bold";
        msg.textContent = err.message;
        msg.classList.remove("d-none");
      } finally {
        btn.disabled = false;
        btn.innerHTML = `<i class="bi bi-arrow-repeat me-1"></i>Save URL &amp; Sync All Profiles Now`;
      }
    });

    document.getElementById("btnSaveBrevoEmail")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const msg = document.getElementById("brevoSaveMsg");
      const mailFrom = document.getElementById("brevoFromEmailInput")?.value.trim() || "";
      const brevoKey = document.getElementById("brevoApiKeyInput")?.value.trim() || "";

      if (!mailFrom) {
        window.AppNotifications.showToast("Missing Sender Email", "Enter your Brevo verified sender email first.", "warning");
        return;
      }
      if (!window.AppState.settings?.brevo_configured && !brevoKey) {
        window.AppNotifications.showToast("Missing API Key", "Paste your Brevo API Key (xkeysib-...).", "warning");
        return;
      }

      btn.disabled = true;
      btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Saving...`;
      msg?.classList.add("d-none");

      try {
        const payload = { mail_from_email: mailFrom };
        if (brevoKey) payload.brevo_api_key = brevoKey;
        const res = await window.apiFetch("/api/settings", {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        if (res.settings) window.AppState.settings = res.settings;
        if (window.AppState.activeTab === "payments" && window.AppPayments?.render) {
          window.AppPayments.render();
        }
        if (msg) {
          msg.className = "small text-center mt-2 text-accent fw-bold";
          msg.textContent = `Saved! Active Provider: ${res.settings?.email_provider?.label || "Brevo Connected"}`;
          msg.classList.remove("d-none");
        }
        window.AppNotifications.showToast("Brevo Email Saved!", "Primary Inbox email delivery is active.", "success");
      } catch (err) {
        if (msg) {
          msg.className = "small text-center mt-2 text-danger fw-bold";
          msg.textContent = err.message;
          msg.classList.remove("d-none");
        }
      } finally {
        btn.disabled = false;
        btn.innerHTML = `<i class="bi bi-envelope-check-fill me-1"></i>Save Brevo Setup`;
      }
    });

    document.getElementById("btnClearBrevoEmail")?.addEventListener("click", async () => {
      if (!window.confirm("Remove saved Brevo API key and fall back to Google Apps Script Gmail?")) return;
      try {
        const res = await window.apiFetch("/api/settings", {
          method: "PATCH",
          body: JSON.stringify({ brevo_api_key: "__CLEAR__" }),
        });
        if (res.settings) window.AppState.settings = res.settings;
        if (window.AppState.activeTab === "payments" && window.AppPayments?.render) {
          window.AppPayments.render();
        }
        this.openModal("google");
        window.AppNotifications.showToast("Brevo Removed", "Switched back to Apps Script Gmail.", "dark");
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },
};
