/* ==========================================================================
   PDF & PNG IMAGE EXPORT + AUTO MONTHLY SAFETY PDF BACKUP
   ========================================================================== */

window.AppExport = {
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

    // Header Banner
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

    // Summary Strip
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
   * Downloads Monthly Master PDF directly to user's phone/laptop.
   */
  downloadMonthlyMasterPdf(month, profiles, pgName) {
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
   * Downloads an individual resident's complete profile (all 28 fields) as A4 PDF.
   */
  downloadProfilePdf(p, pgName) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const monthLabel = window.AppUtils.getMonthLabel(p.billing_month);

    doc.setFillColor(20, 24, 31);
    doc.roundedRect(14, 12, 182, 26, 4, 4, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.text(`${pgName || "The Elite Stay PG"} — Resident Profile`, 20, 22);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(167, 243, 208);
    doc.text(
      `${p.full_name}  |  ${p.resident_type}  |  Room ${p.room_number || "-"} (${p.room_type || "-"})  |  ${monthLabel}`,
      20,
      31
    );

    const rows = [
      ["Timestamp", window.AppUtils.formatDateTime(p.form_timestamp)],
      ["Billing Month", monthLabel],
      ["Full Name", p.full_name],
      ["Student or Employee", p.resident_type],
      ["Email Address", p.email || "-"],
      ["Mobile Number", p.mobile_number || "-"],
      ["College / University", p.college_name || "-"],
      ["Course / Program", p.course_program || "-"],
      ["Which Year", p.study_year || "-"],
      ["Father / Guardian Name", p.guardian_name || "-"],
      ["Parent / Guardian Mobile", p.guardian_mobile || "-"],
      ["Home Address", p.home_address || "-"],
      ["Booking Date", window.AppUtils.formatDate(p.booking_date)],
      ["Shifting Date", window.AppUtils.formatDate(p.shifting_date)],
      ["Room Number", p.room_number || "-"],
      ["Room Type", p.room_type || "-"],
      ["Booking Amount", window.AppUtils.formatRs(p.booking_amount)],
      ["Registration Fee", window.AppUtils.formatRs(p.registration_fee)],
      ["Monthly Rent", window.AppUtils.formatRs(p.monthly_rent)],
      ["Security Deposit", window.AppUtils.formatRs(p.security_deposit)],
      ["Payment Mode", p.payment_mode || "-"],
      ["Company / Ref Name", p.emp_contact_name || "-"],
      ["Company / Ref Mobile", p.emp_contact_mobile || "-"],
      ["Company Name", p.company_name || "-"],
      ["Company Address", p.company_address || "-"],
      ["Payment Receipt Link", p.payment_receipt_url || "Not attached"],
      ["Aadhaar Card – Front", p.aadhaar_front_url || "Not attached"],
      ["Aadhaar Card – Back", p.aadhaar_back_url || "Not attached"],
      ["Your ID Link", p.your_id_url || "Not attached"],
    ];

    doc.autoTable({
      startY: 44,
      head: [["Field", "Resident Record Details"]],
      body: rows,
      styles: { fontSize: 9, cellPadding: 2.6 },
      columnStyles: { 0: { fontStyle: "bold", cellWidth: 55 } },
      headStyles: { fillColor: [15, 138, 95], textColor: 255 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 14, right: 14 },
    });

    const safeName = String(p.full_name || "resident").replace(/[^a-zA-Z0-9_-]/g, "_");
    doc.save(`${safeName}-Profile-${p.billing_month}.pdf`);
    window.AppNotifications.showToast("Profile PDF Saved", `${p.full_name} profile downloaded.`, "success");
  },

  /**
   * Renders a crisp high-resolution PNG Profile Card on HTML5 Canvas & downloads it.
   */
  downloadProfileImage(p, pgName) {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1480;
    const ctx = canvas.getContext("2d");

    // Soft Warm Ivory Background
    const bgGrad = ctx.createLinearGradient(0, 0, 1080, 1480);
    bgGrad.addColorStop(0, "#f8f6f0");
    bgGrad.addColorStop(1, "#e7e3d7");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 1080, 1480);

    // Top Dark Banner Card
    ctx.fillStyle = "#14181f";
    ctx.beginPath();
    ctx.roundRect(48, 44, 984, 210, 34);
    ctx.fill();

    ctx.fillStyle = "#34d399";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText((pgName || "THE ELITE STAY PG").toUpperCase(), 88, 102);

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 46px sans-serif";
    ctx.fillText(p.full_name || "Resident", 88, 162);

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "24px sans-serif";
    ctx.fillText(
      `${p.resident_type}  •  Room ${p.room_number || "-"} (${p.room_type || "-"})  •  ${window.AppUtils.getMonthLabel(p.billing_month)}`,
      88,
      212
    );

    // White Glass Card Container
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.beginPath();
    ctx.roundRect(48, 286, 984, 1090, 34);
    ctx.fill();

    const lines = [
      ["Mobile Number", p.mobile_number || "-"],
      ["Email Address", p.email || "-"],
      ["College / Company", p.resident_type === "Employee" ? p.company_name || "-" : p.college_name || "-"],
      ["Course / Program", p.resident_type === "Employee" ? p.company_address || "-" : `${p.course_program || "-"} (${p.study_year || "-"})`],
      ["Father / Guardian", `${p.guardian_name || "-"} (${p.guardian_mobile || "-"})`],
      ["Home Address", p.home_address || "-"],
      ["Booking / Shifting", `${window.AppUtils.formatDate(p.booking_date)}  →  ${window.AppUtils.formatDate(p.shifting_date)}`],
      ["Monthly Rent", window.AppUtils.formatRs(p.monthly_rent)],
      ["Security Deposit", window.AppUtils.formatRs(p.security_deposit)],
      ["Booking + Reg Fee", `${window.AppUtils.formatRs(p.booking_amount)} + ${window.AppUtils.formatRs(p.registration_fee)}`],
      ["Payment Mode", p.payment_mode || "-"],
      ["Docs Attached", [
        p.your_id_url ? "Your ID" : null,
        p.aadhaar_front_url ? "Aadhaar Front" : null,
        p.aadhaar_back_url ? "Aadhaar Back" : null,
        p.payment_receipt_url ? "Receipt" : null,
      ].filter(Boolean).join(", ") || "Pending"],
    ];

    let y = 356;
    for (const [label, val] of lines) {
      ctx.fillStyle = "#64748b";
      ctx.font = "bold 22px sans-serif";
      ctx.fillText(label, 90, y);

      ctx.fillStyle = "#0f172a";
      ctx.font = "600 24px sans-serif";
      ctx.fillText(String(val).slice(0, 52), 390, y);

      ctx.strokeStyle = "rgba(15,23,42,0.08)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(90, y + 26);
      ctx.lineTo(990, y + 26);
      ctx.stroke();

      y += 84;
    }

    ctx.fillStyle = "#64748b";
    ctx.font = "20px sans-serif";
    ctx.fillText(`Generated on ${new Date().toLocaleString("en-IN")} • The Elite Stay PG Portal`, 90, 1430);

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeName = String(p.full_name || "resident").replace(/[^a-zA-Z0-9_-]/g, "_");
      a.href = url;
      a.download = `${safeName}-Card-${p.billing_month}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      window.AppNotifications.showToast("Profile Image Saved", `${p.full_name} PNG card downloaded.`, "success");
    }, "image/png");
  },
};
