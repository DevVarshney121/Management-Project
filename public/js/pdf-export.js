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
};
