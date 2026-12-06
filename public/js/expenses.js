/* ==========================================================================
   PHASE 2: EXPENSE MANAGEMENT MODULE (WEEKLY 1-4 + MONTHLY OWNER REPORTS)
   - Matches exact Google Sheet columns across 4 frequencies:
     Daily Expense | Weekly Expense | Monthly Expense | Utility / Bill
   - View Modes: "Analytics" OR "Quick View" (no-scroll table)
   - PDF Reports & Safety Vault: Strictly Admin-Only
   - Owner Report PNG Infographic: Available for Weekly, Monthly & Custom Dates
   ========================================================================== */

window.AppExpenses = {
  // Exact category definitions per frequency from Expense Management (Responses) sheet
  CATEGORY_GROUPS: {
    "Daily Expense": [
      "Petrol",
      "Milk",
      "Fresh Vegetables",
      "Small Repair / Hardware",
      "Daily Labour",
      "Cleaning / Consumables",
      "Other Expense",
    ],
    "Weekly Expense": [
      "Vegetables",
      "Grocery",
      "Cleaning Material",
      "Transportation / Delivery",
      "Other Expense",
    ],
    "Monthly Expense": [
      "Property Rent",
      "Electricity Bill",
      "Water Bill",
      "Internet / Wi-Fi",
      "Worker Salary",
      "Monthly Ration",
      "LPG / Gas",
      "Cleaning Material",
      "Furniture / Equipment",
      "CCTV / Security System",
      "License / Government Fees",
      "Food Service Expense",
      "Miscellaneous / Other",
    ],
    "Utility / Bill": [
      "Electricity Bill",
      "Water Bill",
      "Internet / Wi-Fi Bill",
      "Gas / LPG Bill",
      "Other Bill",
    ],
  },

  getPeriodMeta() {
    const month = window.AppState.month;
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const f = window.AppState.expenseFilters;
    const parts = month.split("-");
    const year = parts[0] || "2026";
    const monShort = (window.AppConfig.MONTH_OPTIONS.find((m) => m.value === month)?.short || month).split(" ")[0];

    if (f.period === "week1") return { label: `Week 1: 1 ${monShort} – 7 ${monShort} ${year}`, tag: `${month}-Week1` };
    if (f.period === "week2") return { label: `Week 2: 8 ${monShort} – 14 ${monShort} ${year}`, tag: `${month}-Week2` };
    if (f.period === "week3") return { label: `Week 3: 15 ${monShort} – 21 ${monShort} ${year}`, tag: `${month}-Week3` };
    if (f.period === "week4") return { label: `Week 4: 22 ${monShort} – End ${monShort} ${year}`, tag: `${month}-Week4` };
    if (f.period === "custom" && (f.dateFrom || f.dateTo)) {
      const from = f.dateFrom ? window.AppUtils.formatDate(f.dateFrom) : "Start";
      const to = f.dateTo ? window.AppUtils.formatDate(f.dateTo) : "End";
      return { label: `${from} – ${to}`, tag: `${month}-Custom` };
    }
    return { label: `${monthLabel} (Full Month)`, tag: `${month}-FullMonth` };
  },

  getFilteredExpenses(list) {
    const f = window.AppState.expenseFilters;
    const q = f.search.trim().toLowerCase();

    const filtered = (list || []).filter((item) => {
      if (f.favoritesOnly && !item.is_favorite) return false;
      if (f.frequency !== "all" && item.expense_frequency !== f.frequency) return false;
      if (f.submittedBy !== "all" && item.submitted_by !== f.submittedBy) return false;

      if (f.period === "week1" && Number(item.week_number) !== 1) return false;
      if (f.period === "week2" && Number(item.week_number) !== 2) return false;
      if (f.period === "week3" && Number(item.week_number) !== 3) return false;
      if (f.period === "week4" && Number(item.week_number) !== 4) return false;
      if (f.period === "custom") {
        const d = String(item.expense_date || "");
        if (f.dateFrom && d < f.dateFrom) return false;
        if (f.dateTo && d > f.dateTo) return false;
      }

      if (q) {
        const catKeys = Object.keys(item.category_amounts || {}).join(" ");
        const hay = [
          item.submitted_by,
          item.email,
          item.expense_frequency,
          item.notes,
          item.expense_date,
          catKeys,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (f.sortBy === "date_desc") return String(b.expense_date).localeCompare(String(a.expense_date)) || b.id - a.id;
      if (f.sortBy === "amount_desc") return Number(b.total_amount || 0) - Number(a.total_amount || 0);
      return String(a.expense_date).localeCompare(String(b.expense_date)) || a.id - b.id;
    });

    return filtered;
  },

  render() {
    const container = document.getElementById("tab-expenses");
    if (!container) return;

    const isAdmin = window.AppState.role === "admin";
    const isTableMode = window.AppState.expenseViewMode === "table";
    const month = window.AppState.month;
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const allMonthExpenses = window.AppState.expenses || [];
    const filtered = this.getFilteredExpenses(allMonthExpenses);
    const f = window.AppState.expenseFilters;
    const periodMeta = this.getPeriodMeta();

    const expBackups = (window.AppState.backups || []).filter(
      (b) => b.billing_month === month && b.module === "expenses"
    );
    const visibleLimit = window.AppState.expenseVaultLimit || 5;
    const visibleBackups = expBackups.slice(0, visibleLimit);

    // Math summaries
    const monthTotal = allMonthExpenses.reduce((s, e) => s + Number(e.total_amount || 0), 0);
    const weekSums = [0, 0, 0, 0];
    const submittersSet = new Set();
    for (const e of allMonthExpenses) {
      const w = Math.min(4, Math.max(1, Number(e.week_number || 1)));
      weekSums[w - 1] += Number(e.total_amount || 0);
      if (e.submitted_by) submittersSet.add(e.submitted_by);
    }

    const filteredSummary = window.AppExport.summarizeExpenses(filtered);
    const savedCount = allMonthExpenses.filter((e) => Boolean(e.is_favorite)).length;
    const catEntries = Object.entries(filteredSummary.categoryTotals).sort((a, b) => b[1] - a[1]);
    const subEntries = Object.entries(filteredSummary.submitterTotals).sort((a, b) => b[1] - a[1]);

    container.innerHTML = `
      <!-- Top Action & View Switch Strip -->
      <div class="glass-card p-3 mb-3">
        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
          <div class="d-flex align-items-center gap-2 flex-wrap">
            <h2 class="h6 fw-bold mb-0">Expense Reports</h2>
            <span class="pill-badge pill-emerald">${window.AppUtils.escapeHtml(monthLabel)}</span>
          </div>

          <div class="d-flex align-items-center gap-2 flex-wrap">
            <div class="view-mode-switch">
              <button type="button" class="view-mode-btn ${!isTableMode ? "active" : ""}" data-exp-view="cards">
                <i class="bi bi-grid-1x2-fill me-1"></i>Analytics
              </button>
              <button type="button" class="view-mode-btn ${isTableMode ? "active" : ""}" data-exp-view="table">
                <i class="bi bi-table me-1"></i>Quick View
              </button>
            </div>

            <button type="button" id="toggleExpSavedBtn" class="btn btn-glass-soft btn-sm fav-btn px-2 py-1 ${f.favoritesOnly ? "is-saved" : ""}">
              <i class="bi ${f.favoritesOnly ? "bi-bookmark-fill" : "bi-bookmark"} me-1"></i>Saved (${savedCount})
            </button>

            <button type="button" id="dlExpensePngBtn" class="btn btn-glass-dark btn-sm px-2 py-1" title="Download Owner Report Image">
              <i class="bi bi-image-fill me-1"></i>Report PNG
            </button>

            ${
              isAdmin
                ? `
                <button type="button" id="dlExpensePdfBtn" class="btn btn-glass-soft btn-sm px-2 py-1">
                  <i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>Report PDF
                </button>
                <button type="button" id="pasteExpenseExcelBtn" class="btn btn-glass-soft btn-sm px-2 py-1">
                  <i class="bi bi-table me-1"></i>Paste Excel
                </button>
                <button type="button" id="addExpenseBtn" class="btn btn-glass-emerald btn-sm px-3 py-1">
                  <i class="bi bi-plus-lg me-1"></i>Add Expense
                </button>
              `
                : ""
            }
          </div>
        </div>

        <!-- Weekly (1-4) + Full Month + Custom Range Pill Bar -->
        <div class="d-flex align-items-center gap-1 flex-wrap mt-3 pt-2 border-top border-secondary-subtle">
          ${[
            ["all", "Full Month"],
            ["week1", "Week 1 (1–7)"],
            ["week2", "Week 2 (8–14)"],
            ["week3", "Week 3 (15–21)"],
            ["week4", "Week 4 (22–End)"],
            ["custom", "Custom Dates"],
          ]
            .map(
              ([val, lbl]) => `
            <button type="button" class="btn btn-sm ${f.period === val ? "btn-glass-emerald" : "btn-glass-soft"} py-1 px-2" data-exp-period="${val}" style="font-size:11px;">
              ${lbl}
            </button>
          `
            )
            .join("")}
        </div>

        ${
          f.period === "custom"
            ? `<div class="row g-2 mt-2">
                <div class="col-6 col-sm-4">
                  <label class="form-label mb-1" style="font-size:10px;font-weight:700;">From Date</label>
                  <input type="date" id="expDateFrom" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(f.dateFrom)}" />
                </div>
                <div class="col-6 col-sm-4">
                  <label class="form-label mb-1" style="font-size:10px;font-weight:700;">To Date</label>
                  <input type="date" id="expDateTo" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(f.dateTo)}" />
                </div>
              </div>`
            : ""
        }
      </div>

      ${
        !isTableMode
          ? `
          <!-- 4-Week & Monthly Summary KPIs -->
          <div class="kpi-grid mb-3">
            <div class="glass-card p-3">
              <div class="text-muted fw-bold" style="font-size:11px;">SELECTED PERIOD EXPENSE</div>
              <div class="fs-4 fw-bold mono-num text-accent mt-1">${window.AppUtils.formatCurrency(filteredSummary.totalAmount)}</div>
              <div class="text-secondary" style="font-size:11px;">${filtered.length} submissions • ${window.AppUtils.escapeHtml(periodMeta.label)}</div>
            </div>
            <div class="glass-card p-3">
              <div class="text-muted fw-bold" style="font-size:11px;">FULL MONTH TOTAL</div>
              <div class="fs-4 fw-bold mono-num text-primary mt-1">${window.AppUtils.formatCurrency(monthTotal)}</div>
              <div class="text-secondary" style="font-size:11px;">${allMonthExpenses.length} entries in ${window.AppUtils.escapeHtml(monthLabel)}</div>
            </div>
            <div class="glass-card p-3" style="cursor:pointer;" data-exp-period="week1">
              <div class="text-muted fw-bold" style="font-size:11px;">WEEK 1 + WEEK 2</div>
              <div class="fs-6 fw-bold mono-num mt-1">W1: ${window.AppUtils.formatCurrency(weekSums[0])}</div>
              <div class="text-secondary mono-num" style="font-size:12px;">W2: ${window.AppUtils.formatCurrency(weekSums[1])}</div>
            </div>
            <div class="glass-card p-3" style="cursor:pointer;" data-exp-period="week3">
              <div class="text-muted fw-bold" style="font-size:11px;">WEEK 3 + WEEK 4</div>
              <div class="fs-6 fw-bold mono-num mt-1">W3: ${window.AppUtils.formatCurrency(weekSums[2])}</div>
              <div class="text-secondary mono-num" style="font-size:12px;">W4: ${window.AppUtils.formatCurrency(weekSums[3])}</div>
            </div>
          </div>

          <!-- Category-wise & Submitted By Summary Cards (Matching Owner Infographic) -->
          <div class="row g-2 mb-3">
            <div class="col-12 col-lg-8">
              <div class="glass-card p-3 h-100">
                <div class="fw-bold small mb-2"><i class="bi bi-tags-fill text-accent me-1"></i>Category-wise Total (${window.AppUtils.escapeHtml(periodMeta.label)})</div>
                ${
                  catEntries.length === 0
                    ? `<div class="small text-muted">No category amounts for selected period.</div>`
                    : `<div class="d-flex flex-wrap gap-2">
                        ${catEntries
                          .map(
                            ([cName, cAmt]) => `
                          <div class="glass-inset px-3 py-2">
                            <div class="text-muted" style="font-size:10px;font-weight:700;">${window.AppUtils.escapeHtml(cName)}</div>
                            <div class="fw-bold mono-num text-accent" style="font-size:13px;">${window.AppUtils.formatCurrency(cAmt)}</div>
                          </div>
                        `
                          )
                          .join("")}
                      </div>`
                }
              </div>
            </div>

            <div class="col-12 col-lg-4">
              <div class="glass-card p-3 h-100">
                <div class="fw-bold small mb-2"><i class="bi bi-people-fill text-primary me-1"></i>Submitted By</div>
                ${
                  subEntries.length === 0
                    ? `<div class="small text-muted">No submissions yet.</div>`
                    : subEntries
                        .map(
                          ([who, amt]) => `
                        <div class="d-flex justify-content-between align-items-center py-1 border-bottom border-secondary-subtle small">
                          <span class="fw-bold">${window.AppUtils.escapeHtml(who)}</span>
                          <span class="fw-bold mono-num text-accent">${window.AppUtils.formatCurrency(amt)}</span>
                        </div>
                      `
                        )
                        .join("")
                }
              </div>
            </div>
          </div>

          <!-- Expense Charts + Admin PDF Vault -->
          <div class="charts-grid mb-3">
            <div class="glass-card p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="fw-bold small"><i class="bi bi-bar-chart-fill text-accent me-1"></i>Week 1 to Week 4 Comparison</span>
                <span class="text-muted" style="font-size:10px;">${window.AppUtils.escapeHtml(monthLabel)}</span>
              </div>
              <div style="height:185px;"><canvas id="chartExpenseWeeks"></canvas></div>
            </div>

            <div class="glass-card p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="fw-bold small"><i class="bi bi-pie-chart-fill text-primary me-1"></i>Category Split</span>
                <span class="text-muted" style="font-size:10px;">Top Categories</span>
              </div>
              <div style="height:185px;"><canvas id="chartExpenseCategories"></canvas></div>
            </div>

            <div class="glass-card p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="fw-bold small"><i class="bi bi-graph-up-arrow text-warning me-1"></i>Dec 2026 – Dec 2027 Expense Trend</span>
                <span class="text-muted" style="font-size:10px;">Monthly Spend</span>
              </div>
              <div style="height:180px;"><canvas id="chartExpenseMonthlyTrend"></canvas></div>
            </div>

            ${
              isAdmin
                ? `
                <div class="glass-card p-3 d-flex flex-column justify-content-between">
                  <div>
                    <div class="d-flex align-items-center justify-content-between mb-2">
                      <span class="fw-bold small"><i class="bi bi-shield-fill-check text-accent me-1"></i>Expense PDF Safety Vault</span>
                      <span class="pill-badge pill-emerald" style="font-size:10px;">${expBackups.length} Saved</span>
                    </div>
                    <p class="text-secondary mb-2" style="font-size:11px;">
                      Auto-saves monthly Expense Report PDF snapshot in cloud storage (showing latest ${Math.min(visibleLimit, expBackups.length || 5)}).
                    </p>
                    <div style="max-height:130px;overflow-y:auto;">
                      ${
                        visibleBackups.length === 0
                          ? `<div class="glass-inset p-2 text-center text-muted" style="font-size:11px;">No expense PDF backup yet for ${window.AppUtils.escapeHtml(monthLabel)}.</div>`
                          : visibleBackups
                              .map(
                                (b) => `
                          <div class="glass-inset px-2 py-1 mb-1 d-flex align-items-center justify-content-between gap-2" style="font-size:11px;">
                            <div class="text-truncate">
                              <strong>${b.record_count} Entries</strong> • ${window.AppUtils.formatDateTime(b.created_at)}
                            </div>
                            <a href="${b.download_url}" class="btn btn-sm btn-link text-accent fw-bold p-0 text-decoration-none">Download</a>
                          </div>
                        `
                              )
                              .join("")
                      }
                    </div>
                    ${
                      expBackups.length > 5
                        ? `<div class="d-flex justify-content-center gap-2 mt-2">
                            ${visibleLimit < expBackups.length ? `<button type="button" id="expVaultMoreBtn" class="btn btn-glass-soft btn-sm py-1 px-3" style="font-size:11px;">Show More (${expBackups.length - visibleLimit} left)</button>` : ""}
                            ${visibleLimit > 5 ? `<button type="button" id="expVaultLessBtn" class="btn btn-glass-soft btn-sm py-1 px-3" style="font-size:11px;">Show Less</button>` : ""}
                          </div>`
                        : ""
                    }
                  </div>
                  <button type="button" id="saveExpBackupNowBtn" class="btn btn-glass-dark btn-sm w-100 mt-2 py-2">
                    <i class="bi bi-cloud-arrow-up-fill me-1"></i>Save Monthly Expense PDF Backup
                  </button>
                </div>
              `
                : ""
            }
          </div>
        `
          : ""
      }

      <!-- Search & Filters -->
      <div class="glass-card p-3 mb-3">
        <div class="row g-2">
          <div class="col-12 col-lg-4">
            <div class="input-group input-group-sm">
              <span class="input-group-text glass-input border-end-0"><i class="bi bi-search"></i></span>
              <input type="text" id="expSearch" class="form-control glass-input border-start-0" value="${window.AppUtils.escapeHtml(f.search)}" placeholder="Search name, email, category, notes..." />
            </div>
          </div>
          <div class="col-6 col-sm-4 col-lg-3">
            <select id="expFreqFilter" class="form-select form-select-sm glass-input w-100">
              <option value="all" ${f.frequency === "all" ? "selected" : ""}>All Frequencies</option>
              <option value="Daily Expense" ${f.frequency === "Daily Expense" ? "selected" : ""}>Daily Expense</option>
              <option value="Weekly Expense" ${f.frequency === "Weekly Expense" ? "selected" : ""}>Weekly Expense</option>
              <option value="Monthly Expense" ${f.frequency === "Monthly Expense" ? "selected" : ""}>Monthly Expense</option>
              <option value="Utility / Bill" ${f.frequency === "Utility / Bill" ? "selected" : ""}>Utility / Bill</option>
            </select>
          </div>
          <div class="col-6 col-sm-4 col-lg-3">
            <select id="expSubmitterFilter" class="form-select form-select-sm glass-input w-100">
              <option value="all" ${f.submittedBy === "all" ? "selected" : ""}>All Submitters</option>
              ${Array.from(submittersSet)
                .map(
                  (name) => `<option value="${window.AppUtils.escapeHtml(name)}" ${f.submittedBy === name ? "selected" : ""}>${window.AppUtils.escapeHtml(name)}</option>`
                )
                .join("")}
            </select>
          </div>
          <div class="col-6 col-sm-4 col-lg-2">
            <select id="expSortBy" class="form-select form-select-sm glass-input w-100">
              <option value="date_asc" ${f.sortBy === "date_asc" ? "selected" : ""}>Date (Old–New)</option>
              <option value="date_desc" ${f.sortBy === "date_desc" ? "selected" : ""}>Date (New–Old)</option>
              <option value="amount_desc" ${f.sortBy === "amount_desc" ? "selected" : ""}>Amount High–Low</option>
            </select>
          </div>
        </div>
        <div class="d-flex align-items-center justify-content-between mt-2">
          <button type="button" id="expResetFiltersBtn" class="btn btn-glass-soft btn-sm py-1 px-2" style="font-size:11px;">Reset Filters</button>
          <span class="small fw-bold text-secondary">
            Showing ${filtered.length} entries • Total <strong class="text-accent mono-num">${window.AppUtils.formatCurrency(filteredSummary.totalAmount)}</strong>
          </span>
        </div>
      </div>

      <!-- Expense Entries List / Quick Table -->
      ${
        filtered.length === 0
          ? `
          <div class="glass-card p-5 text-center">
            <i class="bi bi-receipt-cutoff fs-1 text-secondary opacity-50"></i>
            <h6 class="fw-bold mt-2 mb-1">No Expenses Recorded for ${window.AppUtils.escapeHtml(periodMeta.label)}</h6>
            <p class="small text-secondary mb-3">
              ${allMonthExpenses.length === 0 ? "This month has no expense entries yet." : "Try changing Week or Search filters."}
            </p>
            ${
              isAdmin
                ? `<button type="button" id="emptyAddExpenseBtn" class="btn btn-glass-emerald btn-sm px-4 py-2"><i class="bi bi-plus-lg me-1"></i>Add Expense Entry</button>`
                : ""
            }
          </div>
        `
          : isTableMode
          ? this.renderQuickTable(filtered, isAdmin)
          : `
          <div class="profiles-grid">
            ${filtered.map((item) => this.renderExpenseCard(item, isAdmin)).join("")}
          </div>
        `
      }
    `;

    this.bindEvents();
    if (!isTableMode) {
      window.AppCharts.renderExpenseCharts(allMonthExpenses, window.AppState.expenseTrends);
    } else {
      window.AppCharts.destroyAll();
    }
  },

  renderExpenseCard(item, isAdmin) {
    const cats = Object.entries(item.category_amounts || {}).filter(([, v]) => Number(v) > 0);
    return `
      <div class="glass-card glass-card-hover p-3 d-flex flex-column justify-content-between" data-exp-card="${item.id}" style="cursor:pointer;">
        <div>
          <div class="d-flex align-items-start justify-content-between gap-2 mb-2">
            <div>
              <div class="d-flex align-items-center gap-2 flex-wrap">
                <span class="fw-bold">${window.AppUtils.escapeHtml(item.submitted_by || "Staff")}</span>
                <span class="pill-badge pill-indigo" style="font-size:10px;">Week ${item.week_number}</span>
                <span class="pill-badge pill-amber" style="font-size:10px;">${window.AppUtils.escapeHtml(item.expense_frequency)}</span>
              </div>
              <div class="text-muted" style="font-size:11px;">
                ${window.AppUtils.formatDateTime(item.expense_timestamp || item.expense_date)}
                ${item.email ? ` • ${window.AppUtils.escapeHtml(item.email)}` : ""}
              </div>
            </div>
            <div class="fs-5 fw-bold mono-num text-accent">${window.AppUtils.formatCurrency(item.total_amount)}</div>
          </div>

          <div class="d-flex flex-wrap gap-1 mb-2">
            ${cats
              .map(
                ([k, v]) => `
              <span class="glass-inset px-2 py-1" style="font-size:11px;">
                <span class="text-secondary">${window.AppUtils.escapeHtml(k)}:</span>
                <strong class="mono-num">₹${Number(v).toLocaleString("en-IN")}</strong>
              </span>
            `
              )
              .join("")}
          </div>
        </div>

        <div class="d-flex align-items-center justify-content-between gap-2 pt-1">
          <button type="button" class="btn btn-glass-soft btn-sm flex-grow-1" style="font-size:11px;">
            <i class="bi bi-eye-fill me-1"></i>View Details &amp; Bill
          </button>
          <button type="button" class="btn btn-glass-soft btn-sm fav-btn exp-fav-btn px-2 ${item.is_favorite ? "is-saved" : ""}" data-id="${item.id}">
            <i class="bi ${item.is_favorite ? "bi-bookmark-fill" : "bi-bookmark"}"></i>
          </button>
          ${
            isAdmin
              ? `
              <button type="button" class="btn btn-glass-soft btn-sm exp-edit-btn px-2" data-id="${item.id}" title="Edit"><i class="bi bi-pencil-square text-primary"></i></button>
              <button type="button" class="btn btn-glass-soft btn-sm exp-del-btn px-2" data-id="${item.id}" title="Delete"><i class="bi bi-trash3-fill text-danger"></i></button>
            `
              : ""
          }
        </div>
      </div>
    `;
  },

  renderQuickTable(list, isAdmin) {
    return `
      <div class="glass-card overflow-hidden">
        <div class="quick-table-wrap">
          <table class="quick-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Date</th>
                <th>Wk</th>
                <th>Name</th>
                <th>Frequency</th>
                <th>Items</th>
                <th>Total</th>
                <th class="text-end">Action</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map((item, idx) => {
                  const summary = Object.entries(item.category_amounts || {})
                    .map(([k, v]) => `${k}: ₹${Number(v).toLocaleString("en-IN")}`)
                    .join(", ");
                  return `
                    <tr data-exp-card="${item.id}">
                      <td class="fw-bold">${idx + 1}</td>
                      <td class="text-nowrap">${window.AppUtils.formatDate(item.expense_date)}</td>
                      <td><span class="pill-badge pill-indigo" style="font-size:10px;padding:2px 6px;">W${item.week_number}</span></td>
                      <td class="fw-bold">${window.AppUtils.escapeHtml(item.submitted_by)}</td>
                      <td class="text-nowrap" style="font-size:11px;">${window.AppUtils.escapeHtml(item.expense_frequency)}</td>
                      <td style="min-width:160px;font-size:11px;">${window.AppUtils.escapeHtml(summary)}</td>
                      <td class="fw-bold text-accent mono-num">${window.AppUtils.formatCurrency(item.total_amount)}</td>
                      <td class="text-end text-nowrap">
                        <button type="button" class="btn btn-glass-soft btn-sm fav-btn exp-fav-btn px-2 py-1 ${item.is_favorite ? "is-saved" : ""}" data-id="${item.id}">
                          <i class="bi ${item.is_favorite ? "bi-bookmark-fill" : "bi-bookmark"}"></i>
                        </button>
                        <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" title="View"><i class="bi bi-eye-fill text-primary"></i></button>
                        ${
                          isAdmin
                            ? `
                            <button type="button" class="btn btn-glass-soft btn-sm exp-edit-btn px-2 py-1" data-id="${item.id}"><i class="bi bi-pencil-square"></i></button>
                            <button type="button" class="btn btn-glass-soft btn-sm exp-del-btn px-2 py-1" data-id="${item.id}"><i class="bi bi-trash3-fill text-danger"></i></button>
                          `
                            : ""
                        }
                      </td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  bindEvents() {
    const f = window.AppState.expenseFilters;
    const rerender = () => this.render();

    document.querySelectorAll("[data-exp-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AppState.expenseViewMode = btn.dataset.expView;
        rerender();
      });
    });

    document.querySelectorAll("[data-exp-period]").forEach((btn) => {
      btn.addEventListener("click", () => {
        f.period = btn.dataset.expPeriod;
        rerender();
      });
    });

    document.getElementById("expDateFrom")?.addEventListener("change", (e) => {
      f.dateFrom = e.target.value;
      rerender();
    });
    document.getElementById("expDateTo")?.addEventListener("change", (e) => {
      f.dateTo = e.target.value;
      rerender();
    });

    document.getElementById("expSearch")?.addEventListener("input", (e) => {
      f.search = e.target.value;
      clearTimeout(this._expSearchTimer);
      this._expSearchTimer = setTimeout(() => {
        const el = document.getElementById("expSearch");
        const pos = el ? el.selectionStart : 0;
        this.render();
        const nextEl = document.getElementById("expSearch");
        if (nextEl) {
          nextEl.focus();
          nextEl.setSelectionRange(pos, pos);
        }
      }, 150);
    });

    document.getElementById("expFreqFilter")?.addEventListener("change", (e) => {
      f.frequency = e.target.value;
      rerender();
    });
    document.getElementById("expSubmitterFilter")?.addEventListener("change", (e) => {
      f.submittedBy = e.target.value;
      rerender();
    });
    document.getElementById("expSortBy")?.addEventListener("change", (e) => {
      f.sortBy = e.target.value;
      rerender();
    });
    document.getElementById("toggleExpSavedBtn")?.addEventListener("click", () => {
      f.favoritesOnly = !f.favoritesOnly;
      rerender();
    });
    document.getElementById("expResetFiltersBtn")?.addEventListener("click", () => {
      window.AppState.expenseFilters = {
        period: "all",
        dateFrom: "",
        dateTo: "",
        frequency: "all",
        submittedBy: "all",
        search: "",
        sortBy: "date_asc",
        favoritesOnly: false,
      };
      rerender();
    });

    document.getElementById("expVaultMoreBtn")?.addEventListener("click", () => {
      window.AppState.expenseVaultLimit = (window.AppState.expenseVaultLimit || 5) + 5;
      rerender();
    });
    document.getElementById("expVaultLessBtn")?.addEventListener("click", () => {
      window.AppState.expenseVaultLimit = 5;
      rerender();
    });

    const getExportPayload = () => {
      const filtered = this.getFilteredExpenses(window.AppState.expenses || []);
      const meta = this.getPeriodMeta();
      return {
        filtered,
        meta: {
          month: window.AppState.month,
          pgName: window.AppState.settings?.pg_name,
          periodLabel: meta.label,
          fileTag: meta.tag,
        },
      };
    };

    document.getElementById("dlExpensePngBtn")?.addEventListener("click", () => {
      const { filtered, meta } = getExportPayload();
      window.AppExport.downloadExpenseReportImage(filtered, meta);
    });

    document.getElementById("dlExpensePdfBtn")?.addEventListener("click", () => {
      const { filtered, meta } = getExportPayload();
      window.AppExport.downloadExpenseReportPdf(filtered, meta);
    });

    document.getElementById("saveExpBackupNowBtn")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Saving...`;
      await window.AppExport.syncMonthlyExpensePdfBackup(
        window.AppState.month,
        window.AppState.expenses || [],
        window.AppState.settings?.pg_name,
        "manual"
      );
      window.AppNotifications.showToast("Backup Saved!", "Monthly Expense PDF Snapshot saved.", "success");
      rerender();
    });

    document.getElementById("addExpenseBtn")?.addEventListener("click", () => this.openFormModal(null));
    document.getElementById("emptyAddExpenseBtn")?.addEventListener("click", () => this.openFormModal(null));
    document.getElementById("pasteExpenseExcelBtn")?.addEventListener("click", () => this.openPasteModal());

    document.querySelectorAll(".exp-fav-btn").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        await this.toggleFavorite(Number(btn.dataset.id));
      });
    });

    document.querySelectorAll("[data-exp-card]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (
          e.target.closest(".exp-edit-btn") ||
          e.target.closest(".exp-del-btn") ||
          e.target.closest(".exp-fav-btn")
        )
          return;
        const id = Number(card.getAttribute("data-exp-card"));
        const item = (window.AppState.expenses || []).find((x) => x.id === id);
        if (item) this.openDetailModal(item);
      });
    });

    document.querySelectorAll(".exp-edit-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = Number(btn.dataset.id);
        const item = (window.AppState.expenses || []).find((x) => x.id === id);
        if (item) this.openFormModal(item);
      });
    });

    document.querySelectorAll(".exp-del-btn").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const id = Number(btn.dataset.id);
        const item = (window.AppState.expenses || []).find((x) => x.id === id);
        if (!item) return;
        if (!window.confirm(`Delete ₹${item.total_amount} expense by ${item.submitted_by}?`)) return;
        try {
          await window.apiFetch(`/api/expenses?id=${id}`, { method: "DELETE" });
          await window.AppMain.loadDashboard();
          await window.AppExport.syncMonthlyExpensePdfBackup(
            window.AppState.month,
            window.AppState.expenses || [],
            window.AppState.settings?.pg_name,
            "auto_delete"
          );
          this.render();
          window.AppNotifications.showToast("Expense Deleted", "Updated monthly totals & PDF backup.", "warning");
        } catch (err) {
          window.AppNotifications.showToast("Delete Error", err.message, "danger");
        }
      });
    });
  },

  async toggleFavorite(id) {
    const item = (window.AppState.expenses || []).find((x) => x.id === id);
    if (!item) return;
    const nextVal = !Boolean(item.is_favorite);
    item.is_favorite = nextVal;
    this.render();
    try {
      await window.apiFetch("/api/favorites", {
        method: "POST",
        body: JSON.stringify({ type: "expense", id, is_favorite: nextVal }),
      });
      window.AppNotifications.showToast(
        nextVal ? "Saved Expense" : "Removed Bookmark",
        `${item.submitted_by} (₹${item.total_amount})`,
        nextVal ? "success" : "dark"
      );
    } catch {
      item.is_favorite = !nextVal;
      this.render();
    }
  },

  openDetailModal(item) {
    const isAdmin = window.AppState.role === "admin";
    const cats = Object.entries(item.category_amounts || {}).filter(([, v]) => Number(v) > 0);
    const hasReceipt = Boolean(item.receipt_url);
    const isPdf = window.AppUtils.isPdfUrl(item.receipt_url);

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-start justify-content-between gap-2 mb-3">
          <div>
            <h5 class="fw-bold mb-0">${window.AppUtils.escapeHtml(item.submitted_by)} — ${window.AppUtils.formatCurrency(item.total_amount)}</h5>
            <div class="small text-secondary">
              ${window.AppUtils.escapeHtml(item.expense_frequency)} • Week ${item.week_number} • ${window.AppUtils.formatDateTime(item.expense_timestamp || item.expense_date)}
            </div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>

        <div class="glass-card p-3 mb-3">
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small">
            <span class="text-secondary">Submitted By Email</span>
            <span class="fw-semibold">${window.AppUtils.escapeHtml(item.email || "-")}</span>
          </div>
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small">
            <span class="text-secondary">Expense Date &amp; Week</span>
            <span class="fw-semibold">${window.AppUtils.formatDate(item.expense_date)} (Week ${item.week_number})</span>
          </div>
          <div class="d-flex justify-content-between py-1 small">
            <span class="text-secondary">Notes</span>
            <span class="fw-semibold text-end">${window.AppUtils.escapeHtml(item.notes || "-")}</span>
          </div>
        </div>

        <div class="glass-card p-3 mb-3">
          <div class="fw-bold small text-accent mb-2">Category Breakdown</div>
          ${cats
            .map(
              ([k, v]) => `
            <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small">
              <span>${window.AppUtils.escapeHtml(k)}</span>
              <strong class="mono-num">${window.AppUtils.formatCurrency(v)}</strong>
            </div>
          `
            )
            .join("")}
          <div class="d-flex justify-content-between pt-2 fw-bold">
            <span>Total Amount</span>
            <span class="text-accent mono-num fs-5">${window.AppUtils.formatCurrency(item.total_amount)}</span>
          </div>
        </div>

        ${
          hasReceipt
            ? `<div class="glass-card p-3 mb-3">
                <div class="fw-bold small mb-2">Attached Bill / Receipt</div>
                ${
                  isPdf
                    ? isAdmin
                      ? `<a href="${window.AppUtils.escapeHtml(item.receipt_url)}" target="_blank" class="btn btn-glass-soft btn-sm"><i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>Open PDF Receipt</a>`
                      : `<div class="small text-muted">PDF Receipt attached (Admin only)</div>`
                    : `<img src="${window.AppUtils.escapeHtml(window.AppUtils.getPreviewUrl(item.receipt_url))}" class="img-fluid rounded-4" style="max-height:240px;" onerror="this.src='/assets/logo.svg'" />`
                }
              </div>`
            : ""
        }

        ${
          isAdmin
            ? `<div class="d-flex gap-2">
                <button type="button" id="expDetailEditBtn" class="btn btn-glass-emerald btn-sm flex-grow-1 py-2">
                  <i class="bi bi-pencil-square me-1"></i>Edit Expense
                </button>
              </div>`
            : ""
        }
      </div>
    `);

    document.getElementById("expDetailEditBtn")?.addEventListener("click", () => {
      this.openFormModal(item);
    });
  },

  openFormModal(existing = null) {
    const eData = existing || {
      billing_month: window.AppState.month,
      expense_date: `${window.AppState.month}-01`,
      week_number: 1,
      expense_frequency: "Daily Expense",
      submitted_by: "",
      email: "",
      category_amounts: {},
      receipt_url: "",
      notes: "",
    };

    const renderCategoryInputs = (freq, currentAmounts = {}) => {
      const fields = this.CATEGORY_GROUPS[freq] || this.CATEGORY_GROUPS["Daily Expense"];
      return fields
        .map(
          (cat) => `
          <div class="col-6 col-sm-4">
            <label class="form-label mb-1" style="font-size:11px;font-weight:700;">${window.AppUtils.escapeHtml(cat)} (₹)</label>
            <input type="number" min="0" step="1" class="form-control form-control-sm glass-input exp-cat-input" data-cat="${window.AppUtils.escapeHtml(cat)}" value="${Number(currentAmounts[cat] || 0) || ""}" placeholder="0" />
          </div>
        `
        )
        .join("");
    };

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h5 class="fw-bold mb-0">${existing ? "Edit Expense Entry" : "Add New Expense"}</h5>
            <div class="small text-secondary">Weekly (1–4) &amp; Monthly Expense Report Entry</div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>

        <form id="expenseEntryForm" class="row g-2">
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Report Month</label>
            <select id="ef_month" class="form-select form-select-sm glass-input">
              ${window.AppConfig.MONTH_OPTIONS.map(
                (m) => `<option value="${m.value}" ${(eData.billing_month || window.AppState.month) === m.value ? "selected" : ""}>${m.label}</option>`
              ).join("")}
            </select>
          </div>
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Expense Frequency</label>
            <select id="ef_freq" class="form-select form-select-sm glass-input">
              ${Object.keys(this.CATEGORY_GROUPS)
                .map(
                  (freq) => `<option value="${freq}" ${eData.expense_frequency === freq ? "selected" : ""}>${freq}</option>`
                )
                .join("")}
            </select>
          </div>

          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Expense Date *</label>
            <input type="date" id="ef_date" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(eData.expense_date || "")}" required />
          </div>
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Week (Auto / Select)</label>
            <select id="ef_week" class="form-select form-select-sm glass-input">
              <option value="1" ${Number(eData.week_number) === 1 ? "selected" : ""}>Week 1 (1–7)</option>
              <option value="2" ${Number(eData.week_number) === 2 ? "selected" : ""}>Week 2 (8–14)</option>
              <option value="3" ${Number(eData.week_number) === 3 ? "selected" : ""}>Week 3 (15–21)</option>
              <option value="4" ${Number(eData.week_number) === 4 ? "selected" : ""}>Week 4 (22–End)</option>
            </select>
          </div>

          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Your Name (Submitted By) *</label>
            <input type="text" id="ef_name" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(eData.submitted_by || "")}" placeholder="e.g. Vishal / Rachit" required />
          </div>
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Email Address</label>
            <input type="email" id="ef_email" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(eData.email || "")}" placeholder="name@gmail.com" />
          </div>

          <div class="col-12 mt-2">
            <div class="glass-inset p-3">
              <div class="d-flex justify-content-between align-items-center mb-2">
                <span class="fw-bold small text-accent">Enter Category Amounts</span>
                <span class="fw-bold mono-num" id="ef_live_total">Total: ₹0</span>
              </div>
              <div id="ef_cat_grid" class="row g-2">
                ${renderCategoryInputs(eData.expense_frequency, eData.category_amounts)}
              </div>
            </div>
          </div>

          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold mb-1">Bill / Receipt (Image or PDF)</label>
            <div class="input-group input-group-sm">
              <input type="text" id="ef_receipt" class="form-control glass-input" value="${window.AppUtils.escapeHtml(eData.receipt_url || "")}" placeholder="Paste URL or upload" />
              <label class="btn btn-glass-soft mb-0">
                <i class="bi bi-upload"></i>
                <input type="file" id="ef_receipt_upload" accept="image/*,.pdf" class="d-none" />
              </label>
            </div>
          </div>
          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold mb-1">Notes</label>
            <input type="text" id="ef_notes" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(eData.notes || "")}" placeholder="Optional note" />
          </div>

          <div class="col-12 mt-3">
            <button type="submit" id="saveExpenseBtn" class="btn btn-glass-emerald w-100 py-2">
              <i class="bi bi-check2-circle me-1"></i>${existing ? "Update Expense & Sync Report" : "Save Expense & Sync Report"}
            </button>
          </div>
        </form>
      </div>
    `);

    const updateLiveTotal = () => {
      let sum = 0;
      document.querySelectorAll(".exp-cat-input").forEach((inp) => {
        sum += Math.max(0, Number(inp.value || 0));
      });
      const el = document.getElementById("ef_live_total");
      if (el) el.textContent = `Total: ₹${sum.toLocaleString("en-IN")}`;
    };

    const bindCatInputs = () => {
      document.querySelectorAll(".exp-cat-input").forEach((inp) => {
        inp.addEventListener("input", updateLiveTotal);
      });
      updateLiveTotal();
    };
    bindCatInputs();

    document.getElementById("ef_date")?.addEventListener("change", (e) => {
      const day = Number(String(e.target.value || "").split("-")[2] || 1);
      const wk = day <= 7 ? "1" : day <= 14 ? "2" : day <= 21 ? "3" : "4";
      document.getElementById("ef_week").value = wk;
    });

    document.getElementById("ef_freq")?.addEventListener("change", (e) => {
      const grid = document.getElementById("ef_cat_grid");
      if (grid) {
        grid.innerHTML = renderCategoryInputs(e.target.value, {});
        bindCatInputs();
      }
    });

    document.getElementById("ef_receipt_upload")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        window.AppNotifications.showToast("Uploading...", `Uploading ${file.name}...`, "dark");
        const base64Data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        const res = await window.apiFetch("/api/upload", {
          method: "POST",
          body: JSON.stringify({
            filename: file.name,
            mimeType: file.type || "application/octet-stream",
            folder: "expense-receipts",
            base64Data,
          }),
        });
        document.getElementById("ef_receipt").value = res.url;
        window.AppNotifications.showToast("Uploaded!", "Receipt attached.", "success");
      } catch (err) {
        window.AppNotifications.showToast("Upload Failed", err.message, "danger");
      }
    });

    document.getElementById("expenseEntryForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const catAmounts = {};
      document.querySelectorAll(".exp-cat-input").forEach((inp) => {
        const val = Number(inp.value || 0);
        if (val > 0) catAmounts[inp.dataset.cat] = val;
      });

      const btn = document.getElementById("saveExpenseBtn");
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Saving...`;

      const payload = {
        ...(existing ? { id: existing.id } : {}),
        billing_month: document.getElementById("ef_month").value,
        expense_date: document.getElementById("ef_date").value,
        expense_timestamp: new Date(document.getElementById("ef_date").value + "T12:00:00").toISOString(),
        week_number: Number(document.getElementById("ef_week").value),
        expense_frequency: document.getElementById("ef_freq").value,
        submitted_by: document.getElementById("ef_name").value.trim(),
        email: document.getElementById("ef_email").value.trim(),
        category_amounts: catAmounts,
        receipt_url: document.getElementById("ef_receipt").value.trim(),
        notes: document.getElementById("ef_notes").value.trim(),
      };

      try {
        await window.apiFetch("/api/expenses", {
          method: existing ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        });
        window.AppState.month = payload.billing_month;
        document.getElementById("monthSelect").value = payload.billing_month;

        await window.AppMain.loadDashboard();
        await window.AppExport.syncMonthlyExpensePdfBackup(
          window.AppState.month,
          window.AppState.expenses || [],
          window.AppState.settings?.pg_name,
          existing ? "auto_update" : "auto_add"
        );
        window.AppModal.close();
        this.render();
        window.AppNotifications.showToast("Expense Saved!", "Weekly & Monthly reports updated.", "success");
      } catch (err) {
        window.AppNotifications.showToast("Save Error", err.message, "danger");
        btn.disabled = false;
        btn.innerHTML = `<i class="bi bi-check2-circle me-1"></i>Try Again`;
      }
    });
  },

  openPasteModal() {
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h5 class="fw-bold mb-0"><i class="bi bi-table text-accent me-2"></i>Paste Rows from Expense Sheet</h5>
            <div class="small text-secondary">Copy rows straight from Google Sheets (Form_Responses 1) and paste below</div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>

        <textarea id="bulkExpenseText" rows="7" class="form-control glass-input mb-2 mono-num" style="font-size:11px;" placeholder="Paste tab-separated rows from your Expense Management Google Sheet here..."></textarea>
        <div class="small text-muted mb-3">
          Automatically reads Monthly, Weekly, Daily &amp; Utility columns (Timestamp, Email, Frequency, Your Name, Petrol, Milk, Rent, Electricity, etc.)!
        </div>
        <button type="button" id="importExpenseRowsBtn" class="btn btn-glass-emerald w-100 py-2">
          <i class="bi bi-cloud-upload-fill me-1"></i>Import Expense Rows
        </button>
      </div>
    `);

    document.getElementById("importExpenseRowsBtn")?.addEventListener("click", async () => {
      const raw = document.getElementById("bulkExpenseText").value.trim();
      if (!raw) return;

      const lines = raw.split(/\r?\n/).filter((l) => l.trim());
      const rows = [];

      // Exact column mapping of user's Expense Sheet (A=0 ... AN=39)
      const colMap = {
        monthly: [
          [4, "Property Rent"], [5, "Electricity Bill"], [6, "Water Bill"], [7, "Internet / Wi-Fi"],
          [8, "Worker Salary"], [9, "Monthly Ration"], [10, "LPG / Gas"], [11, "Cleaning Material"],
          [12, "Furniture / Equipment"], [13, "CCTV / Security System"], [14, "License / Government Fees"],
          [15, "Food Service Expense"], [16, "Miscellaneous / Other"],
        ],
        weekly: [
          [19, "Vegetables"], [20, "Grocery"], [21, "Cleaning Material"],
          [22, "Transportation / Delivery"], [23, "Other Expense"],
        ],
        daily: [
          [26, "Petrol"], [27, "Milk"], [28, "Fresh Vegetables"], [29, "Small Repair / Hardware"],
          [30, "Daily Labour"], [31, "Cleaning / Consumables"], [32, "Other Expense"],
        ],
        utility: [
          [35, "Electricity Bill"], [36, "Water Bill"], [37, "Internet / Wi-Fi Bill"],
          [38, "Gas / LPG Bill"], [39, "Other Bill"],
        ],
      };

      for (const line of lines) {
        const cols = line.split("\t");
        if (cols[0]?.toLowerCase() === "timestamp" || cols[1]?.toLowerCase() === "email address") continue;
        const tsRaw = cols[0] || "";
        const parsedDate = new Date(tsRaw);
        const validDate = !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();
        const yyyy = validDate.getFullYear();
        const mm = String(validDate.getMonth() + 1).padStart(2, "0");
        const dd = String(validDate.getDate()).padStart(2, "0");

        const freqRaw = String(cols[2] || "Daily Expense").trim();
        let freq = "Daily Expense";
        let branchCols = colMap.daily;
        let nameIdx = 25;
        let receiptIdx = 33;

        if (/monthly/i.test(freqRaw)) {
          freq = "Monthly Expense";
          branchCols = colMap.monthly;
          nameIdx = 3;
          receiptIdx = 17;
        } else if (/weekly/i.test(freqRaw)) {
          freq = "Weekly Expense";
          branchCols = colMap.weekly;
          nameIdx = 18;
          receiptIdx = 24;
        } else if (/utility|bill/i.test(freqRaw)) {
          freq = "Utility / Bill";
          branchCols = colMap.utility;
          nameIdx = 34;
          receiptIdx = 17;
        }

        const catAmounts = {};
        for (const [idx, label] of branchCols) {
          const val = Number(String(cols[idx] || "").replace(/[^\d.]/g, ""));
          if (Number.isFinite(val) && val > 0) {
            catAmounts[label] = val;
          }
        }

        const name = String(cols[nameIdx] || cols[3] || cols[18] || cols[25] || cols[34] || "Staff").trim();
        if (Object.keys(catAmounts).length === 0) continue;

        rows.push({
          billing_month: `${yyyy}-${mm}`,
          expense_timestamp: validDate.toISOString(),
          expense_date: `${yyyy}-${mm}-${dd}`,
          email: String(cols[1] || "").trim(),
          expense_frequency: freq,
          submitted_by: name,
          category_amounts: catAmounts,
          receipt_url: String(cols[receiptIdx] || "").trim(),
        });
      }

      if (rows.length === 0) {
        window.AppNotifications.showToast("Nothing to Import", "No valid expense rows found.", "warning");
        return;
      }

      try {
        const res = await window.apiFetch("/api/expenses", {
          method: "POST",
          body: JSON.stringify({ billing_month: window.AppState.month, expenses: rows }),
        });
        await window.AppMain.loadDashboard();
        await window.AppExport.syncMonthlyExpensePdfBackup(
          window.AppState.month,
          window.AppState.expenses || [],
          window.AppState.settings?.pg_name,
          "auto_add"
        );
        window.AppModal.close();
        this.render();
        window.AppNotifications.showToast("Expenses Imported!", `${res.inserted} rows imported & synced.`, "success");
      } catch (err) {
        window.AppNotifications.showToast("Import Failed", err.message, "danger");
      }
    });
  },
};
