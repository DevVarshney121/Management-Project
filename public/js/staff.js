/* ==========================================================================
   STAFF SALARY SHEET & EMPLOYEE PAYROLL DASHBOARD
   Analyzed from Salary_Sheet_2.xlsx + Month-Wise Increments/Decrements & Left
   ========================================================================== */

window.AppStaff = {
  employees: [],
  payroll: [],
  salaryChanges: [],
  latestChangeByEmp: {},
  stats: {},
  monthComparison: [],
  loading: false,
  charts: {},

  async load(silent = false) {
    this.loading = true;
    if (!silent) this.renderDomOnly();
    try {
      const month = window.AppState.month || "2026-12";
      const res = await window.apiFetch(`/api/staff?month=${encodeURIComponent(month)}`);
      this.employees = res.employees || [];
      this.payroll = res.payroll || [];
      this.salaryChanges = res.salaryChanges || [];
      this.latestChangeByEmp = res.latestChangeByEmp || {};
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
    } catch (err) {
      window.AppNotifications.showToast("Staff Salary", err.message, "danger");
    } finally {
      this.loading = false;
      this.renderDomOnly();
    }
  },

  render() {
    this.renderDomOnly();
    this.load(true);
  },

  formatRs(val) {
    if (val === null || val === undefined || val === "") return "—";
    return window.AppUtils.formatRs(Number(val));
  },

  renderDomOnly() {
    const container = document.getElementById("tab-staff");
    if (!container) return;

    const isAdmin = window.AppState.role === "admin";
    const f = window.AppState.staffFilters;
    const month = window.AppState.month || "2026-12";
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const st = this.stats || {};

    container.innerHTML = `
      <!-- Header Strip -->
      <div class="glass-card p-3 mb-3">
        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
          <div class="d-flex align-items-center gap-2 flex-wrap">
            <button type="button" id="stBackToMoreBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
              <i class="bi bi-arrow-left me-1"></i>More
            </button>
            <div>
              <h2 class="h6 fw-bold mb-0"><i class="bi bi-person-workspace text-accent me-1"></i>Employee &amp; Salary Dashboard</h2>
              <div class="text-secondary" style="font-size:11px;">
                Month-wise Payroll, Increments / Decrements &amp; Staff Roster • <strong>${window.AppUtils.escapeHtml(monthLabel)}</strong>
              </div>
            </div>
          </div>

          <div class="d-flex align-items-center gap-2 flex-wrap">
            <button type="button" id="stRefreshBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;" ${this.loading ? "disabled" : ""}>
              <i class="bi bi-arrow-clockwise me-1"></i>${this.loading ? "Loading..." : "Refresh"}
            </button>
            <button type="button" id="stToggleChartsBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
              <i class="bi bi-bar-chart-fill text-primary me-1"></i>${window.AppState.showStaffCharts ? "Hide Charts" : "Charts"}
            </button>
            <button type="button" id="stPdfBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
              <i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>PDF
            </button>
            ${
              isAdmin
                ? `<button type="button" id="stAddEmpBtn" class="btn btn-glass-emerald btn-sm px-3 py-1" style="font-size:11.5px;">
                    <i class="bi bi-person-plus-fill me-1"></i>Add Staff
                  </button>`
                : ""
            }
          </div>
        </div>
      </div>

      <!-- 4 Owner Dashboard KPIs (Matched to Salary_Sheet_2.xlsx) -->
      <div class="kpi-grid mb-3">
        <div class="glass-card p-3">
          <div class="text-muted fw-bold" style="font-size:10.5px;">TOTAL EMPLOYEES</div>
          <div class="fs-4 fw-bold mono-num text-dark mt-1">${st.totalEmployees ?? this.employees.length}</div>
          <div class="text-secondary" style="font-size:11px;">Registered up to ${window.AppUtils.escapeHtml(monthLabel)}</div>
        </div>
        <div class="glass-card p-3">
          <div class="text-muted fw-bold" style="font-size:10.5px;">ACTIVE EMPLOYEES</div>
          <div class="fs-4 fw-bold mono-num text-accent mt-1">${st.activeEmployees ?? 0}</div>
          <div class="text-secondary" style="font-size:11px;">On payroll in ${window.AppUtils.escapeHtml(monthLabel)}</div>
        </div>
        <div class="glass-card p-3">
          <div class="text-muted fw-bold" style="font-size:10.5px;">EMPLOYEES LEFT</div>
          <div class="fs-4 fw-bold mono-num text-danger mt-1">${st.leftEmployees ?? 0}</div>
          <div class="text-secondary" style="font-size:11px;">Total exited staff</div>
        </div>
        <div class="glass-card p-3">
          <div class="text-muted fw-bold" style="font-size:10.5px;">MONTHLY SALARY</div>
          <div class="fs-4 fw-bold mono-num text-primary mt-1">${window.AppUtils.formatRs(st.hasPayrollEntries ? (st.payrollFinalTotal || 0) : (st.activeRosterSalary || 0))}</div>
          <div class="text-secondary" style="font-size:11px;">
            ${
              st.hasPayrollEntries
                ? `Paid: ${window.AppUtils.formatRs(st.paidTotal || 0)} • Unpaid: ${window.AppUtils.formatRs(st.notPaidTotal || 0)}`
                : `Active roster base (${st.pendingEntryCount || 0} blank cells)`
            }
          </div>
        </div>
      </div>

      <!-- Optional Toggleable Charts -->
      ${
        window.AppState.showStaffCharts
          ? `<div class="charts-grid mb-3">
              <div class="glass-card p-3">
                <div class="fw-bold small mb-2"><i class="bi bi-cash-stack text-accent me-1"></i>Salary Distribution by Employee (${window.AppUtils.escapeHtml(monthLabel)})</div>
                <div style="height:210px;position:relative;"><canvas id="stEmpSalaryChart"></canvas></div>
              </div>
              <div class="glass-card p-3">
                <div class="fw-bold small mb-2"><i class="bi bi-pie-chart-fill text-primary me-1"></i>Paid vs Not Paid Status</div>
                <div style="height:210px;position:relative;"><canvas id="stPayStatusChart"></canvas></div>
              </div>
            </div>`
          : ""
      }

      <!-- Sub-Navigation & Single Filter Bar -->
      <div class="glass-card p-3 mb-3">
        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap pb-2 mb-2 border-bottom border-secondary-subtle">
          <div class="view-mode-switch flex-wrap">
            ${[
              ["payroll", `${window.AppUtils.escapeHtml(monthLabel)} Payroll (${this.payroll.length})`],
              ["roster", `Employees Roster (${this.employees.length})`],
              ["changes", `Increments / Decrements (${this.salaryChanges.length})`],
              ["compare", `Monthly Summary`],
            ]
              .map(
                ([k, lbl]) => `
                  <button type="button" class="view-mode-btn st-subtab-btn ${f.subTab === k ? "active" : ""}" data-subtab="${k}">
                    ${lbl}
                  </button>
                `
              )
              .join("")}
          </div>

          ${
            f.subTab === "payroll"
              ? `<button type="button" id="stResetBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
                  <i class="bi bi-arrow-counterclockwise me-1"></i>Reset
                </button>`
              : ""
          }
        </div>

        ${
          f.subTab === "payroll"
            ? `<div class="showcase-filter-grid">
                <div class="showcase-filter-span2">
                  <label class="form-label mb-1 text-secondary fw-semibold" style="font-size:10.5px;" for="stSearchInput">Search Staff</label>
                  <div class="input-group input-group-sm">
                    <span class="input-group-text glass-input border-end-0"><i class="bi bi-search"></i></span>
                    <input type="text" id="stSearchInput" class="form-control glass-input border-start-0" value="${window.AppUtils.escapeHtml(f.search || "")}" placeholder="Name, ID (E-001), role..." />
                  </div>
                </div>
                <div>
                  <label class="form-label mb-1 text-secondary fw-semibold" style="font-size:10.5px;" for="stPayFilter">Payment Status</label>
                  <select id="stPayFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.paymentStatus === "all" ? "selected" : ""}>All Statuses</option>
                    <option value="Paid" ${f.paymentStatus === "Paid" ? "selected" : ""}>Paid</option>
                    <option value="Not Paid" ${f.paymentStatus === "Not Paid" ? "selected" : ""}>Not Paid</option>
                    <option value="Pending Entry" ${f.paymentStatus === "Pending Entry" ? "selected" : ""}>Blank / Pending</option>
                  </select>
                </div>
                <div>
                  <label class="form-label mb-1 text-secondary fw-semibold" style="font-size:10.5px;" for="stRoleFilter">Role</label>
                  <select id="stRoleFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.role === "all" ? "selected" : ""}>All Roles</option>
                    ${[...new Set(this.employees.map((e) => e.role).filter(Boolean))]
                      .map((r) => `<option value="${window.AppUtils.escapeHtml(r)}" ${f.role === r ? "selected" : ""}>${window.AppUtils.escapeHtml(r)}</option>`)
                      .join("")}
                  </select>
                </div>
              </div>`
            : f.subTab === "roster"
            ? `<div class="d-flex gap-2 flex-wrap align-items-center justify-content-between">
                <div class="d-flex gap-2 flex-wrap">
                  ${["all", "Active", "Left"]
                    .map(
                      (s) => `<button type="button" class="btn ${f.empStatus === s ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-3 py-1 st-empstatus-btn" data-status="${s}" style="font-size:11px;">${s === "all" ? "All Staff" : s}</button>`
                    )
                    .join("")}
                </div>
                <span class="small text-secondary">Mark employee <strong>Left</strong> or apply <strong>+/− Salary</strong> increment/decrement anytime.</span>
              </div>`
            : f.subTab === "changes"
            ? `<div class="d-flex gap-2 flex-wrap align-items-center justify-content-between">
                <div class="d-flex gap-2 flex-wrap">
                  ${[
                    ["all", "All Logs"],
                    ["increment", "Increments (+₹)"],
                    ["decrement", "Decrements (-₹)"],
                    ["starting", "Starting Salary"],
                  ]
                    .map(
                      ([k, lbl]) => `<button type="button" class="btn ${f.changeFilter === k ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-3 py-1 st-chgfilter-btn" data-filter="${k}" style="font-size:11px;">${lbl}</button>`
                    )
                    .join("")}
                </div>
                <span class="small text-secondary">Complete increment &amp; decrement audit history.</span>
              </div>`
            : `<div class="small text-secondary">Click any month row below to view or enter payroll for that month.</div>`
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
    const f = window.AppState.staffFilters;
    if (f.subTab === "roster") return this.renderRosterTab(isAdmin, month);
    if (f.subTab === "changes") return this.renderChangesTab(isAdmin);
    if (f.subTab === "compare") return this.renderCompareTab();
    return this.renderPayrollTab(isAdmin, month, monthLabel);
  },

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

    const isBlankNotice = this.stats?.isIntentionallyBlank;

    const actionBanner =
      this.payroll.length === 0
        ? `<div class="glass-card p-4 text-center mb-3">
            <i class="bi bi-calendar-plus fs-1 text-accent opacity-75"></i>
            <h6 class="fw-bold mt-2 mb-1">Payroll Not Initialized for ${window.AppUtils.escapeHtml(monthLabel)}</h6>
            <p class="small text-secondary mb-3">
              Initialize empty cells (so no salary is assumed) OR copy active employee base salaries for ${window.AppUtils.escapeHtml(monthLabel)}.
            </p>
            ${
              isAdmin
                ? `<div class="d-flex justify-content-center gap-2 flex-wrap">
                    <button type="button" id="stPrepBlankBtn" class="btn btn-glass-soft btn-sm px-3 py-2">
                      <i class="bi bi-layout-text-window me-1"></i>Prepare Blank Sheet
                    </button>
                    <button type="button" id="stPrepCopyBtn" class="btn btn-glass-emerald btn-sm px-3 py-2">
                      <i class="bi bi-cash-coin me-1"></i>Populate Active Salaries
                    </button>
                  </div>`
                : ""
            }
          </div>`
        : isBlankNotice
        ? `<div class="glass-inset p-3 mb-3 d-flex align-items-center justify-content-between gap-2 flex-wrap">
            <div class="small">
              <strong class="text-accent"><i class="bi bi-info-circle-fill me-1"></i>${window.AppUtils.escapeHtml(monthLabel)} Payroll Ready (Blank Cells):</strong>
              <span class="text-secondary">Salary &amp; payment cells are intentionally blank so no new salary or payment data is assumed. Edit rows below or populate from roster when ready.</span>
            </div>
            ${
              isAdmin
                ? `<button type="button" id="stPrepCopyBtn" class="btn btn-glass-emerald btn-sm px-3 py-1" style="font-size:11px;">
                    <i class="bi bi-magic me-1"></i>Populate Base Salaries
                  </button>`
                : ""
            }
          </div>`
        : "";

    if (this.payroll.length === 0) return actionBanner;

    return `
      ${actionBanner}
      <div class="glass-card p-3 mb-3">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0" style="font-size:12.5px;">
            <thead>
              <tr class="text-secondary" style="font-size:11px;">
                <th>Emp ID</th>
                <th>Employee</th>
                <th>Role</th>
                <th class="text-end">Base Salary</th>
                <th class="text-end">Extra</th>
                <th class="text-end">Deduction</th>
                <th class="text-end">Final Salary</th>
                <th>Status</th>
                <th>Pay Date</th>
                ${isAdmin ? `<th class="text-end">Actions</th>` : ""}
              </tr>
            </thead>
            <tbody>
              ${
                rows.length === 0
                  ? `<tr><td colspan="10" class="text-center text-secondary py-4">No staff rows match current filters.</td></tr>`
                  : rows
                      .map((p) => {
                        const isBlank = p.base_salary === null || p.base_salary === undefined;
                        const statusPill =
                          p.payment_status === "Paid"
                            ? `<span class="pill-badge pill-emerald" style="font-size:10px;">Paid</span>`
                            : p.payment_status === "Pending Entry" || isBlank
                            ? `<span class="pill-badge" style="font-size:10px;background:rgba(148,163,184,0.18);color:var(--ink-secondary);">Blank / Enter</span>`
                            : `<span class="pill-badge pill-rose" style="font-size:10px;">Not Paid</span>`;

                        return `
                          <tr>
                            <td class="mono-num fw-bold">${window.AppUtils.escapeHtml(p.emp_code)}</td>
                            <td>
                              <div class="fw-bold">${window.AppUtils.escapeHtml(p.full_name)}</div>
                              ${p.notes ? `<div class="text-secondary" style="font-size:10.5px;">${window.AppUtils.escapeHtml(p.notes)}</div>` : ""}
                            </td>
                            <td>${window.AppUtils.escapeHtml(p.role)}</td>
                            <td class="text-end mono-num">${this.formatRs(p.base_salary)}</td>
                            <td class="text-end mono-num text-accent">${isBlank ? "—" : this.formatRs(p.extra_payment || 0)}</td>
                            <td class="text-end mono-num text-danger">${isBlank ? "—" : this.formatRs(p.deduction || 0)}</td>
                            <td class="text-end mono-num fw-bold">${this.formatRs(p.final_salary)}</td>
                            <td>${statusPill}</td>
                            <td class="mono-num text-secondary">${p.payment_date ? window.AppUtils.escapeHtml(window.AppUtils.formatDate(p.payment_date)) : "—"}</td>
                            ${
                              isAdmin
                                ? `<td class="text-end text-nowrap">
                                    ${
                                      p.payment_status === "Paid"
                                        ? `<button type="button" class="btn btn-glass-soft btn-sm px-2 py-0 st-toggle-paid" data-id="${p.id}" data-next="Not Paid" style="font-size:10.5px;">Unmark</button>`
                                        : `<button type="button" class="btn btn-glass-emerald btn-sm px-2 py-0 st-toggle-paid" data-id="${p.id}" data-next="Paid" style="font-size:10.5px;">Mark Paid</button>`
                                    }
                                    <button type="button" class="btn btn-glass-soft btn-sm px-2 py-0 ms-1 st-edit-pay" data-id="${p.id}" title="Edit Base / Extra / Deduction"><i class="bi bi-pencil"></i></button>
                                    <button type="button" class="btn btn-glass-soft btn-sm px-2 py-0 ms-1 st-adjust-sal" data-emp-id="${p.employee_id}" title="Increment / Decrement Salary"><i class="bi bi-graph-up-arrow text-primary"></i></button>
                                  </td>`
                                : ""
                            }
                          </tr>
                        `;
                      })
                      .join("")
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  renderRosterTab(isAdmin, month) {
    const f = window.AppState.staffFilters;
    const list = this.employees.filter((e) => f.empStatus === "all" || e.employment_status === f.empStatus);

    return `
      <div class="profiles-grid mb-3">
        ${list
          .map((e) => {
            const ch = this.latestChangeByEmp[e.id];
            const isLeft = e.employment_status === "Left";
            const chAmt = ch?.change_amount !== null && ch?.change_amount !== undefined ? Number(ch.change_amount) : null;
            const chLabel =
              chAmt === null
                ? "Starting Salary"
                : chAmt >= 0
                ? `+${window.AppUtils.formatRs(chAmt)} (${(Number(ch.change_percent || 0) * 100).toFixed(1)}%)`
                : `-${window.AppUtils.formatRs(Math.abs(chAmt))} (${(Number(ch.change_percent || 0) * 100).toFixed(1)}%)`;

            return `
              <div class="glass-card glass-card-hover p-3 d-flex flex-column justify-content-between">
                <div>
                  <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                    <div class="d-flex align-items-center gap-2">
                      <div class="avatar-circle" style="width:40px;height:40px;font-size:13px;">${window.AppUtils.escapeHtml(window.AppUtils.getInitials(e.full_name))}</div>
                      <div>
                        <div class="fw-bold">${window.AppUtils.escapeHtml(e.full_name)} <span class="text-secondary mono-num" style="font-size:11px;">(${window.AppUtils.escapeHtml(e.emp_code)})</span></div>
                        <div class="text-secondary" style="font-size:11.5px;">${window.AppUtils.escapeHtml(e.role)}</div>
                      </div>
                    </div>
                    <span class="pill-badge ${isLeft ? "pill-rose" : "pill-emerald"}" style="font-size:10px;">${window.AppUtils.escapeHtml(e.employment_status)}</span>
                  </div>

                  <div class="glass-inset p-2 mb-2" style="font-size:11.5px;">
                    <div class="d-flex justify-content-between mb-1">
                      <span class="text-secondary">Current Salary:</span>
                      <strong class="mono-num text-accent">${window.AppUtils.formatRs(e.current_salary)}</strong>
                    </div>
                    <div class="d-flex justify-content-between mb-1">
                      <span class="text-secondary">Joining Date:</span>
                      <span class="mono-num">${window.AppUtils.escapeHtml(window.AppUtils.formatDate(e.joining_date))}</span>
                    </div>
                    ${
                      isLeft && e.leaving_date
                        ? `<div class="d-flex justify-content-between mb-1 text-danger">
                            <span>Leaving Date:</span>
                            <span class="mono-num fw-bold">${window.AppUtils.escapeHtml(window.AppUtils.formatDate(e.leaving_date))}</span>
                          </div>`
                        : ""
                    }
                    <div class="d-flex justify-content-between">
                      <span class="text-secondary">Last Change:</span>
                      <span class="mono-num ${chAmt > 0 ? "text-accent fw-bold" : chAmt < 0 ? "text-danger fw-bold" : "text-secondary"}">${window.AppUtils.escapeHtml(chLabel)}</span>
                    </div>
                  </div>
                </div>

                ${
                  isAdmin
                    ? `<div class="d-flex align-items-center justify-content-between gap-1 flex-wrap pt-2 border-top border-secondary-subtle">
                        <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1 st-adjust-sal" data-emp-id="${e.id}" style="font-size:10.5px;">
                          <i class="bi bi-sliders me-1 text-primary"></i>+/− Salary
                        </button>
                        <div class="d-flex gap-1">
                          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1 st-toggle-status" data-emp-id="${e.id}" style="font-size:10.5px;">
                            ${isLeft ? `<i class="bi bi-person-check text-accent me-1"></i>Rejoin` : `<i class="bi bi-person-dash text-danger me-1"></i>Mark Left`}
                          </button>
                          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1 st-edit-emp" data-emp-id="${e.id}" title="Edit Employee"><i class="bi bi-pencil"></i></button>
                          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1 text-danger st-del-emp" data-emp-id="${e.id}" title="Delete Employee"><i class="bi bi-trash"></i></button>
                        </div>
                      </div>`
                    : ""
                }
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  },

  renderChangesTab(isAdmin) {
    const cf = window.AppState.staffFilters.changeFilter || "all";
    const list = this.salaryChanges.filter((ch) => {
      const amt = ch.change_amount !== null && ch.change_amount !== undefined ? Number(ch.change_amount) : null;
      if (cf === "increment") return amt !== null && amt > 0;
      if (cf === "decrement") return amt !== null && amt < 0;
      if (cf === "starting") return amt === null;
      return true;
    });

    return `
      <div class="glass-card p-3 mb-3">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0" style="font-size:12px;">
            <thead>
              <tr class="text-secondary" style="font-size:11px;">
                <th>Effective Date</th>
                <th>Emp</th>
                <th>Role</th>
                <th class="text-end">Prev Salary</th>
                <th class="text-end">New Salary</th>
                <th class="text-end">Change (+/-)</th>
                <th>Reason</th>
                ${isAdmin ? `<th></th>` : ""}
              </tr>
            </thead>
            <tbody>
              ${
                list.length === 0
                  ? `<tr><td colspan="8" class="text-center text-secondary py-4">No salary changes match this filter.</td></tr>`
                  : list
                      .map((c) => {
                        const amt = c.change_amount !== null && c.change_amount !== undefined ? Number(c.change_amount) : null;
                        const pct = c.change_percent !== null && c.change_percent !== undefined ? (Number(c.change_percent) * 100).toFixed(1) + "%" : "";
                        const badge =
                          amt === null
                            ? `<span class="pill-badge" style="font-size:10px;background:rgba(148,163,184,0.16);color:var(--ink-secondary);">Starting</span>`
                            : amt >= 0
                            ? `<span class="pill-badge pill-emerald" style="font-size:10px;">+${window.AppUtils.formatRs(amt)} (${pct})</span>`
                            : `<span class="pill-badge pill-rose" style="font-size:10px;">-${window.AppUtils.formatRs(Math.abs(amt))} (${pct})</span>`;

                        return `
                          <tr>
                            <td class="mono-num">${window.AppUtils.escapeHtml(window.AppUtils.formatDate(c.effective_from))}</td>
                            <td><strong>${window.AppUtils.escapeHtml(c.full_name)}</strong> <span class="text-secondary">(${window.AppUtils.escapeHtml(c.emp_code)})</span></td>
                            <td>${window.AppUtils.escapeHtml(c.role)}</td>
                            <td class="text-end mono-num">${this.formatRs(c.previous_salary)}</td>
                            <td class="text-end mono-num fw-bold">${this.formatRs(c.new_salary)}</td>
                            <td class="text-end">${badge}</td>
                            <td>${window.AppUtils.escapeHtml(c.reason || "")}</td>
                            ${
                              isAdmin
                                ? `<td class="text-end"><button type="button" class="btn btn-glass-soft btn-sm px-2 py-0 text-danger st-del-chg" data-id="${c.id}"><i class="bi bi-trash"></i></button></td>`
                                : ""
                            }
                          </tr>
                        `;
                      })
                      .join("")
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  renderCompareTab() {
    return `
      <div class="glass-card p-3 mb-3">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0" style="font-size:12.5px;">
            <thead>
              <tr class="text-secondary" style="font-size:11px;">
                <th>Month</th>
                <th class="text-end">Entered Rows</th>
                <th class="text-end">Blank Rows</th>
                <th class="text-end">Paid Total</th>
                <th class="text-end">Not Paid Total</th>
                <th class="text-end">Total Payroll</th>
              </tr>
            </thead>
            <tbody>
              ${(window.AppConfig?.MONTH_OPTIONS || []).map((mOpt) => {
                const row = this.monthComparison.find((x) => x.month === mOpt.value) || {
                  rows: 0,
                  entered: 0,
                  blank: 0,
                  totalSalary: 0,
                  paidTotal: 0,
                  notPaidTotal: 0,
                };
                const isCur = mOpt.value === window.AppState.month;
                return `
                  <tr class="st-jump-month" data-month="${mOpt.value}" style="cursor:pointer;${isCur ? "background:rgba(15,138,95,0.08);" : ""}">
                    <td><strong>${window.AppUtils.escapeHtml(mOpt.label)}</strong> ${isCur ? `<span class="pill-badge pill-emerald ms-1" style="font-size:9px;">Active</span>` : ""}</td>
                    <td class="text-end mono-num">${row.entered}</td>
                    <td class="text-end mono-num text-secondary">${row.blank}</td>
                    <td class="text-end mono-num text-accent">${window.AppUtils.formatRs(row.paidTotal)}</td>
                    <td class="text-end mono-num text-danger">${window.AppUtils.formatRs(row.notPaidTotal)}</td>
                    <td class="text-end mono-num fw-bold">${row.entered > 0 ? window.AppUtils.formatRs(row.totalSalary) : (row.blank > 0 ? "Blank" : "—")}</td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  renderCharts() {
    if (typeof Chart === "undefined") return;
    if (this.charts.emp) this.charts.emp.destroy();
    if (this.charts.pay) this.charts.pay.destroy();

    const empCtx = document.getElementById("stEmpSalaryChart");
    const payCtx = document.getElementById("stPayStatusChart");

    const enteredRows = this.payroll.filter((p) => p.base_salary !== null && p.base_salary !== undefined);
    const chartList = enteredRows.length > 0
      ? enteredRows.map((p) => ({ name: p.full_name, amt: Number(p.final_salary || 0) }))
      : this.employees.filter((e) => e.employment_status === "Active").map((e) => ({ name: e.full_name, amt: Number(e.current_salary || 0) }));

    if (empCtx) {
      this.charts.emp = new Chart(empCtx, {
        type: "bar",
        data: {
          labels: chartList.map((x) => x.name),
          datasets: [{ label: "Salary (₹)", data: chartList.map((x) => x.amt), backgroundColor: "#0f8a5f", borderRadius: 8 }],
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
      });
    }

    if (payCtx) {
      const paid = this.stats.paidTotal || 0;
      const unpaid = this.stats.notPaidTotal || 0;
      const blankCount = this.stats.pendingEntryCount || 0;
      this.charts.pay = new Chart(payCtx, {
        type: "doughnut",
        data: {
          labels: blankCount > 0 && paid + unpaid === 0 ? ["Blank / Pending Entry"] : ["Paid (₹)", "Not Paid (₹)"],
          datasets: [{
            data: blankCount > 0 && paid + unpaid === 0 ? [blankCount] : [paid, unpaid],
            backgroundColor: blankCount > 0 && paid + unpaid === 0 ? ["#94a3b8"] : ["#0f8a5f", "#ef4444"],
            borderWidth: 0,
          }],
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } },
      });
    }
  },

  bindEvents() {
    document.getElementById("stBackToMoreBtn")?.addEventListener("click", () => window.AppMain.switchTab("more"));
    document.getElementById("stRefreshBtn")?.addEventListener("click", () => this.load(false));
    document.getElementById("stToggleChartsBtn")?.addEventListener("click", () => {
      window.AppState.showStaffCharts = !window.AppState.showStaffCharts;
      this.renderDomOnly();
    });
    document.getElementById("stPdfBtn")?.addEventListener("click", () => this.exportPdf());
    document.getElementById("stAddEmpBtn")?.addEventListener("click", () => this.openEmployeeModal(null));

    document.querySelectorAll(".st-subtab-btn").forEach((b) => {
      b.addEventListener("click", () => {
        window.AppState.staffFilters.subTab = b.dataset.subtab;
        this.renderDomOnly();
      });
    });

    document.getElementById("stResetBtn")?.addEventListener("click", () => {
      window.AppState.staffFilters = {
        ...window.AppState.staffFilters,
        search: "",
        paymentStatus: "all",
        role: "all",
      };
      this.renderDomOnly();
    });

    document.getElementById("stSearchInput")?.addEventListener("input", (e) => {
      window.AppState.staffFilters.search = e.target.value;
      const pos = e.target.selectionStart || 0;
      this.renderDomOnly();
      const el = document.getElementById("stSearchInput");
      if (el) { el.focus(); el.setSelectionRange(pos, pos); }
    });
    document.getElementById("stPayFilter")?.addEventListener("change", (e) => {
      window.AppState.staffFilters.paymentStatus = e.target.value;
      this.renderDomOnly();
    });
    document.getElementById("stRoleFilter")?.addEventListener("change", (e) => {
      window.AppState.staffFilters.role = e.target.value;
      this.renderDomOnly();
    });

    document.querySelectorAll(".st-empstatus-btn").forEach((b) => {
      b.addEventListener("click", () => {
        window.AppState.staffFilters.empStatus = b.dataset.status;
        this.renderDomOnly();
      });
    });
    document.querySelectorAll(".st-chgfilter-btn").forEach((b) => {
      b.addEventListener("click", () => {
        window.AppState.staffFilters.changeFilter = b.dataset.filter;
        this.renderDomOnly();
      });
    });

    document.getElementById("stPrepBlankBtn")?.addEventListener("click", async () => {
      await window.apiFetch("/api/staff", { method: "POST", body: { action: "prepare_month", billing_month: window.AppState.month, mode: "blank" } });
      this.load(false);
    });
    document.getElementById("stPrepCopyBtn")?.addEventListener("click", async () => {
      await window.apiFetch("/api/staff", { method: "POST", body: { action: "prepare_month", billing_month: window.AppState.month, mode: "copy_current" } });
      window.AppNotifications.showToast("Payroll Ready", "Active staff base salaries populated as Not Paid.", "success");
      this.load(false);
    });

    document.querySelectorAll(".st-toggle-paid").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await window.apiFetch("/api/staff", {
          method: "PATCH",
          body: { action: "update_payroll", payroll_id: Number(btn.dataset.id), payment_status: btn.dataset.next },
        });
        this.load(true);
      });
    });

    document.querySelectorAll(".st-edit-pay").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = this.payroll.find((x) => Number(x.id) === Number(btn.dataset.id));
        if (p) this.openPayrollEditModal(p);
      });
    });

    document.querySelectorAll(".st-adjust-sal").forEach((btn) => {
      btn.addEventListener("click", () => {
        const emp = this.employees.find((x) => Number(x.id) === Number(btn.dataset.empId));
        if (emp) this.openAdjustSalaryModal(emp);
      });
    });

    document.querySelectorAll(".st-edit-emp").forEach((btn) => {
      btn.addEventListener("click", () => {
        const emp = this.employees.find((x) => Number(x.id) === Number(btn.dataset.empId));
        if (emp) this.openEmployeeModal(emp);
      });
    });

    document.querySelectorAll(".st-toggle-status").forEach((btn) => {
      btn.addEventListener("click", () => {
        const emp = this.employees.find((x) => Number(x.id) === Number(btn.dataset.empId));
        if (emp) this.openEmploymentStatusModal(emp);
      });
    });

    document.querySelectorAll(".st-del-emp").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!btn.dataset.armed) {
          btn.dataset.armed = "1";
          btn.innerHTML = `<span class="fw-bold" style="font-size:10px;">Confirm?</span>`;
          setTimeout(() => { delete btn.dataset.armed; btn.innerHTML = `<i class="bi bi-trash"></i>`; }, 3000);
          return;
        }
        await window.apiFetch(`/api/staff?type=employee&id=${Number(btn.dataset.empId)}`, { method: "DELETE" });
        this.load(false);
      });
    });

    document.querySelectorAll(".st-del-chg").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!btn.dataset.armed) {
          btn.dataset.armed = "1";
          btn.innerHTML = `<span class="fw-bold" style="font-size:10px;">Confirm?</span>`;
          setTimeout(() => { delete btn.dataset.armed; btn.innerHTML = `<i class="bi bi-trash"></i>`; }, 3000);
          return;
        }
        await window.apiFetch(`/api/staff?type=change&id=${Number(btn.dataset.id)}`, { method: "DELETE" });
        this.load(false);
      });
    });

    document.querySelectorAll(".st-jump-month").forEach((row) => {
      row.addEventListener("click", () => {
        window.AppState.month = row.dataset.month;
        window.AppState.staffFilters.subTab = "payroll";
        const monthSel = document.getElementById("monthSelect");
        if (monthSel) monthSel.value = row.dataset.month;
        window.AppMain.loadDashboard();
      });
    });
  },

  openEmployeeModal(existing = null) {
    const isEdit = Boolean(existing);
    const month = window.AppState.month || "2026-12";
    const defaultJoin = existing?.joining_date || `${month}-01`;
    const body = `
      <form id="stEmpForm">
        <div class="row g-2">
          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold">Employee Name *</label>
            <input type="text" id="stEmpName" class="form-control glass-input" required value="${window.AppUtils.escapeHtml(existing?.full_name || "")}" placeholder="e.g. Suresh" />
          </div>
          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold">Role *</label>
            <input type="text" id="stEmpRole" class="form-control glass-input" required value="${window.AppUtils.escapeHtml(existing?.role || "")}" placeholder="Cook, Guard, Cleaner, Manager..." />
          </div>
          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold">Joining Date</label>
            <input type="date" id="stEmpJoin" class="form-control glass-input" value="${window.AppUtils.escapeHtml(String(defaultJoin).slice(0, 10))}" />
          </div>
          ${
            !isEdit
              ? `<div class="col-12 col-sm-6">
                  <label class="form-label small fw-bold">Starting Monthly Salary (₹) *</label>
                  <input type="number" id="stEmpSal" class="form-control glass-input" min="0" required value="10000" />
                </div>`
              : `<div class="col-12 col-sm-6">
                  <label class="form-label small fw-bold">Mobile Number</label>
                  <input type="tel" id="stEmpMob" class="form-control glass-input" value="${window.AppUtils.escapeHtml(existing?.mobile_number || "")}" />
                </div>`
          }
          <div class="col-12">
            <label class="form-label small fw-bold">Notes</label>
            <input type="text" id="stEmpNotes" class="form-control glass-input" value="${window.AppUtils.escapeHtml(existing?.notes || "")}" placeholder="Shift, ID proof, remarks..." />
          </div>
        </div>
        <div class="d-flex justify-content-end gap-2 mt-3">
          <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
          <button type="submit" class="btn btn-glass-emerald btn-sm px-4">${isEdit ? "Save Changes" : "Add Employee"}</button>
        </div>
      </form>
    `;

    const stEmpTitle = isEdit ? `Edit Employee: ${window.AppUtils.escapeHtml(existing.full_name)}` : "Add New PG Staff Member";
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-person-workspace text-accent me-2"></i>${stEmpTitle}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        ${body}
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
              joining_date: document.getElementById("stEmpJoin").value,
              billing_month: month,
              current_salary: Number(document.getElementById("stEmpSal").value || 0),
              notes: document.getElementById("stEmpNotes").value.trim(),
            },
          });
        }
        window.AppModal.close();
        window.AppNotifications.showToast("Saved", "Employee record updated.", "success");
        this.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },

  openAdjustSalaryModal(emp) {
    const month = window.AppState.month || "2026-12";
    const cur = Number(emp.current_salary || 0);
    const body = `
      <form id="stAdjustForm">
        <div class="glass-inset p-3 mb-3">
          <div class="fw-bold">${window.AppUtils.escapeHtml(emp.full_name)} (${window.AppUtils.escapeHtml(emp.emp_code)}) • ${window.AppUtils.escapeHtml(emp.role)}</div>
          <div class="text-secondary small">Current Monthly Salary: <strong class="mono-num text-accent">${window.AppUtils.formatRs(cur)}</strong></div>
        </div>
        <div class="row g-2">
          <div class="col-12">
            <label class="form-label small fw-bold">Adjustment Type</label>
            <select id="stAdjType" class="form-select glass-input">
              <option value="increment">Increment (+ Increase Salary)</option>
              <option value="decrement">Decrement (- Decrease Salary)</option>
              <option value="set">Set Exact New Salary</option>
            </select>
          </div>
          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold" id="stAdjValLabel">Increment Amount (₹)</label>
            <input type="number" id="stAdjValue" class="form-control glass-input" min="0" required value="1000" />
          </div>
          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold">Effective From</label>
            <input type="date" id="stAdjDate" class="form-control glass-input" value="${month}-01" />
          </div>
          <div class="col-12">
            <div class="glass-card p-2 small" id="stAdjPreview"></div>
          </div>
          <div class="col-12 col-sm-8">
            <label class="form-label small fw-bold">Reason</label>
            <input type="text" id="stAdjReason" class="form-control glass-input" value="Annual performance review" />
          </div>
          <div class="col-12 col-sm-4">
            <label class="form-label small fw-bold">Approved By</label>
            <input type="text" id="stAdjApproved" class="form-control glass-input" value="Owner" />
          </div>
        </div>
        <div class="d-flex justify-content-end gap-2 mt-3">
          <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
          <button type="submit" class="btn btn-glass-emerald btn-sm px-4">Apply Salary Update</button>
        </div>
      </form>
    `;

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-sliders text-primary me-2"></i>Salary Increment / Decrement — ${window.AppUtils.escapeHtml(emp.full_name)}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        ${body}
      </div>
    `);

    const updatePreview = () => {
      const typ = document.getElementById("stAdjType").value;
      const val = Math.max(0, Number(document.getElementById("stAdjValue").value || 0));
      const newSal = typ === "increment" ? cur + val : typ === "decrement" ? Math.max(0, cur - val) : val;
      const diff = newSal - cur;
      const pct = cur > 0 ? ((diff / cur) * 100).toFixed(1) : "0.0";
      document.getElementById("stAdjValLabel").textContent =
        typ === "increment" ? "Increment Amount (₹)" : typ === "decrement" ? "Decrement Amount (₹)" : "New Salary (₹)";
      document.getElementById("stAdjPreview").innerHTML = `New Salary: <strong class="mono-num">${window.AppUtils.formatRs(newSal)}</strong> • Change: <strong class="${diff >= 0 ? "text-accent" : "text-danger"}">${diff >= 0 ? "+" : ""}${window.AppUtils.formatRs(diff)} (${pct}%)</strong>`;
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
          approved_by: document.getElementById("stAdjApproved").value.trim(),
        },
      });
      window.AppModal.close();
      window.AppNotifications.showToast("Salary Updated", `Salary change recorded for ${emp.full_name}`, "success");
      this.load(false);
    });
  },

  openEmploymentStatusModal(emp) {
    const isLeft = emp.employment_status === "Left";
    const targetStatus = isLeft ? "Active" : "Left";
    const body = `
      <form id="stStatusForm">
        <p class="small">
          ${isLeft ? `Reactivate <strong>${window.AppUtils.escapeHtml(emp.full_name)}</strong> back to Active PG Staff.` : `Mark <strong>${window.AppUtils.escapeHtml(emp.full_name)}</strong> as <strong>Left PG Staff</strong>. Past paid months remain intact, and future blank payrolls exclude Left staff automatically.`}
        </p>
        ${
          !isLeft
            ? `<div class="mb-2">
                <label class="form-label small fw-bold">Leaving Date</label>
                <input type="date" id="stLeaveDate" class="form-control glass-input" value="${new Date().toISOString().slice(0, 10)}" />
              </div>`
            : ""
        }
        <div class="mb-3">
          <label class="form-label small fw-bold">Notes / Reason</label>
          <input type="text" id="stLeaveNotes" class="form-control glass-input" value="${window.AppUtils.escapeHtml(emp.notes || "")}" />
        </div>
        <div class="d-flex justify-content-end gap-2">
          <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
          <button type="submit" class="btn ${isLeft ? "btn-glass-emerald" : "btn-glass-dark"} btn-sm px-4">${isLeft ? "Rejoin Active" : "Confirm Left"}</button>
        </div>
      </form>
    `;

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0">${isLeft ? "Rejoin" : "Mark Left"} — ${window.AppUtils.escapeHtml(emp.full_name)}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        ${body}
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
          notes: document.getElementById("stLeaveNotes").value.trim(),
        },
      });
      window.AppModal.close();
      window.AppNotifications.showToast("Status Updated", `${emp.full_name} marked as ${targetStatus}.`, "success");
      this.load(false);
    });
  },

  openPayrollEditModal(p) {
    const body = `
      <form id="stPayEditForm">
        <div class="glass-inset p-2 mb-3 small">
          <strong>${window.AppUtils.escapeHtml(p.full_name)} (${window.AppUtils.escapeHtml(p.emp_code)})</strong> • ${window.AppUtils.escapeHtml(p.role)} • ${window.AppUtils.getMonthLabel(p.billing_month)}
        </div>
        <div class="row g-2">
          <div class="col-4">
            <label class="form-label small fw-bold">Base Salary (₹)</label>
            <input type="number" id="stPeBase" class="form-control glass-input" min="0" value="${p.base_salary !== null && p.base_salary !== undefined ? p.base_salary : ""}" placeholder="Blank" />
          </div>
          <div class="col-4">
            <label class="form-label small fw-bold">Extra (₹)</label>
            <input type="number" id="stPeExtra" class="form-control glass-input" min="0" value="${p.extra_payment !== null && p.extra_payment !== undefined ? p.extra_payment : 0}" />
          </div>
          <div class="col-4">
            <label class="form-label small fw-bold">Deduction (₹)</label>
            <input type="number" id="stPeDed" class="form-control glass-input" min="0" value="${p.deduction !== null && p.deduction !== undefined ? p.deduction : 0}" />
          </div>
          <div class="col-6">
            <label class="form-label small fw-bold">Payment Status</label>
            <select id="stPeStatus" class="form-select glass-input">
              <option value="Not Paid" ${p.payment_status === "Not Paid" ? "selected" : ""}>Not Paid</option>
              <option value="Paid" ${p.payment_status === "Paid" ? "selected" : ""}>Paid</option>
              <option value="Pending Entry" ${p.payment_status === "Pending Entry" ? "selected" : ""}>Blank (Clear Cell)</option>
            </select>
          </div>
          <div class="col-6">
            <label class="form-label small fw-bold">Payment Date</label>
            <input type="date" id="stPeDate" class="form-control glass-input" value="${window.AppUtils.escapeHtml(p.payment_date || "")}" />
          </div>
          <div class="col-12">
            <label class="form-label small fw-bold">Notes</label>
            <input type="text" id="stPeNotes" class="form-control glass-input" value="${window.AppUtils.escapeHtml(p.notes || "")}" />
          </div>
        </div>
        <div class="d-flex justify-content-end gap-2 mt-3">
          <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
          <button type="submit" class="btn btn-glass-emerald btn-sm px-4">Save Payroll Cell</button>
        </div>
      </form>
    `;

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-cash-coin text-accent me-2"></i>Edit Monthly Payroll — ${window.AppUtils.escapeHtml(p.full_name)}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        ${body}
      </div>
    `);

    document.getElementById("stPayEditForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const status = document.getElementById("stPeStatus").value;
      const baseRaw = document.getElementById("stPeBase").value.trim();
      const isClear = status === "Pending Entry" || baseRaw === "";
      await window.apiFetch("/api/staff", {
        method: "PATCH",
        body: {
          action: "update_payroll",
          payroll_id: p.id,
          base_salary: isClear ? null : Number(baseRaw),
          extra_payment: isClear ? null : Number(document.getElementById("stPeExtra").value || 0),
          deduction: isClear ? null : Number(document.getElementById("stPeDed").value || 0),
          payment_status: isClear ? "Pending Entry" : status,
          payment_date: document.getElementById("stPeDate").value || null,
          notes: document.getElementById("stPeNotes").value.trim(),
        },
      });
      window.AppModal.close();
      this.load(false);
    });
  },

  exportPdf() {
    if (!window.jspdf?.jsPDF) return;
    const { jsPDF } = window.jspdf;
    const monthLabel = window.AppUtils.getMonthLabel(window.AppState.month || "2026-12");
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    doc.setFontSize(15);
    doc.text(`${window.AppState.settings?.pg_name || "The Elite Stay PG"} — Staff Salary (${monthLabel})`, 40, 42);
    doc.setFontSize(10);
    doc.text(`Active: ${this.stats.activeEmployees || 0} | Left: ${this.stats.leftEmployees || 0} | Paid: ${window.AppUtils.formatRs(this.stats.paidTotal || 0)} | Unpaid: ${window.AppUtils.formatRs(this.stats.notPaidTotal || 0)}`, 40, 60);

    doc.autoTable({
      startY: 75,
      head: [["ID", "Name", "Role", "Base", "Extra", "Ded.", "Final", "Status"]],
      body: this.payroll.map((p) => [
        p.emp_code,
        p.full_name,
        p.role,
        this.formatRs(p.base_salary),
        p.base_salary === null ? "—" : this.formatRs(p.extra_payment || 0),
        p.base_salary === null ? "—" : this.formatRs(p.deduction || 0),
        this.formatRs(p.final_salary),
        p.payment_status,
      ]),
      styles: { fontSize: 8.5, cellPadding: 5 },
      headStyles: { fillColor: [15, 138, 95] },
    });
    doc.save(`EliteStay_Staff_Salary_${window.AppState.month || "2026-12"}.pdf`);
  },
};
