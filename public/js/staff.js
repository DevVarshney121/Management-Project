/* ==========================================================================
   COMPLETE EMPLOYEE, ATTENDANCE & SALARY MANAGEMENT SYSTEM (#tab-staff)
   All modules organized cleanly inside Staff Salary sub-tabs. Zero duplicates.
   ========================================================================== */

window.AppStaff = {
  employees: [],
  payroll: [],
  allPayroll: [],
  salaryChanges: [],
  latestChangeByEmp: {},
  attendance: [],
  attendanceSummaryByEmp: {},
  leaves: [],
  payments: [],
  settlements: [],
  policy: {},
  availableMonths: [],
  financialsByEmp: {},
  stats: {},
  monthComparison: [],
  loading: false,
  charts: {},
  _cache: {},

  SUBTABS: [
    ["payroll", "Payroll"],
    ["overview", "Dashboard"],
    ["employees", "Employees"],
    ["joinleave", "Join / Leave"],
    ["attendance", "Attendance"],
    ["leaves", "Leaves"],
    ["changes", "Revisions"],
    ["financials", "Financials"],
    ["settlement", "Settlement"],
    ["reports", "Reports"],
    ["policy", "Policy"],
  ],

  ATT_META: {
    Present: { short: "P", bg: "rgba(15,138,95,0.16)", color: "#0f8a5f" },
    Absent: { short: "A", bg: "rgba(239,68,68,0.16)", color: "#dc2626" },
    "Half Day": { short: "HD", bg: "rgba(245,158,11,0.18)", color: "#d97706" },
    "Paid Leave": { short: "PL", bg: "rgba(37,99,235,0.15)", color: "#2563eb" },
    "Unpaid Leave": { short: "UL", bg: "rgba(225,29,72,0.15)", color: "#be123c" },
    "Weekly Off": { short: "WO", bg: "rgba(100,116,139,0.14)", color: "#475569" },
    Holiday: { short: "H", bg: "rgba(124,58,237,0.15)", color: "#7c3aed" },
    Unmarked: { short: "•", bg: "rgba(148,163,184,0.08)", color: "#94a3b8" },
    Outside: { short: "—", bg: "transparent", color: "#cbd5e1" },
  },

  readCachedMonth(month) {
    if (this._cache[month]) return this._cache[month];
    try {
      const role = window.AppState.role || "client";
      const raw = localStorage.getItem(`elite_staff_v2_${role}_${month}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Date.now() - Number(parsed.ts || 0) < 60 * 60 * 1000) {
          this._cache[month] = parsed.data;
          return parsed.data;
        }
      }
    } catch {
      // ignore
    }
    return null;
  },

  applyPayload(res, month) {
    if (!res) return;
    this.employees = res.employees || [];
    this.payroll = res.payroll || [];
    this.allPayroll = res.allPayroll || [];
    this.salaryChanges = res.salaryChanges || [];
    this.latestChangeByEmp = res.latestChangeByEmp || {};
    this.attendance = res.attendance || [];
    this.attendanceSummaryByEmp = res.attendanceSummaryByEmp || {};
    this.leaves = res.leaves || [];
    this.payments = res.payments || [];
    this.settlements = res.settlements || [];
    this.policy = res.policy || {};
    this.availableMonths = res.availableMonths || [];
    this.financialsByEmp = res.financialsByEmp || {};
    this.stats = res.stats || {};
    this.monthComparison = res.monthComparison || [];
    if (this.availableMonths.length && window.AppUtils?.ensureMonths) {
      window.AppUtils.ensureMonths(this.availableMonths);
    }
    window.AppState.staffSummary = {
      totalEmployees: this.stats.totalEmployees || 0,
      activeEmployees: this.stats.activeEmployees || 0,
      onLeaveEmployees: this.stats.onLeaveEmployees || 0,
      leftEmployees: this.stats.leftEmployees || 0,
      paidTotal: this.stats.paidTotal || 0,
      payrollTotal: this.stats.payrollFinalTotal || 0,
      rosterSalaryTotal: this.stats.activeRosterSalary || 0,
      hasPayrollEntries: Boolean(this.stats.hasPayrollEntries),
    };
    this._cache[month] = res;
    try {
      const role = window.AppState.role || "client";
      localStorage.setItem(`elite_staff_v2_${role}_${month}`, JSON.stringify({ ts: Date.now(), data: res }));
    } catch {
      // ignore quota
    }
  },

  async load(silent = false) {
    const month = window.AppState.month || "2026-12";
    this.loading = !silent;
    if (!silent) this.renderDomOnly();
    try {
      const res = await window.apiFetch(`/api/staff?month=${encodeURIComponent(month)}`);
      this.applyPayload(res, month);
    } catch (err) {
      if (!silent) window.AppNotifications.showToast("Staff Salary", err.message, "danger");
    } finally {
      this.loading = false;
      this.renderDomOnly();
    }
  },

  render() {
    const month = window.AppState.month || "2026-12";
    const cached = this.readCachedMonth(month);
    if (cached) {
      this.applyPayload(cached, month);
      this.loading = false;
      this.renderDomOnly();
      this.load(true);
    } else {
      this.loading = true;
      this.renderDomOnly();
      this.load(false);
    }
  },

  formatRs(val) {
    if (val === null || val === undefined || val === "") return "—";
    return window.AppUtils.formatRs(Number(val));
  },

  empBadge(status) {
    if (status === "Left") return "pill-rose";
    if (status === "On Leave") return "pill-amber";
    return "pill-emerald";
  },

  payBadge(status, isBlank) {
    if (status === "Paid") return "pill-emerald";
    if (status === "Partially Paid") return "pill-amber";
    if (isBlank || status === "Pending Entry") return "pill-indigo";
    return "pill-rose";
  },

  renderDomOnly() {
    const container = document.getElementById("tab-staff");
    if (!container) return;

    const isAdmin = window.AppState.role === "admin";
    const f = window.AppState.staffFilters;
    const month = window.AppState.month || "2026-12";
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const shortMonth = window.AppConfig?.MONTH_OPTIONS?.find((m) => m.value === month)?.short || monthLabel;
    const st = this.stats || {};
    const showFilters = Boolean(window.AppState.showStaffFilters);
    const hasExtraFilter = f.paymentStatus !== "all" || f.role !== "all" || f.empStatus !== "all" || f.leaveStatus !== "all";
    const salaryDisplay = window.AppUtils.formatRs(st.monthlySalaryDisplay || 0);

    container.innerHTML = `
      <!-- Compact Header -->
      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-2">
          <div class="d-flex align-items-center gap-2" style="min-width:0;">
            <h2 class="h6 fw-bold mb-0 text-truncate"><i class="bi bi-person-workspace text-accent me-1"></i>Staff &amp; Payroll</h2>
            <span class="pill-badge pill-emerald" style="font-size:10px;padding:2px 7px;">${window.AppUtils.escapeHtml(shortMonth)}</span>
          </div>
          <div class="d-flex align-items-center gap-1 flex-shrink-0">
            ${
              isAdmin
                ? `<button type="button" id="stAddMonthBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;" title="Add Future Month">+ Month</button>
                   <button type="button" id="stAddEmpBtn" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:11px;">
                     <i class="bi bi-plus-lg me-1"></i>Employee
                   </button>`
                : ""
            }
          </div>
        </div>

        <div class="d-flex align-items-center gap-1 flex-wrap mt-2">
          <button type="button" id="stRefreshBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;" ${this.loading ? "disabled" : ""}>
            <i class="bi bi-arrow-clockwise"></i> ${this.loading ? "..." : "Sync"}
          </button>
          <button type="button" id="stToggleChartsBtn" class="btn btn-sm px-2 py-1 ${window.AppState.showStaffCharts ? "btn-dark-pill" : "btn-glass-soft"}" style="font-size:10.5px;">
            <i class="bi bi-bar-chart-fill text-primary"></i> ${window.AppState.showStaffCharts ? "Hide Charts" : "Charts"}
          </button>
          <button type="button" id="stToggleFiltersBtn" class="btn btn-sm px-2 py-1 ${showFilters || hasExtraFilter ? "btn-glass-dark" : "btn-glass-soft"}" style="font-size:10.5px;">
            <i class="bi bi-funnel-fill me-1"></i>Filters${hasExtraFilter ? " •" : ""}
          </button>
          <button type="button" id="stPdfBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;">
            <i class="bi bi-file-earmark-pdf-fill text-danger"></i> PDF
          </button>
        </div>
      </div>

      <!-- 1-Line Compact Stats Strip -->
      <div class="glass-card p-2 px-3 mb-2 d-flex align-items-center justify-content-between gap-2 flex-wrap" style="font-size:11px;">
        <div>
          <span class="text-secondary">Total:</span> <strong>${st.totalEmployees ?? this.employees.length}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Active:</span> <strong class="text-accent">${st.activeEmployees ?? 0}</strong>
          ${st.onLeaveEmployees ? `<span class="text-muted mx-1">•</span><span class="text-secondary">Leave:</span> <strong class="text-warning">${st.onLeaveEmployees}</strong>` : ""}
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Left:</span> <strong class="text-danger">${st.leftEmployees ?? 0}</strong>
        </div>
        <div class="mono-num">
          <span class="text-secondary">Payable:</span> <strong class="text-primary">${salaryDisplay}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Paid:</span> <strong class="text-accent">${window.AppUtils.formatRs(st.paidTotal || 0)}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Pend:</span> <strong class="text-danger">${window.AppUtils.formatRs(st.pendingTotal || 0)}</strong>
        </div>
      </div>

      <!-- Toggleable Charts -->
      ${
        window.AppState.showStaffCharts
          ? `<div class="charts-grid mb-2">
              <div class="glass-card p-3">
                <div class="fw-bold small mb-2"><i class="bi bi-cash-stack text-accent me-1"></i>Employee Salary (${window.AppUtils.escapeHtml(shortMonth)})</div>
                <div style="height:185px;position:relative;"><canvas id="stEmpSalaryChart"></canvas></div>
              </div>
              <div class="glass-card p-3">
                <div class="fw-bold small mb-2"><i class="bi bi-pie-chart-fill text-primary me-1"></i>Paid vs Pending</div>
                <div style="height:185px;position:relative;"><canvas id="stPayStatusChart"></canvas></div>
              </div>
              <div class="glass-card p-3">
                <div class="fw-bold small mb-2"><i class="bi bi-people-fill text-indigo me-1"></i>Monthly Joining &amp; Leaving Trend</div>
                <div style="height:185px;position:relative;"><canvas id="stJoinLeaveChart"></canvas></div>
              </div>
              <div class="glass-card p-3">
                <div class="fw-bold small mb-2"><i class="bi bi-graph-up-arrow text-warning me-1"></i>Monthly Salary Expenditure</div>
                <div style="height:185px;position:relative;"><canvas id="stExpTrendChart"></canvas></div>
              </div>
            </div>`
          : ""
      }

      <!-- Scrollable Sub-Tab Switch + Consistent Filters -->
      <div class="glass-card p-2 px-3 mb-2 no-print">
        <div class="st-subtab-scroll view-mode-switch">
          ${this.SUBTABS.map(
            ([k, lbl]) => `
              <button type="button" class="view-mode-btn st-subtab-btn ${f.subTab === k ? "active" : ""}" data-subtab="${k}" style="font-size:10.5px;padding:4px 9px;">
                ${lbl}
              </button>`
          ).join("")}
        </div>

        ${
          ["payroll", "employees", "financials"].includes(f.subTab)
            ? `<div class="d-flex align-items-center gap-2 mt-2">
                <div class="input-group input-group-sm flex-grow-1">
                  <span class="input-group-text glass-input border-end-0"><i class="bi bi-search"></i></span>
                  <input type="text" id="stSearchInput" class="form-control glass-input border-start-0" style="min-height:30px;font-size:0.78rem;" value="${window.AppUtils.escapeHtml(f.search || "")}" placeholder="Search name, EMP ID, role..." />
                </div>
                ${
                  f.subTab === "payroll"
                    ? `<div class="view-mode-switch flex-shrink-0">
                        <button type="button" class="view-mode-btn st-payview-btn ${f.payrollViewMode !== "table" ? "active" : ""}" data-mode="cards" style="font-size:10px;padding:3px 7px;">Cards</button>
                        <button type="button" class="view-mode-btn st-payview-btn ${f.payrollViewMode === "table" ? "active" : ""}" data-mode="table" style="font-size:10px;padding:3px 7px;">Table</button>
                      </div>`
                    : ""
                }
              </div>`
            : ""
        }

        ${
          showFilters
            ? `<div class="showcase-filter-grid mt-2 pt-2 border-top border-secondary-subtle">
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;">Pay Status</label>
                  <select id="stPayFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.paymentStatus === "all" ? "selected" : ""}>All Pay Status</option>
                    ${["Pending", "Partially Paid", "Paid", "Pending Entry"].map((s) => `<option value="${s}" ${f.paymentStatus === s ? "selected" : ""}>${s}</option>`).join("")}
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;">Role</label>
                  <select id="stRoleFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.role === "all" ? "selected" : ""}>All Roles</option>
                    ${[...new Set(this.employees.map((e) => e.role).filter(Boolean))]
                      .map((r) => `<option value="${window.AppUtils.escapeHtml(r)}" ${f.role === r ? "selected" : ""}>${window.AppUtils.escapeHtml(r)}</option>`)
                      .join("")}
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;">Emp Status</label>
                  <select id="stEmpStatFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.empStatus === "all" ? "selected" : ""}>All Status</option>
                    ${["Active", "On Leave", "Left"].map((s) => `<option value="${s}" ${f.empStatus === s ? "selected" : ""}>${s}</option>`).join("")}
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;">Leave Filter</label>
                  <select id="stLeaveFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.leaveStatus === "all" ? "selected" : ""}>All Leaves</option>
                    ${["Pending", "Approved", "Rejected"].map((s) => `<option value="${s}" ${f.leaveStatus === s ? "selected" : ""}>${s}</option>`).join("")}
                  </select>
                </div>
                <div class="d-flex align-items-end">
                  <button type="button" id="stResetBtn" class="btn btn-glass-soft btn-sm w-100" style="font-size:10.5px;">Reset</button>
                </div>
              </div>`
            : ""
        }
      </div>

      <!-- Active Sub-Tab Body -->
      ${this.renderSubTabBody(isAdmin, month, monthLabel)}
    `;

    this.bindEvents();
    if (window.AppState.showStaffCharts) {
      this.renderCharts();
    }
  },

  renderSubTabBody(isAdmin, month, monthLabel) {
    const sub = window.AppState.staffFilters.subTab || "payroll";
    if (sub === "overview") return this.renderOverviewTab(monthLabel);
    if (sub === "employees") return this.renderEmployeesTab(isAdmin);
    if (sub === "joinleave") return this.renderJoinLeaveTab(isAdmin);
    if (sub === "attendance") return this.renderAttendanceTab(isAdmin, month, monthLabel);
    if (sub === "leaves") return this.renderLeavesTab(isAdmin, month, monthLabel);
    if (sub === "changes") return this.renderChangesTab(isAdmin);
    if (sub === "financials") return this.renderFinancialsTab(isAdmin);
    if (sub === "settlement") return this.renderSettlementTab(isAdmin);
    if (sub === "reports") return this.renderReportsTab(month);
    if (sub === "policy") return this.renderPolicyTab(isAdmin);
    return this.renderPayrollTab(isAdmin, month, monthLabel);
  },

  /* 1. OWNER DASHBOARD SUBTAB */
  renderOverviewTab(monthLabel) {
    const st = this.stats || {};
    return `
      <div class="row g-2 mb-2">
        <div class="col-12 col-lg-6">
          <div class="glass-card p-3 h-100">
            <div class="fw-bold small mb-2"><i class="bi bi-people-fill text-accent me-1"></i>Employee Overview (${window.AppUtils.escapeHtml(monthLabel)})</div>
            <div class="row g-2 small">
              ${[
                ["Total Employees", st.totalEmployees ?? 0, ""],
                ["Active", st.activeEmployees ?? 0, "text-accent"],
                ["On Leave", st.onLeaveEmployees ?? 0, "text-warning"],
                ["Left", st.leftEmployees ?? 0, "text-danger"],
                ["New Joining", st.newJoiningThisMonth ?? 0, "text-primary"],
                ["Leaving Month", st.leavingThisMonth ?? 0, "text-danger"],
              ]
                .map(
                  ([lbl, val, cls]) => `
                  <div class="col-4">
                    <div class="glass-inset p-2 text-center">
                      <div class="text-muted" style="font-size:10px;">${lbl}</div>
                      <div class="fw-bold mono-num ${cls}" style="font-size:15px;">${val}</div>
                    </div>
                  </div>`
                )
                .join("")}
            </div>
          </div>
        </div>

        <div class="col-12 col-lg-6">
          <div class="glass-card p-3 h-100">
            <div class="fw-bold small mb-2"><i class="bi bi-currency-rupee text-primary me-1"></i>Salary Overview</div>
            <div class="row g-2 small">
              ${[
                ["Monthly Salary", window.AppUtils.formatRs(st.monthlySalaryDisplay || 0), "text-primary"],
                ["Paid This Month", window.AppUtils.formatRs(st.paidTotal || 0), "text-accent"],
                ["Pending Month", window.AppUtils.formatRs(st.pendingTotal || 0), "text-danger"],
                ["Extra Payments", window.AppUtils.formatRs(st.totalExtraPayments || 0), "text-accent"],
                ["Deductions", window.AppUtils.formatRs(st.totalDeductions || 0), "text-danger"],
                ["Paid Till Date", window.AppUtils.formatRs(st.totalPaidTillDate || 0), "text-accent"],
              ]
                .map(
                  ([lbl, val, cls]) => `
                  <div class="col-6 col-sm-4">
                    <div class="glass-inset p-2">
                      <div class="text-muted text-truncate" style="font-size:10px;">${lbl}</div>
                      <div class="fw-bold mono-num ${cls}" style="font-size:13px;">${val}</div>
                    </div>
                  </div>`
                )
                .join("")}
            </div>
          </div>
        </div>
      </div>

      <div class="glass-card p-3 mb-3">
        <div class="fw-bold small mb-2"><i class="bi bi-calendar-range text-accent me-1"></i>Monthly Activity Ledger</div>
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0" style="font-size:12px;">
            <thead>
              <tr class="text-secondary" style="font-size:10.5px;">
                <th>Month</th>
                <th class="text-end">Joined</th>
                <th class="text-end">Left</th>
                <th class="text-end">Active End</th>
                <th class="text-end">Payable (₹)</th>
                <th class="text-end">Paid (₹)</th>
                <th class="text-end">Pending (₹)</th>
              </tr>
            </thead>
            <tbody>
              ${this.monthComparison
                .map((row) => {
                  const isCur = row.month === window.AppState.month;
                  return `
                    <tr class="st-jump-month" data-month="${row.month}" style="cursor:pointer;${isCur ? "background:rgba(15,138,95,0.08);" : ""}">
                      <td><strong>${window.AppUtils.escapeHtml(window.AppUtils.getMonthLabel(row.month))}</strong> ${isCur ? `<span class="pill-badge pill-emerald ms-1" style="font-size:9px;">Active</span>` : ""}</td>
                      <td class="text-end mono-num text-accent">${row.joinedCount || 0}</td>
                      <td class="text-end mono-num text-danger">${row.leftCount || 0}</td>
                      <td class="text-end mono-num">${row.activeAtEnd || 0}</td>
                      <td class="text-end mono-num fw-bold">${row.entered > 0 ? window.AppUtils.formatRs(row.totalSalary) : "—"}</td>
                      <td class="text-end mono-num text-accent">${window.AppUtils.formatRs(row.paidTotal || 0)}</td>
                      <td class="text-end mono-num text-danger">${window.AppUtils.formatRs(row.pendingTotal || 0)}</td>
                    </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  /* 2. MONTHLY PAYROLL SUBTAB (Small Compact Cards OR Exact 11-Col Table) */
  renderPayrollTab(isAdmin, month, monthLabel) {
    const f = window.AppState.staffFilters;
    const q = String(f.search || "").trim().toLowerCase();

    const rows = this.payroll.filter((p) => {
      if (f.paymentStatus !== "all" && p.payment_status !== f.paymentStatus) return false;
      if (f.role !== "all" && p.role !== f.role) return false;
      if (q) {
        const hay = `${p.emp_code} ${p.full_name} ${p.role} ${p.notes || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (this.payroll.length === 0) {
      return `
        <div class="glass-card p-4 text-center mb-3">
          <h6 class="fw-bold mb-1">Payroll Not Generated for ${window.AppUtils.escapeHtml(monthLabel)}</h6>
          <p class="small text-secondary mb-3">Carry forward eligible active employees without copying prior payment status.</p>
          ${
            isAdmin
              ? `<div class="d-flex justify-content-center gap-2 flex-wrap">
                  <button type="button" id="stPrepCopyBtn" class="btn btn-glass-emerald btn-sm px-3 py-2">Populate Eligible Salaries</button>
                  <button type="button" id="stPrepBlankBtn" class="btn btn-glass-soft btn-sm px-3 py-2">Prepare Blank Sheet</button>
                </div>`
              : ""
          }
        </div>
      `;
    }

    const prepBar = isAdmin
      ? `<div class="d-flex justify-content-between align-items-center gap-2 mb-2 flex-wrap">
          <span class="small text-secondary fw-semibold">${window.AppUtils.escapeHtml(monthLabel)} (${rows.length} staff)</span>
          <div class="d-flex gap-1">
            <button type="button" id="stPrepCopyBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;">Sync Active Staff</button>
            <button type="button" id="stRecPayGlobalBtn" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:10.5px;"><i class="bi bi-wallet2 me-1"></i>Record Payment</button>
          </div>
        </div>`
      : "";

    if (f.payrollViewMode !== "table") {
      return `
        ${prepBar}
        <div class="exp-cards-grid mb-3">
          ${rows
            .map((p) => {
              const isBlank = p.base_salary === null || p.base_salary === undefined;
              const pendingAmt = Number(p.pending_amount ?? (p.payment_status === "Paid" ? 0 : p.final_salary || 0));
              return `
                <div class="glass-card glass-card-hover exp-compact-card d-flex flex-column justify-content-between">
                  <div>
                    <div class="d-flex align-items-center justify-content-between gap-1 mb-1">
                      <span class="mono-num fw-bold text-secondary" style="font-size:9.5px;">${window.AppUtils.escapeHtml(p.emp_code)}</span>
                      <span class="pill-badge ${this.payBadge(p.payment_status, isBlank)}" style="font-size:9px;padding:1px 6px;">${window.AppUtils.escapeHtml(p.payment_status)}</span>
                    </div>
                    <div class="d-flex align-items-center justify-content-between gap-1 mb-1">
                      <div class="fw-bold text-truncate" style="font-size:12px;">${window.AppUtils.escapeHtml(p.full_name)}</div>
                      <div class="fw-bold mono-num text-accent text-nowrap" style="font-size:12.5px;">${this.formatRs(p.final_salary)}</div>
                    </div>
                    <div class="text-secondary text-truncate mb-2" style="font-size:10px;">
                      ${window.AppUtils.escapeHtml(p.role)} • Paid ${window.AppUtils.formatRs(p.paid_amount || 0)}${pendingAmt > 0 ? ` • Due ${window.AppUtils.formatRs(pendingAmt)}` : ""}
                    </div>
                  </div>
                  ${
                    isAdmin
                      ? `<div class="d-flex align-items-center gap-1 pt-1 border-top border-secondary-subtle">
                          ${
                            p.payment_status !== "Paid" && !isBlank
                              ? `<button type="button" class="btn btn-glass-emerald btn-sm flex-grow-1 py-1 px-1 st-pay-btn" data-id="${p.id}" style="font-size:10px;">Pay</button>`
                              : `<button type="button" class="btn btn-glass-soft btn-sm flex-grow-1 py-1 px-1 st-toggle-paid" data-id="${p.id}" data-next="Pending" style="font-size:10px;">Unmark</button>`
                          }
                          <button type="button" class="btn btn-glass-soft btn-sm py-1 px-2 st-edit-pay" data-id="${p.id}" title="Edit Breakdown"><i class="bi bi-pencil text-primary" style="font-size:10.5px;"></i></button>
                          <button type="button" class="btn btn-glass-soft btn-sm py-1 px-2 st-adjust-sal" data-emp-id="${p.employee_id}" title="Salary Revision"><i class="bi bi-sliders" style="font-size:10.5px;"></i></button>
                        </div>`
                      : ""
                  }
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    }

    return `
      ${prepBar}
      <div class="glass-card p-3 mb-3">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0" style="font-size:12px;">
            <thead>
              <tr class="text-secondary" style="font-size:10.5px;">
                <th>Month</th>
                <th>Emp ID</th>
                <th>Employee Name</th>
                <th>Role</th>
                <th class="text-end">Base Salary</th>
                <th class="text-end">Extra</th>
                <th class="text-end">Deduction</th>
                <th class="text-end">Final Salary</th>
                <th>Status</th>
                <th>Pay Date</th>
                <th>Notes</th>
                ${isAdmin ? `<th class="text-end">Action</th>` : ""}
              </tr>
            </thead>
            <tbody>
              ${rows
                .map((p) => {
                  const isBlank = p.base_salary === null || p.base_salary === undefined;
                  return `
                    <tr>
                      <td class="text-nowrap">${window.AppUtils.escapeHtml(window.AppUtils.getMonthLabel(p.billing_month || month))}</td>
                      <td class="mono-num fw-bold">${window.AppUtils.escapeHtml(p.emp_code)}</td>
                      <td class="fw-bold">${window.AppUtils.escapeHtml(p.full_name)}</td>
                      <td>${window.AppUtils.escapeHtml(p.role)}</td>
                      <td class="text-end mono-num">${this.formatRs(p.eligible_base_salary ?? p.base_salary)}</td>
                      <td class="text-end mono-num text-accent">${p.extra_payment === null ? "—" : this.formatRs(p.extra_payment)}</td>
                      <td class="text-end mono-num text-danger">${p.deduction === null ? "—" : this.formatRs(p.deduction)}</td>
                      <td class="text-end mono-num fw-bold">${this.formatRs(p.final_salary)}</td>
                      <td><span class="pill-badge ${this.payBadge(p.payment_status, isBlank)}" style="font-size:9.5px;">${window.AppUtils.escapeHtml(p.payment_status)}</span></td>
                      <td class="mono-num text-secondary text-nowrap">${p.payment_date ? window.AppUtils.formatDate(p.payment_date) : "—"}</td>
                      <td class="text-secondary" style="max-width:160px;">${window.AppUtils.escapeHtml(p.notes || "—")}</td>
                      ${
                        isAdmin
                          ? `<td class="text-end text-nowrap">
                              ${
                                p.payment_status === "Paid"
                                  ? `<button type="button" class="btn btn-glass-soft btn-sm px-2 py-0 st-toggle-paid" data-id="${p.id}" data-next="Pending" style="font-size:10px;">Unmark</button>`
                                  : `<button type="button" class="btn btn-glass-emerald btn-sm px-2 py-0 st-pay-btn" data-id="${p.id}" style="font-size:10px;">Pay</button>`
                              }
                              <button type="button" class="btn btn-glass-soft btn-sm px-2 py-0 ms-1 st-edit-pay" data-id="${p.id}"><i class="bi bi-pencil"></i></button>
                            </td>`
                          : ""
                      }
                    </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  /* 3. EMPLOYEE MASTER SUBTAB (Small Compact Cards matching PG Gallery / Expense) */
  renderEmployeesTab(isAdmin) {
    const f = window.AppState.staffFilters;
    const q = String(f.search || "").trim().toLowerCase();
    const list = this.employees.filter((e) => {
      if (f.empStatus !== "all" && e.employment_status !== f.empStatus) return false;
      if (f.role !== "all" && e.role !== f.role) return false;
      if (q) {
        const hay = `${e.emp_code} ${e.full_name} ${e.role} ${e.mobile_number || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return `
      <div class="exp-cards-grid mb-3">
        ${list
          .map((e) => {
            const fl = this.financialsByEmp[e.id] || {};
            return `
              <div class="glass-card glass-card-hover exp-compact-card d-flex flex-column justify-content-between st-view-emp" data-emp-id="${e.id}" style="cursor:pointer;">
                <div>
                  <div class="d-flex align-items-center justify-content-between gap-1 mb-1">
                    <span class="mono-num fw-bold text-secondary" style="font-size:9.5px;">${window.AppUtils.escapeHtml(e.emp_code)}</span>
                    <span class="pill-badge ${this.empBadge(e.employment_status)}" style="font-size:9px;padding:1px 6px;">${window.AppUtils.escapeHtml(e.employment_status)}</span>
                  </div>
                  <div class="d-flex align-items-center justify-content-between gap-1 mb-1">
                    <div class="fw-bold text-truncate" style="font-size:12px;">${window.AppUtils.escapeHtml(e.full_name)}</div>
                    <div class="fw-bold mono-num text-accent text-nowrap" style="font-size:12.5px;">${window.AppUtils.formatRs(e.current_salary)}</div>
                  </div>
                  <div class="text-secondary text-truncate mb-2" style="font-size:10px;">
                    ${window.AppUtils.escapeHtml(e.role)} • Paid ${window.AppUtils.formatRs(fl.totalSalaryPaid || 0)} • Due ${window.AppUtils.formatRs(fl.remainingDues || 0)}
                  </div>
                </div>
                <div class="d-flex align-items-center gap-1 pt-1 border-top border-secondary-subtle">
                  <button type="button" class="btn btn-glass-soft btn-sm flex-grow-1 py-1 px-1 st-view-emp" data-emp-id="${e.id}" style="font-size:10px;"><i class="bi bi-eye me-1"></i>Profile</button>
                  ${
                    isAdmin
                      ? `<button type="button" class="btn btn-glass-soft btn-sm py-1 px-2 st-edit-emp" data-emp-id="${e.id}" title="Edit"><i class="bi bi-pencil text-primary" style="font-size:10.5px;"></i></button>
                         <button type="button" class="btn btn-glass-soft btn-sm py-1 px-2 st-toggle-status" data-emp-id="${e.id}" title="Status / Mark Left"><i class="bi bi-person-gear" style="font-size:10.5px;"></i></button>`
                      : ""
                  }
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  },

  /* 4. JOINING & LEAVING SUBTAB */
  renderJoinLeaveTab(isAdmin) {
    const leftEmps = this.employees.filter((e) => e.employment_status === "Left" || e.leaving_date);
    return `
      <div class="row g-2 mb-3">
        <div class="col-12 col-lg-6">
          <div class="glass-card p-3 h-100">
            <div class="fw-bold small mb-2"><i class="bi bi-person-plus-fill text-accent me-1"></i>Joining Records (${this.employees.length})</div>
            <div class="table-responsive">
              <table class="table table-sm align-middle mb-0" style="font-size:11.5px;">
                <thead><tr class="text-secondary"><th>ID</th><th>Name</th><th>Role</th><th>Joining</th><th class="text-end">Salary</th><th>Status</th></tr></thead>
                <tbody>
                  ${this.employees
                    .map(
                      (e) => `
                    <tr>
                      <td class="mono-num fw-bold">${window.AppUtils.escapeHtml(e.emp_code)}</td>
                      <td class="fw-bold">${window.AppUtils.escapeHtml(e.full_name)}</td>
                      <td>${window.AppUtils.escapeHtml(e.role)}</td>
                      <td class="mono-num">${e.joining_date ? window.AppUtils.formatDate(e.joining_date) : "—"}</td>
                      <td class="text-end mono-num">${window.AppUtils.formatRs(e.current_salary)}</td>
                      <td><span class="pill-badge ${this.empBadge(e.employment_status)}" style="font-size:9px;">${window.AppUtils.escapeHtml(e.employment_status)}</span></td>
                    </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="col-12 col-lg-6">
          <div class="glass-card p-3 h-100">
            <div class="fw-bold small mb-2"><i class="bi bi-person-dash-fill text-danger me-1"></i>Leaving Records (${leftEmps.length})</div>
            ${
              leftEmps.length === 0
                ? `<div class="small text-muted py-3 text-center">No employees marked as Left yet.</div>`
                : `<div class="table-responsive">
                    <table class="table table-sm align-middle mb-0" style="font-size:11.5px;">
                      <thead><tr class="text-secondary"><th>ID</th><th>Name</th><th>Left On</th><th>Reason</th><th>Settlement</th>${isAdmin ? `<th></th>` : ""}</tr></thead>
                      <tbody>
                        ${leftEmps
                          .map((e) => {
                            const fl = this.financialsByEmp[e.id] || {};
                            return `
                              <tr>
                                <td class="mono-num fw-bold">${window.AppUtils.escapeHtml(e.emp_code)}</td>
                                <td class="fw-bold">${window.AppUtils.escapeHtml(e.full_name)}</td>
                                <td class="mono-num text-danger">${e.leaving_date ? window.AppUtils.formatDate(e.leaving_date) : "—"}</td>
                                <td>${window.AppUtils.escapeHtml(e.leaving_reason || "—")}</td>
                                <td><span class="pill-badge ${fl.settlementStatus === "Settled" ? "pill-emerald" : "pill-amber"}" style="font-size:9px;">${window.AppUtils.escapeHtml(fl.settlementStatus || "Pending")}</span></td>
                                ${isAdmin ? `<td><button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 st-open-settle" data-emp-id="${e.id}" style="font-size:10px;">Settle</button></td>` : ""}
                              </tr>`;
                          })
                          .join("")}
                      </tbody>
                    </table>
                  </div>`
            }
          </div>
        </div>
      </div>

      <div class="glass-card p-3 mb-3">
        <div class="fw-bold small mb-2">Month-wise Joining &amp; Leaving Report</div>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0" style="font-size:11.5px;">
            <thead><tr class="text-secondary"><th>Month</th><th class="text-end">Joined</th><th>Joined Names</th><th class="text-end">Left</th><th>Left Names</th><th class="text-end">Settlement Payable</th></tr></thead>
            <tbody>
              ${this.monthComparison
                .map(
                  (c) => `
                <tr>
                  <td class="fw-semibold">${window.AppUtils.getMonthLabel(c.month)}</td>
                  <td class="text-end mono-num text-accent">${c.joinedCount}</td>
                  <td class="text-secondary">${window.AppUtils.escapeHtml((c.joinedNames || []).join(", ") || "—")}</td>
                  <td class="text-end mono-num text-danger">${c.leftCount}</td>
                  <td class="text-secondary">${window.AppUtils.escapeHtml((c.leftNames || []).join(", ") || "—")}</td>
                  <td class="text-end mono-num">${window.AppUtils.formatRs(c.settlementPayable || 0)}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  /* 5. ATTENDANCE SUBTAB */
  renderAttendanceTab(isAdmin, month, monthLabel) {
    const sums = Object.values(this.attendanceSummaryByEmp || {});
    const selEmpId = window.AppState.staffFilters.attEmpId === "all" ? sums[0]?.employeeId : Number(window.AppState.staffFilters.attEmpId);
    const activeSum = sums.find((s) => Number(s.employeeId) === Number(selEmpId)) || sums[0];

    return `
      <div class="glass-card p-3 mb-2">
        <div class="d-flex justify-content-between align-items-center gap-2 flex-wrap mb-2">
          <div class="d-flex align-items-center gap-2">
            <span class="fw-bold small"><i class="bi bi-calendar-check text-accent me-1"></i>Attendance Calendar (${window.AppUtils.escapeHtml(monthLabel)})</span>
            <select id="stAttEmpSelect" class="form-select form-select-sm glass-input" style="width:auto;font-size:11.5px;">
              ${sums.map((s) => `<option value="${s.employeeId}" ${Number(s.employeeId) === Number(activeSum?.employeeId) ? "selected" : ""}>${window.AppUtils.escapeHtml(s.empCode)} — ${window.AppUtils.escapeHtml(s.fullName)}</option>`).join("")}
            </select>
          </div>
          ${isAdmin ? `<button type="button" id="stBulkAttBtn" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:10.5px;">Bulk Attendance</button>` : ""}
        </div>

        ${
          activeSum
            ? `<div class="st-att-grid mb-2">
                ${Object.entries(activeSum.daysMap || {})
                  .map(([dStr, info]) => {
                    const meta = this.ATT_META[info.status] || this.ATT_META.Unmarked;
                    const dayNum = dStr.slice(8, 10);
                    return `
                      <div class="st-att-cell ${info.status === "Outside" || !isAdmin ? "" : "st-att-day-cell"}" data-emp-id="${activeSum.employeeId}" data-date="${dStr}" data-cur="${info.status}" style="background:${meta.bg};color:${meta.color};" title="${dStr}: ${info.status}">
                        <div style="font-size:9px;opacity:0.75;">${dayNum}</div>
                        <div class="fw-bold" style="font-size:11px;">${meta.short}</div>
                      </div>`;
                  })
                  .join("")}
              </div>
              <div class="d-flex flex-wrap gap-2 text-secondary" style="font-size:10px;">
                ${["Present", "Absent", "Half Day", "Paid Leave", "Unpaid Leave", "Weekly Off", "Holiday"]
                  .map((k) => `<span><strong style="color:${this.ATT_META[k].color};">${this.ATT_META[k].short}</strong>=${k}</span>`)
                  .join("")}
              </div>`
            : `<div class="small text-muted">No eligible employees for ${window.AppUtils.escapeHtml(monthLabel)}.</div>`
        }
      </div>

      <div class="glass-card p-3 mb-3">
        <div class="fw-bold small mb-2">Monthly Attendance Summary (${window.AppUtils.escapeHtml(monthLabel)})</div>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0" style="font-size:11.5px;">
            <thead><tr class="text-secondary"><th>ID</th><th>Name</th><th class="text-end">Cal</th><th class="text-end">Work</th><th class="text-end">Pres</th><th class="text-end">Abs</th><th class="text-end">Half</th><th class="text-end">PL</th><th class="text-end">UL</th><th class="text-end">WO</th><th class="text-end">Hol</th><th class="text-end">Payable</th></tr></thead>
            <tbody>
              ${sums
                .map(
                  (a) => `
                <tr>
                  <td class="mono-num fw-bold">${window.AppUtils.escapeHtml(a.empCode)}</td>
                  <td class="fw-bold">${window.AppUtils.escapeHtml(a.fullName)}</td>
                  <td class="text-end mono-num">${a.totalCalendarDays}</td>
                  <td class="text-end mono-num">${a.workingDays}</td>
                  <td class="text-end mono-num text-accent">${a.presentDays}</td>
                  <td class="text-end mono-num text-danger">${a.absentDays}</td>
                  <td class="text-end mono-num text-warning">${a.halfDays}</td>
                  <td class="text-end mono-num text-primary">${a.paidLeaveDays}</td>
                  <td class="text-end mono-num text-danger">${a.unpaidLeaveDays}</td>
                  <td class="text-end mono-num">${a.weeklyOffDays}</td>
                  <td class="text-end mono-num">${a.holidayDays}</td>
                  <td class="text-end mono-num fw-bold text-accent">${a.payableDays}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  /* 6. LEAVE MANAGEMENT SUBTAB */
  renderLeavesTab(isAdmin, month, monthLabel) {
    const f = window.AppState.staffFilters;
    const list = this.leaves.filter((l) => f.leaveStatus === "all" || l.approval_status === f.leaveStatus);
    const quotas = this.policy?.annual_leave_quotas || { "Casual Leave": 6, "Sick Leave": 6, "Paid Leave": 12, "Emergency Leave": 3 };
    return `
      <div class="glass-card p-3 mb-2">
        <div class="d-flex justify-content-between align-items-center mb-2">
          <span class="fw-bold small"><i class="bi bi-calendar2-minus text-accent me-1"></i>Leave Requests (${list.length})</span>
          ${isAdmin ? `<button type="button" id="stApplyLeaveBtn" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:10.5px;">+ Apply Leave</button>` : ""}
        </div>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0" style="font-size:11.5px;">
            <thead><tr class="text-secondary"><th>Emp</th><th>Type</th><th>Dates</th><th class="text-end">Days</th><th>Reason</th><th>Status</th><th>Approved By</th>${isAdmin ? `<th class="text-end">Action</th>` : ""}</tr></thead>
            <tbody>
              ${
                list.length === 0
                  ? `<tr><td colspan="8" class="text-center text-muted py-3">No leave requests recorded.</td></tr>`
                  : list
                      .map((l) => {
                        const emp = this.employees.find((e) => Number(e.id) === Number(l.employee_id));
                        const pill = l.approval_status === "Approved" ? "pill-emerald" : l.approval_status === "Rejected" ? "pill-rose" : "pill-amber";
                        return `
                          <tr>
                            <td><strong>${window.AppUtils.escapeHtml(emp?.full_name || "Staff")}</strong> <span class="text-secondary">(${window.AppUtils.escapeHtml(emp?.emp_code || "")})</span></td>
                            <td>${window.AppUtils.escapeHtml(l.leave_type)}</td>
                            <td class="mono-num">${window.AppUtils.formatDate(l.from_date)} – ${window.AppUtils.formatDate(l.to_date)}</td>
                            <td class="text-end mono-num fw-bold">${l.total_days}</td>
                            <td>${window.AppUtils.escapeHtml(l.reason)}</td>
                            <td><span class="pill-badge ${pill}" style="font-size:9px;">${window.AppUtils.escapeHtml(l.approval_status)}</span></td>
                            <td>${window.AppUtils.escapeHtml(l.approved_by || "—")}</td>
                            ${
                              isAdmin
                                ? `<td class="text-end text-nowrap">
                                    ${l.approval_status !== "Approved" ? `<button type="button" class="btn btn-glass-emerald btn-sm py-0 px-2 st-lv-act" data-id="${l.id}" data-status="Approved" style="font-size:10px;">Approve</button>` : ""}
                                    ${l.approval_status !== "Rejected" ? `<button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 ms-1 st-lv-act" data-id="${l.id}" data-status="Rejected" style="font-size:10px;">Reject</button>` : ""}
                                  </td>`
                                : ""
                            }
                          </tr>`;
                      })
                      .join("")
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="glass-card p-3 mb-3">
        <div class="fw-bold small mb-2">Employee Leave Balances (Policy Quotas: CL ${quotas["Casual Leave"]}, SL ${quotas["Sick Leave"]}, PL ${quotas["Paid Leave"]}, EL ${quotas["Emergency Leave"]})</div>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0" style="font-size:11.5px;">
            <thead><tr class="text-secondary"><th>ID</th><th>Name</th><th class="text-end">CL Bal</th><th class="text-end">SL Bal</th><th class="text-end">PL Bal</th><th class="text-end">EL Bal</th><th class="text-end">Unpaid Taken</th></tr></thead>
            <tbody>
              ${this.employees
                .map((e) => {
                  const used = (typ) => this.leaves.filter((l) => Number(l.employee_id) === Number(e.id) && l.approval_status === "Approved" && l.leave_type === typ).reduce((s, l) => s + Number(l.total_days || 0), 0);
                  return `
                    <tr>
                      <td class="mono-num fw-bold">${window.AppUtils.escapeHtml(e.emp_code)}</td>
                      <td class="fw-bold">${window.AppUtils.escapeHtml(e.full_name)}</td>
                      <td class="text-end mono-num">${Math.max(0, (quotas["Casual Leave"] || 0) - used("Casual Leave"))}</td>
                      <td class="text-end mono-num">${Math.max(0, (quotas["Sick Leave"] || 0) - used("Sick Leave"))}</td>
                      <td class="text-end mono-num">${Math.max(0, (quotas["Paid Leave"] || 0) - used("Paid Leave"))}</td>
                      <td class="text-end mono-num">${Math.max(0, (quotas["Emergency Leave"] || 0) - used("Emergency Leave"))}</td>
                      <td class="text-end mono-num text-danger">${used("Unpaid Leave")}</td>
                    </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  /* 7. SALARY HISTORY & REVISIONS SUBTAB */
  renderChangesTab(isAdmin) {
    return `
      <div class="glass-card p-3 mb-3">
        <div class="fw-bold small mb-2"><i class="bi bi-graph-up-arrow text-accent me-1"></i>Salary History &amp; Revisions (${this.salaryChanges.length})</div>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0" style="font-size:11.5px;">
            <thead><tr class="text-secondary"><th>Change Date</th><th>Emp ID</th><th>Name</th><th class="text-end">Previous</th><th class="text-end">New</th><th class="text-end">Increment (+/-)</th><th>Reason</th>${isAdmin ? `<th></th>` : ""}</tr></thead>
            <tbody>
              ${this.salaryChanges
                .map((c) => {
                  const amt = c.change_amount !== null && c.change_amount !== undefined ? Number(c.change_amount) : null;
                  const pct = c.change_percent !== null && c.change_percent !== undefined ? `${(Number(c.change_percent) * 100).toFixed(1)}%` : "";
                  const pill = amt === null ? "Starting" : `${amt >= 0 ? "+" : "-"}${window.AppUtils.formatRs(Math.abs(amt))} (${pct})`;
                  return `
                    <tr>
                      <td class="mono-num">${window.AppUtils.formatDate(c.effective_from)}</td>
                      <td class="mono-num fw-bold">${window.AppUtils.escapeHtml(c.emp_code)}</td>
                      <td class="fw-bold">${window.AppUtils.escapeHtml(c.full_name)}</td>
                      <td class="text-end mono-num">${this.formatRs(c.previous_salary)}</td>
                      <td class="text-end mono-num fw-bold">${this.formatRs(c.new_salary)}</td>
                      <td class="text-end"><span class="pill-badge ${amt === null ? "pill-indigo" : amt >= 0 ? "pill-emerald" : "pill-rose"}" style="font-size:9.5px;">${pill}</span></td>
                      <td>${window.AppUtils.escapeHtml(c.reason || "")}</td>
                      ${isAdmin ? `<td class="text-end"><button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 text-danger st-del-chg" data-id="${c.id}"><i class="bi bi-trash"></i></button></td>` : ""}
                    </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  /* 8. EMPLOYEE FINANCIAL HISTORY SUBTAB */
  renderFinancialsTab(isAdmin) {
    const q = String(window.AppState.staffFilters.search || "").trim().toLowerCase();
    const list = this.employees.filter((e) => !q || `${e.emp_code} ${e.full_name} ${e.role}`.toLowerCase().includes(q));
    return `
      <div class="d-flex justify-content-between align-items-center mb-2">
        <span class="fw-bold small">Employee Financial Ledger (Actual Payments Only)</span>
        ${isAdmin ? `<button type="button" id="stRecPayGlobalBtn" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:10.5px;">+ Record Payment / Advance</button>` : ""}
      </div>
      <div class="exp-cards-grid mb-2">
        ${list
          .map((e) => {
            const fl = this.financialsByEmp[e.id] || {};
            return `
              <div class="glass-card exp-compact-card">
                <div class="d-flex justify-content-between align-items-center mb-1">
                  <span class="fw-bold text-truncate" style="font-size:12px;">${window.AppUtils.escapeHtml(e.full_name)}</span>
                  <span class="mono-num text-secondary" style="font-size:9.5px;">${window.AppUtils.escapeHtml(e.emp_code)}</span>
                </div>
                <div class="small" style="font-size:10.5px;">
                  <div class="d-flex justify-content-between"><span>Generated:</span><strong class="mono-num">${window.AppUtils.formatRs(fl.totalGenerated || 0)}</strong></div>
                  <div class="d-flex justify-content-between text-accent"><span>Paid (Actual):</span><strong class="mono-num">${window.AppUtils.formatRs(fl.totalSalaryPaid || 0)}</strong></div>
                  <div class="d-flex justify-content-between"><span>Extra / Ded:</span><span class="mono-num">${window.AppUtils.formatRs(fl.totalExtraPayments || 0)} / ${window.AppUtils.formatRs(fl.totalDeductions || 0)}</span></div>
                  <div class="d-flex justify-content-between"><span>Adv Given / Rec:</span><span class="mono-num">${window.AppUtils.formatRs(fl.totalAdvanceGiven || 0)} / ${window.AppUtils.formatRs(fl.totalAdvanceRecovered || 0)}</span></div>
                  <div class="d-flex justify-content-between text-danger fw-bold border-top border-secondary-subtle mt-1 pt-1"><span>Remaining Dues:</span><span class="mono-num">${window.AppUtils.formatRs(fl.remainingDues || 0)}</span></div>
                </div>
              </div>`;
          })
          .join("")}
      </div>

      <div class="glass-card p-3 mb-3">
        <div class="fw-bold small mb-2">Recorded Payment Transactions (${this.payments.length})</div>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0" style="font-size:11.5px;">
            <thead><tr class="text-secondary"><th>Date</th><th>Month</th><th>Employee</th><th>Type</th><th class="text-end">Amount</th><th>Mode</th><th>Notes</th>${isAdmin ? `<th></th>` : ""}</tr></thead>
            <tbody>
              ${
                this.payments.length === 0
                  ? `<tr><td colspan="8" class="text-center text-muted py-3">No recorded transactions yet.</td></tr>`
                  : this.payments
                      .map((tx) => {
                        const e = this.employees.find((x) => Number(x.id) === Number(tx.employee_id));
                        return `
                          <tr>
                            <td class="mono-num">${window.AppUtils.formatDate(tx.payment_date)}</td>
                            <td>${window.AppUtils.getMonthLabel(tx.billing_month)}</td>
                            <td><strong>${window.AppUtils.escapeHtml(e?.full_name || "Staff")}</strong></td>
                            <td><span class="pill-badge pill-indigo" style="font-size:9px;">${window.AppUtils.escapeHtml(tx.payment_type)}</span></td>
                            <td class="text-end mono-num fw-bold text-accent">${window.AppUtils.formatRs(tx.amount)}</td>
                            <td>${window.AppUtils.escapeHtml(tx.payment_mode)}</td>
                            <td class="text-secondary">${window.AppUtils.escapeHtml(tx.notes || "—")}</td>
                            ${isAdmin ? `<td class="text-end"><button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 text-danger st-del-tx" data-id="${tx.id}"><i class="bi bi-trash"></i></button></td>` : ""}
                          </tr>`;
                      })
                      .join("")
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  /* 9. FINAL SETTLEMENT SUBTAB */
  renderSettlementTab(isAdmin) {
    const leftOrSettled = this.employees.filter(
      (e) => e.employment_status === "Left" || this.settlements.some((s) => Number(s.employee_id) === Number(e.id))
    );
    return `
      <div class="glass-card p-3 mb-3">
        <div class="fw-bold small mb-2"><i class="bi bi-check2-all text-accent me-1"></i>Final Settlements — Leaving Employees (${leftOrSettled.length})</div>
        ${
          leftOrSettled.length === 0
            ? `<div class="small text-muted py-3 text-center">No Left employees yet. Mark an employee as Left under Employees tab to initiate Final Settlement.</div>`
            : `<div class="table-responsive">
                <table class="table table-sm align-middle mb-0" style="font-size:11.5px;">
                  <thead><tr class="text-secondary"><th>Employee</th><th>Last Working</th><th class="text-end">Payable</th><th class="text-end">Paid</th><th class="text-end">Remaining</th><th>Status</th>${isAdmin ? `<th class="text-end">Action</th>` : ""}</tr></thead>
                  <tbody>
                    ${leftOrSettled
                      .map((e) => {
                        const s = this.settlements.find((x) => Number(x.employee_id) === Number(e.id)) || {};
                        const fl = this.financialsByEmp[e.id] || {};
                        const payable = s.final_payable ?? fl.remainingDues ?? 0;
                        const paid = s.amount_paid ?? 0;
                        const rem = Math.max(0, Number(payable) - Number(paid));
                        return `
                          <tr>
                            <td><strong>${window.AppUtils.escapeHtml(e.full_name)}</strong> <span class="text-secondary">(${window.AppUtils.escapeHtml(e.emp_code)})</span></td>
                            <td class="mono-num">${s.last_working_date || e.leaving_date ? window.AppUtils.formatDate(s.last_working_date || e.leaving_date) : "—"}</td>
                            <td class="text-end mono-num fw-bold">${window.AppUtils.formatRs(payable)}</td>
                            <td class="text-end mono-num text-accent">${window.AppUtils.formatRs(paid)}</td>
                            <td class="text-end mono-num text-danger fw-bold">${window.AppUtils.formatRs(rem)}</td>
                            <td><span class="pill-badge ${s.settlement_status === "Settled" ? "pill-emerald" : "pill-amber"}" style="font-size:9px;">${window.AppUtils.escapeHtml(s.settlement_status || "Pending")}</span></td>
                            ${
                              isAdmin
                                ? `<td class="text-end text-nowrap">
                                    <button type="button" class="btn btn-glass-emerald btn-sm py-0 px-2 st-open-settle" data-emp-id="${e.id}" style="font-size:10px;">Calculate / Confirm</button>
                                  </td>`
                                : ""
                            }
                          </tr>`;
                      })
                      .join("")}
                  </tbody>
                </table>
              </div>`
        }
      </div>
    `;
  },

  /* 10. REPORTS & ANALYTICS SUBTAB (11 Reports -> PDF, Excel, Print) */
  renderReportsTab(month) {
    const rType = window.AppState.staffFilters.reportType || "monthly_salary";
    const spec = window.AppStaffHelpers.buildReportSpec(this, rType, month);
    return `
      <div class="glass-card p-3 mb-3">
        <div class="d-flex justify-content-between align-items-center gap-2 flex-wrap mb-3 no-print">
          <select id="stReportSelect" class="form-select form-select-sm glass-input fw-semibold" style="max-width:290px;">
            ${window.AppStaffHelpers.REPORT_TYPES.map((rt) => `<option value="${rt.id}" ${rType === rt.id ? "selected" : ""}>${rt.label}</option>`).join("")}
          </select>
          <div class="d-flex gap-1 flex-wrap">
            <button type="button" id="stRptPdfBtn" class="btn btn-glass-dark btn-sm px-2 py-1" style="font-size:11px;"><i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>PDF</button>
            <button type="button" id="stRptExcelBtn" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:11px;"><i class="bi bi-file-earmark-excel-fill me-1"></i>Excel</button>
            <button type="button" id="stRptPrintBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;"><i class="bi bi-printer-fill me-1"></i>Print</button>
          </div>
        </div>
        <h6 class="fw-bold mb-2">${window.AppUtils.escapeHtml(spec.title)}</h6>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0" style="font-size:11.5px;">
            <thead><tr class="text-secondary">${spec.headers.map((h) => `<th>${window.AppUtils.escapeHtml(h)}</th>`).join("")}</tr></thead>
            <tbody>
              ${
                spec.rows.length === 0
                  ? `<tr><td colspan="${spec.headers.length}" class="text-center text-muted py-3">No records found.</td></tr>`
                  : spec.rows.map((r) => `<tr>${r.map((c) => `<td>${window.AppUtils.escapeHtml(c)}</td>`).join("")}</tr>`).join("")
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  /* 11. COMPANY ATTENDANCE & LEAVE POLICY SETTINGS SUBTAB */
  renderPolicyTab(isAdmin) {
    const p = this.policy || {};
    const offs = p.weekly_off_days || [0];
    const quotas = p.annual_leave_quotas || { "Casual Leave": 6, "Sick Leave": 6, "Paid Leave": 12, "Emergency Leave": 3 };
    const holidays = p.holidays || [];
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    return `
      <div class="glass-card p-3 mb-3">
        <div class="fw-bold small mb-2"><i class="bi bi-gear-fill text-accent me-1"></i>Company Salary, Attendance &amp; Leave Policy</div>
        <form id="stPolicyForm">
          <div class="mb-2 small">
            <div class="fw-semibold mb-1">Weekly Off Days</div>
            <div class="d-flex flex-wrap gap-2">
              ${days.map((d, i) => `<label class="form-check-label small"><input type="checkbox" class="form-check-input st-pol-off" value="${i}" ${offs.includes(i) ? "checked" : ""} ${isAdmin ? "" : "disabled"} /> ${d}</label>`).join("")}
            </div>
          </div>
          <div class="row g-2 mb-2 small">
            <div class="col-6 col-sm-3"><label class="form-label mb-0 fw-semibold">Casual Leave / Yr</label><input type="number" id="stPolCL" class="form-control form-control-sm glass-input" value="${quotas["Casual Leave"] ?? 6}" ${isAdmin ? "" : "disabled"} /></div>
            <div class="col-6 col-sm-3"><label class="form-label mb-0 fw-semibold">Sick Leave / Yr</label><input type="number" id="stPolSL" class="form-control form-control-sm glass-input" value="${quotas["Sick Leave"] ?? 6}" ${isAdmin ? "" : "disabled"} /></div>
            <div class="col-6 col-sm-3"><label class="form-label mb-0 fw-semibold">Paid Leave / Yr</label><input type="number" id="stPolPL" class="form-control form-control-sm glass-input" value="${quotas["Paid Leave"] ?? 12}" ${isAdmin ? "" : "disabled"} /></div>
            <div class="col-6 col-sm-3"><label class="form-label mb-0 fw-semibold">Emergency / Yr</label><input type="number" id="stPolEL" class="form-control form-control-sm glass-input" value="${quotas["Emergency Leave"] ?? 3}" ${isAdmin ? "" : "disabled"} /></div>
          </div>
          <div class="d-flex flex-wrap gap-3 mb-2 small">
            <label><input type="checkbox" id="stPolDedAbs" class="form-check-input" ${p.deduct_absent !== false ? "checked" : ""} ${isAdmin ? "" : "disabled"} /> Deduct Absent Days</label>
            <label><input type="checkbox" id="stPolDedUl" class="form-check-input" ${p.deduct_unpaid_leave !== false ? "checked" : ""} ${isAdmin ? "" : "disabled"} /> Deduct Unpaid Leave</label>
            <label><input type="checkbox" id="stPolPaidWo" class="form-check-input" ${p.paid_weekly_off !== false ? "checked" : ""} ${isAdmin ? "" : "disabled"} /> Paid Weekly Off</label>
            <label><input type="checkbox" id="stPolPaidHol" class="form-check-input" ${p.paid_holidays !== false ? "checked" : ""} ${isAdmin ? "" : "disabled"} /> Paid Holidays</label>
          </div>
          <div class="mb-2 small">
            <label class="form-label fw-semibold mb-1">Company Holidays (JSON / YYYY-MM-DD:Name per line)</label>
            <textarea id="stPolHolidays" class="form-control form-control-sm glass-input mono-num" rows="2" placeholder="2026-12-25:Christmas" ${isAdmin ? "" : "disabled"}>${holidays.map((h) => `${h.date}:${h.name}`).join("\n")}</textarea>
          </div>
          ${isAdmin ? `<button type="submit" class="btn btn-glass-emerald btn-sm px-3">Save Policy</button>` : ""}
        </form>
      </div>
    `;
  },

  renderCharts() {
    if (typeof Chart === "undefined") return;
    Object.values(this.charts).forEach((c) => c?.destroy?.());
    const empCtx = document.getElementById("stEmpSalaryChart");
    const payCtx = document.getElementById("stPayStatusChart");
    const jlCtx = document.getElementById("stJoinLeaveChart");
    const expCtx = document.getElementById("stExpTrendChart");

    const entered = this.payroll.filter((p) => p.base_salary !== null && p.base_salary !== undefined);
    const list = entered.length ? entered.map((p) => ({ name: p.full_name, amt: Number(p.final_salary || 0) })) : this.employees.filter((e) => e.employment_status !== "Left").map((e) => ({ name: e.full_name, amt: Number(e.current_salary || 0) }));
    if (empCtx) {
      this.charts.emp = new Chart(empCtx, {
        type: "bar",
        data: { labels: list.map((x) => x.name), datasets: [{ label: "Salary", data: list.map((x) => x.amt), backgroundColor: "#0f8a5f", borderRadius: 6 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
      });
    }
    if (payCtx) {
      this.charts.pay = new Chart(payCtx, {
        type: "doughnut",
        data: { labels: ["Paid", "Pending"], datasets: [{ data: [this.stats.paidTotal || 0, this.stats.pendingTotal || 0], backgroundColor: ["#0f8a5f", "#ef4444"], borderWidth: 0 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } },
      });
    }
    const labels = this.monthComparison.map((c) => window.AppConfig?.MONTH_OPTIONS?.find((m) => m.value === c.month)?.short || c.month);
    if (jlCtx) {
      this.charts.jl = new Chart(jlCtx, {
        type: "bar",
        data: {
          labels,
          datasets: [
            { label: "Joined", data: this.monthComparison.map((c) => c.joinedCount || 0), backgroundColor: "#2563eb", borderRadius: 4 },
            { label: "Left", data: this.monthComparison.map((c) => c.leftCount || 0), backgroundColor: "#ef4444", borderRadius: 4 },
          ],
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
      });
    }
    if (expCtx) {
      this.charts.exp = new Chart(expCtx, {
        type: "line",
        data: {
          labels,
          datasets: [
            { label: "Payable", data: this.monthComparison.map((c) => c.totalSalary || 0), borderColor: "#2563eb", tension: 0.3 },
            { label: "Paid", data: this.monthComparison.map((c) => c.paidTotal || 0), borderColor: "#0f8a5f", tension: 0.3 },
          ],
        },
        options: { responsive: true, maintainAspectRatio: false },
      });
    }
  },

  bindEvents() {
    const H = window.AppStaffHelpers;
    document.getElementById("stRefreshBtn")?.addEventListener("click", () => this.load(false));
    document.getElementById("stToggleChartsBtn")?.addEventListener("click", () => { window.AppState.showStaffCharts = !window.AppState.showStaffCharts; this.renderDomOnly(); });
    document.getElementById("stToggleFiltersBtn")?.addEventListener("click", () => { window.AppState.showStaffFilters = !window.AppState.showStaffFilters; this.renderDomOnly(); });
    document.getElementById("stPdfBtn")?.addEventListener("click", () => H.downloadPdfReport(this, window.AppState.staffFilters.reportType || "monthly_salary", window.AppState.month || "2026-12"));
    document.getElementById("stAddEmpBtn")?.addEventListener("click", () => H.openEmployeeModal(this, null));
    document.getElementById("stAddMonthBtn")?.addEventListener("click", () => H.openAddMonthModal(this));

    document.querySelectorAll(".st-subtab-btn").forEach((b) => b.addEventListener("click", () => { window.AppState.staffFilters.subTab = b.dataset.subtab; this.renderDomOnly(); }));
    document.querySelectorAll(".st-payview-btn").forEach((b) => b.addEventListener("click", () => { window.AppState.staffFilters.payrollViewMode = b.dataset.mode; this.renderDomOnly(); }));

    document.getElementById("stSearchInput")?.addEventListener("input", (e) => {
      window.AppState.staffFilters.search = e.target.value;
      const pos = e.target.selectionStart || 0;
      this.renderDomOnly();
      const el = document.getElementById("stSearchInput");
      if (el) { el.focus(); el.setSelectionRange(pos, pos); }
    });
    document.getElementById("stPayFilter")?.addEventListener("change", (e) => { window.AppState.staffFilters.paymentStatus = e.target.value; this.renderDomOnly(); });
    document.getElementById("stRoleFilter")?.addEventListener("change", (e) => { window.AppState.staffFilters.role = e.target.value; this.renderDomOnly(); });
    document.getElementById("stEmpStatFilter")?.addEventListener("change", (e) => { window.AppState.staffFilters.empStatus = e.target.value; this.renderDomOnly(); });
    document.getElementById("stLeaveFilter")?.addEventListener("change", (e) => { window.AppState.staffFilters.leaveStatus = e.target.value; this.renderDomOnly(); });
    document.getElementById("stResetBtn")?.addEventListener("click", () => {
      Object.assign(window.AppState.staffFilters, { search: "", paymentStatus: "all", role: "all", empStatus: "all", leaveStatus: "all" });
      this.renderDomOnly();
    });

    document.getElementById("stPrepBlankBtn")?.addEventListener("click", async () => { await window.apiFetch("/api/staff", { method: "POST", body: { action: "prepare_month", billing_month: window.AppState.month, mode: "blank" } }); this.load(false); });
    document.getElementById("stPrepCopyBtn")?.addEventListener("click", async () => { await window.apiFetch("/api/staff", { method: "POST", body: { action: "prepare_month", billing_month: window.AppState.month, mode: "copy_current" } }); this.load(false); });
    document.getElementById("stRecPayGlobalBtn")?.addEventListener("click", () => H.openRecordPaymentModal(this));

    document.querySelectorAll(".st-pay-btn").forEach((b) => b.addEventListener("click", () => {
      const p = this.payroll.find((x) => Number(x.id) === Number(b.dataset.id));
      if (p) H.openRecordPaymentModal(this, { employee_id: p.employee_id, payroll_id: p.id, billing_month: p.billing_month, amount: p.pending_amount ?? p.final_salary });
    }));
    document.querySelectorAll(".st-toggle-paid").forEach((b) => b.addEventListener("click", async () => {
      await window.apiFetch("/api/staff", { method: "PATCH", body: { action: "update_payroll", payroll_id: Number(b.dataset.id), payment_status: b.dataset.next } });
      this.load(false);
    }));
    document.querySelectorAll(".st-edit-pay").forEach((b) => b.addEventListener("click", () => {
      const p = this.payroll.find((x) => Number(x.id) === Number(b.dataset.id));
      if (p) H.openPayrollEditModal(this, p);
    }));
    document.querySelectorAll(".st-adjust-sal").forEach((b) => b.addEventListener("click", () => {
      const emp = this.employees.find((x) => Number(x.id) === Number(b.dataset.empId));
      if (emp) H.openAdjustSalaryModal(this, emp);
    }));
    document.querySelectorAll(".st-view-emp").forEach((el) => el.addEventListener("click", (e) => {
      if (e.target.closest("button") && !e.target.closest(".st-view-emp")) return;
      const emp = this.employees.find((x) => Number(x.id) === Number(el.dataset.empId));
      if (emp) H.openEmployeeProfileModal(this, emp);
    }));
    document.querySelectorAll(".st-edit-emp").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); const emp = this.employees.find((x) => Number(x.id) === Number(b.dataset.empId)); if (emp) H.openEmployeeModal(this, emp); }));
    document.querySelectorAll(".st-toggle-status").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); const emp = this.employees.find((x) => Number(x.id) === Number(b.dataset.empId)); if (emp) H.openEmploymentStatusModal(this, emp); }));
    document.querySelectorAll(".st-open-settle").forEach((b) => b.addEventListener("click", () => { const emp = this.employees.find((x) => Number(x.id) === Number(b.dataset.empId)); if (emp) H.openSettlementModal(this, emp); }));

    document.getElementById("stAttEmpSelect")?.addEventListener("change", (e) => { window.AppState.staffFilters.attEmpId = e.target.value; this.renderDomOnly(); });
    document.getElementById("stBulkAttBtn")?.addEventListener("click", () => H.openBulkAttendanceModal(this, window.AppState.month || "2026-12"));
    document.querySelectorAll(".st-att-day-cell").forEach((cell) => cell.addEventListener("click", async () => {
      const cycle = ["Present", "Absent", "Half Day", "Paid Leave", "Unpaid Leave", "Weekly Off", "Holiday"];
      const idx = cycle.indexOf(cell.dataset.cur);
      const next = cycle[(idx + 1) % cycle.length];
      await window.apiFetch("/api/staff", { method: "POST", body: { action: "mark_attendance", employee_id: Number(cell.dataset.empId), attendance_date: cell.dataset.date, status: next } });
      this.load(true);
    }));

    document.getElementById("stApplyLeaveBtn")?.addEventListener("click", () => H.openApplyLeaveModal(this));
    document.querySelectorAll(".st-lv-act").forEach((b) => b.addEventListener("click", async () => {
      await window.apiFetch("/api/staff", { method: "PATCH", body: { action: "review_leave", leave_id: Number(b.dataset.id), approval_status: b.dataset.status, approved_by: "Owner" } });
      this.load(false);
    }));

    document.querySelectorAll(".st-del-chg").forEach((b) => b.addEventListener("click", async () => {
      await window.apiFetch(`/api/staff?type=change&id=${Number(b.dataset.id)}`, { method: "DELETE" });
      this.load(false);
    }));
    document.querySelectorAll(".st-del-tx").forEach((b) => b.addEventListener("click", async () => {
      await window.apiFetch(`/api/staff?type=payment&id=${Number(b.dataset.id)}`, { method: "DELETE" });
      this.load(false);
    }));
    document.querySelectorAll(".st-jump-month").forEach((row) => row.addEventListener("click", () => {
      window.AppState.month = row.dataset.month;
      window.AppState.staffFilters.subTab = "payroll";
      const sel = document.getElementById("monthSelect");
      if (sel) sel.value = row.dataset.month;
      window.AppMain.loadDashboard();
    }));

    document.getElementById("stReportSelect")?.addEventListener("change", (e) => { window.AppState.staffFilters.reportType = e.target.value; this.renderDomOnly(); });
    document.getElementById("stRptPdfBtn")?.addEventListener("click", () => H.downloadPdfReport(this, window.AppState.staffFilters.reportType || "monthly_salary", window.AppState.month || "2026-12"));
    document.getElementById("stRptExcelBtn")?.addEventListener("click", () => H.downloadExcelReport(this, window.AppState.staffFilters.reportType || "monthly_salary", window.AppState.month || "2026-12"));
    document.getElementById("stRptPrintBtn")?.addEventListener("click", () => H.printReport());

    document.getElementById("stPolicyForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const weekly_off_days = [...document.querySelectorAll(".st-pol-off:checked")].map((x) => Number(x.value));
      const holidays = String(document.getElementById("stPolHolidays").value || "")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => /^\d{4}-\d{2}-\d{2}/.test(line))
        .map((line) => {
          const [date, ...rest] = line.split(":");
          return { date: date.trim(), name: rest.join(":").trim() || "Holiday" };
        });
      await window.apiFetch("/api/staff", {
        method: "PATCH",
        body: {
          action: "save_policy",
          weekly_off_days,
          holidays,
          deduct_absent: document.getElementById("stPolDedAbs").checked,
          deduct_unpaid_leave: document.getElementById("stPolDedUl").checked,
          paid_weekly_off: document.getElementById("stPolPaidWo").checked,
          paid_holidays: document.getElementById("stPolPaidHol").checked,
          annual_leave_quotas: {
            "Casual Leave": Number(document.getElementById("stPolCL").value || 6),
            "Sick Leave": Number(document.getElementById("stPolSL").value || 6),
            "Paid Leave": Number(document.getElementById("stPolPL").value || 12),
            "Emergency Leave": Number(document.getElementById("stPolEL").value || 3),
          },
        },
      });
      window.AppNotifications.showToast("Saved", "Policy updated.", "success");
      this.load(false);
    });
  },
};
