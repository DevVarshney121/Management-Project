/* ==========================================================================
   EXPENSE MANAGEMENT MODULE (WEEKLY 1-4 + MONTHLY OWNER REPORTS)
   - Entry Types (Merged Daily + Weekly per Google Form):
     1. Daily Expense (includes Petrol, Milk, Fresh Vegetables, Grocery,
        Small Repair / Hardware, Daily Labour, Cleaning / Consumables,
        Transportation / Delivery, Other Expense)
     2. Monthly Expense
     3. All Bills & Receipts
   - Reports still filter & export by Week 1, Week 2, Week 3, Week 4, Custom & Full Month
   - Admin Can Dynamically Add / Remove Columns & Owners/Workers (saved in Supabase)
   - Owner PNG & PDF Report Downloads + PDF Safety Vault: Strictly Admin-Only
   ========================================================================== */

window.AppExpenses = {
  GOOGLE_FORM_URL:
    "https://docs.google.com/forms/d/e/1FAIpQLSeFxUZcR8vQM2gnkuAPP48Qyjg29LmwakseIPWKkqdZjzvu6w/viewform?usp=dialog",

  DEFAULT_CATEGORY_GROUPS: {
    "Daily Expense": [
      "Petrol",
      "Milk",
      "Fresh Vegetables",
      "Grocery",
      "Small Repair / Hardware",
      "Daily Labour",
      "Cleaning / Consumables",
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
    "All Bills & Receipts": [
      "Electricity Bill",
      "Water Bill",
      "Internet / Wi-Fi Bill",
      "Gas / LPG Bill",
      "Other Bill",
    ],
  },

  DEFAULT_OWNERS: [
    { name: "Vishal", email: "vishalchawla5555@gmail.com" },
    { name: "Rachit", email: "gujjarrachit41@gmail.com" },
  ],

  normalizeFrequency(freq) {
    const s = String(freq || "").trim();
    if (/monthly/i.test(s)) return "Monthly Expense";
    if (/bill|utility|receipt/i.test(s)) return "All Bills & Receipts";
    return "Daily Expense";
  },

  getCategoryGroups() {
    const saved = window.AppState.settings?.expense_columns;
    const result = {};
    for (const key of Object.keys(this.DEFAULT_CATEGORY_GROUPS)) {
      if (saved && Array.isArray(saved[key])) {
        result[key] = saved[key].map((c) => String(c || "").trim()).filter(Boolean);
      } else {
        result[key] = [...this.DEFAULT_CATEGORY_GROUPS[key]];
      }
    }
    return result;
  },

  getOwnersList() {
    const map = new Map();
    const savedOwners = window.AppState.settings?.expense_owners;
    const baseList = Array.isArray(savedOwners) ? savedOwners : this.DEFAULT_OWNERS;

    for (const o of baseList) {
      const name = String(o?.name || "").trim();
      if (name) {
        map.set(name.toLowerCase(), { name, email: String(o?.email || "").trim() });
      }
    }

    // Also include anyone who already submitted expenses in active month so dropdowns/chips stay fresh
    for (const e of window.AppState.expenses || []) {
      const name = String(e.submitted_by || "").trim();
      if (name) {
        const key = name.toLowerCase();
        const prev = map.get(key);
        if (!prev) {
          map.set(key, { name, email: String(e.email || "").trim() });
        } else if (!prev.email && e.email) {
          prev.email = String(e.email).trim();
        }
      }
    }
    return Array.from(map.values());
  },

  async persistColumnsSchema(nextGroups) {
    try {
      const res = await window.apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ expense_columns: nextGroups }),
      });
      if (res?.settings) {
        window.AppState.settings = res.settings;
      }
      return true;
    } catch (err) {
      window.AppNotifications.showToast("Schema Save Error", err.message, "danger");
      return false;
    }
  },

  async persistOwnersList(nextOwners) {
    try {
      const res = await window.apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ expense_owners: nextOwners }),
      });
      if (res?.settings) {
        window.AppState.settings = res.settings;
      }
      return true;
    } catch (err) {
      window.AppNotifications.showToast("Owners Save Error", err.message, "danger");
      return false;
    }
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
      if (f.frequency !== "all" && this.normalizeFrequency(item.expense_frequency) !== f.frequency) return false;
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

            ${
              isAdmin
                ? `
                <button type="button" id="dlExpensePngBtn" class="btn btn-glass-dark btn-sm px-2 py-1" title="Admin Only: Download Owner Report Image">
                  <i class="bi bi-image-fill me-1"></i>Report PNG
                </button>
                <button type="button" id="dlExpensePdfBtn" class="btn btn-glass-soft btn-sm px-2 py-1" title="Admin Only: Download Report PDF">
                  <i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>Report PDF
                </button>
                <button type="button" id="manageExpSchemaBtn" class="btn btn-glass-soft btn-sm px-2 py-1" title="Add/Remove Columns & Manage Owners">
                  <i class="bi bi-sliders me-1"></i>Columns &amp; Owners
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

          <!-- Category-wise & Dynamic Submitted By Summary Cards -->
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
                <div class="d-flex align-items-center justify-content-between mb-2">
                  <span class="fw-bold small"><i class="bi bi-people-fill text-primary me-1"></i>Submitted By</span>
                  <span class="text-muted" style="font-size:10px;">${subEntries.length} ${subEntries.length === 1 ? "Owner/Staff" : "Owners/Staff"}</span>
                </div>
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
              <option value="all" ${f.frequency === "all" ? "selected" : ""}>All Types</option>
              <option value="Daily Expense" ${f.frequency === "Daily Expense" ? "selected" : ""}>Daily Expense</option>
              <option value="Monthly Expense" ${f.frequency === "Monthly Expense" ? "selected" : ""}>Monthly Expense</option>
              <option value="All Bills & Receipts" ${f.frequency === "All Bills & Receipts" ? "selected" : ""}>All Bills &amp; Receipts</option>
            </select>
          </div>
          <div class="col-6 col-sm-4 col-lg-3">
            <select id="expSubmitterFilter" class="form-select form-select-sm glass-input w-100">
              <option value="all" ${f.submittedBy === "all" ? "selected" : ""}>All Owners / Staff</option>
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
    const displayFreq = this.normalizeFrequency(item.expense_frequency);
    return `
      <div class="glass-card glass-card-hover p-3 d-flex flex-column justify-content-between" data-exp-card="${item.id}" style="cursor:pointer;">
        <div>
          <div class="d-flex align-items-start justify-content-between gap-2 mb-2">
            <div>
              <div class="d-flex align-items-center gap-2 flex-wrap">
                <span class="fw-bold">${window.AppUtils.escapeHtml(item.submitted_by || "Staff")}</span>
                <span class="pill-badge pill-indigo" style="font-size:10px;">Week ${item.week_number}</span>
                <span class="pill-badge pill-amber" style="font-size:10px;">${window.AppUtils.escapeHtml(displayFreq)}</span>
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
                <th>Type</th>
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
                      <td class="text-nowrap" style="font-size:11px;">${window.AppUtils.escapeHtml(this.normalizeFrequency(item.expense_frequency))}</td>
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

    document.getElementById("manageExpSchemaBtn")?.addEventListener("click", () => this.openSchemaManagerModal());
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
    const displayFreq = this.normalizeFrequency(item.expense_frequency);

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-start justify-content-between gap-2 mb-3">
          <div>
            <h5 class="fw-bold mb-0">${window.AppUtils.escapeHtml(item.submitted_by)} — ${window.AppUtils.formatCurrency(item.total_amount)}</h5>
            <div class="small text-secondary">
              ${window.AppUtils.escapeHtml(displayFreq)} • Week ${item.week_number} • ${window.AppUtils.formatDateTime(item.expense_timestamp || item.expense_date)}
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

  /**
   * Admin Modal: Add / Remove Expense Columns per Entry Type & Manage Owners/Workers List
   * Persists directly to Supabase mgmt_settings so changes work across laptop & phone!
   */
  openSchemaManagerModal() {
    let activeGroup = "Daily Expense";

    const renderModalBody = () => {
      const groups = this.getCategoryGroups();
      const owners = this.getOwnersList();
      const cols = groups[activeGroup] || [];

      window.AppModal.open(`
        <div class="p-3 p-sm-4">
          <div class="d-flex align-items-start justify-content-between gap-2 mb-3">
            <div>
              <h5 class="fw-bold mb-0"><i class="bi bi-sliders text-accent me-1"></i>Manage Columns &amp; Owners</h5>
              <div class="small text-secondary">Add or remove Excel columns &amp; Owners anytime — syncs automatically across devices.</div>
            </div>
            <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
          </div>

          <!-- Google Form Link Shortcut -->
          <div class="glass-inset p-2 px-3 mb-3 d-flex align-items-center justify-content-between gap-2 flex-wrap">
            <span class="small fw-semibold"><i class="bi bi-link-45deg text-primary me-1"></i>Linked Google Form (Daily / Monthly / Bills)</span>
            <a href="${this.GOOGLE_FORM_URL}" target="_blank" class="btn btn-glass-dark btn-sm py-1 px-2" style="font-size:11px;">
              Open Google Form <i class="bi bi-box-arrow-up-right ms-1"></i>
            </a>
          </div>

          <!-- Section 1: Expense Columns per Type -->
          <div class="glass-card p-3 mb-3">
            <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2">
              <span class="fw-bold small text-accent">1. Customize Expense Columns</span>
              <button type="button" id="resetDefaultColsBtn" class="btn btn-glass-soft btn-sm py-0 px-2" style="font-size:10px;">Restore Defaults</button>
            </div>

            <div class="d-flex gap-1 flex-wrap mb-2">
              ${Object.keys(this.DEFAULT_CATEGORY_GROUPS)
                .map(
                  (grp) => `
                <button type="button" class="btn btn-sm ${activeGroup === grp ? "btn-glass-emerald" : "btn-glass-soft"} py-1 px-2 schema-grp-btn" data-grp="${grp}" style="font-size:11px;">
                  ${grp} (${(groups[grp] || []).length})
                </button>
              `
                )
                .join("")}
            </div>

            <div class="d-flex flex-wrap gap-2 mb-3">
              ${
                cols.length === 0
                  ? `<div class="small text-muted">No columns in this group yet. Add one below!</div>`
                  : cols
                      .map(
                        (col, idx) => `
                  <span class="glass-inset px-2 py-1 d-inline-flex align-items-center gap-2" style="font-size:12px;">
                    <strong>${window.AppUtils.escapeHtml(col)}</strong>
                    <button type="button" class="btn btn-sm p-0 text-danger border-0 bg-transparent schema-del-col" data-idx="${idx}" title="Remove column">
                      <i class="bi bi-x-circle-fill"></i>
                    </button>
                  </span>
                `
                      )
                      .join("")
              }
            </div>

            <div class="input-group input-group-sm">
              <input type="text" id="schemaNewColInput" class="form-control glass-input" placeholder="New column name (e.g. Security / Diesel / Maintenance)" />
              <button type="button" id="schemaAddColBtn" class="btn btn-glass-emerald px-3">+ Add Column</button>
            </div>
          </div>

          <!-- Section 2: Owners / Workers List -->
          <div class="glass-card p-3">
            <div class="fw-bold small text-primary mb-2">2. Manage Owners / Workers (${owners.length} Active)</div>
            <div class="d-flex flex-wrap gap-2 mb-3">
              ${
                owners.length === 0
                  ? `<div class="small text-muted">No saved owner presets yet.</div>`
                  : owners
                      .map(
                        (o) => `
                  <span class="glass-inset px-2 py-1 d-inline-flex align-items-center gap-2" style="font-size:12px;">
                    <span><strong>${window.AppUtils.escapeHtml(o.name)}</strong>${o.email ? ` <span class="text-muted">(${window.AppUtils.escapeHtml(o.email)})</span>` : ""}</span>
                    <button type="button" class="btn btn-sm p-0 text-danger border-0 bg-transparent schema-del-owner" data-name="${window.AppUtils.escapeHtml(o.name)}" title="Remove owner preset">
                      <i class="bi bi-x-circle-fill"></i>
                    </button>
                  </span>
                `
                      )
                      .join("")
              }
            </div>

            <div class="row g-1">
              <div class="col-5">
                <input type="text" id="schemaNewOwnerName" class="form-control form-control-sm glass-input" placeholder="Owner / Staff Name" />
              </div>
              <div class="col-5">
                <input type="email" id="schemaNewOwnerEmail" class="form-control form-control-sm glass-input" placeholder="Email (optional)" />
              </div>
              <div class="col-2">
                <button type="button" id="schemaAddOwnerBtn" class="btn btn-glass-dark btn-sm w-100">Add</button>
              </div>
            </div>
          </div>
        </div>
      `);

      document.querySelectorAll(".schema-grp-btn").forEach((b) => {
        b.addEventListener("click", () => {
          activeGroup = b.dataset.grp;
          renderModalBody();
        });
      });

      document.querySelectorAll(".schema-del-col").forEach((b) => {
        b.addEventListener("click", async () => {
          const idx = Number(b.dataset.idx);
          const next = this.getCategoryGroups();
          next[activeGroup] = (next[activeGroup] || []).filter((_, i) => i !== idx);
          if (await this.persistColumnsSchema(next)) {
            window.AppNotifications.showToast("Column Removed", `Updated ${activeGroup} columns.`, "warning");
            renderModalBody();
          }
        });
      });

      document.getElementById("schemaAddColBtn")?.addEventListener("click", async () => {
        const inp = document.getElementById("schemaNewColInput");
        const val = String(inp?.value || "").trim();
        if (!val) return;
        const next = this.getCategoryGroups();
        const cur = next[activeGroup] || [];
        if (!cur.some((c) => c.toLowerCase() === val.toLowerCase())) {
          cur.push(val);
        }
        next[activeGroup] = cur;
        if (await this.persistColumnsSchema(next)) {
          window.AppNotifications.showToast("Column Added", `"${val}" added to ${activeGroup}.`, "success");
          renderModalBody();
        }
      });

      document.getElementById("resetDefaultColsBtn")?.addEventListener("click", async () => {
        if (!window.confirm("Restore default Daily, Monthly & Bills columns?")) return;
        if (await this.persistColumnsSchema(null)) {
          window.AppNotifications.showToast("Restored", "Default columns restored.", "success");
          renderModalBody();
        }
      });

      document.querySelectorAll(".schema-del-owner").forEach((b) => {
        b.addEventListener("click", async () => {
          const target = String(b.dataset.name || "").toLowerCase();
          const saved = Array.isArray(window.AppState.settings?.expense_owners)
            ? window.AppState.settings.expense_owners
            : this.DEFAULT_OWNERS;
          const nextOwners = saved.filter((o) => String(o.name || "").toLowerCase() !== target);
          if (await this.persistOwnersList(nextOwners)) {
            window.AppNotifications.showToast("Owner Removed", "Removed from preset chips.", "warning");
            renderModalBody();
          }
        });
      });

      document.getElementById("schemaAddOwnerBtn")?.addEventListener("click", async () => {
        const name = String(document.getElementById("schemaNewOwnerName")?.value || "").trim();
        const email = String(document.getElementById("schemaNewOwnerEmail")?.value || "").trim();
        if (!name) return;
        const saved = Array.isArray(window.AppState.settings?.expense_owners)
          ? [...window.AppState.settings.expense_owners]
          : [...this.DEFAULT_OWNERS];
        const filtered = saved.filter((o) => String(o.name || "").toLowerCase() !== name.toLowerCase());
        filtered.push({ name, email });
        if (await this.persistOwnersList(filtered)) {
          window.AppNotifications.showToast("Owner Added", `${name} added to quick chips.`, "success");
          renderModalBody();
        }
      });
    };

    renderModalBody();
  },

  openFormModal(existing = null) {
    const groups = this.getCategoryGroups();
    const owners = this.getOwnersList();

    const initFreq = existing
      ? this.normalizeFrequency(existing.expense_frequency)
      : "Daily Expense";

    const eData = existing
      ? { ...existing, expense_frequency: initFreq }
      : {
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

    const buildCatInputHtml = (cat, amount) => `
      <div class="col-6 col-sm-4 exp-cat-box" data-cat-wrap="${window.AppUtils.escapeHtml(cat)}">
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label mb-0 text-truncate" title="${window.AppUtils.escapeHtml(cat)}" style="font-size:11px;font-weight:700;">${window.AppUtils.escapeHtml(cat)} (₹)</label>
          <button type="button" class="btn btn-sm p-0 border-0 bg-transparent text-danger exp-remove-col-btn" data-cat="${window.AppUtils.escapeHtml(cat)}" title="Remove column from list" style="font-size:11px;line-height:1;">
            <i class="bi bi-x-circle"></i>
          </button>
        </div>
        <input type="number" min="0" step="1" class="form-control form-control-sm glass-input exp-cat-input" data-cat="${window.AppUtils.escapeHtml(cat)}" value="${Number(amount || 0) || ""}" placeholder="0" />
      </div>
    `;

    const renderCategoryInputs = (freq, currentAmounts = {}) => {
      const liveGroups = this.getCategoryGroups();
      const base = liveGroups[freq] || liveGroups["Daily Expense"] || [];
      const merged = Array.from(new Set([...base, ...Object.keys(currentAmounts || {})]));
      return merged.map((cat) => buildCatInputHtml(cat, currentAmounts[cat])).join("");
    };

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h5 class="fw-bold mb-0">${existing ? "Edit Expense Entry" : "Add New Expense"}</h5>
            <div class="small text-secondary">Daily (Weekly + Daily), Monthly &amp; Bills Entry • Editable Columns &amp; Owners</div>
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
            <label class="form-label small fw-bold mb-1">Expense Type (3 Options)</label>
            <select id="ef_freq" class="form-select form-select-sm glass-input">
              ${Object.keys(groups)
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
            <label class="form-label small fw-bold mb-1">Report Week (Auto / Manual)</label>
            <select id="ef_week" class="form-select form-select-sm glass-input">
              <option value="1" ${Number(eData.week_number) === 1 ? "selected" : ""}>Week 1 (1–7)</option>
              <option value="2" ${Number(eData.week_number) === 2 ? "selected" : ""}>Week 2 (8–14)</option>
              <option value="3" ${Number(eData.week_number) === 3 ? "selected" : ""}>Week 3 (15–21)</option>
              <option value="4" ${Number(eData.week_number) === 4 ? "selected" : ""}>Week 4 (22–End)</option>
            </select>
          </div>

          <div class="col-12 mt-1">
            <div class="d-flex align-items-center justify-content-between mb-1">
              <label class="form-label small fw-bold mb-0">Quick Pick Owner / Staff</label>
              <span class="text-muted" style="font-size:10px;">Tap or type new below</span>
            </div>
            <div class="d-flex flex-wrap gap-1">
              ${owners
                .map(
                  (o) => `
                <button type="button" class="btn btn-sm ${eData.submitted_by === o.name ? "btn-glass-emerald" : "btn-glass-soft"} py-1 px-2 ef-owner-chip" data-name="${window.AppUtils.escapeHtml(o.name)}" data-email="${window.AppUtils.escapeHtml(o.email)}" style="font-size:11px;">
                  ${window.AppUtils.escapeHtml(o.name)}
                </button>
              `
                )
                .join("")}
            </div>
          </div>

          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Owner / Your Name *</label>
            <input type="text" id="ef_name" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(eData.submitted_by || "")}" placeholder="e.g. Vishal / Owner" required />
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

              <!-- Quick Inline Add Column (Saves to Admin Schema!) -->
              <div class="mt-3 pt-2 border-top border-secondary-subtle">
                <div class="small fw-bold text-secondary mb-1">+ Add New Column (Saves for Future Reports)</div>
                <div class="row g-1">
                  <div class="col-6">
                    <input type="text" id="ef_new_col_name" class="form-control form-control-sm glass-input" placeholder="Column name (e.g. RO Filter)" />
                  </div>
                  <div class="col-3">
                    <input type="number" min="0" step="1" id="ef_new_col_val" class="form-control form-control-sm glass-input" placeholder="₹ 0" />
                  </div>
                  <div class="col-3">
                    <button type="button" id="ef_add_col_btn" class="btn btn-glass-dark btn-sm w-100">+ Add</button>
                  </div>
                </div>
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

    const bindCatControls = () => {
      document.querySelectorAll(".exp-cat-input").forEach((inp) => {
        inp.addEventListener("input", updateLiveTotal);
      });
      document.querySelectorAll(".exp-remove-col-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const catName = btn.dataset.cat;
          const activeType = document.getElementById("ef_freq").value;
          if (!window.confirm(`Remove "${catName}" column from ${activeType} template?`)) return;
          const next = this.getCategoryGroups();
          next[activeType] = (next[activeType] || []).filter((c) => c !== catName);
          await this.persistColumnsSchema(next);
          btn.closest(".exp-cat-box")?.remove();
          updateLiveTotal();
          window.AppNotifications.showToast("Column Removed", `"${catName}" removed from ${activeType}.`, "warning");
        });
      });
      updateLiveTotal();
    };
    bindCatControls();

    document.querySelectorAll(".ef-owner-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.getElementById("ef_name").value = chip.dataset.name || "";
        if (chip.dataset.email) document.getElementById("ef_email").value = chip.dataset.email;
        document.querySelectorAll(".ef-owner-chip").forEach((c) => {
          c.classList.remove("btn-glass-emerald");
          c.classList.add("btn-glass-soft");
        });
        chip.classList.remove("btn-glass-soft");
        chip.classList.add("btn-glass-emerald");
      });
    });

    document.getElementById("ef_add_col_btn")?.addEventListener("click", async () => {
      const nameInp = document.getElementById("ef_new_col_name");
      const valInp = document.getElementById("ef_new_col_val");
      const colName = String(nameInp?.value || "").trim();
      const colVal = Number(valInp?.value || 0);
      if (!colName) return;

      const activeType = document.getElementById("ef_freq").value;
      const next = this.getCategoryGroups();
      const curList = next[activeType] || [];
      if (!curList.some((c) => c.toLowerCase() === colName.toLowerCase())) {
        curList.push(colName);
        next[activeType] = curList;
        await this.persistColumnsSchema(next);
      }

      const existingInp = Array.from(document.querySelectorAll(".exp-cat-input")).find(
        (i) => i.dataset.cat.toLowerCase() === colName.toLowerCase()
      );
      if (existingInp) {
        if (colVal > 0) existingInp.value = colVal;
      } else {
        document.getElementById("ef_cat_grid").insertAdjacentHTML("beforeend", buildCatInputHtml(colName, colVal));
        bindCatControls();
      }
      nameInp.value = "";
      valInp.value = "";
      updateLiveTotal();
      window.AppNotifications.showToast("Column Added", `"${colName}" saved to ${activeType}.`, "success");
    });

    document.getElementById("ef_date")?.addEventListener("change", (e) => {
      const day = Number(String(e.target.value || "").split("-")[2] || 1);
      const wk = day <= 7 ? "1" : day <= 14 ? "2" : day <= 21 ? "3" : "4";
      document.getElementById("ef_week").value = wk;
    });

    document.getElementById("ef_freq")?.addEventListener("change", (e) => {
      const grid = document.getElementById("ef_cat_grid");
      if (grid) {
        grid.innerHTML = renderCategoryInputs(e.target.value, {});
        bindCatControls();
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

      const submittedName = document.getElementById("ef_name").value.trim();
      const submittedEmail = document.getElementById("ef_email").value.trim();

      // Remember new owner if not yet in saved expense_owners
      const savedOwners = Array.isArray(window.AppState.settings?.expense_owners)
        ? [...window.AppState.settings.expense_owners]
        : [...this.DEFAULT_OWNERS];
      if (submittedName && !savedOwners.some((o) => String(o.name || "").toLowerCase() === submittedName.toLowerCase())) {
        savedOwners.push({ name: submittedName, email: submittedEmail });
        await this.persistOwnersList(savedOwners);
      }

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
        submitted_by: submittedName,
        email: submittedEmail,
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

  /**
   * Smart Google Sheet / Excel Importer:
   * - If Header Row is pasted, dynamically parses ALL columns (even added/removed/REPEATED headers like "Your Name" or "Electricity Bill"!)
   * - If pasted without headers, handles the user's 40-column Sheet format & merges Weekly into Daily Expense cleanly!
   */
  openPasteModal() {
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-start justify-content-between mb-3 gap-2">
          <div>
            <h5 class="fw-bold mb-0"><i class="bi bi-table text-accent me-2"></i>Paste Rows from Expense Sheet</h5>
            <div class="small text-secondary">Handles repeated columns, newly added columns &amp; any number of owners/workers automatically!</div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>

        <div class="glass-inset p-2 px-3 mb-2 d-flex align-items-center justify-content-between gap-2 flex-wrap">
          <span class="small fw-semibold">Need to add via Google Form first?</span>
          <a href="${this.GOOGLE_FORM_URL}" target="_blank" class="btn btn-glass-soft btn-sm py-1 px-2" style="font-size:11px;">
            Open Google Form <i class="bi bi-box-arrow-up-right ms-1"></i>
          </a>
        </div>

        <textarea id="bulkExpenseText" rows="7" class="form-control glass-input mb-2 mono-num" style="font-size:11px;" placeholder="Copy from Google Sheets (with or without Row 1 header) and paste here..."></textarea>
        <div class="small text-muted mb-3">
          Tip: If you add or remove columns in Excel/Google Sheets later, copy <strong>Row 1 Headers + Data Rows</strong> together so the portal auto-adapts to your new columns (including repeated headers)!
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
      if (lines.length === 0) return;

      const firstCols = lines[0].split("\t").map((c) => c.trim());
      const hasHeader = firstCols.some((c) =>
        /timestamp|email address|expense frequency|your name|petrol|property rent/i.test(c)
      );

      const rows = [];

      if (hasHeader) {
        // HEADER-DRIVEN DYNAMIC PARSER (Handles Added, Removed & REPEATED Columns!)
        const headers = firstCols;
        for (let r = 1; r < lines.length; r++) {
          const cols = lines[r].split("\t");
          if (cols.every((c) => !c.trim())) continue;

          let tsRaw = "";
          let emailVal = "";
          let freqRaw = "Daily Expense";
          const nameCandidates = [];
          const receiptCandidates = [];
          const catAmounts = {};

          for (let c = 0; c < headers.length; c++) {
            const h = String(headers[c] || "").trim();
            const valRaw = String(cols[c] || "").trim();
            if (!h || !valRaw) continue;

            const hl = h.toLowerCase();
            if (hl.includes("timestamp") || hl === "date") {
              tsRaw = valRaw;
            } else if (hl.includes("email")) {
              emailVal = valRaw;
            } else if (hl.includes("frequency") || hl === "type") {
              freqRaw = valRaw;
            } else if (hl.includes("your name") || hl.includes("submitted by") || hl === "name" || hl === "owner") {
              nameCandidates.push(valRaw);
            } else if (hl.includes("receipt") || hl.includes("bill / receipt") || /^https?:\/\//i.test(valRaw)) {
              if (/^https?:\/\//i.test(valRaw)) receiptCandidates.push(valRaw);
            } else {
              const num = Number(valRaw.replace(/[^\d.]/g, ""));
              if (Number.isFinite(num) && num > 0) {
                // Accumulate safely even if header names repeat in the sheet
                catAmounts[h] = (catAmounts[h] || 0) + num;
              }
            }
          }

          if (Object.keys(catAmounts).length === 0) continue;
          const parsedDate = new Date(tsRaw);
          const validDate = !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();
          const yyyy = validDate.getFullYear();
          const mm = String(validDate.getMonth() + 1).padStart(2, "0");
          const dd = String(validDate.getDate()).padStart(2, "0");

          rows.push({
            billing_month: `${yyyy}-${mm}`,
            expense_timestamp: validDate.toISOString(),
            expense_date: `${yyyy}-${mm}-${dd}`,
            email: emailVal,
            expense_frequency: this.normalizeFrequency(freqRaw),
            submitted_by: nameCandidates.find(Boolean) || "Staff",
            category_amounts: catAmounts,
            receipt_url: receiptCandidates.find(Boolean) || "",
          });
        }
      } else {
        // FALLBACK 40-COLUMN INDEX PARSER (merges Weekly into Daily Expense automatically)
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
          bills: [
            [35, "Electricity Bill"], [36, "Water Bill"], [37, "Internet / Wi-Fi Bill"],
            [38, "Gas / LPG Bill"], [39, "Other Bill"],
          ],
        };

        for (const line of lines) {
          const cols = line.split("\t");
          const tsRaw = cols[0] || "";
          const parsedDate = new Date(tsRaw);
          const validDate = !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();
          const yyyy = validDate.getFullYear();
          const mm = String(validDate.getMonth() + 1).padStart(2, "0");
          const dd = String(validDate.getDate()).padStart(2, "0");

          const freqRaw = String(cols[2] || "Daily Expense").trim();
          const normalizedFreq = this.normalizeFrequency(freqRaw);
          let branchCols = colMap.daily;
          let nameIdx = 25;
          let receiptIdx = 33;

          if (normalizedFreq === "Monthly Expense") {
            branchCols = colMap.monthly;
            nameIdx = 3;
            receiptIdx = 17;
          } else if (normalizedFreq === "All Bills & Receipts") {
            branchCols = colMap.bills;
            nameIdx = 34;
            receiptIdx = 17;
          } else if (/weekly/i.test(freqRaw)) {
            branchCols = colMap.weekly;
            nameIdx = 18;
            receiptIdx = 24;
          }

          const catAmounts = {};
          for (const [idx, label] of branchCols) {
            const val = Number(String(cols[idx] || "").replace(/[^\d.]/g, ""));
            if (Number.isFinite(val) && val > 0) {
              catAmounts[label] = (catAmounts[label] || 0) + val;
            }
          }

          const name = String(cols[nameIdx] || cols[3] || cols[18] || cols[25] || cols[34] || "Staff").trim();
          if (Object.keys(catAmounts).length === 0) continue;

          rows.push({
            billing_month: `${yyyy}-${mm}`,
            expense_timestamp: validDate.toISOString(),
            expense_date: `${yyyy}-${mm}-${dd}`,
            email: String(cols[1] || "").trim(),
            expense_frequency: normalizedFreq,
            submitted_by: name,
            category_amounts: catAmounts,
            receipt_url: String(cols[receiptIdx] || cols[17] || cols[24] || cols[33] || "").trim(),
          });
        }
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
