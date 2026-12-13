/* ==========================================================================
   STAFF HR, ATTENDANCE, LEAVES, PAYROLL BREAKDOWN & 11 REPORTS/EXPORTS HELPERS
   Strictly stays inside Staff Salary module (#tab-staff) modals & downloads.
   ========================================================================== */

window.AppStaffHelpers = {
  REPORT_TYPES: [
    { id: "monthly_salary", label: "Monthly Salary Report" },
    { id: "monthly_employee", label: "Monthly Employee Report" },
    { id: "monthly_joining", label: "Monthly Joining Report" },
    { id: "monthly_leaving", label: "Monthly Leaving Report" },
    { id: "monthly_attendance", label: "Monthly Attendance Report" },
    { id: "monthly_leave", label: "Monthly Leave Report" },
    { id: "pending_salary", label: "Pending Salary Report" },
    { id: "emp_payments", label: "Employee-wise Payment History" },
    { id: "salary_increment", label: "Salary Increment Report" },
    { id: "final_settlement", label: "Final Settlement Report" },
    { id: "annual_expenditure", label: "Annual Salary Expenditure Report" },
  ],

  buildReportSpec(staff, reportType, month) {
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const fmt = (n) => (n === null || n === undefined || n === "" ? "—" : window.AppUtils.formatRs(Number(n)));
    const fDate = (d) => (d ? window.AppUtils.formatDate(d) : "—");
    const emps = staff.employees || [];
    const pays = staff.payroll || [];
    const finMap = staff.financialsByEmp || {};
    const attMap = staff.attendanceSummaryByEmp || {};
    const leaves = staff.leaves || [];
    const txs = staff.payments || [];
    const changes = staff.salaryChanges || [];
    const settles = staff.settlements || [];
    const comp = staff.monthComparison || [];

    if (reportType === "monthly_employee") {
      return {
        title: `Monthly Employee Report — ${monthLabel}`,
        headers: ["Emp ID", "Name", "Role", "Status", "Join Date", "Leave Date", "Current Salary", "Total Paid", "Dues"],
        rows: emps.map((e) => {
          const fl = finMap[e.id] || {};
          return [
            e.emp_code,
            e.full_name,
            e.role,
            e.employment_status,
            fDate(e.joining_date),
            fDate(e.leaving_date),
            fmt(e.current_salary),
            fmt(fl.totalSalaryPaid || 0),
            fmt(fl.remainingDues || 0),
          ];
        }),
      };
    }

    if (reportType === "monthly_joining") {
      return {
        title: `Monthly Joining Report — All Months`,
        headers: ["Month", "Joined Count", "Employee Names", "Active at Month End"],
        rows: comp.map((c) => [
          window.AppUtils.getMonthLabel(c.month),
          c.joinedCount || 0,
          (c.joinedNames || []).join(", ") || "—",
          c.activeAtEnd || 0,
        ]),
      };
    }

    if (reportType === "monthly_leaving") {
      return {
        title: `Monthly Leaving Report — All Months`,
        headers: ["Month", "Left Count", "Employee Names", "Settlement Payable"],
        rows: comp.map((c) => [
          window.AppUtils.getMonthLabel(c.month),
          c.leftCount || 0,
          (c.leftNames || []).join(", ") || "—",
          fmt(c.settlementPayable || 0),
        ]),
      };
    }

    if (reportType === "monthly_attendance") {
      return {
        title: `Monthly Attendance Report — ${monthLabel}`,
        headers: ["Emp ID", "Name", "Calendar", "Working", "Present", "Absent", "Half", "Paid L", "Unpaid L", "WO", "Holidays", "Payable"],
        rows: Object.values(attMap).map((a) => [
          a.empCode,
          a.fullName,
          a.totalCalendarDays,
          a.workingDays,
          a.presentDays,
          a.absentDays,
          a.halfDays,
          a.paidLeaveDays,
          a.unpaidLeaveDays,
          a.weeklyOffDays,
          a.holidayDays,
          a.payableDays,
        ]),
      };
    }

    if (reportType === "monthly_leave") {
      const mLeaves = leaves.filter((l) => l.billing_month === month || String(l.from_date || "").startsWith(month));
      return {
        title: `Monthly Leave Report — ${monthLabel}`,
        headers: ["Emp ID", "Name", "Type", "From", "To", "Days", "Reason", "Status", "Approved By"],
        rows: mLeaves.map((l) => {
          const e = emps.find((x) => Number(x.id) === Number(l.employee_id));
          return [
            e?.emp_code || l.employee_id,
            e?.full_name || "Staff",
            l.leave_type,
            fDate(l.from_date),
            fDate(l.to_date),
            l.total_days,
            l.reason || "—",
            l.approval_status,
            l.approved_by || "—",
          ];
        }),
      };
    }

    if (reportType === "pending_salary") {
      const pend = pays.filter((p) => p.payment_status !== "Paid" && p.base_salary !== null);
      return {
        title: `Pending Salary Report — ${monthLabel}`,
        headers: ["Emp ID", "Name", "Role", "Final Salary", "Paid", "Pending Balance", "Status"],
        rows: pend.map((p) => [
          p.emp_code,
          p.full_name,
          p.role,
          fmt(p.final_salary),
          fmt(p.paid_amount || 0),
          fmt(p.pending_amount ?? p.final_salary),
          p.payment_status,
        ]),
      };
    }

    if (reportType === "emp_payments") {
      return {
        title: `Employee-wise Payment History (All Recorded Transactions)`,
        headers: ["Date", "Month", "Emp ID", "Name", "Type", "Amount", "Mode", "Notes"],
        rows: txs.map((tx) => {
          const e = emps.find((x) => Number(x.id) === Number(tx.employee_id));
          return [
            fDate(tx.payment_date),
            window.AppUtils.getMonthLabel(tx.billing_month),
            e?.emp_code || tx.employee_id,
            e?.full_name || "Staff",
            tx.payment_type,
            fmt(tx.amount),
            tx.payment_mode || "—",
            tx.notes || "—",
          ];
        }),
      };
    }

    if (reportType === "salary_increment") {
      return {
        title: `Salary Increment & Revision Report`,
        headers: ["Effective Date", "Emp ID", "Name", "Previous", "New Salary", "Change", "%", "Reason"],
        rows: changes.map((c) => [
          fDate(c.effective_from),
          c.emp_code,
          c.full_name,
          fmt(c.previous_salary),
          fmt(c.new_salary),
          c.change_amount === null ? "Starting" : fmt(c.change_amount),
          c.change_percent === null ? "—" : `${(Number(c.change_percent) * 100).toFixed(1)}%`,
          c.reason || "—",
        ]),
      };
    }

    if (reportType === "final_settlement") {
      const leftList = emps.filter((e) => e.employment_status === "Left" || settles.some((s) => Number(s.employee_id) === Number(e.id)));
      return {
        title: `Final Settlement Report`,
        headers: ["Emp ID", "Name", "Last Working", "Payable", "Paid", "Remaining", "Settlement Date", "Status"],
        rows: leftList.map((e) => {
          const s = settles.find((x) => Number(x.employee_id) === Number(e.id)) || {};
          const fl = finMap[e.id] || {};
          const payable = s.final_payable ?? fl.remainingDues ?? 0;
          const paid = s.amount_paid ?? 0;
          return [
            e.emp_code,
            e.full_name,
            fDate(s.last_working_date || e.leaving_date),
            fmt(payable),
            fmt(paid),
            fmt(Math.max(0, Number(payable) - Number(paid))),
            fDate(s.settlement_date),
            s.settlement_status || "Pending",
          ];
        }),
      };
    }

    if (reportType === "annual_expenditure") {
      return {
        title: `Annual Salary Expenditure Report`,
        headers: ["Month", "Joined", "Left", "Active End", "Payable Total", "Paid Total", "Pending Total"],
        rows: comp.map((c) => [
          window.AppUtils.getMonthLabel(c.month),
          c.joinedCount || 0,
          c.leftCount || 0,
          c.activeAtEnd || 0,
          fmt(c.totalSalary || 0),
          fmt(c.paidTotal || 0),
          fmt(c.pendingTotal || 0),
        ]),
      };
    }

    // Default: Monthly Salary Report (11 exact columns)
    return {
      title: `Monthly Salary Report — ${monthLabel}`,
      headers: ["Month", "Emp ID", "Name", "Role", "Base (₹)", "Extra (₹)", "Ded. (₹)", "Final (₹)", "Status", "Pay Date", "Notes"],
      rows: pays.map((p) => [
        window.AppUtils.getMonthLabel(p.billing_month || month),
        p.emp_code,
        p.full_name,
        p.role,
        fmt(p.base_salary),
        p.extra_payment === null ? "—" : fmt(p.extra_payment),
        p.deduction === null ? "—" : fmt(p.deduction),
        fmt(p.final_salary),
        p.payment_status,
        fDate(p.payment_date),
        p.notes || "—",
      ]),
    };
  },

  downloadPdfReport(staff, reportType, month) {
    if (!window.jspdf?.jsPDF) return window.AppNotifications.showToast("PDF", "jsPDF loading...", "warning");
    const spec = this.buildReportSpec(staff, reportType, month);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: spec.headers.length > 8 ? "landscape" : "portrait", unit: "pt", format: "a4" });
    doc.setFontSize(14);
    doc.text(`${window.AppState.settings?.pg_name || "The Elite Stay PG"} — ${spec.title}`, 36, 38);
    doc.setFontSize(9);
    doc.text(`Generated: ${new Date().toLocaleString("en-IN")} • Records: ${spec.rows.length}`, 36, 54);
    doc.autoTable({
      startY: 66,
      head: [spec.headers],
      body: spec.rows.length ? spec.rows : [["No records for selected criteria"]],
      styles: { fontSize: 7.8, cellPadding: 4 },
      headStyles: { fillColor: [15, 138, 95] },
    });
    doc.save(`EliteStay_${reportType}_${month}.pdf`);
  },

  downloadExcelReport(staff, reportType, month) {
    const spec = this.buildReportSpec(staff, reportType, month);
    const escXml = (v) =>
      String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    const headerRow = `<Row>${spec.headers.map((h) => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${escXml(h)}</Data></Cell>`).join("")}</Row>`;
    const dataRows = spec.rows
      .map((r) => `<Row>${r.map((c) => `<Cell><Data ss:Type="String">${escXml(c)}</Data></Cell>`).join("")}</Row>`)
      .join("");
    const xml = `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?>
      <Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
        <Styles><Style ss:ID="hdr"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#0F8A5F" ss:Pattern="Solid"/></Style></Styles>
        <Worksheet ss:Name="Report"><Table>${headerRow}${dataRows}</Table></Worksheet>
      </Workbook>`;
    const blob = new Blob([xml], { type: "application/vnd.ms-excel" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `EliteStay_${reportType}_${month}.xls`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  printReport() {
    window.print();
  },

  openEmployeeModal(staff, existing = null) {
    const isEdit = Boolean(existing);
    const month = window.AppState.month || "2026-12";
    const joinVal = existing?.joining_date ? String(existing.joining_date).slice(0, 10) : "";
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-person-badge text-accent me-2"></i>${isEdit ? `Edit: ${window.AppUtils.escapeHtml(existing.full_name)}` : "Add New Employee"}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stEmpForm">
          <div class="row g-2">
            <div class="col-12 col-sm-6">
              <label class="form-label small fw-bold mb-1">Full Name *</label>
              <input type="text" id="stEmpName" class="form-control form-control-sm glass-input" required value="${window.AppUtils.escapeHtml(existing?.full_name || "")}" placeholder="e.g. Suresh" />
            </div>
            <div class="col-12 col-sm-6">
              <label class="form-label small fw-bold mb-1">Role / Designation *</label>
              <input type="text" id="stEmpRole" class="form-control form-control-sm glass-input" required value="${window.AppUtils.escapeHtml(existing?.role || "")}" placeholder="Cook, Manager, Guard..." />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Mobile Number</label>
              <input type="tel" id="stEmpMob" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(existing?.mobile_number || "")}" placeholder="Optional" />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Joining Date</label>
              <input type="date" id="stEmpJoin" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(joinVal)}" />
            </div>
            ${
              !isEdit
                ? `<div class="col-6">
                    <label class="form-label small fw-bold mb-1">Monthly Salary (₹) *</label>
                    <input type="number" id="stEmpSal" class="form-control form-control-sm glass-input" min="0" required value="10000" />
                  </div>
                  <div class="col-6">
                    <label class="form-label small fw-bold mb-1">Initial Status</label>
                    <select id="stEmpStatus" class="form-select form-select-sm glass-input">
                      <option value="Active">Active</option>
                      <option value="On Leave">On Leave</option>
                    </select>
                  </div>`
                : ""
            }
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Department</label>
              <input type="text" id="stEmpDept" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(existing?.department || "")}" placeholder="Kitchen, Operations..." />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Email</label>
              <input type="email" id="stEmpEmail" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(existing?.email || "")}" placeholder="Optional" />
            </div>
            <div class="col-12">
              <label class="form-label small fw-bold mb-1">Notes</label>
              <input type="text" id="stEmpNotes" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(existing?.notes || "")}" placeholder="Shift, ID details..." />
            </div>
          </div>
          <div class="d-flex justify-content-end gap-2 mt-3 pt-2 border-top border-secondary-subtle">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">${isEdit ? "Save Changes" : "Add Employee"}</button>
          </div>
        </form>
      </div>
    `);

    document.getElementById("stEmpForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        if (isEdit) {
          await window.apiFetch("/api/staff", {
            method: "PATCH",
            body: {
              action: "edit_employee",
              employee_id: existing.id,
              full_name: document.getElementById("stEmpName").value.trim(),
              role: document.getElementById("stEmpRole").value.trim(),
              joining_date: document.getElementById("stEmpJoin").value,
              mobile_number: document.getElementById("stEmpMob").value.trim(),
              department: document.getElementById("stEmpDept").value.trim(),
              email: document.getElementById("stEmpEmail").value.trim(),
              notes: document.getElementById("stEmpNotes").value.trim(),
            },
          });
        } else {
          await window.apiFetch("/api/staff", {
            method: "POST",
            body: {
              action: "add_employee",
              full_name: document.getElementById("stEmpName").value.trim(),
              role: document.getElementById("stEmpRole").value.trim(),
              joining_date: document.getElementById("stEmpJoin").value || null,
              mobile_number: document.getElementById("stEmpMob").value.trim(),
              department: document.getElementById("stEmpDept").value.trim(),
              email: document.getElementById("stEmpEmail").value.trim(),
              employment_status: document.getElementById("stEmpStatus").value,
              billing_month: month,
              current_salary: Number(document.getElementById("stEmpSal").value || 0),
              notes: document.getElementById("stEmpNotes").value.trim(),
            },
          });
        }
        window.AppModal.close();
        window.AppNotifications.showToast("Saved", "Employee record updated.", "success");
        staff.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },

  openEmployeeProfileModal(staff, emp) {
    const fl = staff.financialsByEmp?.[emp.id] || {};
    const changes = (staff.salaryChanges || []).filter((c) => Number(c.employee_id) === Number(emp.id));
    const pays = (staff.allPayroll || []).filter((p) => Number(p.employee_id) === Number(emp.id)).sort((a, b) => b.billing_month.localeCompare(a.billing_month));
    const txs = (staff.payments || []).filter((t) => Number(t.employee_id) === Number(emp.id));
    const att = staff.attendanceSummaryByEmp?.[emp.id];

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
          <div>
            <div class="d-flex align-items-center gap-2 flex-wrap">
              <h5 class="fw-bold mb-0">${window.AppUtils.escapeHtml(emp.full_name)}</h5>
              <span class="pill-badge pill-indigo mono-num" style="font-size:10px;">${window.AppUtils.escapeHtml(emp.emp_code)}</span>
              <span class="pill-badge ${emp.employment_status === "Left" ? "pill-rose" : emp.employment_status === "On Leave" ? "pill-amber" : "pill-emerald"}" style="font-size:10px;">${window.AppUtils.escapeHtml(emp.employment_status)}</span>
            </div>
            <div class="small text-secondary mt-1">${window.AppUtils.escapeHtml(emp.role)} ${emp.mobile_number ? `• ${window.AppUtils.escapeHtml(emp.mobile_number)}` : ""}</div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>

        <div class="glass-card p-3 mb-2 small">
          <div class="row g-2">
            <div class="col-6"><strong>Current Salary:</strong> <span class="mono-num text-accent">${window.AppUtils.formatRs(emp.current_salary)}</span></div>
            <div class="col-6"><strong>Prev Salary:</strong> <span class="mono-num">${fl.previousSalary !== null && fl.previousSalary !== undefined ? window.AppUtils.formatRs(fl.previousSalary) : "—"}</span></div>
            <div class="col-6"><strong>Joining Date:</strong> <span class="mono-num">${emp.joining_date ? window.AppUtils.formatDate(emp.joining_date) : "—"}</span></div>
            <div class="col-6"><strong>Leaving Date:</strong> <span class="mono-num text-danger">${emp.leaving_date ? window.AppUtils.formatDate(emp.leaving_date) : "—"}</span></div>
            <div class="col-6"><strong>Total Paid:</strong> <span class="mono-num text-accent">${window.AppUtils.formatRs(fl.totalSalaryPaid || 0)}</span></div>
            <div class="col-6"><strong>Remaining Dues:</strong> <span class="mono-num text-danger">${window.AppUtils.formatRs(fl.remainingDues || 0)}</span></div>
          </div>
        </div>

        ${att ? `<div class="glass-inset p-2 px-3 mb-2 small">
          <strong>${window.AppUtils.getMonthLabel(att.billingMonth)} Attendance:</strong>
          Calendar ${att.totalCalendarDays} • Present ${att.presentDays} • Absent ${att.absentDays} • Half ${att.halfDays} • Paid L ${att.paidLeaveDays} • Unpaid L ${att.unpaidLeaveDays} • <strong>Payable ${att.payableDays}d</strong>
        </div>` : ""}

        <div class="glass-card p-3 mb-2 small">
          <div class="fw-bold mb-1">Salary Revisions (${changes.length})</div>
          ${changes.length === 0 ? `<div class="text-muted">No revisions</div>` : changes.map((c) => `<div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle"><span>${window.AppUtils.formatDate(c.effective_from)} • ${window.AppUtils.escapeHtml(c.reason)}</span><strong class="mono-num">${c.previous_salary !== null ? `${window.AppUtils.formatRs(c.previous_salary)} → ` : ""}${window.AppUtils.formatRs(c.new_salary)}</strong></div>`).join("")}
        </div>

        <div class="glass-card p-3 mb-2 small">
          <div class="fw-bold mb-1">Payroll &amp; Payment History (${pays.length} months, ${txs.length} tx)</div>
          ${pays.map((p) => `<div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle"><span>${window.AppUtils.getMonthLabel(p.billing_month)} (${window.AppUtils.escapeHtml(p.payment_status)})</span><strong class="mono-num">${p.final_salary !== null ? window.AppUtils.formatRs(p.final_salary) : "Blank"} (Paid ${window.AppUtils.formatRs(p.paid_amount || 0)})</strong></div>`).join("")}
        </div>
      </div>
    `);
  },

  openPayrollEditModal(staff, p) {
    const eb = p.extra_breakdown || {};
    const db = p.deduction_breakdown || {};
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-cash-coin text-accent me-2"></i>Payroll — ${window.AppUtils.escapeHtml(p.full_name)}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stPayEditForm">
          <div class="glass-inset p-2 px-3 mb-2 small">
            <strong>${window.AppUtils.escapeHtml(p.emp_code)}</strong> • ${window.AppUtils.escapeHtml(p.role)} • ${window.AppUtils.getMonthLabel(p.billing_month)}
            ${p.payable_days !== null && p.payable_days !== undefined ? `<span class="ms-2 text-accent">Payable: ${p.payable_days}/${p.calendar_days} days</span>` : ""}
          </div>
          <div class="row g-2 mb-2">
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Base Salary (₹)</label>
              <input type="number" id="stPeBase" class="form-control form-control-sm glass-input" min="0" value="${p.base_salary !== null && p.base_salary !== undefined ? p.base_salary : ""}" />
            </div>
            <div class="col-6 d-flex align-items-end">
              <div class="form-check small mb-1">
                <input class="form-check-input" type="checkbox" id="stPeAttCalc" checked />
                <label class="form-check-label" for="stPeAttCalc">Auto Attendance Policy</label>
              </div>
            </div>
          </div>

          <div class="glass-card p-2 mb-2 small">
            <div class="fw-bold text-accent mb-1">Extra Payments Breakdown (₹)</div>
            <div class="row g-1">
              <div class="col-4"><label class="form-label mb-0" style="font-size:10px;">Extra Duty</label><input type="number" id="stExDuty" class="form-control form-control-sm glass-input" min="0" value="${eb.extra_duty ?? ""}" placeholder="0" /></div>
              <div class="col-4"><label class="form-label mb-0" style="font-size:10px;">Bonus</label><input type="number" id="stExBonus" class="form-control form-control-sm glass-input" min="0" value="${eb.bonus ?? ""}" placeholder="0" /></div>
              <div class="col-4"><label class="form-label mb-0" style="font-size:10px;">Incentive</label><input type="number" id="stExInc" class="form-control form-control-sm glass-input" min="0" value="${eb.incentive ?? ""}" placeholder="0" /></div>
              <div class="col-6"><label class="form-label mb-0" style="font-size:10px;">Overtime</label><input type="number" id="stExOt" class="form-control form-control-sm glass-input" min="0" value="${eb.overtime ?? ""}" placeholder="0" /></div>
              <div class="col-6"><label class="form-label mb-0" style="font-size:10px;">Other Extra</label><input type="number" id="stExOther" class="form-control form-control-sm glass-input" min="0" value="${eb.other ?? (p.extra_payment || "")}" placeholder="0" /></div>
            </div>
          </div>

          <div class="glass-card p-2 mb-2 small">
            <div class="fw-bold text-danger mb-1">Deductions Breakdown (₹)</div>
            <div class="row g-1">
              <div class="col-4"><label class="form-label mb-0" style="font-size:10px;">Adv Recovery</label><input type="number" id="stDedAdv" class="form-control form-control-sm glass-input" min="0" value="${db.advance_recovery ?? ""}" placeholder="0" /></div>
              <div class="col-4"><label class="form-label mb-0" style="font-size:10px;">Unpaid Leave</label><input type="number" id="stDedLeave" class="form-control form-control-sm glass-input" min="0" value="${db.unpaid_leave ?? ""}" placeholder="0" /></div>
              <div class="col-4"><label class="form-label mb-0" style="font-size:10px;">Other Ded.</label><input type="number" id="stDedOther" class="form-control form-control-sm glass-input" min="0" value="${db.other ?? (p.deduction || "")}" placeholder="0" /></div>
            </div>
          </div>

          <div class="mb-2">
            <label class="form-label small fw-bold mb-1">Notes</label>
            <input type="text" id="stPeNotes" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.notes || "")}" />
          </div>

          <div class="d-flex justify-content-end gap-2 mt-3 pt-2 border-top border-secondary-subtle">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">Save Payroll</button>
          </div>
        </form>
      </div>
    `);

    document.getElementById("stPayEditForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const baseRaw = document.getElementById("stPeBase").value.trim();
      const nOr0 = (id) => {
        const v = Number(document.getElementById(id)?.value || 0);
        return Number.isFinite(v) && v > 0 ? v : 0;
      };
      const extraBreak = {
        extra_duty: nOr0("stExDuty"),
        bonus: nOr0("stExBonus"),
        incentive: nOr0("stExInc"),
        overtime: nOr0("stExOt"),
        other: nOr0("stExOther"),
      };
      const dedBreak = {
        advance_recovery: nOr0("stDedAdv"),
        unpaid_leave: nOr0("stDedLeave"),
        other: nOr0("stDedOther"),
      };
      const extraSum = Object.values(extraBreak).reduce((a, b) => a + b, 0);
      const dedSum = Object.values(dedBreak).reduce((a, b) => a + b, 0);
      try {
        await window.apiFetch("/api/staff", {
          method: "PATCH",
          body: {
            action: "update_payroll",
            payroll_id: p.id,
            base_salary: baseRaw === "" ? null : Number(baseRaw),
            extra_breakdown: extraBreak,
            deduction_breakdown: dedBreak,
            extra_payment: extraSum,
            deduction: dedSum,
            respect_attendance: document.getElementById("stPeAttCalc").checked,
            notes: document.getElementById("stPeNotes").value.trim(),
          },
        });
        window.AppModal.close();
        window.AppNotifications.showToast("Saved", "Payroll updated cleanly.", "success");
        staff.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },

  openRecordPaymentModal(staff, opts = {}) {
    const emps = staff.employees || [];
    const defEmpId = opts.employee_id || emps[0]?.id || "";
    const defMonth = opts.billing_month || window.AppState.month || "2026-12";
    const defAmt = opts.amount !== undefined ? opts.amount : "";
    const defType = opts.payment_type || "Salary";
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-wallet2 text-accent me-2"></i>Record Payment / Advance</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stTxForm">
          <div class="row g-2">
            <div class="col-12 col-sm-6">
              <label class="form-label small fw-bold mb-1">Employee *</label>
              <select id="stTxEmp" class="form-select form-select-sm glass-input" required>
                ${emps.map((e) => `<option value="${e.id}" ${Number(defEmpId) === Number(e.id) ? "selected" : ""}>${window.AppUtils.escapeHtml(e.emp_code)} — ${window.AppUtils.escapeHtml(e.full_name)}</option>`).join("")}
              </select>
            </div>
            <div class="col-12 col-sm-6">
              <label class="form-label small fw-bold mb-1">Month</label>
              <select id="stTxMonth" class="form-select form-select-sm glass-input">
                ${(window.AppConfig?.MONTH_OPTIONS || []).map((m) => `<option value="${m.value}" ${m.value === defMonth ? "selected" : ""}>${m.short}</option>`).join("")}
              </select>
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Payment Type *</label>
              <select id="stTxType" class="form-select form-select-sm glass-input">
                ${["Salary", "Extra", "Advance", "Advance Recovery", "Settlement"].map((t) => `<option value="${t}" ${t === defType ? "selected" : ""}>${t}</option>`).join("")}
              </select>
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Amount (₹) *</label>
              <input type="number" id="stTxAmt" class="form-control form-control-sm glass-input" min="1" step="0.01" required value="${defAmt}" />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Payment Date *</label>
              <input type="date" id="stTxDate" class="form-control form-control-sm glass-input" required value="${new Date().toISOString().slice(0, 10)}" />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Mode</label>
              <select id="stTxMode" class="form-select form-select-sm glass-input">
                <option value="Bank/UPI">Bank/UPI</option>
                <option value="Cash">Cash</option>
                <option value="Bank Transfer">Bank Transfer</option>
              </select>
            </div>
            <div class="col-12">
              <label class="form-label small fw-bold mb-1">Reference / Notes</label>
              <input type="text" id="stTxNotes" class="form-control form-control-sm glass-input" placeholder="Partial salary / Advance / UTR..." />
            </div>
          </div>
          <div class="d-flex justify-content-end gap-2 mt-3 pt-2 border-top border-secondary-subtle">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">Record Payment</button>
          </div>
        </form>
      </div>
    `);

    document.getElementById("stTxForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await window.apiFetch("/api/staff", {
          method: "POST",
          body: {
            action: "record_payment",
            employee_id: Number(document.getElementById("stTxEmp").value),
            payroll_id: opts.payroll_id || undefined,
            billing_month: document.getElementById("stTxMonth").value,
            payment_type: document.getElementById("stTxType").value,
            amount: Number(document.getElementById("stTxAmt").value),
            payment_date: document.getElementById("stTxDate").value,
            payment_mode: document.getElementById("stTxMode").value,
            notes: document.getElementById("stTxNotes").value.trim(),
          },
        });
        window.AppModal.close();
        window.AppNotifications.showToast("Payment Saved", "Payment recorded in ledger.", "success");
        staff.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },

  openAdjustSalaryModal(staff, emp) {
    const month = window.AppState.month || "2026-12";
    const cur = Number(emp.current_salary || 0);
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-sliders text-primary me-2"></i>Salary Revision — ${window.AppUtils.escapeHtml(emp.full_name)}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stAdjustForm">
          <div class="glass-inset p-2 px-3 mb-2 small">
            <strong>${window.AppUtils.escapeHtml(emp.emp_code)}</strong> • Current: <strong class="mono-num text-accent">${window.AppUtils.formatRs(cur)}</strong>
          </div>
          <div class="row g-2">
            <div class="col-12">
              <label class="form-label small fw-bold mb-1">Revision Type</label>
              <select id="stAdjType" class="form-select form-select-sm glass-input">
                <option value="increment">Increment (+ Increase)</option>
                <option value="decrement">Decrement (- Decrease)</option>
                <option value="set">Set Exact Salary</option>
              </select>
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1" id="stAdjValLabel">Amount (₹)</label>
              <input type="number" id="stAdjValue" class="form-control form-control-sm glass-input" min="0" required value="1000" />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Effective Date *</label>
              <input type="date" id="stAdjDate" class="form-control form-control-sm glass-input" value="${month}-01" />
            </div>
            <div class="col-12"><div class="glass-card p-2 small" id="stAdjPreview"></div></div>
            <div class="col-8">
              <label class="form-label small fw-bold mb-1">Reason</label>
              <input type="text" id="stAdjReason" class="form-control form-control-sm glass-input" value="Performance / Annual Revision" />
            </div>
            <div class="col-4">
              <label class="form-label small fw-bold mb-1">Approved By</label>
              <input type="text" id="stAdjApproved" class="form-control form-control-sm glass-input" value="Owner" />
            </div>
          </div>
          <div class="d-flex justify-content-end gap-2 mt-3 pt-2 border-top border-secondary-subtle">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">Apply Revision</button>
          </div>
        </form>
      </div>
    `);
    const updatePreview = () => {
      const typ = document.getElementById("stAdjType").value;
      const val = Math.max(0, Number(document.getElementById("stAdjValue").value || 0));
      const newSal = typ === "increment" ? cur + val : typ === "decrement" ? Math.max(0, cur - val) : val;
      const diff = newSal - cur;
      const pct = cur > 0 ? ((diff / cur) * 100).toFixed(1) : "0.0";
      document.getElementById("stAdjPreview").innerHTML = `New: <strong class="mono-num">${window.AppUtils.formatRs(newSal)}</strong> • Change: <strong class="${diff >= 0 ? "text-accent" : "text-danger"}">${diff >= 0 ? "+" : ""}${window.AppUtils.formatRs(diff)} (${pct}%)</strong>`;
    };
    document.getElementById("stAdjType")?.addEventListener("change", updatePreview);
    document.getElementById("stAdjValue")?.addEventListener("input", updatePreview);
    updatePreview();

    document.getElementById("stAdjustForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const typ = document.getElementById("stAdjType").value;
      const val = Number(document.getElementById("stAdjValue").value || 0);
      try {
        await window.apiFetch("/api/staff", {
          method: "PATCH",
          body: {
            action: "adjust_salary",
            employee_id: emp.id,
            adjustment_type: typ,
            delta: typ === "set" ? undefined : val,
            new_salary: typ === "set" ? val : undefined,
            effective_from: document.getElementById("stAdjDate").value,
            billing_month: month,
            reason: document.getElementById("stAdjReason").value.trim(),
            approved_by: document.getElementById("stAdjApproved").value.trim(),
          },
        });
        window.AppModal.close();
        window.AppNotifications.showToast("Updated", "Salary history & future payrolls updated.", "success");
        staff.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },

  openEmploymentStatusModal(staff, emp) {
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0">Status — ${window.AppUtils.escapeHtml(emp.full_name)}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stStatusForm">
          <div class="mb-2">
            <label class="form-label small fw-bold mb-1">Employment Status</label>
            <select id="stNextEmpStatus" class="form-select form-select-sm glass-input">
              ${["Active", "On Leave", "Left"].map((s) => `<option value="${s}" ${emp.employment_status === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </div>
          <div id="stLeaveDateWrap" class="mb-2 ${emp.employment_status === "Left" ? "" : "d-none"}">
            <label class="form-label small fw-bold mb-1">Leaving Date *</label>
            <input type="date" id="stLeaveDate" class="form-control form-control-sm glass-input" value="${emp.leaving_date ? String(emp.leaving_date).slice(0, 10) : new Date().toISOString().slice(0, 10)}" />
          </div>
          <div class="mb-3">
            <label class="form-label small fw-bold mb-1">Reason / Notes</label>
            <input type="text" id="stLeaveReason" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(emp.leaving_reason || emp.notes || "")}" placeholder="Reason for leaving / leave note..." />
          </div>
          <div class="d-flex justify-content-end gap-2">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">Update Status</button>
          </div>
        </form>
      </div>
    `);
    document.getElementById("stNextEmpStatus")?.addEventListener("change", (e) => {
      document.getElementById("stLeaveDateWrap")?.classList.toggle("d-none", e.target.value !== "Left");
    });
    document.getElementById("stStatusForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const status = document.getElementById("stNextEmpStatus").value;
      try {
        await window.apiFetch("/api/staff", {
          method: "PATCH",
          body: {
            action: "set_employment_status",
            employee_id: emp.id,
            employment_status: status,
            leaving_date: status === "Left" ? document.getElementById("stLeaveDate").value : null,
            leaving_reason: document.getElementById("stLeaveReason").value.trim(),
          },
        });
        window.AppModal.close();
        window.AppNotifications.showToast("Updated", `${emp.full_name} marked as ${status}.`, "success");
        staff.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },

  openBulkAttendanceModal(staff, month) {
    const active = (staff.employees || []).filter((e) => e.employment_status !== "Left" || (e.leaving_date && String(e.leaving_date).slice(0, 7) >= month));
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-calendar2-check text-accent me-2"></i>Bulk Attendance (${window.AppUtils.getMonthLabel(month)})</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stBulkAttForm">
          <div class="row g-2 mb-3">
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">From Date</label>
              <input type="date" id="stAttFrom" class="form-control form-control-sm glass-input" value="${month}-01" required />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">To Date</label>
              <input type="date" id="stAttTo" class="form-control form-control-sm glass-input" value="${month}-01" required />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Employee</label>
              <select id="stAttEmp" class="form-select form-select-sm glass-input">
                <option value="all">All Active Employees (${active.length})</option>
                ${active.map((e) => `<option value="${e.id}">${window.AppUtils.escapeHtml(e.emp_code)} — ${window.AppUtils.escapeHtml(e.full_name)}</option>`).join("")}
              </select>
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Attendance Option</label>
              <select id="stAttStat" class="form-select form-select-sm glass-input">
                ${["Present", "Absent", "Half Day", "Paid Leave", "Unpaid Leave", "Weekly Off", "Holiday"].map((s) => `<option value="${s}">${s}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="d-flex justify-content-end gap-2">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">Apply Attendance</button>
          </div>
        </form>
      </div>
    `);
    document.getElementById("stBulkAttForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const from = document.getElementById("stAttFrom").value;
      const to = document.getElementById("stAttTo").value;
      const empChoice = document.getElementById("stAttEmp").value;
      const status = document.getElementById("stAttStat").value;
      const targetEmps = empChoice === "all" ? active : active.filter((x) => Number(x.id) === Number(empChoice));
      const entries = [];
      const d1 = new Date(`${from}T00:00:00Z`);
      const d2 = new Date(`${to}T00:00:00Z`);
      for (let d = new Date(d1); d <= d2; d.setUTCDate(d.getUTCDate() + 1)) {
        const dStr = d.toISOString().slice(0, 10);
        for (const emp of targetEmps) entries.push({ employee_id: emp.id, attendance_date: dStr, status });
      }
      try {
        await window.apiFetch("/api/staff", { method: "POST", body: { action: "mark_attendance", entries } });
        window.AppModal.close();
        window.AppNotifications.showToast("Saved", `${entries.length} attendance entries saved.`, "success");
        staff.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },

  openApplyLeaveModal(staff) {
    const emps = staff.employees || [];
    const today = `${window.AppState.month || "2026-12"}-01`;
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-calendar-x text-accent me-2"></i>Apply Employee Leave</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stLeaveForm">
          <div class="row g-2 mb-3">
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Employee *</label>
              <select id="stLvEmp" class="form-select form-select-sm glass-input" required>
                ${emps.map((e) => `<option value="${e.id}">${window.AppUtils.escapeHtml(e.emp_code)} — ${window.AppUtils.escapeHtml(e.full_name)}</option>`).join("")}
              </select>
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Leave Type *</label>
              <select id="stLvType" class="form-select form-select-sm glass-input">
                ${["Casual Leave", "Sick Leave", "Paid Leave", "Unpaid Leave", "Emergency Leave"].map((t) => `<option value="${t}">${t}</option>`).join("")}
              </select>
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">From Date *</label>
              <input type="date" id="stLvFrom" class="form-control form-control-sm glass-input" value="${today}" required />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">To Date *</label>
              <input type="date" id="stLvTo" class="form-control form-control-sm glass-input" value="${today}" required />
            </div>
            <div class="col-12">
              <label class="form-label small fw-bold mb-1">Reason *</label>
              <input type="text" id="stLvReason" class="form-control form-control-sm glass-input" required placeholder="Medical, family work..." />
            </div>
          </div>
          <div class="d-flex justify-content-end gap-2">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">Submit Leave Request</button>
          </div>
        </form>
      </div>
    `);
    document.getElementById("stLeaveForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await window.apiFetch("/api/staff", {
          method: "POST",
          body: {
            action: "apply_leave",
            employee_id: Number(document.getElementById("stLvEmp").value),
            leave_type: document.getElementById("stLvType").value,
            from_date: document.getElementById("stLvFrom").value,
            to_date: document.getElementById("stLvTo").value,
            reason: document.getElementById("stLvReason").value.trim(),
          },
        });
        window.AppModal.close();
        window.AppNotifications.showToast("Submitted", "Leave request added (Pending Approval).", "success");
        staff.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },

  openSettlementModal(staff, emp) {
    const existing = (staff.settlements || []).find((s) => Number(s.employee_id) === Number(emp.id)) || {};
    const fl = staff.financialsByEmp?.[emp.id] || {};
    const pend = existing.pending_salary ?? fl.totalOutstandingSalary ?? 0;
    const advRec = existing.advance_recovery ?? fl.outstandingAdvance ?? 0;
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-check2-all text-accent me-2"></i>Final Settlement — ${window.AppUtils.escapeHtml(emp.full_name)}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stSettleForm">
          <div class="row g-2 mb-2 small">
            <div class="col-6"><label class="form-label fw-bold mb-1">Last Working Date</label><input type="date" id="stSetLwd" class="form-control form-control-sm glass-input" value="${existing.last_working_date || emp.leaving_date || new Date().toISOString().slice(0, 10)}" /></div>
            <div class="col-6"><label class="form-label fw-bold mb-1">Settlement Date</label><input type="date" id="stSetDate" class="form-control form-control-sm glass-input" value="${existing.settlement_date || ""}" /></div>
            <div class="col-6"><label class="form-label fw-bold mb-1">Pending Salary (₹)</label><input type="number" id="stSetPend" class="form-control form-control-sm glass-input" min="0" value="${pend}" /></div>
            <div class="col-6"><label class="form-label fw-bold mb-1">Unpaid Salary (₹)</label><input type="number" id="stSetUnp" class="form-control form-control-sm glass-input" min="0" value="${existing.unpaid_salary ?? 0}" /></div>
            <div class="col-4"><label class="form-label fw-bold mb-1">Extra Due (₹)</label><input type="number" id="stSetExtra" class="form-control form-control-sm glass-input" min="0" value="${existing.extra_due ?? 0}" /></div>
            <div class="col-4"><label class="form-label fw-bold mb-1">Leave Adj (+/- ₹)</label><input type="number" id="stSetLv" class="form-control form-control-sm glass-input" value="${existing.leave_adjustment ?? 0}" /></div>
            <div class="col-4"><label class="form-label fw-bold mb-1">Adv Recovery (₹)</label><input type="number" id="stSetAdv" class="form-control form-control-sm glass-input" min="0" value="${advRec}" /></div>
            <div class="col-6"><label class="form-label fw-bold mb-1">Other Deductions (₹)</label><input type="number" id="stSetDed" class="form-control form-control-sm glass-input" min="0" value="${existing.other_deductions ?? 0}" /></div>
            <div class="col-6"><label class="form-label fw-bold mb-1">Amount Paid (₹)</label><input type="number" id="stSetPaid" class="form-control form-control-sm glass-input" min="0" value="${existing.amount_paid ?? 0}" /></div>
            <div class="col-12"><label class="form-label fw-bold mb-1">Notes</label><input type="text" id="stSetNotes" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(existing.notes || emp.leaving_reason || "")}" /></div>
            <div class="col-12"><div class="form-check"><input class="form-check-input" type="checkbox" id="stSetConfirm" ${existing.confirmed_by_admin ? "checked" : ""} /><label class="form-check-label fw-semibold" for="stSetConfirm">Confirm &amp; Close Final Settlement (Admin)</label></div></div>
          </div>
          <div class="d-flex justify-content-end gap-2 mt-3">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">Save Settlement</button>
          </div>
        </form>
      </div>
    `);
    document.getElementById("stSettleForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await window.apiFetch("/api/staff", {
          method: "POST",
          body: {
            action: "upsert_settlement",
            employee_id: emp.id,
            last_working_date: document.getElementById("stSetLwd").value || null,
            settlement_date: document.getElementById("stSetDate").value || null,
            pending_salary: Number(document.getElementById("stSetPend").value || 0),
            unpaid_salary: Number(document.getElementById("stSetUnp").value || 0),
            extra_due: Number(document.getElementById("stSetExtra").value || 0),
            leave_adjustment: Number(document.getElementById("stSetLv").value || 0),
            advance_recovery: Number(document.getElementById("stSetAdv").value || 0),
            other_deductions: Number(document.getElementById("stSetDed").value || 0),
            amount_paid: Number(document.getElementById("stSetPaid").value || 0),
            notes: document.getElementById("stSetNotes").value.trim(),
            confirmed_by_admin: document.getElementById("stSetConfirm").checked,
          },
        });
        window.AppModal.close();
        window.AppNotifications.showToast("Saved", "Final settlement updated.", "success");
        staff.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },

  openAddMonthModal(staff) {
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-calendar-plus text-accent me-2"></i>Add Future Month</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stNewMonthForm">
          <label class="form-label small fw-bold mb-1">Month &amp; Year (e.g. 2028-01)</label>
          <input type="month" id="stCustomMonthInp" class="form-control glass-input mb-3" value="2028-01" required />
          <div class="d-flex justify-content-end gap-2">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">Add Month</button>
          </div>
        </form>
      </div>
    `);
    document.getElementById("stNewMonthForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const ym = document.getElementById("stCustomMonthInp").value;
      try {
        const res = await window.apiFetch("/api/staff", { method: "POST", body: { action: "add_custom_month", month: ym } });
        window.AppUtils.ensureMonths(res.months || [ym]);
        window.AppModal.close();
        window.AppNotifications.showToast("Added", `${window.AppUtils.getMonthLabel(ym)} added to month selector.`, "success");
        staff.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },
};
