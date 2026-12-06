/* ==========================================================================
   PDF & PNG IMAGE EXPORT (WITH ATTACHED ID / AADHAAR PHOTOS) + SAFETY BACKUP
   - PDF downloads are strictly restricted to Admin role.
   ========================================================================== */

window.AppExport = {
  /**
   * Loads an image (SVG / PNG / JPG / WEBP / /api/file) as a PNG Data URL
   * so jsPDF and Canvas PNG exports can embed Aadhaar / ID / Receipt photos cleanly.
   */
  async loadImageAsDataUrl(rawUrl, maxW = 700, maxH = 440) {
    if (!rawUrl || window.AppUtils.isPdfUrl(rawUrl)) return null;
    const previewUrl = window.AppUtils.getPreviewUrl(rawUrl);
    if (!previewUrl) return null;

    try {
      return await new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        const timeout = setTimeout(() => resolve(null), 5000);

        img.onload = () => {
          clearTimeout(timeout);
          try {
            const w = img.naturalWidth || maxW;
            const h = img.naturalHeight || maxH;
            const scale = Math.min(maxW / w, maxH / h, 1);
            const cw = Math.max(1, Math.round(w * scale));
            const ch = Math.max(1, Math.round(h * scale));

            const c = document.createElement("canvas");
            c.width = cw;
            c.height = ch;
            const ctx = c.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, cw, ch);
            ctx.drawImage(img, 0, 0, cw, ch);
            resolve({ dataUrl: c.toDataURL("image/png"), width: cw, height: ch });
          } catch {
            resolve(null);
          }
        };

        img.onerror = () => {
          clearTimeout(timeout);
          resolve(null);
        };

        img.src = previewUrl;
      });
    } catch {
      return null;
    }
  },

  /**
   * Builds a clean A4 Monthly Master PDF containing all resident profiles & financial math.
   */
  buildMonthlyMasterPdf(month, profiles, pgName) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const generatedOn = new Date().toLocaleString("en-IN");

    const totalRent = profiles.reduce((s, p) => s + Number(p.monthly_rent || 0), 0);
    const totalSecurity = profiles.reduce((s, p) => s + Number(p.security_deposit || 0), 0);
    const totalBookingReg = profiles.reduce(
      (s, p) => s + Number(p.booking_amount || 0) + Number(p.registration_fee || 0),
      0
    );

    doc.setFillColor(20, 24, 31);
    doc.roundedRect(12, 10, 273, 22, 4, 4, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text(`${pgName || "The Elite Stay PG"} — Monthly Resident Profile Master Backup`, 18, 19);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(203, 213, 225);
    doc.text(
      `Month: ${monthLabel}   |   Total Residents: ${profiles.length}   |   Saved On: ${generatedOn}`,
      18,
      27
    );

    doc.setFillColor(236, 253, 245);
    doc.roundedRect(12, 36, 88, 13, 3, 3, "F");
    doc.setTextColor(4, 120, 87);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text(`Total Monthly Rent: ${window.AppUtils.formatRs(totalRent)}`, 16, 44);

    doc.setFillColor(238, 242, 255);
    doc.roundedRect(104, 36, 88, 13, 3, 3, "F");
    doc.setTextColor(67, 56, 202);
    doc.text(`Security Deposit Held: ${window.AppUtils.formatRs(totalSecurity)}`, 108, 44);

    doc.setFillColor(255, 251, 235);
    doc.roundedRect(196, 36, 89, 13, 3, 3, "F");
    doc.setTextColor(180, 83, 9);
    doc.text(`Booking + Reg. Fee: ${window.AppUtils.formatRs(totalBookingReg)}`, 200, 44);

    const rows = profiles.map((p, idx) => [
      idx + 1,
      p.full_name,
      p.resident_type,
      p.mobile_number,
      p.room_number || "-",
      p.room_type || "-",
      p.resident_type === "Employee"
        ? p.company_name || "Employee"
        : `${p.college_name || "-"} (${p.course_program || ""} ${p.study_year || ""})`,
      p.guardian_name ? `${p.guardian_name} (${p.guardian_mobile || "-"})` : "-",
      p.home_address || "-",
      window.AppUtils.formatRs(p.monthly_rent),
      window.AppUtils.formatRs(p.security_deposit),
      p.payment_mode || "-",
    ]);

    doc.autoTable({
      startY: 54,
      head: [[
        "#",
        "Full Name",
        "Type",
        "Mobile",
        "Room",
        "Sharing",
        "College / Company",
        "Guardian & Mobile",
        "Home Address",
        "Monthly Rent",
        "Security",
        "Mode",
      ]],
      body:
        rows.length > 0
          ? rows
          : [["-", "No resident profiles recorded for this month", "-", "-", "-", "-", "-", "-", "-", "-", "-", "-"]],
      styles: { fontSize: 7.5, cellPadding: 2.2, overflow: "linebreak" },
      headStyles: { fillColor: [15, 138, 95], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 12, right: 12 },
    });

    return { doc, totalRent };
  },

  /**
   * Downloads Monthly Master PDF (STRICTLY ADMIN-ONLY).
   */
  downloadMonthlyMasterPdf(month, profiles, pgName) {
    if (window.AppState.role !== "admin") {
      window.AppNotifications.showToast("Admin Only", "Only Admin can download PDF reports.", "warning");
      return;
    }
    const { doc } = this.buildMonthlyMasterPdf(month, profiles, pgName);
    doc.save(`EliteStay-Profiles-${month}.pdf`);
    window.AppNotifications.showToast("PDF Downloaded", `Saved monthly report for ${month}.`, "success");
  },

  /**
   * Auto-uploads Monthly Complete PDF Snapshot to Supabase Storage after any add/edit/delete!
   */
  async syncMonthlyPdfBackup(month, profiles, pgName, triggerEvent = "auto_sync") {
    if (window.AppState.role !== "admin") return null;
    try {
      const { doc, totalRent } = this.buildMonthlyMasterPdf(month, profiles, pgName);
      const dataUri = doc.output("datauristring");

      const res = await window.apiFetch("/api/backups", {
        method: "POST",
        body: JSON.stringify({
          billingMonth: month,
          recordCount: profiles.length,
          totalMonthlyRent: totalRent,
          triggerEvent,
          base64Pdf: dataUri,
        }),
      });

      if (res?.backup) {
        window.AppState.backups = [
          res.backup,
          ...(window.AppState.backups || []).filter((b) => b.id !== res.backup.id),
        ];
      }
      return res.backup;
    } catch (err) {
      console.warn("Auto PDF backup skipped:", err.message);
      return null;
    }
  },

  /**
   * Downloads an individual resident's complete profile (all 28 fields + ID/Aadhaar Photos) as A4 PDF (ADMIN-ONLY).
   */
  async downloadProfilePdf(p, pgName) {
    if (window.AppState.role !== "admin") {
      window.AppNotifications.showToast("Admin Only", "Only Admin can download PDF reports.", "warning");
      return;
    }

    window.AppNotifications.showToast("Preparing PDF...", "Embedding profile details & ID photos...", "dark");

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const monthLabel = window.AppUtils.getMonthLabel(p.billing_month);

    const [idImg, afImg, abImg, rcptImg] = await Promise.all([
      this.loadImageAsDataUrl(p.your_id_url),
      this.loadImageAsDataUrl(p.aadhaar_front_url),
      this.loadImageAsDataUrl(p.aadhaar_back_url),
      this.loadImageAsDataUrl(p.payment_receipt_url),
    ]);

    // Header Banner
    doc.setFillColor(20, 24, 31);
    doc.roundedRect(14, 12, 182, 28, 4, 4, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.text(`${pgName || "The Elite Stay PG"} — Resident Profile`, 20, 22);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(167, 243, 208);
    doc.text(
      `${p.full_name}  |  ${p.resident_type}  |  Room ${p.room_number || "-"} (${p.room_type || "-"})  |  ${monthLabel}`,
      20,
      31
    );

    if (idImg) {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(166, 14, 24, 24, 3, 3, "F");
      doc.addImage(idImg.dataUrl, "PNG", 167, 15, 22, 22);
    }

    const rows = [
      ["Timestamp", window.AppUtils.formatDateTime(p.form_timestamp)],
      ["Billing Month", monthLabel],
      ["Full Name", p.full_name],
      ["Are you a Student or Employee", p.resident_type],
      ["Email Address", p.email || "-"],
      ["Mobile Number", p.mobile_number || "-"],
      ["Father / Guardian Name", p.guardian_name || "-"],
      ["Parent / Guardian Mobile", p.guardian_mobile || "-"],
      ["Home Address", p.home_address || "-"],
      ["College / University Name", p.college_name || "-"],
      ["Course / Program", p.course_program || "-"],
      ["Which Year", p.study_year || "-"],
      ["Emp / Ref Full Name", p.emp_contact_name || "-"],
      ["Emp / Ref Mobile Number", p.emp_contact_mobile || "-"],
      ["Company Name", p.company_name || "-"],
      ["Company Address", p.company_address || "-"],
      ["Booking Date", window.AppUtils.formatDate(p.booking_date)],
      ["Shifting Date", window.AppUtils.formatDate(p.shifting_date)],
      ["Room Number", p.room_number || "-"],
      ["Room Type", p.room_type || "-"],
      ["Booking Amount", window.AppUtils.formatRs(p.booking_amount)],
      ["Registration Fee", window.AppUtils.formatRs(p.registration_fee)],
      ["Monthly Rent", window.AppUtils.formatRs(p.monthly_rent)],
      ["Security Deposit", window.AppUtils.formatRs(p.security_deposit)],
      ["Payment Mode", p.payment_mode || "-"],
    ];

    doc.autoTable({
      startY: 45,
      head: [["Field", "Resident Record Details"]],
      body: rows,
      styles: { fontSize: 8.6, cellPadding: 2.2 },
      columnStyles: { 0: { fontStyle: "bold", cellWidth: 62 } },
      headStyles: { fillColor: [15, 138, 95], textColor: 255 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 14, right: 14 },
    });

    // Page 2: Embedded Aadhaar Card, Your ID & Payment Receipt Photos!
    doc.addPage();
    doc.setFillColor(20, 24, 31);
    doc.roundedRect(14, 12, 182, 18, 4, 4, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text(`${p.full_name} — Attached Identity & Payment Documents`, 20, 23);

    const docBoxes = [
      { title: "Your ID (Photo / ID Card)", img: idImg, url: p.your_id_url, x: 14, y: 38 },
      { title: "Aadhaar Card – Front", img: afImg, url: p.aadhaar_front_url, x: 108, y: 38 },
      { title: "Aadhaar Card – Back", img: abImg, url: p.aadhaar_back_url, x: 14, y: 146 },
      { title: "Payment Receipt", img: rcptImg, url: p.payment_receipt_url, x: 108, y: 146 },
    ];

    for (const box of docBoxes) {
      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(box.x, box.y, 88, 94, 4, 4, "FD");
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text(box.title, box.x + 5, box.y + 8);

      if (box.img) {
        const ratio = Math.min(80 / box.img.width, 74 / box.img.height);
        const drawW = box.img.width * ratio;
        const drawH = box.img.height * ratio;
        doc.addImage(box.img.dataUrl, "PNG", box.x + (88 - drawW) / 2, box.y + 13, drawW, drawH);
      } else {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(100, 116, 139);
        const note = box.url
          ? window.AppUtils.isPdfUrl(box.url)
            ? "PDF file attached in portal"
            : "External document URL linked"
          : "Not uploaded yet";
        doc.text(note, box.x + 6, box.y + 48);
      }
    }

    const safeName = String(p.full_name || "resident").replace(/[^a-zA-Z0-9_-]/g, "_");
    doc.save(`${safeName}-Profile-${p.billing_month}.pdf`);
    window.AppNotifications.showToast("Profile PDF Saved", `${p.full_name} PDF with ID photos downloaded.`, "success");
  },

  /**
   * Renders a complete HD PNG Profile Card (all Screenshot 4 details + embedded Aadhaar/ID/Receipt photos).
   */
  async downloadProfileImage(p, pgName) {
    window.AppNotifications.showToast("Creating Card...", "Rendering full profile card with ID photos...", "dark");

    const [idImg, afImg, abImg, rcptImg] = await Promise.all([
      this.loadImageAsDataUrl(p.your_id_url, 400, 300),
      this.loadImageAsDataUrl(p.aadhaar_front_url, 400, 300),
      this.loadImageAsDataUrl(p.aadhaar_back_url, 400, 300),
      this.loadImageAsDataUrl(p.payment_receipt_url, 400, 300),
    ]);

    const canvas = document.createElement("canvas");
    canvas.width = 1140;
    canvas.height = 1980;
    const ctx = canvas.getContext("2d");

    // Soft Ivory Background
    const bgGrad = ctx.createLinearGradient(0, 0, 1140, 1980);
    bgGrad.addColorStop(0, "#f8f6f0");
    bgGrad.addColorStop(1, "#e7e3d7");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 1140, 1980);

    // Top Dark Banner Card
    ctx.fillStyle = "#14181f";
    ctx.beginPath();
    ctx.roundRect(48, 42, 1044, 215, 34);
    ctx.fill();

    ctx.fillStyle = "#34d399";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText((pgName || "THE ELITE STAY PG").toUpperCase(), 88, 98);

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 46px sans-serif";
    ctx.fillText(p.full_name || "Resident", 88, 158);

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "23px sans-serif";
    ctx.fillText(
      `${p.resident_type}  •  Room ${p.room_number || "-"} (${p.room_type || "-"})  •  ${window.AppUtils.getMonthLabel(p.billing_month)}`,
      88,
      208
    );

    if (idImg) {
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.roundRect(906, 66, 152, 152, 22);
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(912, 72, 140, 140, 18);
      ctx.clip();
      const tmpImg = new Image();
      tmpImg.src = idImg.dataUrl;
      await new Promise((r) => { tmpImg.onload = r; tmpImg.onerror = r; });
      ctx.drawImage(tmpImg, 912, 72, 140, 140);
      ctx.restore();
    }

    // Complete All-Fields Glass Card (Includes every field from Screenshot 4 + Full 28 Excel Headers)
    ctx.fillStyle = "rgba(255,255,255,0.94)";
    ctx.beginPath();
    ctx.roundRect(48, 282, 1044, 1290, 34);
    ctx.fill();

    const lines = [
      ["Timestamp", window.AppUtils.formatDateTime(p.form_timestamp)],
      ["Email Address", p.email || "-"],
      ["Mobile Number", p.mobile_number || "-"],
      ["Father / Guardian Name", p.guardian_name || "-"],
      ["Parent / Guardian Mobile", p.guardian_mobile || "-"],
      ["Home Address", p.home_address || "-"],
      p.resident_type === "Employee"
        ? ["Company Name", p.company_name || "-"]
        : ["College / University", p.college_name || "-"],
      p.resident_type === "Employee"
        ? ["Company Address", p.company_address || "-"]
        : ["Course / Program & Year", `${p.course_program || "-"} • ${p.study_year || "-"}`],
      ["Booking Date", window.AppUtils.formatDate(p.booking_date)],
      ["Shifting Date", window.AppUtils.formatDate(p.shifting_date)],
      ["Room Number & Type", `${p.room_number || "-"} (${p.room_type || "-"})`],
      ["Booking Amount", window.AppUtils.formatRs(p.booking_amount)],
      ["Registration Fee", window.AppUtils.formatRs(p.registration_fee)],
      ["Monthly Rent", window.AppUtils.formatRs(p.monthly_rent)],
      ["Security Deposit", window.AppUtils.formatRs(p.security_deposit)],
      ["Payment Mode", p.payment_mode || "-"],
    ];

    let y = 342;
    for (const [label, val] of lines) {
      ctx.fillStyle = "#64748b";
      ctx.font = "bold 21px sans-serif";
      ctx.fillText(label, 88, y);

      ctx.fillStyle = "#0f172a";
      ctx.font = "600 22px sans-serif";
      ctx.fillText(String(val).slice(0, 56), 420, y);

      ctx.strokeStyle = "rgba(15,23,42,0.08)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(88, y + 22);
      ctx.lineTo(1052, y + 22);
      ctx.stroke();

      y += 76;
    }

    // Bottom 4 Document Images Strip (Your ID, Aadhaar Front, Aadhaar Back, Payment Receipt)
    const docs = [
      { title: "Your ID", img: idImg },
      { title: "Aadhaar Front", img: afImg },
      { title: "Aadhaar Back", img: abImg },
      { title: "Receipt", img: rcptImg },
    ];

    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText("Identity & Payment Documents", 54, 1622);

    for (let i = 0; i < docs.length; i++) {
      const boxX = 48 + i * 266;
      const boxY = 1646;
      ctx.fillStyle = "rgba(255,255,255,0.96)";
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, 246, 250, 22);
      ctx.fill();

      ctx.fillStyle = "#475569";
      ctx.font = "bold 18px sans-serif";
      ctx.fillText(docs[i].title, boxX + 18, boxY + 34);

      if (docs[i].img) {
        const im = new Image();
        im.src = docs[i].img.dataUrl;
        await new Promise((r) => { im.onload = r; im.onerror = r; });
        ctx.drawImage(im, boxX + 16, boxY + 50, 214, 178);
      } else {
        ctx.fillStyle = "#94a3b8";
        ctx.font = "16px sans-serif";
        ctx.fillText("Not attached / PDF", boxX + 34, boxY + 145);
      }
    }

    ctx.fillStyle = "#64748b";
    ctx.font = "20px sans-serif";
    ctx.fillText(`Generated on ${new Date().toLocaleString("en-IN")} • The Elite Stay PG Portal`, 54, 1945);

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeName = String(p.full_name || "resident").replace(/[^a-zA-Z0-9_-]/g, "_");
      a.href = url;
      a.download = `${safeName}-Profile-${p.billing_month}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      window.AppNotifications.showToast("Profile Image Saved", `${p.full_name} PNG card with ID photos downloaded.`, "success");
    }, "image/png");
  },

  /* ========================================================================
     EXPENSE REPORT EXPORTS (OWNER REPORT IMAGE PNG + PDF + AUTO BACKUP)
     ======================================================================== */

  summarizeExpenses(entries) {
    const categoryTotals = {};
    const submitterTotals = {};
    let totalAmount = 0;

    for (const e of entries || []) {
      const rowTotal = Number(e.total_amount || 0);
      totalAmount += rowTotal;

      const who = String(e.submitted_by || "Staff").trim() || "Staff";
      submitterTotals[who] = (submitterTotals[who] || 0) + rowTotal;

      const cats = e.category_amounts || {};
      for (const [k, v] of Object.entries(cats)) {
        const val = Number(v || 0);
        if (val > 0) {
          categoryTotals[k] = (categoryTotals[k] || 0) + val;
        }
      }
    }

    const activeCategories = Object.entries(categoryTotals)
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);

    return { totalAmount, categoryTotals, submitterTotals, activeCategories };
  },

  buildExpenseReportPdf(entries, meta = {}) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pgName = meta.pgName || "The Elite Stay PG & Hostel";
    const periodLabel = meta.periodLabel || window.AppUtils.getMonthLabel(meta.month || "2026-12");
    const { totalAmount, categoryTotals, submitterTotals, activeCategories } = this.summarizeExpenses(entries);

    // Top Navy Banner (Matching Owner Infographic)
    doc.setFillColor(11, 44, 94);
    doc.roundedRect(12, 10, 273, 24, 4, 4, "F");
    doc.setFillColor(251, 191, 36);
    doc.roundedRect(110, 18, 86, 9, 3, 3, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text(`${pgName} — Expense Report`, 18, 18);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(`Total Submissions: ${(entries || []).length}  |  Generated: ${new Date().toLocaleString("en-IN")}`, 18, 28);

    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text(periodLabel, 153, 24, { align: "center" });

    // Top 6 dynamic categories + Other Categories if more
    const displayCols = activeCategories.slice(0, 6);
    const hasExtraCats = activeCategories.length > 6;

    const headRow = [
      "S.No.",
      "Date & Time",
      "Email",
      "Frequency",
      "Submitted By",
      ...displayCols,
      ...(hasExtraCats ? ["Other Cats"] : []),
      "Total (Rs.)",
    ];

    const bodyRows = (entries || []).map((e, idx) => {
      const cats = e.category_amounts || {};
      let extraSum = 0;
      if (hasExtraCats) {
        for (const [k, v] of Object.entries(cats)) {
          if (!displayCols.includes(k)) extraSum += Number(v || 0);
        }
      }
      return [
        idx + 1,
        window.AppUtils.formatDateTime(e.expense_timestamp || e.expense_date),
        e.email || "-",
        e.expense_frequency || "-",
        e.submitted_by || "-",
        ...displayCols.map((c) => (Number(cats[c] || 0) > 0 ? Number(cats[c]).toLocaleString("en-IN") : "-")),
        ...(hasExtraCats ? [extraSum > 0 ? extraSum.toLocaleString("en-IN") : "-"] : []),
        window.AppUtils.formatRs(e.total_amount),
      ];
    });

    doc.autoTable({
      startY: 38,
      head: [headRow],
      body: bodyRows.length ? bodyRows : [["-", "No expenses recorded for this period", "-", "-", "-", "Rs. 0"]],
      styles: { fontSize: 7.5, cellPadding: 2.2, overflow: "linebreak" },
      headStyles: { fillColor: [11, 44, 94], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 12, right: 12 },
    });

    let y = (doc.lastAutoTable?.finalY || 90) + 8;
    if (y > 165) {
      doc.addPage();
      y = 18;
    }

    // Bottom Summary Cards in PDF
    doc.setFillColor(254, 243, 199);
    doc.roundedRect(12, y, 68, 28, 3, 3, "F");
    doc.setFillColor(11, 44, 94);
    doc.roundedRect(12, y, 68, 8, 2, 2, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("Total Expense", 46, y + 5.5, { align: "center" });
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(15);
    doc.text(window.AppUtils.formatRs(totalAmount), 46, y + 21, { align: "center" });

    // Category Summary
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(84, y, 125, 28, 3, 3, "FD");
    doc.setFillColor(11, 44, 94);
    doc.roundedRect(84, y, 125, 8, 2, 2, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9);
    doc.text("Category-wise Total (Rs.)", 146, y + 5.5, { align: "center" });
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    const catSummaryLine = Object.entries(categoryTotals)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([k, v]) => `${k}: Rs.${Number(v).toLocaleString("en-IN")}`)
      .join("   |   ");
    doc.text(catSummaryLine || "No categories", 88, y + 15, { maxWidth: 117 });

    // Submitter Summary
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(213, y, 72, 28, 3, 3, "FD");
    doc.setFillColor(11, 44, 94);
    doc.roundedRect(213, y, 72, 8, 2, 2, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("Submitted By", 249, y + 5.5, { align: "center" });
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    let sy = y + 14;
    for (const [person, amt] of Object.entries(submitterTotals).sort((a, b) => b[1] - a[1]).slice(0, 4)) {
      doc.text(`${person}: ${window.AppUtils.formatRs(amt)}`, 217, sy);
      sy += 4.5;
    }

    return { doc, totalAmount };
  },

  downloadExpenseReportPdf(entries, meta = {}) {
    if (window.AppState.role !== "admin") {
      window.AppNotifications.showToast("Admin Only", "Only Admin can download PDF reports.", "warning");
      return;
    }
    const { doc } = this.buildExpenseReportPdf(entries, meta);
    const fileTag = String(meta.fileTag || meta.month || "report").replace(/[^a-zA-Z0-9_-]/g, "_");
    doc.save(`EliteStay-Expense-Report-${fileTag}.pdf`);
    window.AppNotifications.showToast("Expense PDF Saved", "Owner Expense PDF downloaded.", "success");
  },

  async syncMonthlyExpensePdfBackup(month, allMonthExpenses, pgName, triggerEvent = "auto_sync") {
    if (window.AppState.role !== "admin") return null;
    try {
      const { doc, totalAmount } = this.buildExpenseReportPdf(allMonthExpenses, {
        month,
        pgName,
        periodLabel: `${window.AppUtils.getMonthLabel(month)} (Full Month)`,
      });
      const dataUri = doc.output("datauristring");
      const res = await window.apiFetch("/api/backups", {
        method: "POST",
        body: JSON.stringify({
          module: "expenses",
          billingMonth: month,
          recordCount: allMonthExpenses.length,
          totalMonthlyRent: totalAmount,
          triggerEvent,
          base64Pdf: dataUri,
        }),
      });
      if (res?.backup) {
        window.AppState.backups = [
          res.backup,
          ...(window.AppState.backups || []).filter((b) => b.id !== res.backup.id),
        ];
      }
      return res.backup;
    } catch (err) {
      console.warn("Expense PDF backup skipped:", err.message);
      return null;
    }
  },

  /**
   * Renders the Owner Expense Report PNG Infographic matching the exact Navy & Gold design.
   */
  downloadExpenseReportImage(entries, meta = {}) {
    const list = entries || [];
    const pgName = meta.pgName || "The Elite Stay";
    const periodLabel = meta.periodLabel || window.AppUtils.getMonthLabel(meta.month || "2026-12");
    const { totalAmount, categoryTotals, submitterTotals, activeCategories } = this.summarizeExpenses(list);

    const displayCols = activeCategories.slice(0, 6);
    const hasExtra = activeCategories.length > 6;
    const catCols = hasExtra ? [...displayCols, "Other Cats"] : displayCols;

    const rowHeight = 56;
    const tableHeaderH = 74;
    const tableBodyH = Math.max(1, list.length) * rowHeight;
    const catEntries = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]);
    const subEntries = Object.entries(submitterTotals).sort((a, b) => b[1] - a[1]);
    const footerRows = Math.max(Math.ceil(catEntries.length / 4), subEntries.length, 2);
    const footerH = Math.max(200, 70 + footerRows * 46);

    const W = 1600;
    const H = 180 + tableHeaderH + tableBodyH + footerH + 70;

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // Soft Clean Off-White Canvas
    ctx.fillStyle = "#f4f7fb";
    ctx.fillRect(0, 0, W, H);

    // 1. Top Navy Blue Banner with Gold Accent Curve
    ctx.fillStyle = "#0a2a5c";
    ctx.fillRect(0, 0, W, 148);
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(130, 0);
    ctx.quadraticCurveTo(60, 80, 0, 148);
    ctx.closePath();
    ctx.fill();

    // PG Logo Text Left
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 34px sans-serif";
    ctx.fillText(pgName, 145, 72);
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "20px sans-serif";
    ctx.fillText("PG & Hostel Management", 145, 108);

    // Center Title + Gold Period Pill
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 44px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Expense Report", W / 2, 62);

    ctx.fillStyle = "#fbbf24";
    ctx.beginPath();
    ctx.roundRect(W / 2 - 220, 82, 440, 44, 22);
    ctx.fill();
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText(periodLabel, W / 2, 111);

    // Right Total Submissions Pill
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(W - 365, 42, 325, 64, 18);
    ctx.fill();
    ctx.fillStyle = "#0a2a5c";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText(`Total Submissions: ${list.length}`, W - 340, 83);

    // 2. Main Table Container
    const tableX = 36;
    const tableY = 176;
    const tableW = W - 72;

    // Column widths calculation
    const fixedWidths = [68, 210, 275, 165, 130]; // S.No, Timestamp, Email, Freq, Name
    const totalColW = 140;
    const fixedSum = fixedWidths.reduce((a, b) => a + b, 0) + totalColW;
    const remainingW = tableW - fixedSum;
    const catColW = catCols.length > 0 ? Math.floor(remainingW / catCols.length) : remainingW;

    const cols = [
      { title: "S.No.", w: fixedWidths[0], align: "center" },
      { title: "Date & Time", w: fixedWidths[1], align: "left" },
      { title: "Submitted By (Email)", w: fixedWidths[2], align: "left" },
      { title: "Frequency", w: fixedWidths[3], align: "center" },
      { title: "Name", w: fixedWidths[4], align: "center" },
      ...catCols.map((c) => ({ title: c, w: catColW, align: "center" })),
      { title: "Total (₹)", w: totalColW, align: "right", isTotal: true },
    ];

    // Table Outer Border
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(tableX, tableY, tableW, tableHeaderH + tableBodyH, 14);
    ctx.fill();
    ctx.stroke();

    // Table Header Bar
    let cx = tableX;
    for (let i = 0; i < cols.length; i++) {
      const col = cols[i];
      ctx.fillStyle = col.isTotal ? "#fde68a" : "#0b2e63";
      ctx.fillRect(cx, tableY, col.w, tableHeaderH);
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.beginPath();
      ctx.moveTo(cx + col.w, tableY);
      ctx.lineTo(cx + col.w, tableY + tableHeaderH);
      ctx.stroke();

      ctx.fillStyle = col.isTotal ? "#0f172a" : "#ffffff";
      ctx.font = "bold 17px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(String(col.title).slice(0, 20), cx + col.w / 2, tableY + 44);
      cx += col.w;
    }

    // Table Rows
    if (list.length === 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "22px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("No expense records found for this period.", tableX + tableW / 2, tableY + tableHeaderH + 36);
    } else {
      for (let r = 0; r < list.length; r++) {
        const item = list[r];
        const ry = tableY + tableHeaderH + r * rowHeight;
        const cats = item.category_amounts || {};
        let extraSum = 0;
        if (hasExtra) {
          for (const [k, v] of Object.entries(cats)) {
            if (!displayCols.includes(k)) extraSum += Number(v || 0);
          }
        }

        const vals = [
          String(r + 1),
          window.AppUtils.formatDateTime(item.expense_timestamp || item.expense_date),
          String(item.email || "-").slice(0, 28),
          item.expense_frequency || "-",
          item.submitted_by || "-",
          ...displayCols.map((c) => (Number(cats[c] || 0) > 0 ? Number(cats[c]).toLocaleString("en-IN") : "-")),
          ...(hasExtra ? [extraSum > 0 ? extraSum.toLocaleString("en-IN") : "-"] : []),
          Number(item.total_amount || 0).toLocaleString("en-IN"),
        ];

        cx = tableX;
        for (let c = 0; c < cols.length; c++) {
          const col = cols[c];
          ctx.fillStyle = col.isTotal ? "#fef3c7" : r % 2 === 1 ? "#f8fafc" : "#ffffff";
          ctx.fillRect(cx, ry, col.w, rowHeight);

          ctx.strokeStyle = "#e2e8f0";
          ctx.lineWidth = 1;
          ctx.strokeRect(cx, ry, col.w, rowHeight);

          ctx.fillStyle = "#0f172a";
          ctx.font = col.isTotal || c === 0 ? "bold 18px sans-serif" : "17px sans-serif";
          if (col.align === "right") {
            ctx.textAlign = "right";
            ctx.fillText(vals[c], cx + col.w - 14, ry + 35);
          } else if (col.align === "left") {
            ctx.textAlign = "left";
            ctx.fillText(vals[c], cx + 12, ry + 35);
          } else {
            ctx.textAlign = "center";
            ctx.fillText(vals[c], cx + col.w / 2, ry + 35);
          }
          cx += col.w;
        }
      }
    }

    // 3. Bottom 3 Summary Cards (Total Expense | Category-wise Total | Submitted By)
    const footY = tableY + tableHeaderH + tableBodyH + 28;
    const card1W = 360;
    const card2W = 790;
    const card3W = W - 72 - card1W - card2W - 44;

    // Card 1: Total Expense (Navy Header + Gold Body)
    ctx.fillStyle = "#fde68a";
    ctx.strokeStyle = "#0a2a5c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(36, footY, card1W, footerH, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#0a2a5c";
    ctx.beginPath();
    ctx.roundRect(36, footY, card1W, 52, [16, 16, 0, 0]);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 24px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Total Expense", 36 + card1W / 2, footY + 34);

    ctx.fillStyle = "#0a2a5c";
    ctx.font = "bold 54px sans-serif";
    ctx.fillText(`₹${Number(totalAmount).toLocaleString("en-IN")}`, 36 + card1W / 2, footY + footerH / 2 + 34);

    // Card 2: Category-wise Total (₹)
    const c2X = 36 + card1W + 22;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#0a2a5c";
    ctx.beginPath();
    ctx.roundRect(c2X, footY, card2W, footerH, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#0a2a5c";
    ctx.beginPath();
    ctx.roundRect(c2X, footY, card2W, 52, [16, 16, 0, 0]);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 24px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Category-wise Total (₹)", c2X + card2W / 2, footY + 34);

    if (catEntries.length === 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "20px sans-serif";
      ctx.fillText("No category data", c2X + card2W / 2, footY + 125);
    } else {
      const perRow = Math.min(4, Math.max(2, catEntries.length));
      const cellW = (card2W - 32) / perRow;
      catEntries.slice(0, 12).forEach(([catName, amt], idx) => {
        const colIdx = idx % perRow;
        const rowIdx = Math.floor(idx / perRow);
        const bx = c2X + 16 + colIdx * cellW + cellW / 2;
        const by = footY + 92 + rowIdx * 64;
        ctx.fillStyle = "#475569";
        ctx.font = "bold 15px sans-serif";
        ctx.fillText(String(catName).slice(0, 18), bx, by);
        ctx.fillStyle = "#0a2a5c";
        ctx.font = "bold 24px sans-serif";
        ctx.fillText(`₹${Number(amt).toLocaleString("en-IN")}`, bx, by + 28);
      });
    }

    // Card 3: Submitted By
    const c3X = c2X + card2W + 22;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#0a2a5c";
    ctx.beginPath();
    ctx.roundRect(c3X, footY, card3W, footerH, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#0a2a5c";
    ctx.beginPath();
    ctx.roundRect(c3X, footY, card3W, 52, [16, 16, 0, 0]);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 24px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Submitted By", c3X + card3W / 2, footY + 34);

    let sy = footY + 92;
    for (const [person, amt] of subEntries.slice(0, 5)) {
      ctx.textAlign = "left";
      ctx.fillStyle = "#1e293b";
      ctx.font = "bold 22px sans-serif";
      ctx.fillText(`${person}:`, c3X + 24, sy);
      ctx.textAlign = "right";
      ctx.fillStyle = "#0a2a5c";
      ctx.fillText(`₹${Number(amt).toLocaleString("en-IN")}`, c3X + card3W - 24, sy);
      ctx.strokeStyle = "#e2e8f0";
      ctx.beginPath();
      ctx.moveTo(c3X + 20, sy + 14);
      ctx.lineTo(c3X + card3W - 20, sy + 14);
      ctx.stroke();
      sy += 46;
    }

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const fileTag = String(meta.fileTag || meta.month || "report").replace(/[^a-zA-Z0-9_-]/g, "_");
      a.href = url;
      a.download = `EliteStay-Expense-Report-${fileTag}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      window.AppNotifications.showToast("Report Image Saved", "Owner Expense Report PNG downloaded.", "success");
    }, "image/png");
  },
};
