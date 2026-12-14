/* ==========================================================================
   SIMPLE STAFF MODALS & PDF EXPORT
   ========================================================================== */

window.AppStaffHelpers = {
  formatDuration(joinDate, leaveDate) {
    if (!joinDate) return "—";
    const start = new Date(`${String(joinDate).slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(start.getTime())) return "—";
    const endRaw = leaveDate ? String(leaveDate).slice(0, 10) : new Date().toISOString().slice(0, 10);
    const end = new Date(`${endRaw}T00:00:00Z`);
    if (Number.isNaN(end.getTime()) || end < start) return "—";
    const days = Math.round((end - start) / 86400000) + 1;
    if (days < 30) return `${days}d`;
    const months = Math.floor(days / 30);
    const rem = days % 30;
    return rem > 0 ? `${months}m ${rem}d` : `${months}m`;
  },

  exportPdf(staff) {
    if (!window.jspdf?.jsPDF) return window.AppNotifications.showToast("PDF", "jsPDF loading...", "warning");
    const { jsPDF } = window.jspdf;
    const month = window.AppState.month || "2026-12";
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const st = staff.stats || {};
    const fmt = (n) => (n === null || n === undefined || n === "" ? "—" : window.AppUtils.formatRs(Number(n)));
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    doc.setFontSize(15);
    doc.text(`${window.AppState.settings?.pg_name || "The Elite Stay PG"} — Staff Salary (${monthLabel})`, 40, 42);
    doc.setFontSize(10);
    doc.text(`Active: ${st.activeEmployees || 0} | Left: ${st.leftEmployees || 0} | Paid: ${window.AppUtils.formatRs(st.paidTotal || 0)} | Pending: ${window.AppUtils.formatRs(st.pendingTotal || 0)}`, 40, 60);

    doc.autoTable({
      startY: 75,
      head: [["ID", "Name", "Role", "Base", "Extra", "Ded.", "Final", "Status", "Pay Date"]],
      body: (staff.payroll || []).map((p) => [
        p.emp_code,
        p.full_name,
        p.role,
        fmt(p.base_salary),
        p.extra_payment === null ? "—" : fmt(p.extra_payment),
        p.deduction === null ? "—" : fmt(p.deduction),
        fmt(p.final_salary),
        p.payment_status,
        p.payment_date ? window.AppUtils.formatDate(p.payment_date) : "—",
      ]),
      styles: { fontSize: 8.5, cellPadding: 5 },
      headStyles: { fillColor: [15, 138, 95] },
    });
    doc.save(`EliteStay_Staff_Salary_${month}.pdf`);
  },

  openEmployeeModal(staff, existing = null) {
    const isEdit = Boolean(existing);
    const month = window.AppState.month || "2026-12";
    const joinVal = existing?.joining_date ? String(existing.joining_date).slice(0, 10) : "";
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-person-plus text-accent me-2"></i>${isEdit ? `Edit: ${window.AppUtils.escapeHtml(existing.full_name)}` : "Add Staff"}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stEmpForm">
          <div class="row g-2">
            <div class="col-12 col-sm-6">
              <label class="form-label small fw-bold mb-1">Name *</label>
              <input type="text" id="stEmpName" class="form-control form-control-sm glass-input" required value="${window.AppUtils.escapeHtml(existing?.full_name || "")}" placeholder="e.g. Suresh" />
            </div>
            <div class="col-12 col-sm-6">
              <label class="form-label small fw-bold mb-1">Role *</label>
              <input type="text" id="stEmpRole" class="form-control form-control-sm glass-input" required value="${window.AppUtils.escapeHtml(existing?.role || "")}" placeholder="Cook, Guard, Manager..." />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Joining Date</label>
              <input type="date" id="stEmpJoin" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(joinVal)}" />
            </div>
            ${
              !isEdit
                ? `<div class="col-6">
                    <label class="form-label small fw-bold mb-1">Salary (₹) *</label>
                    <input type="number" id="stEmpSal" class="form-control form-control-sm glass-input" min="0" required value="10000" />
                  </div>`
                : `<div class="col-6">
                    <label class="form-label small fw-bold mb-1">Mobile</label>
                    <input type="tel" id="stEmpMob" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(existing?.mobile_number || "")}" />
                  </div>`
            }
            <div class="col-12">
              <label class="form-label small fw-bold mb-1">Notes</label>
              <input type="text" id="stEmpNotes" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(existing?.notes || "")}" placeholder="Optional" />
            </div>
          </div>
          <div class="d-flex justify-content-end gap-2 mt-3">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">${isEdit ? "Save" : "Add Staff"}</button>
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
              mobile_number: document.getElementById("stEmpMob")?.value.trim() || "",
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
              billing_month: month,
              current_salary: Number(document.getElementById("stEmpSal").value || 0),
              notes: document.getElementById("stEmpNotes").value.trim(),
            },
          });
        }
        window.AppModal.close();
        window.AppNotifications.showToast("Saved", "Staff updated.", "success");
        staff.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },

  openPayrollEditModal(staff, p) {
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-cash-coin text-accent me-2"></i>Edit Salary — ${window.AppUtils.escapeHtml(p.full_name)}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stPayEditForm">
          <div class="row g-2 mb-2">
            <div class="col-4">
              <label class="form-label small fw-bold mb-1">Base (₹)</label>
              <input type="number" id="stPeBase" class="form-control form-control-sm glass-input" min="0" value="${p.base_salary !== null && p.base_salary !== undefined ? p.base_salary : ""}" placeholder="Blank" />
            </div>
            <div class="col-4">
              <label class="form-label small fw-bold mb-1">Extra (₹)</label>
              <input type="number" id="stPeExtra" class="form-control form-control-sm glass-input" min="0" value="${p.extra_payment !== null && p.extra_payment !== undefined ? p.extra_payment : ""}" placeholder="0" />
            </div>
            <div class="col-4">
              <label class="form-label small fw-bold mb-1">Deduction (₹)</label>
              <input type="number" id="stPeDed" class="form-control form-control-sm glass-input" min="0" value="${p.deduction !== null && p.deduction !== undefined ? p.deduction : ""}" placeholder="0" />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Status</label>
              <select id="stPeStatus" class="form-select form-select-sm glass-input">
                <option value="Pending" ${p.payment_status === "Pending" || p.payment_status === "Not Paid" ? "selected" : ""}>Pending</option>
                <option value="Paid" ${p.payment_status === "Paid" ? "selected" : ""}>Paid</option>
                <option value="Pending Entry" ${p.payment_status === "Pending Entry" ? "selected" : ""}>Blank</option>
              </select>
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Pay Date</label>
              <input type="date" id="stPeDate" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.payment_date || "")}" />
            </div>
            <div class="col-12">
              <label class="form-label small fw-bold mb-1">Notes</label>
              <input type="text" id="stPeNotes" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.notes || "")}" />
            </div>
          </div>
          <div class="d-flex justify-content-end gap-2 mt-3">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">Save</button>
          </div>
        </form>
      </div>
    `);

    document.getElementById("stPayEditForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const status = document.getElementById("stPeStatus").value;
      const baseRaw = document.getElementById("stPeBase").value.trim();
      const extraRaw = document.getElementById("stPeExtra").value.trim();
      const dedRaw = document.getElementById("stPeDed").value.trim();
      const isClear = status === "Pending Entry" || baseRaw === "";
      try {
        await window.apiFetch("/api/staff", {
          method: "PATCH",
          body: {
            action: "update_payroll",
            payroll_id: p.id,
            base_salary: isClear ? null : Number(baseRaw),
            extra_payment: isClear || extraRaw === "" ? null : Number(extraRaw),
            deduction: isClear || dedRaw === "" ? null : Number(dedRaw),
            payment_status: isClear ? "Pending Entry" : status,
            payment_date: document.getElementById("stPeDate").value || null,
            notes: document.getElementById("stPeNotes").value.trim(),
          },
        });
        window.AppModal.close();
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
          <h5 class="fw-bold mb-0"><i class="bi bi-sliders text-primary me-2"></i>Salary Update — ${window.AppUtils.escapeHtml(emp.full_name)}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stAdjustForm">
          <div class="glass-inset p-2 px-3 mb-2 small">Current: <strong class="mono-num text-accent">${window.AppUtils.formatRs(cur)}</strong></div>
          <div class="row g-2">
            <div class="col-12">
              <label class="form-label small fw-bold mb-1">Type</label>
              <select id="stAdjType" class="form-select form-select-sm glass-input">
                <option value="increment">+ Increment</option>
                <option value="decrement">- Decrement</option>
                <option value="set">Exact Salary</option>
              </select>
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Amount (₹)</label>
              <input type="number" id="stAdjValue" class="form-control form-control-sm glass-input" min="0" required value="1000" />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Effective Date</label>
              <input type="date" id="stAdjDate" class="form-control form-control-sm glass-input" value="${month}-01" />
            </div>
            <div class="col-12"><div class="glass-card p-2 small" id="stAdjPreview"></div></div>
            <div class="col-12">
              <label class="form-label small fw-bold mb-1">Reason</label>
              <input type="text" id="stAdjReason" class="form-control form-control-sm glass-input" value="Salary revision" />
            </div>
          </div>
          <div class="d-flex justify-content-end gap-2 mt-3">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">Update Salary</button>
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
      document.getElementById("stAdjPreview").innerHTML = `New: <strong class="mono-num">${window.AppUtils.formatRs(newSal)}</strong> (${diff >= 0 ? "+" : ""}${pct}%)`;
    };
    document.getElementById("stAdjType")?.addEventListener("change", updatePreview);
    document.getElementById("stAdjValue")?.addEventListener("input", updatePreview);
    updatePreview();

    document.getElementById("stAdjustForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const typ = document.getElementById("stAdjType").value;
      const val = Number(document.getElementById("stAdjValue").value || 0);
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
          approved_by: "Owner",
        },
      });
      window.AppModal.close();
      window.AppNotifications.showToast("Updated", "Salary updated.", "success");
      staff.load(false);
    });
  },

  openEmploymentStatusModal(staff, emp) {
    const isLeft = emp.employment_status === "Left";
    const targetStatus = isLeft ? "Active" : "Left";
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0">${isLeft ? "Rejoin" : "Mark Left"} — ${window.AppUtils.escapeHtml(emp.full_name)}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stStatusForm">
          ${
            !isLeft
              ? `<div class="mb-2">
                  <label class="form-label small fw-bold mb-1">Leaving Date</label>
                  <input type="date" id="stLeaveDate" class="form-control form-control-sm glass-input" value="${new Date().toISOString().slice(0, 10)}" />
                </div>`
              : ""
          }
          <div class="mb-3">
            <label class="form-label small fw-bold mb-1">Reason</label>
            <input type="text" id="stLeaveReason" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(emp.leaving_reason || emp.notes || "")}" placeholder="Optional" />
          </div>
          <div class="d-flex justify-content-end gap-2">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">${isLeft ? "Rejoin Active" : "Confirm Left"}</button>
          </div>
        </form>
      </div>
    `);
    document.getElementById("stStatusForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await window.apiFetch("/api/staff", {
        method: "PATCH",
        body: {
          action: "set_employment_status",
          employee_id: emp.id,
          employment_status: targetStatus,
          leaving_date: document.getElementById("stLeaveDate")?.value || null,
          leaving_reason: document.getElementById("stLeaveReason").value.trim(),
        },
      });
      window.AppModal.close();
      window.AppNotifications.showToast("Updated", `${emp.full_name} marked ${targetStatus}.`, "success");
      staff.load(false);
    });
  },

  openBulkAttendanceModal(staff, month) {
    const active = (staff.employees || []).filter((e) => e.employment_status !== "Left" || (e.leaving_date && String(e.leaving_date).slice(0, 7) >= month));
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-calendar2-check text-accent me-2"></i>Mark Attendance</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="stBulkAttForm">
          <div class="row g-2 mb-3">
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">From</label>
              <input type="date" id="stAttFrom" class="form-control form-control-sm glass-input" value="${month}-01" required />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">To</label>
              <input type="date" id="stAttTo" class="form-control form-control-sm glass-input" value="${month}-01" required />
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Staff</label>
              <select id="stAttEmp" class="form-select form-select-sm glass-input">
                <option value="all">All Active (${active.length})</option>
                ${active.map((e) => `<option value="${e.id}">${window.AppUtils.escapeHtml(e.emp_code)} • ${window.AppUtils.escapeHtml(e.full_name)}</option>`).join("")}
              </select>
            </div>
            <div class="col-6">
              <label class="form-label small fw-bold mb-1">Status</label>
              <select id="stAttStat" class="form-select form-select-sm glass-input">
                ${["Present", "Absent", "Half Day", "Paid Leave", "Unpaid Leave", "Weekly Off", "Holiday"].map((s) => `<option value="${s}">${s}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="d-flex justify-content-end gap-2">
            <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
            <button type="submit" class="btn btn-glass-emerald btn-sm px-4">Save Attendance</button>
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
      await window.apiFetch("/api/staff", { method: "POST", body: { action: "mark_attendance", entries } });
      window.AppModal.close();
      window.AppNotifications.showToast("Saved", `${entries.length} entries saved.`, "success");
      staff.load(false);
    });
  },
};
