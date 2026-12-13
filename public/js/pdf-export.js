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
      if (rowTotal > 0) {
        submitterTotals[who] = (submitterTotals[who] || 0) + rowTotal;
      }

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
    doc.roundedRect(98, 18, 110, 9, 3, 3, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13.5);
    doc.text(`${pgName} — Expense Report`, 18, 18);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.text(`Total Submissions: ${(entries || []).length}  |  Generated: ${new Date().toLocaleString("en-IN")}`, 18, 28);

    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(periodLabel, 153, 24, { align: "center", maxWidth: 106 });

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
        window.AppUtils.formatDate(e.expense_date),
        e.email || "-",
        e.expense_frequency || "-",
        e.submitted_by || "-",
        ...displayCols.map((c) => (Number(cats[c] || 0) > 0 ? Number(cats[c]).toLocaleString("en-IN") : "-")),
        ...(hasExtraCats ? [extraSum > 0 ? extraSum.toLocaleString("en-IN") : "-"] : []),
        Number(e.total_amount || 0) === 0 && Object.keys(e.bill_files || {}).length > 0
          ? `${Object.keys(e.bill_files).length} Bill(s)`
          : window.AppUtils.formatRs(e.total_amount),
      ];
    });

    doc.autoTable({
      startY: 38,
      head: [headRow],
      body: bodyRows.length ? bodyRows : [["-", "No expenses recorded for this period", "-", "-", "-", "Rs. 0"]],
      styles: { fontSize: 7.2, cellPadding: 2, overflow: "linebreak" },
      headStyles: { fillColor: [11, 44, 94], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 12, right: 12 },
    });

    const subSorted = Object.entries(submitterTotals).sort((a, b) => b[1] - a[1]).slice(0, 12);
    const boxH = Math.max(30, 14 + subSorted.length * 4.8);
    let y = (doc.lastAutoTable?.finalY || 90) + 8;
    if (y + boxH > 196) {
      doc.addPage();
      y = 18;
    }

    // Bottom Summary Cards in PDF
    doc.setFillColor(254, 243, 199);
    doc.roundedRect(12, y, 68, boxH, 3, 3, "F");
    doc.setFillColor(11, 44, 94);
    doc.roundedRect(12, y, 68, 8, 2, 2, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("Total Expense", 46, y + 5.5, { align: "center" });
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(15);
    doc.text(window.AppUtils.formatRs(totalAmount), 46, y + 20, { align: "center", maxWidth: 62 });

    // Category Summary
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(84, y, 125, boxH, 3, 3, "FD");
    doc.setFillColor(11, 44, 94);
    doc.roundedRect(84, y, 125, 8, 2, 2, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9);
    doc.text("Category-wise Total (Rs.)", 146, y + 5.5, { align: "center" });
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.6);
    const catSummaryLine = Object.entries(categoryTotals)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([k, v]) => `${k}: Rs.${Number(v).toLocaleString("en-IN")}`)
      .join("   |   ");
    doc.text(catSummaryLine || "No categories", 88, y + 14, { maxWidth: 117 });

    // Submitter Summary
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(213, y, 72, boxH, 3, 3, "FD");
    doc.setFillColor(11, 44, 94);
    doc.roundedRect(213, y, 72, 8, 2, 2, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("Submitted By", 249, y + 5.5, { align: "center" });
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    let sy = y + 13.5;
    for (const [person, amt] of subSorted) {
      doc.text(`${person}: ${window.AppUtils.formatRs(amt)}`, 217, sy, { maxWidth: 64 });
      sy += 4.6;
    }

    return { doc, totalAmount };
  },

  /**
   * 1) COMPLETE DETAILED EXPENSE REPORT PDF (Includes ALL Dashboard Sections:
   *    Period & Week 1-4 Summary, Fixed Monthly vs Daily Running Split, Category % Share,
   *    Owner/Staff Share, Month Comparison, Complete Entry Ledger & Uploaded Bills URLs)
   */
  buildDetailedExpenseReportPdf(entries, meta = {}) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const list = entries || [];
    const month = meta.month || "2026-12";
    const pgName = meta.pgName || "The Elite Stay PG & Hostel";
    const periodLabel = meta.periodLabel || window.AppUtils.getMonthLabel(month);
    const allMonth = meta.allMonthExpenses || list;
    const { totalAmount, categoryTotals, submitterTotals } = this.summarizeExpenses(list);
    const fullMonthTotal = allMonth.reduce((s, e) => s + Number(e.total_amount || 0), 0);

    // Header Banner
    doc.setFillColor(11, 44, 94);
    doc.roundedRect(12, 10, 273, 24, 4, 4, "F");
    doc.setFillColor(251, 191, 36);
    doc.roundedRect(102, 18, 106, 9, 3, 3, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(`${pgName} — Complete Detailed Expense Report`, 18, 18);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.text(`Entries: ${list.length} | Generated: ${new Date().toLocaleString("en-IN")}`, 18, 28);
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(periodLabel, 155, 24, { align: "center", maxWidth: 102 });

    // Week 1-4 & Fixed vs Daily calculations
    const weekStats = [1, 2, 3, 4].map((w) => {
      const items = allMonth.filter((e) => Number(e.week_number || 1) === w);
      return { week: w, total: items.reduce((s, e) => s + Number(e.total_amount || 0), 0), count: items.length };
    });

    let monthlyFixed = 0;
    let dailyRunning = 0;
    let uploadedBillsCount = 0;
    const billsDirectory = [];
    for (const e of list) {
      const freq = String(e.expense_frequency || "");
      const amt = Number(e.total_amount || 0);
      if (/monthly/i.test(freq)) monthlyFixed += amt;
      else if (/daily|weekly/i.test(freq)) dailyRunning += amt;

      const bf = e.bill_files && typeof e.bill_files === "object" ? e.bill_files : {};
      for (const [bName, bUrl] of Object.entries(bf)) {
        if (String(bUrl || "").trim()) {
          uploadedBillsCount += 1;
          billsDirectory.push([window.AppUtils.formatDate(e.expense_date), `W${e.week_number}`, e.submitted_by || "-", bName, String(bUrl).trim()]);
        }
      }
      if (e.receipt_url && !Object.values(bf).includes(e.receipt_url)) {
        uploadedBillsCount += 1;
        billsDirectory.push([window.AppUtils.formatDate(e.expense_date), `W${e.week_number}`, e.submitted_by || "-", `${freq} Receipt`, String(e.receipt_url).trim()]);
      }
    }

    const monthlyPct = totalAmount > 0 ? Math.round((monthlyFixed / totalAmount) * 100) : 0;
    const dailyPct = totalAmount > 0 ? Math.max(0, 100 - monthlyPct) : 0;

    // Section 1: Summary & Weekly Breakdown
    doc.setTextColor(11, 44, 94);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("1. Period Overview, Fixed vs Daily Split & Week 1–4 Totals", 12, 41);

    doc.autoTable({
      startY: 44,
      head: [[
        "Selected Period Total", "Full Month Total", "Week 1 (1–7)", "Week 2 (8–14)",
        "Week 3 (15–21)", "Week 4 (22–End)", "Monthly Fixed", "Daily Running", "Bills Attached",
      ]],
      body: [[
        window.AppUtils.formatRs(totalAmount),
        window.AppUtils.formatRs(fullMonthTotal),
        `${window.AppUtils.formatRs(weekStats[0].total)} (${weekStats[0].count})`,
        `${window.AppUtils.formatRs(weekStats[1].total)} (${weekStats[1].count})`,
        `${window.AppUtils.formatRs(weekStats[2].total)} (${weekStats[2].count})`,
        `${window.AppUtils.formatRs(weekStats[3].total)} (${weekStats[3].count})`,
        `${window.AppUtils.formatRs(monthlyFixed)} (${monthlyPct}%)`,
        `${window.AppUtils.formatRs(dailyRunning)} (${dailyPct}%)`,
        `${uploadedBillsCount} File(s)`,
      ]],
      styles: { fontSize: 7.4, cellPadding: 2.2, halign: "center" },
      headStyles: { fillColor: [11, 44, 94], textColor: 255, fontStyle: "bold" },
      margin: { left: 12, right: 12 },
    });

    // Section 2: Category Share + Owner Share Tables
    let nextY = (doc.lastAutoTable?.finalY || 62) + 7;
    doc.setTextColor(11, 44, 94);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("2. Category-wise Spend & Percentage Share", 12, nextY);

    const catRows = Object.entries(categoryTotals)
      .sort((a, b) => b[1] - a[1])
      .map(([cat, amt], idx) => [
        idx + 1,
        cat,
        list.filter((e) => Number((e.category_amounts || {})[cat] || 0) > 0).length,
        window.AppUtils.formatRs(amt),
        totalAmount > 0 ? `${Math.round((amt / totalAmount) * 100)}%` : "0%",
      ]);

    doc.autoTable({
      startY: nextY + 3,
      head: [["#", "Category Name", "Entries", "Total Amount (Rs.)", "% Share"]],
      body: catRows.length ? catRows : [["-", "No monetary categories in this period", 0, "Rs. 0", "0%"]],
      styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [15, 138, 95], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 12, right: 12 },
    });

    nextY = (doc.lastAutoTable?.finalY || nextY + 25) + 7;
    if (nextY > 170) { doc.addPage(); nextY = 16; }
    doc.setTextColor(11, 44, 94);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("3. Owners / Staff Contribution Share", 12, nextY);

    const ownerRows = Object.entries(submitterTotals)
      .sort((a, b) => b[1] - a[1])
      .map(([who, amt], idx) => [
        idx + 1,
        who,
        list.filter((e) => (e.submitted_by || "Staff") === who).length,
        window.AppUtils.formatRs(amt),
        totalAmount > 0 ? `${Math.round((amt / totalAmount) * 100)}%` : "0%",
      ]);

    doc.autoTable({
      startY: nextY + 3,
      head: [["#", "Owner / Staff Name", "Entries Count", "Total Spend (Rs.)", "% Share"]],
      body: ownerRows.length ? ownerRows : [["-", "No owner spend recorded", 0, "Rs. 0", "0%"]],
      styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [37, 99, 235], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 12, right: 12 },
    });

    // Optional Two-Month Comparison / Trends Table if provided
    if (meta.compareSummary && meta.compareSummary.labelA && meta.compareSummary.labelB) {
      const cs = meta.compareSummary;
      nextY = (doc.lastAutoTable?.finalY || nextY + 25) + 7;
      if (nextY > 165) { doc.addPage(); nextY = 16; }
      doc.setTextColor(11, 44, 94);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text(`4. Two-Month Comparison (${cs.labelA} vs ${cs.labelB})`, 12, nextY);

      doc.autoTable({
        startY: nextY + 3,
        head: [["Metric", cs.labelA, cs.labelB, "Net Difference"]],
        body: [
          ["Total Monthly Spend", window.AppUtils.formatRs(cs.totalA), window.AppUtils.formatRs(cs.totalB), cs.diffLabel],
          ...(cs.weekRows || []),
        ],
        styles: { fontSize: 7.4, cellPadding: 2 },
        headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: "bold" },
        margin: { left: 12, right: 12 },
      });
    }

    // Complete Entry-by-Entry Ledger
    doc.addPage();
    doc.setTextColor(11, 44, 94);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.text("Complete Entry-by-Entry Detailed Ledger", 12, 16);

    const ledgerRows = list.map((e, idx) => {
      const itemsText = Object.entries(e.category_amounts || {})
        .filter(([, v]) => Number(v) > 0)
        .map(([k, v]) => `${k}: Rs.${Number(v).toLocaleString("en-IN")}`)
        .join(", ");
      const billsText = Object.keys(e.bill_files || {})
        .filter((k) => e.bill_files[k])
        .map((k) => `[Bill: ${k}]`)
        .join(", ");
      return [
        idx + 1,
        window.AppUtils.formatDate(e.expense_date),
        `W${e.week_number}`,
        e.submitted_by || "-",
        e.email || "-",
        e.expense_frequency || "-",
        [itemsText, billsText].filter(Boolean).join(" | ") || "-",
        e.notes || "-",
        Number(e.total_amount || 0) === 0 && Object.keys(e.bill_files || {}).length > 0
          ? `${Object.keys(e.bill_files).length} Bill(s)`
          : window.AppUtils.formatRs(e.total_amount),
      ];
    });

    doc.autoTable({
      startY: 20,
      head: [["#", "Date", "Wk", "Owner / Staff", "Email", "Type", "Items / Uploaded Bills", "Notes", "Total"]],
      body: ledgerRows.length ? ledgerRows : [["-", "-", "-", "No entries", "-", "-", "-", "-", "Rs. 0"]],
      styles: { fontSize: 7, cellPadding: 2, overflow: "linebreak" },
      headStyles: { fillColor: [11, 44, 94], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 12, right: 12 },
    });

    // Attached Bills & Receipts Directory (URL preservation so zero data loss!)
    if (billsDirectory.length > 0) {
      let bY = (doc.lastAutoTable?.finalY || 90) + 8;
      if (bY > 170) { doc.addPage(); bY = 16; }
      doc.setTextColor(11, 44, 94);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text("Attached Bills & Receipts Directory (Backup Links)", 12, bY);

      doc.autoTable({
        startY: bY + 3,
        head: [["Date", "Wk", "Uploaded By", "Bill / Receipt Type", "Direct Storage / Drive URL"]],
        body: billsDirectory,
        styles: { fontSize: 6.8, cellPadding: 2, overflow: "linebreak" },
        headStyles: { fillColor: [180, 83, 9], textColor: 255, fontStyle: "bold" },
        margin: { left: 12, right: 12 },
      });
    }

    return { doc, totalAmount };
  },

  downloadDetailedExpenseReportPdf(entries, meta = {}) {
    if (window.AppState.role !== "admin") {
      window.AppNotifications.showToast("Admin Only", "Only Admin can download Detailed Expense PDF.", "warning");
      return;
    }
    const { doc } = this.buildDetailedExpenseReportPdf(entries, meta);
    const fileTag = String(meta.fileTag || meta.month || "report").replace(/[^a-zA-Z0-9_-]/g, "_");
    doc.save(`EliteStay-Detailed-Expense-Report-${fileTag}.pdf`);
    window.AppNotifications.showToast("Detailed PDF Saved", "Complete All-Sections Expense PDF downloaded.", "success");
  },

  /**
   * 2) COLUMN-WISE EXCEL SHEET PDF (A3 Landscape Excel Grid)
   * Saves every entry column-by-column in spreadsheet table format with formula totals row
   * so data can always be read/restored cleanly from Excel PDF even if website/DB is lost.
   */
  buildExpenseExcelPdf(entries, meta = {}) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a3" });
    const list = entries || [];
    const month = meta.month || "2026-12";
    const pgName = meta.pgName || "The Elite Stay PG";
    const periodLabel = meta.periodLabel || window.AppUtils.getMonthLabel(month);
    const { totalAmount } = this.summarizeExpenses(list);

    // Collect full union of category columns in order of appearance + configured schema
    const colSet = new Set();
    const groups = window.AppExpenses?.getCategoryGroups?.() || {};
    for (const grpKey of ["Daily Expense", "Monthly Expense"]) {
      for (const c of groups[grpKey] || []) colSet.add(c);
    }
    for (const e of list) {
      for (const c of Object.keys(e.category_amounts || {})) {
        if (Number(e.category_amounts[c] || 0) > 0) colSet.add(c);
      }
    }
    const allCatCols = Array.from(colSet);
    const activeCatCols = allCatCols.filter((c) =>
      list.some((e) => Number((e.category_amounts || {})[c] || 0) > 0)
    );
    const sheetCats = activeCatCols.length > 0 ? activeCatCols : allCatCols.slice(0, 12);

    // Chunk categories up to 12 per wide A3 sheet page so columns remain spacious and readable
    const chunkSize = 12;
    const chunks = [];
    for (let i = 0; i < Math.max(1, sheetCats.length); i += chunkSize) {
      chunks.push(sheetCats.slice(i, i + chunkSize));
    }

    chunks.forEach((catSlice, pageIdx) => {
      if (pageIdx > 0) doc.addPage();

      // Excel Header Strip (Dark Excel Green)
      doc.setFillColor(20, 83, 45);
      doc.roundedRect(12, 10, 396, 18, 3, 3, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text(
        `${pgName} — Column-Wise Expense Excel Sheet (${periodLabel})${chunks.length > 1 ? ` [Sheet Part ${pageIdx + 1}/${chunks.length}]` : ""}`,
        18,
        18
      );
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.text(
        `Workbook: Expense_Sheet_${month} | Total Entries: ${list.length} | Grand Total: ${window.AppUtils.formatRs(totalAmount)} | Generated: ${new Date().toLocaleString("en-IN")}`,
        18,
        24.5
      );

      const isLastChunk = pageIdx === chunks.length - 1;
      const headRow = [
        "S.No.",
        "Date & Timestamp",
        "Wk",
        "Email Address",
        "Type",
        "Submitted By",
        ...catSlice,
        ...(isLastChunk ? ["Bills / Receipt URLs", "Notes", "Row Total (Rs.)"] : ["Row Total (Rs.)"]),
      ];

      const colTotals = {};
      for (const c of catSlice) colTotals[c] = 0;

      const bodyRows = list.map((e, rIdx) => {
        const cats = e.category_amounts || {};
        const catVals = catSlice.map((c) => {
          const v = Number(cats[c] || 0);
          colTotals[c] += v;
          return v > 0 ? v.toLocaleString("en-IN") : "";
        });

        const billsStr = [
          ...Object.entries(e.bill_files || {})
            .filter(([, u]) => u)
            .map(([k, u]) => `${k}: ${u}`),
          ...(e.receipt_url && !Object.values(e.bill_files || {}).includes(e.receipt_url) ? [e.receipt_url] : []),
        ].join(" | ");

        const rowTotalCell =
          Number(e.total_amount || 0) === 0 && Object.keys(e.bill_files || {}).length > 0
            ? `${Object.keys(e.bill_files).length} Bill(s)`
            : Number(e.total_amount || 0).toLocaleString("en-IN");

        return [
          rIdx + 1,
          window.AppUtils.formatDateTime(e.expense_timestamp || e.expense_date),
          `W${e.week_number}`,
          e.email || "-",
          e.expense_frequency || "-",
          e.submitted_by || "-",
          ...catVals,
          ...(isLastChunk ? [billsStr || "-", e.notes || "-", rowTotalCell] : [rowTotalCell]),
        ];
      });

      // Excel Formula Total Row at bottom
      const totalRow = [
        "TOTAL",
        `${list.length} Rows`,
        "-",
        "-",
        "ALL",
        "-",
        ...catSlice.map((c) => (colTotals[c] > 0 ? colTotals[c].toLocaleString("en-IN") : "0")),
        ...(isLastChunk ? ["-", "-", window.AppUtils.formatRs(totalAmount)] : [window.AppUtils.formatRs(totalAmount)]),
      ];

      doc.autoTable({
        startY: 32,
        head: [headRow],
        body: [...(bodyRows.length ? bodyRows : [["-", "No records", "-", "-", "-", "-", ...catSlice.map(() => "-"), ...(isLastChunk ? ["-", "-", "0"] : ["0"])]]), totalRow],
        theme: "grid",
        styles: { fontSize: 6.8, cellPadding: 1.8, overflow: "linebreak", lineColor: [203, 213, 225], lineWidth: 0.2 },
        headStyles: { fillColor: [22, 101, 52], textColor: 255, fontStyle: "bold" },
        alternateRowStyles: { fillColor: [240, 253, 244] },
        didParseCell(data) {
          if (data.section === "body" && data.row.index === bodyRows.length) {
            data.cell.styles.fillColor = [254, 243, 199];
            data.cell.styles.fontStyle = "bold";
            data.cell.styles.textColor = [15, 23, 42];
          }
        },
        margin: { left: 12, right: 12 },
      });
    });

    return { doc, totalAmount };
  },

  downloadExpenseExcelPdf(entries, meta = {}) {
    if (window.AppState.role !== "admin") {
      window.AppNotifications.showToast("Admin Only", "Only Admin can download Excel Sheet PDF.", "warning");
      return;
    }
    const { doc } = this.buildExpenseExcelPdf(entries, meta);
    const fileTag = String(meta.fileTag || meta.month || "sheet").replace(/[^a-zA-Z0-9_-]/g, "_");
    doc.save(`EliteStay-Expense-ExcelSheet-${fileTag}.pdf`);
    window.AppNotifications.showToast("Excel Sheet PDF Saved", "Column-wise Excel PDF downloaded.", "success");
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

  /**
   * Auto-saves BOTH Normal Report PDF AND Column-Wise Excel Sheet PDF into Supabase Storage
   * so Admin always has dual cloud PDF recovery snapshots (Excel format + Normal format).
   */
  async syncMonthlyExpensePdfBackup(month, allMonthExpenses, pgName, triggerEvent = "auto_sync") {
    if (window.AppState.role !== "admin") return null;
    try {
      const mLabel = `${window.AppUtils.getMonthLabel(month)} (Full Month)`;
      const { doc: normalDoc, totalAmount } = this.buildExpenseReportPdf(allMonthExpenses, {
        month,
        pgName,
        periodLabel: mLabel,
      });
      const { doc: excelDoc } = this.buildExpenseExcelPdf(allMonthExpenses, {
        month,
        pgName,
        periodLabel: mLabel,
      });

      const [resNormal, resExcel] = await Promise.all([
        window.apiFetch("/api/backups", {
          method: "POST",
          body: JSON.stringify({
            module: "expenses",
            reportType: "normal",
            billingMonth: month,
            recordCount: allMonthExpenses.length,
            totalMonthlyRent: totalAmount,
            triggerEvent: `${triggerEvent}_normal`,
            base64Pdf: normalDoc.output("datauristring"),
          }),
        }),
        window.apiFetch("/api/backups", {
          method: "POST",
          body: JSON.stringify({
            module: "expenses",
            reportType: "excel",
            billingMonth: month,
            recordCount: allMonthExpenses.length,
            totalMonthlyRent: totalAmount,
            triggerEvent: `${triggerEvent}_excel`,
            base64Pdf: excelDoc.output("datauristring"),
          }),
        }),
      ]);

      const added = [resExcel?.backup, resNormal?.backup].filter(Boolean);
      if (added.length > 0) {
        const addedIds = new Set(added.map((x) => x.id));
        window.AppState.backups = [
          ...added,
          ...(window.AppState.backups || []).filter((b) => !addedIds.has(b.id)),
        ];
      }
      return resNormal?.backup || resExcel?.backup || null;
    } catch (err) {
      console.warn("Expense PDF backup skipped:", err.message);
      return null;
    }
  },

  /**
   * Renders the Owner Expense Report PNG Infographic matching the Navy & Gold design
   * with strict cell clipping, wrapped headers, and dynamic widths so columns NEVER overlap.
   */
  downloadExpenseReportImage(entries, meta = {}) {
    if (window.AppState.role !== "admin") {
      window.AppNotifications.showToast("Admin Only", "Only Admin can download Owner Report PNG.", "warning");
      return;
    }
    const list = entries || [];
    const pgName = meta.pgName || "The Elite Stay";
    const periodLabel = meta.periodLabel || window.AppUtils.getMonthLabel(meta.month || "2026-12");
    const { totalAmount, categoryTotals, submitterTotals, activeCategories } = this.summarizeExpenses(list);

    const displayCols = activeCategories.slice(0, 6);
    const hasExtra = activeCategories.length > 6;
    const catCols = hasExtra ? [...displayCols, "Other Cats"] : displayCols;

    // Fixed column widths + guaranteed >= 155px per category column so labels never overlap
    const fixedWidths = [64, 175, 250, 155, 138]; // S.No., Date, Email, Type, Name
    const totalColW = 148;
    const minCatColW = 155;
    const minNeededTableW =
      fixedWidths.reduce((a, b) => a + b, 0) + totalColW + Math.max(1, catCols.length) * minCatColW;
    const W = Math.max(1720, minNeededTableW + 72);
    const tableW = W - 72;
    const fixedSum = fixedWidths.reduce((a, b) => a + b, 0) + totalColW;
    const remainingW = tableW - fixedSum;
    const catColW = catCols.length > 0 ? Math.floor(remainingW / catCols.length) : remainingW;

    const rowHeight = 58;
    const tableHeaderH = 88;
    const tableBodyH = Math.max(1, list.length) * rowHeight;

    const catEntries = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]).slice(0, 20);
    const subEntries = Object.entries(submitterTotals).sort((a, b) => b[1] - a[1]).slice(0, 20);
    const catPerRow = Math.min(4, Math.max(2, catEntries.length || 2));
    const catGridRows = Math.max(1, Math.ceil(catEntries.length / catPerRow));
    const footerContentH = Math.max(catGridRows * 74 + 34, subEntries.length * 46 + 24, 140);
    const footerH = 68 + footerContentH + 22;

    const H = 180 + tableHeaderH + tableBodyH + 30 + footerH + 36;

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // Canvas text helpers: strict clipping + word wrap + ellipsis so text never spills across borders
    const fitText = (text, maxW) => {
      let s = String(text || "");
      if (ctx.measureText(s).width <= maxW) return s;
      while (s.length > 2 && ctx.measureText(s + "...").width > maxW) {
        s = s.slice(0, -1);
      }
      return s + "...";
    };

    const wrapLines = (text, maxW, maxLines = 2) => {
      const words = String(text || "").trim().split(/\s+/);
      const lines = [];
      let cur = "";
      for (const word of words) {
        const test = cur ? `${cur} ${word}` : word;
        if (ctx.measureText(test).width <= maxW) {
          cur = test;
        } else {
          if (cur) lines.push(cur);
          cur = word;
          if (lines.length === maxLines - 1) break;
        }
      }
      if (cur) lines.push(cur);
      return lines.slice(0, maxLines).map((l) => fitText(l, maxW));
    };

    const drawClippedText = (text, x, y, w, h, align, font, color, multiLine = false) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + 4, y + 2, Math.max(4, w - 8), Math.max(4, h - 4));
      ctx.clip();
      ctx.font = font;
      ctx.fillStyle = color;
      const pad = 10;
      const maxW = Math.max(20, w - pad * 2);

      if (multiLine) {
        const lines = wrapLines(text, maxW, 2);
        const lineH = 22;
        const startY = y + h / 2 - ((lines.length - 1) * lineH) / 2 + 6;
        ctx.textAlign = "center";
        lines.forEach((line, idx) => {
          ctx.fillText(line, x + w / 2, startY + idx * lineH);
        });
      } else {
        const s = fitText(text, maxW);
        const ty = y + h / 2 + 6;
        if (align === "right") {
          ctx.textAlign = "right";
          ctx.fillText(s, x + w - pad, ty);
        } else if (align === "left") {
          ctx.textAlign = "left";
          ctx.fillText(s, x + pad, ty);
        } else {
          ctx.textAlign = "center";
          ctx.fillText(s, x + w / 2, ty);
        }
      }
      ctx.restore();
    };

    // Soft Off-White Background
    ctx.fillStyle = "#f4f7fb";
    ctx.fillRect(0, 0, W, H);

    // 1. Top Navy Blue Banner with Gold Accent Curve
    ctx.fillStyle = "#0a2a5c";
    ctx.fillRect(0, 0, W, 152);
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(136, 0);
    ctx.quadraticCurveTo(64, 82, 0, 152);
    ctx.closePath();
    ctx.fill();

    // PG Logo Title Left
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 32px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(fitText(pgName, 440), 145, 70);
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "19px sans-serif";
    ctx.fillText("PG & Hostel Expense Report", 145, 106);

    // Center Title + Gold Period Pill
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 42px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Owner Expense Report", W / 2, 60);

    const pillW = Math.min(540, Math.max(400, ctx.measureText(periodLabel).width + 90));
    ctx.fillStyle = "#fbbf24";
    ctx.beginPath();
    ctx.roundRect(W / 2 - pillW / 2, 82, pillW, 46, 23);
    ctx.fill();
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 21px sans-serif";
    ctx.fillText(fitText(periodLabel, pillW - 36), W / 2, 112);

    // Right Total Submissions Pill
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(W - 355, 44, 315, 64, 18);
    ctx.fill();
    ctx.fillStyle = "#0a2a5c";
    ctx.font = "bold 23px sans-serif";
    ctx.fillText(`Total Entries: ${list.length}`, W - 355 + 157, 84);

    // 2. Main Table
    const tableX = 36;
    const tableY = 178;

    const cols = [
      { title: "S.No.", w: fixedWidths[0], align: "center" },
      { title: "Date", w: fixedWidths[1], align: "center" },
      { title: "Worker Email", w: fixedWidths[2], align: "left" },
      { title: "Type", w: fixedWidths[3], align: "center" },
      { title: "Name", w: fixedWidths[4], align: "center" },
      ...catCols.map((c) => ({ title: c, w: catColW, align: "center" })),
      { title: "Total (₹)", w: totalColW, align: "right", isTotal: true },
    ];

    // Table Outer Container
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(tableX, tableY, tableW, tableHeaderH + tableBodyH, 14);
    ctx.fill();
    ctx.stroke();

    // Table Header Bar (Word-wrapped + Clipped!)
    let cx = tableX;
    for (let i = 0; i < cols.length; i++) {
      const col = cols[i];
      ctx.fillStyle = col.isTotal ? "#fde68a" : "#0b2e63";
      ctx.fillRect(cx, tableY, col.w, tableHeaderH);
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx + col.w, tableY);
      ctx.lineTo(cx + col.w, tableY + tableHeaderH);
      ctx.stroke();

      drawClippedText(
        col.title,
        cx,
        tableY,
        col.w,
        tableHeaderH,
        "center",
        "bold 16px sans-serif",
        col.isTotal ? "#0f172a" : "#ffffff",
        true
      );
      cx += col.w;
    }

    // Table Body Rows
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
          window.AppUtils.formatDate(item.expense_date || item.expense_timestamp),
          String(item.email || "-"),
          item.expense_frequency || "-",
          item.submitted_by || "-",
          ...displayCols.map((c) => (Number(cats[c] || 0) > 0 ? Number(cats[c]).toLocaleString("en-IN") : "-")),
          ...(hasExtra ? [extraSum > 0 ? extraSum.toLocaleString("en-IN") : "-"] : []),
          Number(item.total_amount || 0) === 0 && Object.keys(item.bill_files || {}).length > 0
            ? `${Object.keys(item.bill_files).length} Bill(s)`
            : `₹${Number(item.total_amount || 0).toLocaleString("en-IN")}`,
        ];

        cx = tableX;
        for (let c = 0; c < cols.length; c++) {
          const col = cols[c];
          ctx.fillStyle = col.isTotal ? "#fef3c7" : r % 2 === 1 ? "#f8fafc" : "#ffffff";
          ctx.fillRect(cx, ry, col.w, rowHeight);

          ctx.strokeStyle = "#e2e8f0";
          ctx.lineWidth = 1;
          ctx.strokeRect(cx, ry, col.w, rowHeight);

          drawClippedText(
            vals[c],
            cx,
            ry,
            col.w,
            rowHeight,
            col.align,
            col.isTotal || c === 0 ? "bold 17px sans-serif" : "16px sans-serif",
            "#0f172a",
            false
          );
          cx += col.w;
        }
      }
    }

    // 3. Bottom 3 Summary Cards (Proportional widths & dynamic height)
    const footY = tableY + tableHeaderH + tableBodyH + 30;
    const gap = 22;
    const card1W = Math.round((tableW - gap * 2) * 0.22);
    const card2W = Math.round((tableW - gap * 2) * 0.50);
    const card3W = tableW - gap * 2 - card1W - card2W;

    // Card 1: Total Expense
    ctx.fillStyle = "#fde68a";
    ctx.strokeStyle = "#0a2a5c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(tableX, footY, card1W, footerH, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#0a2a5c";
    ctx.beginPath();
    ctx.roundRect(tableX, footY, card1W, 54, [16, 16, 0, 0]);
    ctx.fill();
    drawClippedText("Total Expense", tableX, footY, card1W, 54, "center", "bold 22px sans-serif", "#ffffff", false);
    drawClippedText(
      `₹${Number(totalAmount).toLocaleString("en-IN")}`,
      tableX,
      footY + 54,
      card1W,
      footerH - 54,
      "center",
      "bold 48px sans-serif",
      "#0a2a5c",
      false
    );

    // Card 2: Category-wise Total (₹)
    const c2X = tableX + card1W + gap;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#0a2a5c";
    ctx.beginPath();
    ctx.roundRect(c2X, footY, card2W, footerH, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#0a2a5c";
    ctx.beginPath();
    ctx.roundRect(c2X, footY, card2W, 54, [16, 16, 0, 0]);
    ctx.fill();
    drawClippedText("Category-wise Total (₹)", c2X, footY, card2W, 54, "center", "bold 22px sans-serif", "#ffffff", false);

    if (catEntries.length === 0) {
      drawClippedText("No category data", c2X, footY + 54, card2W, footerH - 54, "center", "20px sans-serif", "#64748b", false);
    } else {
      const cellW = (card2W - 32) / catPerRow;
      catEntries.forEach(([catName, amt], idx) => {
        const colIdx = idx % catPerRow;
        const rowIdx = Math.floor(idx / catPerRow);
        const cellX = c2X + 16 + colIdx * cellW;
        const cellY = footY + 72 + rowIdx * 74;

        drawClippedText(catName, cellX, cellY, cellW, 38, "center", "bold 14px sans-serif", "#475569", true);
        drawClippedText(
          `₹${Number(amt).toLocaleString("en-IN")}`,
          cellX,
          cellY + 34,
          cellW,
          34,
          "center",
          "bold 21px sans-serif",
          "#0a2a5c",
          false
        );
      });
    }

    // Card 3: Submitted By / Workers
    const c3X = c2X + card2W + gap;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#0a2a5c";
    ctx.beginPath();
    ctx.roundRect(c3X, footY, card3W, footerH, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#0a2a5c";
    ctx.beginPath();
    ctx.roundRect(c3X, footY, card3W, 54, [16, 16, 0, 0]);
    ctx.fill();
    drawClippedText("Submitted By", c3X, footY, card3W, 54, "center", "bold 22px sans-serif", "#ffffff", false);

    let sy = footY + 72;
    for (const [person, amt] of subEntries) {
      const leftW = Math.max(120, card3W - 160);
      drawClippedText(`${person}:`, c3X + 10, sy - 6, leftW, 34, "left", "bold 20px sans-serif", "#1e293b", false);
      drawClippedText(
        `₹${Number(amt).toLocaleString("en-IN")}`,
        c3X + leftW,
        sy - 6,
        card3W - leftW - 10,
        34,
        "right",
        "bold 20px sans-serif",
        "#0a2a5c",
        false
      );
      ctx.strokeStyle = "#e2e8f0";
      ctx.beginPath();
      ctx.moveTo(c3X + 20, sy + 32);
      ctx.lineTo(c3X + card3W - 20, sy + 32);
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

  /* ========================================================================
     PAYMENT REPORT EXPORTS (OWNER PNG + NORMAL PDF + DETAILED PDF + EXCEL PDF + CLOUD SYNC)
     ======================================================================== */

  summarizePayments(entries) {
    let expectedRent = 0;
    let totalCollected = 0;
    let totalBalance = 0;
    let paidCount = 0;
    let partialCount = 0;
    let unpaidCount = 0;
    let ratingSum = 0;
    let ratingCount = 0;
    const roomTotals = {};
    const roomStats = {};
    const modeTotals = {};

    const normalizeRoom = (val) => {
      const s = String(val || "").trim().toLowerCase();
      if (!s) return "Other";
      if (s.includes("one") || s === "single" || s.startsWith("1")) return "Single";
      if (s.includes("two") || s.includes("double") || s.startsWith("2")) return "Two sharing";
      if (s.includes("three") || s.includes("triple") || s.startsWith("3")) return "Three sharing";
      if (s.includes("four") || s.startsWith("4")) return "Four sharing";
      return String(val || "Other").trim();
    };

    for (const p of entries || []) {
      const rent = Number(p.monthly_rent || 0);
      const paid = Number(p.amount_paid || 0);
      const normStatus = p.payment_status === "Overdue" ? "Unpaid" : (p.payment_status || "Paid");
      const bal = normStatus === "Paid" ? 0 : Math.max(0, rent - paid);

      expectedRent += rent;
      totalCollected += paid;
      totalBalance += bal;

      if (normStatus === "Paid") paidCount += 1;
      else if (normStatus === "Partial") partialCount += 1;
      else unpaidCount += 1;

      const rt = Number(p.rating || 0);
      if (rt > 0) {
        ratingSum += rt;
        ratingCount += 1;
      }

      const rType = normalizeRoom(p.room_type);
      roomTotals[rType] = (roomTotals[rType] || 0) + paid;
      if (!roomStats[rType]) roomStats[rType] = { count: 0, expected: 0, collected: 0, pending: 0 };
      roomStats[rType].count += 1;
      roomStats[rType].expected += rent;
      roomStats[rType].collected += paid;
      roomStats[rType].pending += bal;

      const pMode = p.payment_mode || "UPI";
      modeTotals[pMode] = (modeTotals[pMode] || 0) + paid;
    }

    const avgRating = ratingCount > 0 ? (ratingSum / ratingCount).toFixed(1) : "-";
    return {
      expectedRent,
      totalCollected,
      totalBalance,
      paidCount,
      partialCount,
      unpaidCount,
      avgRating,
      roomTotals,
      roomStats,
      modeTotals,
    };
  },

  buildPaymentReportPdf(entries, meta = {}) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const list = entries || [];
    const month = meta.month || "2026-12";
    const pgName = meta.pgName || "The Elite Stay PG & Hostel";
    const periodLabel = meta.periodLabel || window.AppUtils.getMonthLabel(month);
    const sum = this.summarizePayments(list);

    doc.setFillColor(11, 44, 94);
    doc.roundedRect(12, 10, 273, 24, 4, 4, "F");
    doc.setFillColor(251, 191, 36);
    doc.roundedRect(102, 18, 98, 9, 3, 3, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13.5);
    doc.text(`${pgName} — Rent & Payment Report`, 18, 18);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.text(`Entries: ${list.length} | Paid: ${sum.paidCount} | Pending: ${sum.partialCount + sum.unpaidCount}`, 18, 28);
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(periodLabel, 151, 24, { align: "center", maxWidth: 94 });

    const bodyRows = list.map((p, idx) => {
      const bal = Math.max(0, Number(p.monthly_rent || 0) - Number(p.amount_paid || 0));
      const statusLabel = p.payment_status === "Overdue" ? "Unpaid" : (p.payment_status || "Paid");
      return [
        idx + 1,
        p.full_name || "-",
        p.mobile_number || "-",
        `${p.room_number || "-"} (${p.room_type || "-"})`,
        window.AppUtils.formatRs(p.monthly_rent),
        window.AppUtils.formatRs(p.amount_paid),
        window.AppUtils.formatRs(bal),
        statusLabel,
        p.payment_mode || "-",
        p.payment_date ? window.AppUtils.formatDate(p.payment_date) : "-",
        p.rating ? `${p.rating}/5` : "-",
      ];
    });

    doc.autoTable({
      startY: 38,
      head: [["#", "Resident Name", "Mobile", "Room", "Rent", "Paid", "Due", "Status", "Mode", "Pay Date", "Rating"]],
      body: bodyRows.length ? bodyRows : [["-", "No payment records for this month", "-", "-", "-", "-", "-", "-", "-", "-", "-"]],
      styles: { fontSize: 7.4, cellPadding: 2, overflow: "linebreak" },
      headStyles: { fillColor: [11, 44, 94], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 12, right: 12 },
    });

    const y = Math.min(176, (doc.lastAutoTable?.finalY || 90) + 8);
    doc.setFillColor(254, 243, 199);
    doc.roundedRect(12, y, 273, 18, 3, 3, "F");
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text(
      `Expected Rent: ${window.AppUtils.formatRs(sum.expectedRent)}   |   Collected: ${window.AppUtils.formatRs(sum.totalCollected)}   |   Balance Due: ${window.AppUtils.formatRs(sum.totalBalance)}   |   Avg Rating: ${sum.avgRating}/5`,
      148,
      y + 11,
      { align: "center" }
    );

    return { doc, totalCollected: sum.totalCollected };
  },

  buildDetailedPaymentReportPdf(entries, meta = {}) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const list = entries || [];
    const month = meta.month || "2026-12";
    const pgName = meta.pgName || "The Elite Stay PG & Hostel";
    const periodLabel = meta.periodLabel || window.AppUtils.getMonthLabel(month);
    const sum = this.summarizePayments(list);
    const colRate = sum.expectedRent > 0 ? Math.round((sum.totalCollected / sum.expectedRent) * 100) : 0;

    doc.setFillColor(11, 44, 94);
    doc.roundedRect(12, 10, 273, 24, 4, 4, "F");
    doc.setFillColor(251, 191, 36);
    doc.roundedRect(102, 18, 106, 9, 3, 3, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(`${pgName} — Complete Detailed Payment Report`, 18, 18);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.text(`Total Residents: ${list.length} | Collection Rate: ${colRate}% | Generated: ${new Date().toLocaleString("en-IN")}`, 18, 28);
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(periodLabel, 155, 24, { align: "center", maxWidth: 102 });

    doc.setTextColor(11, 44, 94);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("1. Payment Collection KPIs & Paid vs Unpaid Overview", 12, 41);

    doc.autoTable({
      startY: 44,
      head: [["Expected Rent", "Total Collected", "Pending Balance", "Paid Count", "Partial", "Unpaid", "Avg Rating"]],
      body: [[
        window.AppUtils.formatRs(sum.expectedRent),
        `${window.AppUtils.formatRs(sum.totalCollected)} (${colRate}%)`,
        window.AppUtils.formatRs(sum.totalBalance),
        sum.paidCount,
        sum.partialCount,
        sum.unpaidCount,
        `${sum.avgRating} / 5`,
      ]],
      styles: { fontSize: 7.6, cellPadding: 2.2, halign: "center" },
      headStyles: { fillColor: [11, 44, 94], textColor: 255, fontStyle: "bold" },
      margin: { left: 12, right: 12 },
    });

    let nextY = (doc.lastAutoTable?.finalY || 62) + 7;
    doc.setTextColor(11, 44, 94);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("2. Room Sharing Collection (Single / Double / Triple / Four) & Payment Mode Breakdown", 12, nextY);

    const roomRows = Object.entries(sum.roomStats).map(([rt, st]) => [
      rt,
      st.count,
      window.AppUtils.formatRs(st.expected),
      window.AppUtils.formatRs(st.collected),
      window.AppUtils.formatRs(st.pending),
    ]);
    doc.autoTable({
      startY: nextY + 3,
      head: [["Room Type", "Res", "Expected", "Collected", "Pending"]],
      body: roomRows.length ? roomRows : [["-", 0, "Rs. 0", "Rs. 0", "Rs. 0"]],
      styles: { fontSize: 7.3, cellPadding: 2 },
      headStyles: { fillColor: [15, 138, 95], textColor: 255, fontStyle: "bold" },
      margin: { left: 12, right: 138 },
    });

    const modeRows = Object.entries(sum.modeTotals).map(([md, amt]) => [
      md,
      list.filter((p) => (p.payment_mode || "UPI") === md).length,
      window.AppUtils.formatRs(amt),
    ]);
    doc.autoTable({
      startY: nextY + 3,
      head: [["Payment Mode", "Entries", "Amount Collected"]],
      body: modeRows.length ? modeRows : [["-", 0, "Rs. 0"]],
      styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [37, 99, 235], textColor: 255, fontStyle: "bold" },
      margin: { left: 168, right: 12 },
    });

    if (meta.compareSummary && meta.compareSummary.labelA && meta.compareSummary.labelB) {
      const cs = meta.compareSummary;
      nextY = (doc.lastAutoTable?.finalY || nextY + 30) + 7;
      if (nextY > 165) { doc.addPage(); nextY = 16; }
      doc.setTextColor(11, 44, 94);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text(`3. Two-Month Payment Comparison (${cs.labelA} vs ${cs.labelB})`, 12, nextY);
      doc.autoTable({
        startY: nextY + 3,
        head: [["Metric", cs.labelA, cs.labelB, "Difference"]],
        body: [
          ["Collected Rent", window.AppUtils.formatRs(cs.collectedA), window.AppUtils.formatRs(cs.collectedB), cs.diffLabel],
          ["Pending Balance", window.AppUtils.formatRs(cs.balanceA), window.AppUtils.formatRs(cs.balanceB), cs.balDiffLabel],
        ],
        styles: { fontSize: 7.4, cellPadding: 2 },
        headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: "bold" },
        margin: { left: 12, right: 12 },
      });
    }

    doc.addPage();
    doc.setTextColor(11, 44, 94);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.text("Complete Resident Payment Ledger & Receipts", 12, 16);

    const ledgerRows = list.map((p, idx) => {
      const bal = Math.max(0, Number(p.monthly_rent || 0) - Number(p.amount_paid || 0));
      const statusLabel = p.payment_status === "Overdue" ? "Unpaid" : (p.payment_status || "Paid");
      return [
        idx + 1,
        p.full_name || "-",
        p.resident_type || "Student",
        p.mobile_number || "-",
        `${p.room_number || "-"} (${p.room_type || "-"})`,
        p.amount_type || "Monthly Rent",
        window.AppUtils.formatRs(p.monthly_rent),
        window.AppUtils.formatRs(p.amount_paid),
        bal > 0 ? window.AppUtils.formatRs(bal) : "-",
        statusLabel,
        p.payment_date ? window.AppUtils.formatDate(p.payment_date) : "-",
        p.rating || "-",
        p.receipt_url || "-",
      ];
    });

    doc.autoTable({
      startY: 20,
      head: [["#", "Name", "Type", "Mobile", "Room", "Amt Type", "Rent", "Paid", "Due", "Status", "Pay Date", "Rate", "Receipt URL"]],
      body: ledgerRows.length ? ledgerRows : [["-", "No records", "-", "-", "-", "-", "-", "-", "-", "-", "-", "-", "-"]],
      styles: { fontSize: 6.5, cellPadding: 1.7, overflow: "linebreak" },
      headStyles: { fillColor: [11, 44, 94], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 12, right: 12 },
    });

    return { doc, totalCollected: sum.totalCollected };
  },

  buildPaymentExcelPdf(entries, meta = {}) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a3" });
    const list = entries || [];
    const month = meta.month || "2026-12";
    const pgName = meta.pgName || "The Elite Stay PG";
    const periodLabel = meta.periodLabel || window.AppUtils.getMonthLabel(month);
    const sum = this.summarizePayments(list);
    const schemaCols = window.AppPayments?.getColumnsSchema ? window.AppPayments.getColumnsSchema() : [
      { key: "payment_timestamp", label: "Timestamp" },
      { key: "email", label: "Email Address" },
      { key: "resident_type", label: "Are you a Student or Employee" },
      { key: "full_name", label: "Full Name" },
      { key: "mobile_number", label: "Mobile Number" },
      { key: "room_number", label: "Room Number" },
      { key: "room_type", label: "Room Type" },
      { key: "fee_month_label", label: "Fee Month" },
      { key: "monthly_rent", label: "Monthly Rent" },
      { key: "amount_type", label: "Amount Type" },
      { key: "amount_paid", label: "Amount Paid" },
      { key: "payment_date", label: "Payment Date" },
      { key: "payment_mode", label: "Payment Mode" },
      { key: "receipt_url", label: "Payment Screenshot / Receipt" },
      { key: "rating", label: "Rating" },
    ];

    doc.setFillColor(20, 83, 45);
    doc.roundedRect(12, 10, 396, 18, 3, 3, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(`${pgName} — Column-Wise Student Payment Excel Sheet (${periodLabel})`, 18, 18);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.text(
      `Workbook: Payment_Sheet_${month} | Entries: ${list.length} | Collected: ${window.AppUtils.formatRs(sum.totalCollected)} | Balance Due: ${window.AppUtils.formatRs(sum.totalBalance)} | Columns: ${schemaCols.length}`,
      18,
      24.5
    );

    const headRow = ["S.No.", ...schemaCols.map((c) => c.label), "Balance Due", "Status"];

    const readColCell = (p, col) => {
      if (col.isCustom) return String(p.custom_fields?.[col.key] ?? "-");
      switch (col.key) {
        case "payment_timestamp": return window.AppUtils.formatDateTime(p.payment_timestamp);
        case "monthly_rent":
        case "amount_paid": return Number(p[col.key] || 0).toLocaleString("en-IN");
        case "payment_date": return p.payment_date || "-";
        case "rating": return p.rating || "-";
        case "fee_month_label": return p.fee_month_label || month;
        default: return p[col.key] || "-";
      }
    };

    const bodyRows = list.map((p, idx) => {
      const bal = Math.max(0, Number(p.monthly_rent || 0) - Number(p.amount_paid || 0));
      const statusLabel = p.payment_status === "Overdue" ? "Unpaid" : (p.payment_status || "Paid");
      return [
        idx + 1,
        ...schemaCols.map((c) => readColCell(p, c)),
        bal > 0 ? bal.toLocaleString("en-IN") : "0",
        statusLabel,
      ];
    });

    const totalRow = [
      "TOTAL",
      ...schemaCols.map((c) => {
        if (c.key === "payment_timestamp") return `${list.length} Rows`;
        if (c.key === "monthly_rent") return sum.expectedRent.toLocaleString("en-IN");
        if (c.key === "amount_paid") return sum.totalCollected.toLocaleString("en-IN");
        if (c.key === "rating") return `${sum.avgRating}/5`;
        return "-";
      }),
      sum.totalBalance.toLocaleString("en-IN"),
      `${sum.paidCount} Paid / ${sum.partialCount + sum.unpaidCount} Due`,
    ];

    doc.autoTable({
      startY: 32,
      head: [headRow],
      body: [...(bodyRows.length ? bodyRows : [Array(headRow.length).fill("-")]), totalRow],
      theme: "grid",
      styles: { fontSize: 6.4, cellPadding: 1.6, overflow: "linebreak", lineColor: [203, 213, 225], lineWidth: 0.2 },
      headStyles: { fillColor: [22, 101, 52], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [240, 253, 244] },
      didParseCell(data) {
        if (data.section === "body" && data.row.index === bodyRows.length) {
          data.cell.styles.fillColor = [254, 243, 199];
          data.cell.styles.fontStyle = "bold";
          data.cell.styles.textColor = [15, 23, 42];
        }
      },
      margin: { left: 12, right: 12 },
    });

    return { doc, totalCollected: sum.totalCollected };
  },

  downloadPaymentReportPdf(entries, meta = {}) {
    if (window.AppState.role !== "admin") {
      window.AppNotifications.showToast("Admin Only", "Only Admin can download Payment PDF.", "warning");
      return;
    }
    const { doc } = this.buildPaymentReportPdf(entries, meta);
    const fileTag = String(meta.fileTag || meta.month || "report").replace(/[^a-zA-Z0-9_-]/g, "_");
    doc.save(`EliteStay-Payment-Report-${fileTag}.pdf`);
    window.AppNotifications.showToast("Payment PDF Saved", "Payment report PDF downloaded.", "success");
  },

  downloadDetailedPaymentReportPdf(entries, meta = {}) {
    if (window.AppState.role !== "admin") {
      window.AppNotifications.showToast("Admin Only", "Only Admin can download Detailed Payment PDF.", "warning");
      return;
    }
    const { doc } = this.buildDetailedPaymentReportPdf(entries, meta);
    const fileTag = String(meta.fileTag || meta.month || "report").replace(/[^a-zA-Z0-9_-]/g, "_");
    doc.save(`EliteStay-Detailed-Payment-Report-${fileTag}.pdf`);
    window.AppNotifications.showToast("Detailed PDF Saved", "Complete Payment PDF downloaded.", "success");
  },

  downloadPaymentExcelPdf(entries, meta = {}) {
    if (window.AppState.role !== "admin") {
      window.AppNotifications.showToast("Admin Only", "Only Admin can download Payment Excel PDF.", "warning");
      return;
    }
    const { doc } = this.buildPaymentExcelPdf(entries, meta);
    const fileTag = String(meta.fileTag || meta.month || "sheet").replace(/[^a-zA-Z0-9_-]/g, "_");
    doc.save(`EliteStay-Payment-ExcelSheet-${fileTag}.pdf`);
    window.AppNotifications.showToast("Excel Sheet PDF Saved", "Column-wise Payment Excel PDF downloaded.", "success");
  },

  async syncMonthlyPaymentPdfBackup(month, allMonthPayments, pgName, triggerEvent = "auto_sync") {
    if (window.AppState.role !== "admin") return null;
    try {
      const mLabel = `${window.AppUtils.getMonthLabel(month)} (Full Month)`;
      const { doc: normalDoc, totalCollected } = this.buildPaymentReportPdf(allMonthPayments, {
        month,
        pgName,
        periodLabel: mLabel,
      });
      const { doc: excelDoc } = this.buildPaymentExcelPdf(allMonthPayments, {
        month,
        pgName,
        periodLabel: mLabel,
      });

      const [resNormal, resExcel] = await Promise.all([
        window.apiFetch("/api/backups", {
          method: "POST",
          body: JSON.stringify({
            module: "payments",
            reportType: "normal",
            billingMonth: month,
            recordCount: allMonthPayments.length,
            totalMonthlyRent: totalCollected,
            triggerEvent: `${triggerEvent}_normal`,
            base64Pdf: normalDoc.output("datauristring"),
          }),
        }),
        window.apiFetch("/api/backups", {
          method: "POST",
          body: JSON.stringify({
            module: "payments",
            reportType: "excel",
            billingMonth: month,
            recordCount: allMonthPayments.length,
            totalMonthlyRent: totalCollected,
            triggerEvent: `${triggerEvent}_excel`,
            base64Pdf: excelDoc.output("datauristring"),
          }),
        }),
      ]);

      const added = [resExcel?.backup, resNormal?.backup].filter(Boolean);
      if (added.length > 0) {
        const addedIds = new Set(added.map((x) => x.id));
        window.AppState.backups = [
          ...added,
          ...(window.AppState.backups || []).filter((b) => !addedIds.has(b.id)),
        ];
      }
      return resNormal?.backup || resExcel?.backup || null;
    } catch (err) {
      console.warn("Payment PDF backup skipped:", err.message);
      return null;
    }
  },

  downloadPaymentReportImage(entries, meta = {}) {
    if (window.AppState.role !== "admin") {
      window.AppNotifications.showToast("Admin Only", "Only Admin can download Owner Payment PNG.", "warning");
      return;
    }
    const list = entries || [];
    const pgName = meta.pgName || "The Elite Stay PG";
    const periodLabel = meta.periodLabel || window.AppUtils.getMonthLabel(meta.month || "2026-12");
    const sum = this.summarizePayments(list);

    const rowHeight = 52;
    const tableHeaderH = 76;
    const tableBodyH = Math.max(1, list.length) * rowHeight;
    const footerH = 220;
    const W = 1860;
    const H = 180 + tableHeaderH + tableBodyH + 30 + footerH + 36;

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    const fitText = (text, maxW) => {
      let s = String(text || "");
      if (ctx.measureText(s).width <= maxW) return s;
      while (s.length > 2 && ctx.measureText(s + "...").width > maxW) s = s.slice(0, -1);
      return s + "...";
    };

    const drawCell = (text, x, y, w, h, align, font, color) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + 4, y + 2, Math.max(4, w - 8), Math.max(4, h - 4));
      ctx.clip();
      ctx.font = font;
      ctx.fillStyle = color;
      const pad = 10;
      const s = fitText(text, Math.max(20, w - pad * 2));
      const ty = y + h / 2 + 6;
      if (align === "right") {
        ctx.textAlign = "right";
        ctx.fillText(s, x + w - pad, ty);
      } else if (align === "left") {
        ctx.textAlign = "left";
        ctx.fillText(s, x + pad, ty);
      } else {
        ctx.textAlign = "center";
        ctx.fillText(s, x + w / 2, ty);
      }
      ctx.restore();
    };

    ctx.fillStyle = "#f4f7fb";
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#0a2a5c";
    ctx.fillRect(0, 0, W, 152);
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(136, 0);
    ctx.quadraticCurveTo(64, 82, 0, 152);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 32px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(fitText(pgName, 440), 145, 70);
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "19px sans-serif";
    ctx.fillText("PG Rent & Fee Collection", 145, 106);

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 42px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Owner Payment Report", W / 2, 60);

    const pillW = Math.min(520, Math.max(380, ctx.measureText(periodLabel).width + 90));
    ctx.fillStyle = "#fbbf24";
    ctx.beginPath();
    ctx.roundRect(W / 2 - pillW / 2, 82, pillW, 46, 23);
    ctx.fill();
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 21px sans-serif";
    ctx.fillText(fitText(periodLabel, pillW - 36), W / 2, 112);

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(W - 365, 44, 325, 64, 18);
    ctx.fill();
    ctx.fillStyle = "#0a2a5c";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText(`Paid: ${sum.paidCount} | Due: ${sum.partialCount + sum.unpaidCount}`, W - 365 + 162, 84);

    const tableX = 36;
    const tableY = 178;
    const cols = [
      { title: "S.No.", w: 66, align: "center" },
      { title: "Resident Name", w: 325, align: "left" },
      { title: "Mobile", w: 165, align: "center" },
      { title: "Room", w: 185, align: "center" },
      { title: "Monthly Rent", w: 160, align: "right" },
      { title: "Amount Paid", w: 165, align: "right", isPaid: true },
      { title: "Balance Due", w: 155, align: "right" },
      { title: "Status", w: 145, align: "center" },
      { title: "Mode / Date", w: 322, align: "center" },
    ];
    const tableW = cols.reduce((s, c) => s + c.w, 0);

    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(tableX, tableY, tableW, tableHeaderH + tableBodyH, 14);
    ctx.fill();
    ctx.stroke();

    let cx = tableX;
    for (const col of cols) {
      ctx.fillStyle = col.isPaid ? "#fde68a" : "#0b2e63";
      ctx.fillRect(cx, tableY, col.w, tableHeaderH);
      drawCell(col.title, cx, tableY, col.w, tableHeaderH, "center", "bold 17px sans-serif", col.isPaid ? "#0f172a" : "#ffffff");
      cx += col.w;
    }

    for (let r = 0; r < list.length; r++) {
      const p = list[r];
      const ry = tableY + tableHeaderH + r * rowHeight;
      const bal = Math.max(0, Number(p.monthly_rent || 0) - Number(p.amount_paid || 0));
      const statusLabel = p.payment_status === "Overdue" ? "Unpaid" : (p.payment_status || "Paid");
      const vals = [
        String(r + 1),
        p.full_name || "-",
        p.mobile_number || "-",
        `${p.room_number || "-"} (${p.room_type || "-"})`,
        `₹${Number(p.monthly_rent || 0).toLocaleString("en-IN")}`,
        `₹${Number(p.amount_paid || 0).toLocaleString("en-IN")}`,
        bal > 0 ? `₹${bal.toLocaleString("en-IN")}` : "-",
        statusLabel,
        `${p.payment_mode || "-"} • ${p.payment_date ? window.AppUtils.formatDate(p.payment_date) : "Unpaid"}`,
      ];

      cx = tableX;
      for (let c = 0; c < cols.length; c++) {
        const col = cols[c];
        ctx.fillStyle = col.isPaid ? "#fef3c7" : r % 2 === 1 ? "#f8fafc" : "#ffffff";
        ctx.fillRect(cx, ry, col.w, rowHeight);
        ctx.strokeStyle = "#e2e8f0";
        ctx.strokeRect(cx, ry, col.w, rowHeight);
        const textCol = c === 7 && statusLabel !== "Paid" ? "#dc2626" : "#0f172a";
        drawCell(vals[c], cx, ry, col.w, rowHeight, col.align, col.isPaid || c === 7 ? "bold 16px sans-serif" : "15px sans-serif", textCol);
        cx += col.w;
      }
    }

    // Bottom 3 Cards: Total Collected | Pending Balance | Status Count
    const footY = tableY + tableHeaderH + tableBodyH + 30;
    const gap = 22;
    const cardW = Math.floor((tableW - gap * 2) / 3);
    const cards = [
      { title: "Total Collected Rent", val: `₹${sum.totalCollected.toLocaleString("en-IN")}`, sub: `Expected: ₹${sum.expectedRent.toLocaleString("en-IN")}`, bg: "#fde68a" },
      { title: "Pending Due Balance", val: `₹${sum.totalBalance.toLocaleString("en-IN")}`, sub: `Unpaid: ${sum.unpaidCount} | Partial: ${sum.partialCount}`, bg: "#ffffff" },
      { title: "Status & Avg Rating", val: `${sum.paidCount} Paid / ${sum.partialCount + sum.unpaidCount} Due`, sub: `Average Rating: ${sum.avgRating} / 5 ★`, bg: "#ffffff" },
    ];

    cards.forEach((card, i) => {
      const fx = tableX + i * (cardW + gap);
      ctx.fillStyle = card.bg;
      ctx.strokeStyle = "#0a2a5c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(fx, footY, cardW, footerH, 18);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#0a2a5c";
      ctx.beginPath();
      ctx.roundRect(fx, footY, cardW, 54, [16, 16, 0, 0]);
      ctx.fill();
      drawCell(card.title, fx, footY, cardW, 54, "center", "bold 22px sans-serif", "#ffffff");
      drawCell(card.val, fx, footY + 66, cardW, 74, "center", "bold 40px sans-serif", "#0a2a5c");
      drawCell(card.sub, fx, footY + 144, cardW, 46, "center", "bold 18px sans-serif", "#475569");
    });

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const fileTag = String(meta.fileTag || meta.month || "report").replace(/[^a-zA-Z0-9_-]/g, "_");
      a.href = url;
      a.download = `EliteStay-Payment-Report-${fileTag}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      window.AppNotifications.showToast("Payment PNG Saved", "Owner Payment Report PNG downloaded.", "success");
    }, "image/png");
  },
};
