/* ==========================================================================
   SIMPLE STAFF SALARY, JOIN/LEAVE, DASHBOARD & ATTENDANCE (#tab-staff)
   Clean & lightweight. Attendance tracks presence ONLY (no effect on salary).
   ========================================================================== */

window.AppStaff = {
  employees: [],
  payroll: [],
  salaryChanges: [],
  latestChangeByEmp: {},
  attendanceSummaryByEmp: {},
  stats: {},
  monthComparison: [],
  loading: false,
  charts: {},
  _cache: {},

  SUBTABS: [
    ["payroll", "Payroll"],
    ["overview", "Dashboard"],
    ["roster", "Roster"],
    ["joinleave", "Join / Leave"],
    ["attendance", "Attendance"],
    ["changes", "Changes"],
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
      const raw = localStorage.getItem(`elite_staff_v3_${role}_${month}`);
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
    this.salaryChanges = res.salaryChanges || [];
    this.latestChangeByEmp = res.latestChangeByEmp || {};
    this.attendanceSummaryByEmp = res.attendanceSummaryByEmp || {};
    this.stats = res.stats || {};
    this.monthComparison = res.monthComparison || [];
    window.AppState.staffSummary = {
      totalEmployees: this.stats.totalEmployees || 0,
      activeEmployees: this.stats.activeEmployees || 0,
      leftEmployees: this.stats.leftEmployees || 0,
      paidTotal: this.stats.paidTotal || 0,
      payrollTotal: this.stats.payrollFinalTotal || 0,
      rosterSalaryTotal: this.stats.activeRosterSalary || 0,
      hasPayrollEntries: Boolean(this.stats.hasPayrollEntries),
    };
    this._cache[month] = res;
    try {
      const role = window.AppState.role || "client";
      localStorage.setItem(`elite_staff_v3_${role}_${month}`, JSON.stringify({ ts: Date.now(), data: res }));
    } catch {
      // ignore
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

  shortMonth(ym) {
    return window.AppConfig?.MONTH_OPTIONS?.find((m) => m.value === ym)?.short || window.AppUtils.getMonthLabel(ym);
  },

  renderDomOnly() {
    const container = document.getElementById("tab-staff");
    if (!container) return;

    const isAdmin = window.AppState.role === "admin";
    const f = window.AppState.staffFilters;
    const month = window.AppState.month || "2026-12";
    const shortM = this.shortMonth(month);
    const st = this.stats || {};
    const showFilters = Boolean(window.AppState.showStaffFilters);
    const hasExtraFilter = f.paymentStatus !== "all" || f.role !== "all" || f.empStatus !== "all";
    const totalPayable = window.AppUtils.formatRs(st.hasPayrollEntries ? (st.payrollFinalTotal || 0) : (st.activeRosterSalary || 0));

    container.innerHTML = `
      <!-- Compact Header -->
      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-2">
          <div class="d-flex align-items-center gap-2" style="min-width:0;">
            <h2 class="h6 fw-bold mb-0 text-truncate"><i class="bi bi-person-workspace text-accent me-1"></i>Staff Salary</h2>
            <span class="pill-badge pill-emerald" style="font-size:10px;padding:2px 7px;">${window.AppUtils.escapeHtml(shortM)}</span>
          </div>
          ${
            isAdmin
              ? `<button type="button" id="stAddEmpBtn" class="btn btn-glass-emerald btn-sm px-2 py-1 flex-shrink-0" style="font-size:11px;">
                  <i class="bi bi-plus-lg me-1"></i>Add
                </button>`
              : ""
          }
        </div>

        <div class="d-flex align-items-center gap-1 flex-wrap mt-2">
          <button type="button" id="stRefreshBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;" ${this.loading ? "disabled" : ""}>
            <i class="bi bi-arrow-clockwise"></i> ${this.loading ? "..." : "Sync"}
          </button>
          <button type="button" id="stToggleChartsBtn" class="btn btn-sm px-2 py-1 ${window.AppState.showStaffCharts ? "btn-dark-pill" : "btn-glass-soft"}" style="font-size:10.5px;">
            <i class="bi bi-bar-chart-fill text-primary"></i> ${window.AppState.showStaffCharts ? "Hide" : "Charts"}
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
          <span class="text-secondary">Staff:</span> <strong>${st.totalEmployees ?? this.employees.length}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Active:</span> <strong class="text-accent">${st.activeEmployees ?? 0}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Left:</span> <strong class="text-danger">${st.leftEmployees ?? 0}</strong>
        </div>
        <div class="mono-num">
          <span class="text-secondary">Total:</span> <strong class="text-primary">${totalPayable}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Paid:</span> <strong class="text-accent">${window.AppUtils.formatRs(st.paidTotal || 0)}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Pend:</span> <strong class="text-danger">${window.AppUtils.formatRs(st.pendingTotal || 0)}</strong>
        </div>
      </div>

      <!-- Optional Toggleable Charts -->
      ${
        window.AppState.showStaffCharts
          ? `<div class="charts-grid mb-2">
              <div class="glass-card p-3">
                <div class="fw-bold small mb-2">Salary (${window.AppUtils.escapeHtml(shortM)})</div>
                <div style="height:180px;position:relative;"><canvas id="stEmpSalaryChart"></canvas></div>
              </div>
              <div class="glass-card p-3">
                <div class="fw-bold small mb-2">Paid vs Pending</div>
                <div style="height:180px;position:relative;"><canvas id="stPayStatusChart"></canvas></div>
              </div>
              <div class="glass-card p-3">
                <div class="fw-bold small mb-2">Monthly Join &amp; Leave</div>
                <div style="height:180px;position:relative;"><canvas id="stJoinLeaveChart"></canvas></div>
              </div>
            </div>`
          : ""
      }

      <!-- Scrollable Sub-Tabs + Consistent Filter Bar -->
      <div class="glass-card p-2 px-3 mb-2">
        <div class="st-subtab-scroll view-mode-switch">
          ${this.SUBTABS.map(
            ([k, lbl]) => `
              <button type="button" class="view-mode-btn st-subtab-btn ${f.subTab === k ? "active" : ""}" data-subtab="${k}" style="font-size:10.5px;padding:4px 9px;">
                ${lbl}
              </button>`
          ).join("")}
        </div>

        ${
          f.subTab === "payroll" || f.subTab === "roster"
            ? `<div class="d-flex align-items-center gap-2 mt-2">
                <div class="input-group input-group-sm flex-grow-1">
                  <span class="input-group-text glass-input border-end-0"><i class="bi bi-search"></i></span>
                  <input type="text" id="stSearchInput" class="form-control glass-input border-start-0" style="min-height:30px;font-size:0.78rem;" value="${window.AppUtils.escapeHtml(f.search || "")}" placeholder="Search name, ID, role..." />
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
                    <option value="all" ${f.paymentStatus === "all" ? "selected" : ""}>All</option>
                    ${["Pending", "Paid", "Pending Entry"].map((s) => `<option value="${s}" ${f.paymentStatus === s ? "selected" : ""}>${s}</option>`).join("")}
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;">Role</label>
                  <select id="stRoleFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.role === "all" ? "selected" : ""}>All</option>
                    ${[...new Set(this.employees.map((e) => e.role).filter(Boolean))]
                      .map((r) => `<option value="${window.AppUtils.escapeHtml(r)}" ${f.role === r ? "selected" : ""}>${window.AppUtils.escapeHtml(r)}</option>`)
                      .join("")}
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;">Emp Status</label>
                  <select id="stEmpStatFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.empStatus === "all" ? "selected" : ""}>All</option>
                    ${["Active", "Left"].map((s) => `<option value="${s}" ${f.empStatus === s ? "selected" : ""}>${s}</option>`).join("")}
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
      ${this.renderSubTabBody(isAdmin, month)}
    `;

    this.bindEvents();
    if (window.AppState.showStaffCharts) {
      this.renderCharts();
    }
  },

  renderSubTabBody(isAdmin, month) {
    const sub = window.AppState.staffFilters.subTab || "payroll";
    if (sub === "overview") return this.renderOverviewTab(month);
    if (sub === "roster") return this.renderRosterTab(isAdmin);
    if (sub === "joinleave") return this.renderJoinLeaveTab();
    if (sub === "attendance") return this.renderAttendanceTab(isAdmin, month);
    if (sub === "changes") return this.renderChangesTab(isAdmin);
    return this.renderPayrollTab(isAdmin, month);
  },

  /* 1. PAYROLL (Small Cards OR Simple Table) */
  renderPayrollTab(isAdmin, month) {
    const f = window.AppState.staffFilters;
    const q = String(f.search || "").trim().toLowerCase();
    const shortM = this.shortMonth(month);

    const rows = this.payroll.filter((p) => {
      const pStatus = p.payment_status === "Not Paid" ? "Pending" : p.payment_status;
      if (f.paymentStatus !== "all" && pStatus !== f.paymentStatus) return false;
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
          <h6 class="fw-bold mb-2">Payroll Not Ready (${window.AppUtils.escapeHtml(shortM)})</h6>
          ${
            isAdmin
              ? `<div class="d-flex justify-content-center gap-2 flex-wrap">
                  <button type="button" id="stPrepCopyBtn" class="btn btn-glass-emerald btn-sm px-3 py-2">Load Active Salaries</button>
                  <button type="button" id="stPrepBlankBtn" class="btn btn-glass-soft btn-sm px-3 py-2">Blank Sheet</button>
                </div>`
              : ""
          }
        </div>
      `;
    }

    if (f.payrollViewMode !== "table") {
      return `
        <div class="exp-cards-grid mb-3">
          ${rows
            .map((p) => {
              const isBlank = p.base_salary === null || p.base_salary === undefined;
              const isPaid = p.payment_status === "Paid";
              const pillCls = isPaid ? "pill-emerald" : isBlank ? "pill-indigo" : "pill-rose";
              const statusTxt = isBlank ? "Blank" : isPaid ? "Paid" : "Pending";
              return `
                <div class="glass-card glass-card-hover exp-compact-card d-flex flex-column justify-content-between">
                  <div>
                    <div class="d-flex align-items-center justify-content-between gap-1 mb-1">
                      <span class="mono-num fw-bold text-secondary" style="font-size:9.5px;">${window.AppUtils.escapeHtml(p.emp_code)}</span>
                      <span class="pill-badge ${pillCls}" style="font-size:9px;padding:1px 6px;">${statusTxt}</span>
                    </div>
                    <div class="d-flex align-items-center justify-content-between gap-1 mb-1">
                      <div class="fw-bold text-truncate" style="font-size:12px;">${window.AppUtils.escapeHtml(p.full_name)}</div>
                      <div class="fw-bold mono-num text-accent text-nowrap" style="font-size:12.5px;">${this.formatRs(p.final_salary)}</div>
                    </div>
                    <div class="text-secondary text-truncate mb-2" style="font-size:10px;">
                      ${window.AppUtils.escapeHtml(p.role)}${p.payment_date ? ` • ${window.AppUtils.formatDate(p.payment_date)}` : ""}
                    </div>
                  </div>
                  ${
                    isAdmin
                      ? `<div class="d-flex align-items-center gap-1 pt-1 border-top border-secondary-subtle">
                          <button type="button" class="btn ${isPaid ? "btn-glass-soft" : "btn-glass-emerald"} btn-sm flex-grow-1 py-1 px-1 st-toggle-paid" data-id="${p.id}" data-next="${isPaid ? "Pending" : "Paid"}" style="font-size:10px;">${isPaid ? "Unmark" : "Mark Paid"}</button>
                          <button type="button" class="btn btn-glass-soft btn-sm py-1 px-2 st-edit-pay" data-id="${p.id}" title="Edit"><i class="bi bi-pencil text-primary" style="font-size:10.5px;"></i></button>
                          <button type="button" class="btn btn-glass-soft btn-sm py-1 px-2 st-adjust-sal" data-emp-id="${p.employee_id}" title="+/- Salary"><i class="bi bi-sliders" style="font-size:10.5px;"></i></button>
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
      <div class="glass-card p-2 p-sm-3 mb-3">
        <div class="table-responsive">
          <table class="table table-sm table-hover align-middle mb-0" style="font-size:11.5px;">
            <thead>
              <tr class="text-secondary">
                <th>ID</th><th>Name</th><th>Role</th><th class="text-end">Base</th><th class="text-end">Extra</th><th class="text-end">Ded</th><th class="text-end">Final</th><th>Status</th><th>Date</th>${isAdmin ? `<th class="text-end">Action</th>` : ""}
              </tr>
            </thead>
            <tbody>
              ${rows
                .map((p) => {
                  const isBlank = p.base_salary === null || p.base_salary === undefined;
                  const isPaid = p.payment_status === "Paid";
                  const statusTxt = isBlank ? "Blank" : isPaid ? "Paid" : "Pending";
                  return `
                    <tr>
                      <td class="mono-num fw-bold">${window.AppUtils.escapeHtml(p.emp_code)}</td>
                      <td class="fw-bold text-nowrap">${window.AppUtils.escapeHtml(p.full_name)}</td>
                      <td>${window.AppUtils.escapeHtml(p.role)}</td>
                      <td class="text-end mono-num">${this.formatRs(p.base_salary)}</td>
                      <td class="text-end mono-num text-accent">${p.extra_payment === null ? "—" : this.formatRs(p.extra_payment)}</td>
                      <td class="text-end mono-num text-danger">${p.deduction === null ? "—" : this.formatRs(p.deduction)}</td>
                      <td class="text-end mono-num fw-bold">${this.formatRs(p.final_salary)}</td>
                      <td><span class="pill-badge ${isPaid ? "pill-emerald" : isBlank ? "pill-indigo" : "pill-rose"}" style="font-size:9px;">${statusTxt}</span></td>
                      <td class="mono-num text-secondary text-nowrap">${p.payment_date ? window.AppUtils.formatDate(p.payment_date) : "—"}</td>
                      ${
                        isAdmin
                          ? `<td class="text-end text-nowrap">
                              <button type="button" class="btn ${isPaid ? "btn-glass-soft" : "btn-glass-emerald"} btn-sm py-0 px-2 st-toggle-paid" data-id="${p.id}" data-next="${isPaid ? "Pending" : "Paid"}" style="font-size:10px;">${isPaid ? "Unmark" : "Paid"}</button>
                              <button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 ms-1 st-edit-pay" data-id="${p.id}"><i class="bi bi-pencil"></i></button>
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

  /* 2. SIMPLE DASHBOARD (Month-wise Summary, Joining/Leaving Counts) */
  renderOverviewTab(month) {
    const st = this.stats || {};
    const fmt = (n) => window.AppUtils.formatRs(n || 0);
    return `
      <div class="st-split-grid mb-2">
        <div class="glass-card p-3">
          <div class="fw-bold small mb-2">Employees (${window.AppUtils.escapeHtml(this.shortMonth(month))})</div>
          <div class="st-kpi-3grid">
            ${[
              ["Total", st.totalEmployees ?? 0, ""],
              ["Active", st.activeEmployees ?? 0, "text-accent"],
              ["Left", st.leftEmployees ?? 0, "text-danger"],
              ["Joined", st.newJoiningThisMonth ?? 0, "text-primary"],
              ["Leaving", st.leavingThisMonth ?? 0, "text-danger"],
              ["Till Date", fmt(st.totalPaidTillDate), "text-accent"],
            ]
              .map(
                ([lbl, val, cls]) => `
                <div class="glass-inset p-2 text-center">
                  <div class="text-muted" style="font-size:10px;">${lbl}</div>
                  <div class="fw-bold mono-num ${cls}" style="font-size:13px;">${val}</div>
                </div>`
              )
              .join("")}
          </div>
        </div>

        <div class="glass-card p-3">
          <div class="fw-bold small mb-2">Salary (${window.AppUtils.escapeHtml(this.shortMonth(month))})</div>
          <div class="st-kpi-3grid">
            ${[
              ["Monthly", fmt(st.monthlySalaryDisplay), "text-primary"],
              ["Paid", fmt(st.paidTotal), "text-accent"],
              ["Pending", fmt(st.pendingTotal), "text-danger"],
              ["Extra", fmt(st.totalExtraPayments), "text-accent"],
              ["Deduct", fmt(st.totalDeductions), "text-danger"],
              ["Paid Count", st.paidCount ?? 0, ""],
            ]
              .map(
                ([lbl, val, cls]) => `
                <div class="glass-inset p-2 text-center">
                  <div class="text-muted" style="font-size:10px;">${lbl}</div>
                  <div class="fw-bold mono-num ${cls}" style="font-size:13px;">${val}</div>
                </div>`
              )
              .join("")}
          </div>
        </div>
      </div>

      <div class="glass-card p-2 p-sm-3 mb-3">
        <div class="fw-bold small mb-2">Month-wise Summary</div>
        <div class="table-responsive">
          <table class="table table-sm table-hover align-middle mb-0" style="font-size:11px;">
            <thead><tr class="text-secondary"><th>Month</th><th class="text-end">Join</th><th class="text-end">Left</th><th class="text-end">Act</th><th class="text-end">Paid</th><th class="text-end">Pending</th><th class="text-end">Total</th></tr></thead>
            <tbody>
              ${this.monthComparison
                .map((row) => {
                  const isCur = row.month === window.AppState.month;
                  return `
                    <tr class="st-jump-month" data-month="${row.month}" style="cursor:pointer;${isCur ? "background:rgba(15,138,95,0.08);" : ""}">
                      <td class="text-nowrap fw-bold">${window.AppUtils.escapeHtml(this.shortMonth(row.month))}</td>
                      <td class="text-end mono-num text-accent">${row.joinedCount || 0}</td>
                      <td class="text-end mono-num text-danger">${row.leftCount || 0}</td>
                      <td class="text-end mono-num">${row.activeAtEnd || 0}</td>
                      <td class="text-end mono-num text-accent text-nowrap">${fmt(row.paidTotal)}</td>
                      <td class="text-end mono-num text-danger text-nowrap">${fmt(row.pendingTotal)}</td>
                      <td class="text-end mono-num fw-bold text-nowrap">${row.entered > 0 ? fmt(row.totalSalary) : "—"}</td>
                    </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  /* 3. SIMPLE ROSTER (Small Compact Cards with Stay Duration) */
  renderRosterTab(isAdmin) {
    const f = window.AppState.staffFilters;
    const q = String(f.search || "").trim().toLowerCase();
    const list = this.employees.filter((e) => {
      if (f.empStatus !== "all" && e.employment_status !== f.empStatus) return false;
      if (f.role !== "all" && e.role !== f.role) return false;
      if (q && !`${e.emp_code} ${e.full_name} ${e.role}`.toLowerCase().includes(q)) return false;
      return true;
    });

    return `
      <div class="exp-cards-grid mb-3">
        ${list
          .map((e) => {
            const isLeft = e.employment_status === "Left";
            const dur = window.AppStaffHelpers.formatDuration(e.joining_date, e.leaving_date);
            return `
              <div class="glass-card glass-card-hover exp-compact-card d-flex flex-column justify-content-between">
                <div>
                  <div class="d-flex align-items-center justify-content-between gap-1 mb-1">
                    <span class="mono-num fw-bold text-secondary" style="font-size:9.5px;">${window.AppUtils.escapeHtml(e.emp_code)}</span>
                    <span class="pill-badge ${isLeft ? "pill-rose" : "pill-emerald"}" style="font-size:9px;padding:1px 6px;">${window.AppUtils.escapeHtml(e.employment_status)}</span>
                  </div>
                  <div class="d-flex align-items-center justify-content-between gap-1 mb-1">
                    <div class="fw-bold text-truncate" style="font-size:12px;">${window.AppUtils.escapeHtml(e.full_name)}</div>
                    <div class="fw-bold mono-num text-accent text-nowrap" style="font-size:12.5px;">${window.AppUtils.formatRs(e.current_salary)}</div>
                  </div>
                  <div class="text-secondary text-truncate mb-2" style="font-size:10px;">
                    ${window.AppUtils.escapeHtml(e.role)}${dur !== "—" ? ` • Stayed ${dur}` : ""}
                  </div>
                </div>
                ${
                  isAdmin
                    ? `<div class="d-flex align-items-center gap-1 pt-1 border-top border-secondary-subtle">
                        <button type="button" class="btn btn-glass-soft btn-sm flex-grow-1 py-1 px-1 st-adjust-sal" data-emp-id="${e.id}" style="font-size:10px;">+/− Sal</button>
                        <button type="button" class="btn btn-glass-soft btn-sm py-1 px-2 st-toggle-status" data-emp-id="${e.id}" title="${isLeft ? "Rejoin" : "Mark Left"}"><i class="bi ${isLeft ? "bi-person-check text-accent" : "bi-person-dash text-danger"}" style="font-size:10.5px;"></i></button>
                        <button type="button" class="btn btn-glass-soft btn-sm py-1 px-2 st-edit-emp" data-emp-id="${e.id}" title="Edit"><i class="bi bi-pencil text-primary" style="font-size:10.5px;"></i></button>
                        <button type="button" class="btn btn-glass-soft btn-sm py-1 px-2 text-danger st-del-emp" data-emp-id="${e.id}" title="Delete"><i class="bi bi-trash" style="font-size:10.5px;"></i></button>
                      </div>`
                    : ""
                }
              </div>`;
          })
          .join("")}
      </div>
    `;
  },

  /* 4. JOINING & LEAVING (Shows Join/Leave Date + How Long They Stayed + Month Count) */
  renderJoinLeaveTab() {
    const leftEmps = this.employees.filter((e) => e.employment_status === "Left" || e.leaving_date);
    return `
      <div class="st-split-grid mb-2">
        <div class="glass-card p-3">
          <div class="fw-bold small mb-2">Joining (${this.employees.length})</div>
          <div class="table-responsive">
            <table class="table table-sm align-middle mb-0" style="font-size:11px;">
              <thead><tr class="text-secondary"><th>ID</th><th>Name</th><th>Role</th><th>Join</th><th>Stayed</th><th class="text-end">Salary</th></tr></thead>
              <tbody>
                ${this.employees
                  .map(
                    (e) => `
                  <tr>
                    <td class="mono-num fw-bold">${window.AppUtils.escapeHtml(e.emp_code)}</td>
                    <td class="fw-bold text-nowrap">${window.AppUtils.escapeHtml(e.full_name)}</td>
                    <td>${window.AppUtils.escapeHtml(e.role)}</td>
                    <td class="mono-num text-nowrap">${e.joining_date ? window.AppUtils.formatDate(e.joining_date) : "—"}</td>
                    <td class="mono-num text-accent">${window.AppStaffHelpers.formatDuration(e.joining_date, e.leaving_date)}</td>
                    <td class="text-end mono-num text-nowrap">${window.AppUtils.formatRs(e.current_salary)}</td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="glass-card p-3">
          <div class="fw-bold small mb-2">Leaving (${leftEmps.length})</div>
          ${
            leftEmps.length === 0
              ? `<div class="small text-muted py-3 text-center">No left staff</div>`
              : `<div class="table-responsive">
                  <table class="table table-sm align-middle mb-0" style="font-size:11px;">
                    <thead><tr class="text-secondary"><th>ID</th><th>Name</th><th>Join</th><th>Left</th><th>Stayed</th><th>Reason</th></tr></thead>
                    <tbody>
                      ${leftEmps
                        .map(
                          (e) => `
                        <tr>
                          <td class="mono-num fw-bold">${window.AppUtils.escapeHtml(e.emp_code)}</td>
                          <td class="fw-bold text-nowrap">${window.AppUtils.escapeHtml(e.full_name)}</td>
                          <td class="mono-num text-nowrap">${e.joining_date ? window.AppUtils.formatDate(e.joining_date) : "—"}</td>
                          <td class="mono-num text-danger text-nowrap">${e.leaving_date ? window.AppUtils.formatDate(e.leaving_date) : "—"}</td>
                          <td class="mono-num">${window.AppStaffHelpers.formatDuration(e.joining_date, e.leaving_date)}</td>
                          <td>${window.AppUtils.escapeHtml(e.leaving_reason || "—")}</td>
                        </tr>`
                        )
                        .join("")}
                    </tbody>
                  </table>
                </div>`
          }
        </div>
      </div>

      <div class="glass-card p-2 p-sm-3 mb-3">
        <div class="fw-bold small mb-2">Month-wise Joining &amp; Leaving</div>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0" style="font-size:11px;">
            <thead><tr class="text-secondary"><th>Month</th><th class="text-end">Joined</th><th>Joined Names</th><th class="text-end">Left</th><th>Left Names</th></tr></thead>
            <tbody>
              ${this.monthComparison
                .map(
                  (c) => `
                <tr>
                  <td class="fw-semibold text-nowrap">${window.AppUtils.escapeHtml(this.shortMonth(c.month))}</td>
                  <td class="text-end mono-num text-accent">${c.joinedCount}</td>
                  <td class="text-secondary">${window.AppUtils.escapeHtml((c.joinedNames || []).join(", ") || "—")}</td>
                  <td class="text-end mono-num text-danger">${c.leftCount}</td>
                  <td class="text-secondary">${window.AppUtils.escapeHtml((c.leftNames || []).join(", ") || "—")}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  /* 5. STANDALONE ATTENDANCE (Strictly Cal, Work, Pres, Abs, Half, PL, UL, WO, Hol, Payable) */
  renderAttendanceTab(isAdmin, month) {
    const sums = Object.values(this.attendanceSummaryByEmp || {});
    const selEmpId = window.AppState.staffFilters.attEmpId === "all" ? sums[0]?.employeeId : Number(window.AppState.staffFilters.attEmpId);
    const activeSum = sums.find((s) => Number(s.employeeId) === Number(selEmpId)) || sums[0];

    return `
      <div class="glass-card p-2 p-sm-3 mb-2">
        <div class="d-flex justify-content-between align-items-center gap-2 flex-wrap mb-2">
          <div class="d-flex align-items-center gap-2">
            <span class="fw-bold small">${window.AppUtils.escapeHtml(this.shortMonth(month))}</span>
            <select id="stAttEmpSelect" class="form-select form-select-sm glass-input" style="width:auto;font-size:11px;">
              ${sums.map((s) => `<option value="${s.employeeId}" ${Number(s.employeeId) === Number(activeSum?.employeeId) ? "selected" : ""}>${window.AppUtils.escapeHtml(s.empCode)} • ${window.AppUtils.escapeHtml(s.fullName)}</option>`).join("")}
            </select>
          </div>
          ${isAdmin ? `<button type="button" id="stBulkAttBtn" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:10.5px;">Mark</button>` : ""}
        </div>

        ${
          activeSum
            ? `<div class="st-att-grid mb-2">
                ${Object.entries(activeSum.daysMap || {})
                  .map(([dStr, info]) => {
                    const meta = this.ATT_META[info.status] || this.ATT_META.Unmarked;
                    return `
                      <div class="st-att-cell ${info.status === "Outside" || !isAdmin ? "" : "st-att-day-cell"}" data-emp-id="${activeSum.employeeId}" data-date="${dStr}" data-cur="${info.status}" style="background:${meta.bg};color:${meta.color};" title="${dStr}: ${info.status}">
                        <div style="font-size:9px;opacity:0.75;">${dStr.slice(8, 10)}</div>
                        <div class="fw-bold" style="font-size:11px;">${meta.short}</div>
                      </div>`;
                  })
                  .join("")}
              </div>`
            : `<div class="small text-muted">No staff</div>`
        }
      </div>

      <div class="glass-card p-2 p-sm-3 mb-3">
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0" style="font-size:11px;">
            <thead><tr class="text-secondary"><th>ID</th><th>Name</th><th class="text-end">Cal</th><th class="text-end">Work</th><th class="text-end">Pres</th><th class="text-end">Abs</th><th class="text-end">Half</th><th class="text-end">PL</th><th class="text-end">UL</th><th class="text-end">WO</th><th class="text-end">Hol</th><th class="text-end">Payable</th></tr></thead>
            <tbody>
              ${sums
                .map(
                  (a) => `
                <tr>
                  <td class="mono-num fw-bold">${window.AppUtils.escapeHtml(a.empCode)}</td>
                  <td class="fw-bold text-nowrap">${window.AppUtils.escapeHtml(a.fullName)}</td>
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

  /* 6. SALARY CHANGES */
  renderChangesTab(isAdmin) {
    return `
      <div class="glass-card p-2 p-sm-3 mb-3">
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0" style="font-size:11px;">
            <thead><tr class="text-secondary"><th>Date</th><th>Emp</th><th class="text-end">Prev</th><th class="text-end">New</th><th class="text-end">+/−</th><th>Reason</th>${isAdmin ? `<th></th>` : ""}</tr></thead>
            <tbody>
              ${this.salaryChanges
                .map((c) => {
                  const amt = c.change_amount !== null && c.change_amount !== undefined ? Number(c.change_amount) : null;
                  const pct = c.change_percent !== null && c.change_percent !== undefined ? `${(Number(c.change_percent) * 100).toFixed(1)}%` : "";
                  const pill = amt === null ? "Start" : `${amt >= 0 ? "+" : "-"}${window.AppUtils.formatRs(Math.abs(amt))} (${pct})`;
                  return `
                    <tr>
                      <td class="mono-num text-nowrap">${window.AppUtils.formatDate(c.effective_from)}</td>
                      <td class="text-nowrap"><strong>${window.AppUtils.escapeHtml(c.full_name)}</strong></td>
                      <td class="text-end mono-num">${this.formatRs(c.previous_salary)}</td>
                      <td class="text-end mono-num fw-bold">${this.formatRs(c.new_salary)}</td>
                      <td class="text-end"><span class="pill-badge ${amt === null ? "pill-indigo" : amt >= 0 ? "pill-emerald" : "pill-rose"}" style="font-size:9px;">${pill}</span></td>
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

  renderCharts() {
    if (typeof Chart === "undefined") return;
    Object.values(this.charts).forEach((c) => c?.destroy?.());
    const empCtx = document.getElementById("stEmpSalaryChart");
    const payCtx = document.getElementById("stPayStatusChart");
    const jlCtx = document.getElementById("stJoinLeaveChart");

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
    if (jlCtx) {
      const labels = this.monthComparison.map((c) => this.shortMonth(c.month));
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
  },

  bindEvents() {
    const H = window.AppStaffHelpers;
    document.getElementById("stRefreshBtn")?.addEventListener("click", () => this.load(false));
    document.getElementById("stToggleChartsBtn")?.addEventListener("click", () => { window.AppState.showStaffCharts = !window.AppState.showStaffCharts; this.renderDomOnly(); });
    document.getElementById("stToggleFiltersBtn")?.addEventListener("click", () => { window.AppState.showStaffFilters = !window.AppState.showStaffFilters; this.renderDomOnly(); });
    document.getElementById("stPdfBtn")?.addEventListener("click", () => H.exportPdf(this));
    document.getElementById("stAddEmpBtn")?.addEventListener("click", () => H.openEmployeeModal(this, null));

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
    document.getElementById("stResetBtn")?.addEventListener("click", () => {
      Object.assign(window.AppState.staffFilters, { search: "", paymentStatus: "all", role: "all", empStatus: "all" });
      this.renderDomOnly();
    });

    document.getElementById("stPrepBlankBtn")?.addEventListener("click", async () => { await window.apiFetch("/api/staff", { method: "POST", body: { action: "prepare_month", billing_month: window.AppState.month, mode: "blank" } }); this.load(false); });
    document.getElementById("stPrepCopyBtn")?.addEventListener("click", async () => { await window.apiFetch("/api/staff", { method: "POST", body: { action: "prepare_month", billing_month: window.AppState.month, mode: "copy_current" } }); this.load(false); });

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
    document.querySelectorAll(".st-edit-emp").forEach((b) => b.addEventListener("click", () => {
      const emp = this.employees.find((x) => Number(x.id) === Number(b.dataset.empId));
      if (emp) H.openEmployeeModal(this, emp);
    }));
    document.querySelectorAll(".st-toggle-status").forEach((b) => b.addEventListener("click", () => {
      const emp = this.employees.find((x) => Number(x.id) === Number(b.dataset.empId));
      if (emp) H.openEmploymentStatusModal(this, emp);
    }));
    document.querySelectorAll(".st-del-emp").forEach((btn) => btn.addEventListener("click", async () => {
      if (!btn.dataset.armed) {
        btn.dataset.armed = "1";
        btn.innerHTML = `<span style="font-size:9px;">Sure?</span>`;
        setTimeout(() => { delete btn.dataset.armed; btn.innerHTML = `<i class="bi bi-trash" style="font-size:10.5px;"></i>`; }, 3000);
        return;
      }
      await window.apiFetch(`/api/staff?type=employee&id=${Number(btn.dataset.empId)}`, { method: "DELETE" });
      this.load(false);
    }));
    document.querySelectorAll(".st-del-chg").forEach((b) => b.addEventListener("click", async () => {
      await window.apiFetch(`/api/staff?type=change&id=${Number(b.dataset.id)}`, { method: "DELETE" });
      this.load(false);
    }));
    document.querySelectorAll(".st-jump-month").forEach((row) => row.addEventListener("click", () => {
      window.AppState.month = row.dataset.month;
      window.AppState.staffFilters.subTab = "payroll";
      const sel = document.getElementById("monthSelect");
      if (sel) sel.value = row.dataset.month;
      window.AppMain.loadDashboard();
    }));

    document.getElementById("stAttEmpSelect")?.addEventListener("change", (e) => { window.AppState.staffFilters.attEmpId = e.target.value; this.renderDomOnly(); });
    document.getElementById("stBulkAttBtn")?.addEventListener("click", () => H.openBulkAttendanceModal(this, window.AppState.month || "2026-12"));
    document.querySelectorAll(".st-att-day-cell").forEach((cell) => cell.addEventListener("click", async () => {
      const cycle = ["Present", "Absent", "Half Day", "Paid Leave", "Unpaid Leave", "Weekly Off", "Holiday"];
      const idx = cycle.indexOf(cell.dataset.cur);
      const next = cycle[(idx + 1) % cycle.length];
      await window.apiFetch("/api/staff", { method: "POST", body: { action: "mark_attendance", employee_id: Number(cell.dataset.empId), attendance_date: cell.dataset.date, status: next } });
      this.load(true);
    }));
  },
};
