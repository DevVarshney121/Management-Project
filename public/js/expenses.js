/* ==========================================================================
   EXPENSE MANAGEMENT MODULE (WEEKLY 1-4 + MONTHLY OWNER REPORTS)
   - Entry Types (Matching Google Form):
     1. Daily Expense (Merged Weekly + Daily items — Rupees ₹ inputs)
     2. Monthly Expense (Rupees ₹ inputs)
     3. All Bills & Receipts (Image / PDF Upload per Bill — NO amount inputs)
   - Bottom Client & Owner Insights Section:
     - Simple visual spend bars (Fixed Monthly vs Daily, Category %, Owner %)
     - Month-over-Month comparison, Key Takeaways, and Monthly Bills Gallery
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
    { name: "Dev", email: "" },
  ],

  billGalleryFilter: "all",
  monthCompareCache: {},
  compareLoadingMonths: new Set(),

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
        const billKeys = Object.keys(item.bill_files || {}).join(" ");
        const hay = [
          item.submitted_by,
          item.email,
          item.expense_frequency,
          item.notes,
          item.expense_date,
          catKeys,
          billKeys,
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

  getEntryBillsList(item) {
    const bills = [];
    const bf = item?.bill_files && typeof item.bill_files === "object" ? item.bill_files : {};
    for (const [label, url] of Object.entries(bf)) {
      if (String(url || "").trim()) {
        bills.push({ label, url: String(url).trim(), item });
      }
    }
    const singleReceipt = String(item?.receipt_url || "").trim();
    if (singleReceipt && !bills.some((b) => b.url === singleReceipt)) {
      bills.push({
        label: this.normalizeFrequency(item.expense_frequency) === "Monthly Expense" ? "Monthly Receipt" : "Expense Receipt",
        url: singleReceipt,
        item,
      });
    }
    return bills;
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
    // Keep comparison cache synced with live dashboard expenses for current month
    this.monthCompareCache[month] = allMonthExpenses;
    if (!window.AppState.compareMonthA) window.AppState.compareMonthA = month;
    if (!window.AppState.compareMonthB) window.AppState.compareMonthB = month === "2026-12" ? "2027-01" : "2026-12";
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
              <div class="text-secondary" style="font-size:11px;">${filtered.length} entries • ${window.AppUtils.escapeHtml(periodMeta.label)}</div>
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
                    ? `<div class="small text-muted">No monetary entries yet.</div>`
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
          <div class="glass-card p-5 text-center mb-3">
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
          : (() => {
              const cardLimit = window.AppState.expenseCardLimit || 6;
              const visibleCards = filtered.slice(0, cardLimit);
              return `
                <div class="profiles-grid mb-2">
                  ${visibleCards.map((item) => this.renderExpenseCard(item, isAdmin)).join("")}
                </div>
                ${
                  filtered.length > 6
                    ? `<div class="d-flex align-items-center justify-content-center gap-2 flex-wrap mb-3">
                        <span class="small text-secondary me-1">Showing ${visibleCards.length} of ${filtered.length}</span>
                        ${visibleCards.length < filtered.length ? `<button type="button" id="expCardsMoreBtn" class="btn btn-glass-soft btn-sm px-3 py-1"><i class="bi bi-chevron-down me-1"></i>Show More (${filtered.length - visibleCards.length} left)</button>` : ""}
                        ${visibleCards.length < filtered.length ? `<button type="button" id="expCardsAllBtn" class="btn btn-glass-soft btn-sm px-3 py-1">Show All (${filtered.length})</button>` : ""}
                        ${cardLimit > 6 ? `<button type="button" id="expCardsLessBtn" class="btn btn-glass-soft btn-sm px-3 py-1"><i class="bi bi-chevron-up me-1"></i>Show Less</button>` : ""}
                      </div>`
                    : `<div class="mb-3"></div>`
                }
              `;
            })()
      }

      <!-- NEW BOTTOM SECTION: CLIENT & OWNER EXPENSE DATA UNDERSTANDING & MONTHLY BILLS GALLERY -->
      ${this.renderBottomClientInsights(allMonthExpenses, filtered, weekSums, monthLabel, periodMeta, isAdmin)}

      <!-- NEW BOTTOM SECTION 2: DETAILED TWO-MONTH COMPARISON (CLIENT + ADMIN) -->
      ${this.renderTwoMonthComparisonWrapper()}
    `;

    this.bindEvents();
    this.ensureCompareMonthsLoaded();
    if (!isTableMode) {
      window.AppCharts.renderExpenseCharts(allMonthExpenses, window.AppState.expenseTrends);
    } else {
      window.AppCharts.destroyAll();
    }
  },

  /**
   * Bottom Client/Owner Data Guide Section:
   * - Plain breakdown of Monthly Fixed vs Daily Running Expense
   * - Month-vs-Previous-Month Comparison + Plain Takeaways
   * - Visual Spend Share Bars (Top Categories % & Owner Contribution %)
   * - Monthly Bills & Receipts Photo Gallery (Electricity, Water, Wi-Fi, Gas, Other Bills)
   */
  renderBottomClientInsights(allMonthExpenses, filtered, weekSums, monthLabel, periodMeta, isAdmin) {
    const activeSummary = window.AppExport.summarizeExpenses(filtered);
    const totalSpend = activeSummary.totalAmount || 0;

    // Split Monthly Fixed vs Daily Operational inside current filtered period
    let monthlyFixedTotal = 0;
    let dailyRunningTotal = 0;
    let monthlyCount = 0;
    let dailyCount = 0;

    for (const e of filtered) {
      const fType = this.normalizeFrequency(e.expense_frequency);
      const amt = Number(e.total_amount || 0);
      if (fType === "Monthly Expense") {
        monthlyFixedTotal += amt;
        monthlyCount += 1;
      } else if (fType === "Daily Expense") {
        dailyRunningTotal += amt;
        dailyCount += 1;
      }
    }

    const monthlyPct = totalSpend > 0 ? Math.round((monthlyFixedTotal / totalSpend) * 100) : 0;
    const dailyPct = totalSpend > 0 ? Math.max(0, 100 - monthlyPct) : 0;

    // Compare selected month against previous month in expenseTrends
    const trends = window.AppState.expenseTrends || [];
    const curMonth = window.AppState.month;
    const curIdx = trends.findIndex((t) => t.month === curMonth);
    const curTrendTotal = allMonthExpenses.reduce((s, e) => s + Number(e.total_amount || 0), 0);
    const prevTrend = curIdx > 0 ? trends[curIdx - 1] : null;
    const prevTotal = prevTrend ? Number(prevTrend.totalExpense || 0) : 0;
    const prevOpt = prevTrend ? window.AppConfig.MONTH_OPTIONS.find((m) => m.value === prevTrend.month) : null;
    const diffAmt = curTrendTotal - prevTotal;
    const diffPct = prevTotal > 0 ? Math.round((Math.abs(diffAmt) / prevTotal) * 100) : 0;

    // Peak Week across month
    let peakWeekNum = 1;
    let peakWeekVal = weekSums[0] || 0;
    weekSums.forEach((v, idx) => {
      if (v > peakWeekVal) {
        peakWeekVal = v;
        peakWeekNum = idx + 1;
      }
    });

    // Category Share Bars (Top 7)
    const catSorted = Object.entries(activeSummary.categoryTotals).sort((a, b) => b[1] - a[1]);
    const topCategory = catSorted[0];

    // Owner Share Bars (All dynamic submitters with spend > 0)
    const subSorted = Object.entries(activeSummary.submitterTotals).sort((a, b) => b[1] - a[1]);

    // Collect ALL uploaded Bills & Receipts in this month for visual gallery
    const allMonthBills = [];
    for (const item of allMonthExpenses) {
      for (const b of this.getEntryBillsList(item)) {
        allMonthBills.push(b);
      }
    }
    const billTypes = Array.from(new Set(allMonthBills.map((b) => b.label)));
    const visibleGalleryBills =
      this.billGalleryFilter === "all"
        ? allMonthBills
        : allMonthBills.filter((b) => b.label === this.billGalleryFilter);

    // Simple Owner Takeaways
    const avgDailyAmt = dailyCount > 0 ? Math.round(dailyRunningTotal / dailyCount) : 0;
    const takeaways = [];
    if (totalSpend === 0 && allMonthBills.length === 0) {
      takeaways.push(`No expenses or utility bills recorded yet for ${periodMeta.label}.`);
    } else {
      if (topCategory) {
        const topShare = totalSpend > 0 ? Math.round((topCategory[1] / totalSpend) * 100) : 0;
        takeaways.push(
          `Sabse bada kharch "${topCategory[0]}" par hua — ${window.AppUtils.formatCurrency(topCategory[1])} (${topShare}% of selected spend).`
        );
      }
      if (dailyCount > 0) {
        takeaways.push(
          `Daily operational spend total ${window.AppUtils.formatCurrency(dailyRunningTotal)} raha across ${dailyCount} daily entries (average ${window.AppUtils.formatCurrency(avgDailyAmt)} per entry).`
        );
      }
      if (peakWeekVal > 0) {
        takeaways.push(
          `${monthLabel} mein Week ${peakWeekNum} sabse high spend week raha (${window.AppUtils.formatCurrency(peakWeekVal)}).`
        );
      }
      takeaways.push(
        `${allMonthBills.length} bill / receipt ${allMonthBills.length === 1 ? "photo/file" : "photos/files"} iss mahine attach hain.`
      );
    }

    return `
      <section class="glass-card p-3 p-sm-4 mt-4 mb-2 border border-primary-subtle">
        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-3 pb-2 border-bottom border-secondary-subtle">
          <div>
            <h3 class="h6 fw-bold mb-0"><i class="bi bi-lightbulb-fill text-warning me-1"></i>Owner &amp; Client Expense Guide — Data Summary</h3>
            <div class="text-secondary" style="font-size:11px;">Simple breakdown to understand Fixed vs Daily spend, Owner contribution &amp; Uploaded Bills (${window.AppUtils.escapeHtml(periodMeta.label)})</div>
          </div>
          <span class="pill-badge pill-indigo"><i class="bi bi-stars"></i>Easy Insights</span>
        </div>

        <!-- A. Fixed Monthly vs Daily Running + Previous Month Comparison -->
        <div class="row g-2 mb-3">
          <div class="col-12 col-lg-6">
            <div class="glass-inset p-3 h-100">
              <div class="d-flex justify-content-between align-items-center mb-1">
                <span class="small fw-bold">Fixed Monthly vs Daily Running Spend</span>
                <span class="mono-num fw-bold small text-accent">${window.AppUtils.formatCurrency(totalSpend)}</span>
              </div>
              <div class="progress rounded-pill my-2" style="height:10px;background:rgba(15,23,42,0.08);">
                <div class="progress-bar bg-primary" style="width:${monthlyPct}%" title="Monthly Fixed ${monthlyPct}%"></div>
                <div class="progress-bar bg-success" style="width:${dailyPct}%" title="Daily Running ${dailyPct}%"></div>
              </div>
              <div class="d-flex justify-content-between small flex-wrap gap-2">
                <span><span class="badge bg-primary me-1">&nbsp;</span>Monthly Fixed (${monthlyCount}): <strong class="mono-num">${window.AppUtils.formatCurrency(monthlyFixedTotal)}</strong> (${monthlyPct}%)</span>
                <span><span class="badge bg-success me-1">&nbsp;</span>Daily Running (${dailyCount}): <strong class="mono-num">${window.AppUtils.formatCurrency(dailyRunningTotal)}</strong> (${dailyPct}%)</span>
              </div>
            </div>
          </div>

          <div class="col-12 col-lg-6">
            <div class="glass-inset p-3 h-100 d-flex flex-column justify-content-between">
              <div class="d-flex justify-content-between align-items-center mb-1">
                <span class="small fw-bold">Month Comparison &amp; Peak Week</span>
                <span class="pill-badge pill-amber" style="font-size:10px;">Peak: Week ${peakWeekNum} (${window.AppUtils.formatCurrency(peakWeekVal)})</span>
              </div>
              <div class="small text-secondary">
                ${
                  prevTrend && prevTotal > 0
                    ? `Compared to <strong>${window.AppUtils.escapeHtml(prevOpt ? prevOpt.label : prevTrend.month)}</strong> (${window.AppUtils.formatCurrency(prevTotal)}), ${monthLabel} is <strong class="${diffAmt >= 0 ? "text-danger" : "text-success"}">${diffAmt >= 0 ? "↑ Up" : "↓ Down"} by ${window.AppUtils.formatCurrency(Math.abs(diffAmt))} (${diffPct}%)</strong>.`
                    : `Showing complete spend overview for <strong>${window.AppUtils.escapeHtml(monthLabel)}</strong> (${allMonthExpenses.length} entries across Weeks 1–4).`
                }
              </div>
            </div>
          </div>
        </div>

        <!-- B. Visual Share Bars: Top Categories % & Owner/Staff % -->
        <div class="row g-2 mb-3">
          <div class="col-12 col-lg-7">
            <div class="glass-inset p-3 h-100">
              <div class="fw-bold small mb-2"><i class="bi bi-pie-chart-fill text-accent me-1"></i>Where Money Went (% Breakdown)</div>
              ${
                catSorted.length === 0
                  ? `<div class="small text-muted">No monetary expense categories in this view.</div>`
                  : catSorted
                      .slice(0, 7)
                      .map(([cat, amt]) => {
                        const pct = totalSpend > 0 ? Math.max(2, Math.round((amt / totalSpend) * 100)) : 0;
                        return `
                          <div class="mb-2">
                            <div class="d-flex justify-content-between align-items-center" style="font-size:12px;">
                              <span class="fw-semibold">${window.AppUtils.escapeHtml(cat)}</span>
                              <span class="mono-num"><strong>${window.AppUtils.formatCurrency(amt)}</strong> <span class="text-muted">(${pct}%)</span></span>
                            </div>
                            <div class="progress rounded-pill mt-1" style="height:6px;background:rgba(15,23,42,0.08);">
                              <div class="progress-bar bg-success" style="width:${pct}%"></div>
                            </div>
                          </div>
                        `;
                      })
                      .join("")
              }
            </div>
          </div>

          <div class="col-12 col-lg-5">
            <div class="glass-inset p-3 h-100">
              <div class="fw-bold small mb-2"><i class="bi bi-person-check-fill text-primary me-1"></i>Owner / Staff Contribution Share</div>
              ${
                subSorted.length === 0
                  ? `<div class="small text-muted">No owner spend breakdown available yet.</div>`
                  : subSorted
                      .map(([who, amt]) => {
                        const pct = totalSpend > 0 ? Math.max(2, Math.round((amt / totalSpend) * 100)) : 0;
                        const cnt = filtered.filter((e) => (e.submitted_by || "Staff") === who && Number(e.total_amount || 0) > 0).length;
                        return `
                          <div class="mb-2">
                            <div class="d-flex justify-content-between align-items-center" style="font-size:12px;">
                              <span class="fw-bold">${window.AppUtils.escapeHtml(who)} <span class="text-muted fw-normal">(${cnt})</span></span>
                              <span class="mono-num text-primary fw-bold">${window.AppUtils.formatCurrency(amt)} (${pct}%)</span>
                            </div>
                            <div class="progress rounded-pill mt-1" style="height:6px;background:rgba(15,23,42,0.08);">
                              <div class="progress-bar bg-primary" style="width:${pct}%"></div>
                            </div>
                          </div>
                        `;
                      })
                      .join("")
              }

              <hr class="my-2 border-secondary-subtle" />
              <div class="fw-bold small mb-1"><i class="bi bi-journal-check text-accent me-1"></i>Quick Understanding Notes</div>
              <ul class="ps-3 mb-0 small text-secondary">
                ${takeaways.map((t) => `<li class="mb-1">${window.AppUtils.escapeHtml(t)}</li>`).join("")}
              </ul>
            </div>
          </div>
        </div>

        <!-- C. Monthly Utility Bills & Uploaded Receipts Gallery (All Bills & Receipts) -->
        <div class="glass-inset p-3">
          <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-2">
            <div>
              <div class="fw-bold small"><i class="bi bi-images text-primary me-1"></i>Monthly Bills &amp; Receipts Gallery (${allMonthBills.length})</div>
              <div class="text-muted" style="font-size:11px;">All uploaded bill images (Electricity, Water, Wi-Fi, Gas, Other Bills) for ${window.AppUtils.escapeHtml(monthLabel)}</div>
            </div>
            ${
              billTypes.length > 0
                ? `<div class="d-flex flex-wrap gap-1">
                    <button type="button" class="btn btn-sm ${this.billGalleryFilter === "all" ? "btn-glass-emerald" : "btn-glass-soft"} py-0 px-2 exp-bill-gal-filter" data-btype="all" style="font-size:10px;">All (${allMonthBills.length})</button>
                    ${billTypes
                      .map(
                        (bt) => `<button type="button" class="btn btn-sm ${this.billGalleryFilter === bt ? "btn-glass-emerald" : "btn-glass-soft"} py-0 px-2 exp-bill-gal-filter" data-btype="${window.AppUtils.escapeHtml(bt)}" style="font-size:10px;">${window.AppUtils.escapeHtml(bt)}</button>`
                      )
                      .join("")}
                  </div>`
                : ""
            }
          </div>

          ${
            visibleGalleryBills.length === 0
              ? `<div class="text-center text-muted small py-3">
                  No bill photos uploaded yet for ${window.AppUtils.escapeHtml(monthLabel)}. Admin can add via <strong>Add Expense &rarr; All Bills &amp; Receipts</strong>.
                </div>`
              : (() => {
                  const galLimit = window.AppState.billGalleryLimit || 4;
                  const shownGalleryBills = visibleGalleryBills.slice(0, galLimit);
                  return `
                    <div class="row g-2">
                      ${shownGalleryBills
                        .map((b) => {
                          const isPdf = window.AppUtils.isPdfUrl(b.url);
                          return `
                            <div class="col-6 col-sm-4 col-lg-3">
                              <div class="doc-thumb-card p-2 h-100 d-flex flex-column justify-content-between">
                                <div>
                                  <div class="d-flex justify-content-between align-items-center mb-1">
                                    <span class="pill-badge pill-amber" style="font-size:9px;padding:2px 6px;">${window.AppUtils.escapeHtml(b.label)}</span>
                                    <span class="text-muted" style="font-size:9px;">W${b.item.week_number}</span>
                                  </div>
                                  ${
                                    isPdf
                                      ? `<div class="rounded-3 bg-light text-center py-4 mb-2 border"><i class="bi bi-file-earmark-pdf-fill text-danger fs-2"></i><div style="font-size:10px;" class="fw-bold text-secondary mt-1">${isAdmin ? "PDF Bill" : "PDF (Admin Only)"}</div></div>`
                                      : `<img src="${window.AppUtils.escapeHtml(window.AppUtils.getPreviewUrl(b.url))}" alt="${window.AppUtils.escapeHtml(b.label)}" class="doc-preview-frame rounded-3 mb-2" style="height:110px;cursor:pointer;" data-exp-card="${b.item.id}" onerror="this.src='/assets/logo.svg'" />`
                                  }
                                </div>
                                <div class="d-flex justify-content-between align-items-center" style="font-size:10px;">
                                  <span class="fw-bold text-truncate">${window.AppUtils.escapeHtml(b.item.submitted_by || "Staff")}</span>
                                  <button type="button" class="btn btn-sm btn-link p-0 fw-bold text-primary text-decoration-none exp-bill-open-btn" data-id="${b.item.id}" style="font-size:10px;">View</button>
                                </div>
                              </div>
                            </div>
                          `;
                        })
                        .join("")}
                    </div>
                    ${
                      visibleGalleryBills.length > 4
                        ? `<div class="d-flex align-items-center justify-content-center gap-2 flex-wrap mt-3">
                            <span class="small text-secondary me-1">Showing ${shownGalleryBills.length} of ${visibleGalleryBills.length} bills</span>
                            ${shownGalleryBills.length < visibleGalleryBills.length ? `<button type="button" id="billGalMoreBtn" class="btn btn-glass-soft btn-sm px-3 py-1"><i class="bi bi-chevron-down me-1"></i>Show More (${visibleGalleryBills.length - shownGalleryBills.length} left)</button>` : ""}
                            ${shownGalleryBills.length < visibleGalleryBills.length ? `<button type="button" id="billGalAllBtn" class="btn btn-glass-soft btn-sm px-3 py-1">Show All (${visibleGalleryBills.length})</button>` : ""}
                            ${galLimit > 4 ? `<button type="button" id="billGalLessBtn" class="btn btn-glass-soft btn-sm px-3 py-1"><i class="bi bi-chevron-up me-1"></i>Show Less</button>` : ""}
                          </div>`
                        : ""
                    }
                  `;
                })()
          }
        </div>
      </section>
    `;
  },

  /* ========================================================================
     BOTTOM SECTION 2: DETAILED TWO-MONTH COMPARISON (FOR CLIENT & ADMIN)
     ======================================================================== */

  renderTwoMonthComparisonWrapper() {
    return `
      <section class="glass-card p-3 p-sm-4 mt-3 mb-3 border border-success-subtle">
        <div id="expCompareContainer">
          ${this.buildComparisonInnerHtml()}
        </div>
      </section>
    `;
  },

  async ensureCompareMonthsLoaded() {
    const mA = window.AppState.compareMonthA || window.AppState.month;
    const mB = window.AppState.compareMonthB || (mA === "2026-12" ? "2027-01" : "2026-12");
    const needed = Array.from(new Set([mA, mB])).filter(
      (m) => m && !Object.prototype.hasOwnProperty.call(this.monthCompareCache, m) && !this.compareLoadingMonths.has(m)
    );
    if (needed.length === 0) return;

    for (const m of needed) {
      this.compareLoadingMonths.add(m);
    }

    try {
      await Promise.all(
        needed.map(async (m) => {
          try {
            const res = await window.apiFetch(`/api/expenses?month=${encodeURIComponent(m)}`);
            this.monthCompareCache[m] = res?.expenses || [];
          } catch {
            this.monthCompareCache[m] = [];
          } finally {
            this.compareLoadingMonths.delete(m);
          }
        })
      );
      const wrap = document.getElementById("expCompareContainer");
      if (wrap) {
        wrap.innerHTML = this.buildComparisonInnerHtml();
        this.bindComparisonEvents();
      }
    } catch {
      for (const m of needed) this.compareLoadingMonths.delete(m);
    }
  },

  computeMonthStats(entries) {
    const list = entries || [];
    const weeks = [1, 2, 3, 4].map((w) => {
      const wItems = list.filter((e) => Number(e.week_number || 1) === w);
      return {
        week: w,
        total: wItems.reduce((s, e) => s + Number(e.total_amount || 0), 0),
        count: wItems.length,
      };
    });

    const types = {
      "Monthly Expense": { total: 0, count: 0 },
      "Daily Expense": { total: 0, count: 0 },
      "All Bills & Receipts": { total: 0, count: 0, filesCount: 0 },
    };
    const categories = {};
    const owners = {};
    let totalAmount = 0;
    let billsCount = 0;

    for (const e of list) {
      const amt = Number(e.total_amount || 0);
      totalAmount += amt;

      const fType = this.normalizeFrequency(e.expense_frequency);
      if (types[fType]) {
        types[fType].total += amt;
        types[fType].count += 1;
      }

      const bList = this.getEntryBillsList(e);
      billsCount += bList.length;
      if (fType === "All Bills & Receipts") {
        types["All Bills & Receipts"].filesCount += bList.length;
      }

      const who = String(e.submitted_by || "Staff").trim() || "Staff";
      if (!owners[who]) owners[who] = { total: 0, count: 0, billEntries: 0 };
      owners[who].total += amt;
      if (amt > 0) owners[who].count += 1;
      else owners[who].billEntries += 1;

      for (const [k, v] of Object.entries(e.category_amounts || {})) {
        const val = Number(v || 0);
        if (val > 0) {
          if (!categories[k]) categories[k] = { total: 0, count: 0 };
          categories[k].total += val;
          categories[k].count += 1;
        }
      }
    }

    let peakWeek = 1;
    let peakVal = weeks[0]?.total || 0;
    for (const w of weeks) {
      if (w.total > peakVal) {
        peakVal = w.total;
        peakWeek = w.week;
      }
    }

    return { totalAmount, entryCount: list.length, billsCount, weeks, peakWeek, peakVal, types, categories, owners };
  },

  buildComparisonInnerHtml() {
    const mA = window.AppState.compareMonthA || window.AppState.month;
    const mB = window.AppState.compareMonthB || (mA === "2026-12" ? "2027-01" : "2026-12");
    const labelA = window.AppUtils.getMonthLabel(mA);
    const labelB = window.AppUtils.getMonthLabel(mB);
    const shortA = window.AppConfig.MONTH_OPTIONS.find((m) => m.value === mA)?.short || mA;
    const shortB = window.AppConfig.MONTH_OPTIONS.find((m) => m.value === mB)?.short || mB;

    const isLoadingA = this.compareLoadingMonths.has(mA) || !Object.prototype.hasOwnProperty.call(this.monthCompareCache, mA);
    const isLoadingB = this.compareLoadingMonths.has(mB) || !Object.prototype.hasOwnProperty.call(this.monthCompareCache, mB);
    const entriesA = this.monthCompareCache[mA] || [];
    const entriesB = this.monthCompareCache[mB] || [];

    const statsA = this.computeMonthStats(entriesA);
    const statsB = this.computeMonthStats(entriesB);

    const diffTotal = statsB.totalAmount - statsA.totalAmount;
    const diffPct =
      statsA.totalAmount > 0
        ? Math.round((Math.abs(diffTotal) / statsA.totalAmount) * 100)
        : statsB.totalAmount > 0
        ? 100
        : 0;

    const renderDiffBadge = (aVal, bVal, invertGood = true) => {
      const d = bVal - aVal;
      if (Math.abs(d) < 0.01) return `<span class="text-muted fw-semibold">₹0 (Same)</span>`;
      const isUp = d > 0;
      const cls = invertGood ? (isUp ? "text-danger" : "text-success") : isUp ? "text-success" : "text-danger";
      const pct = aVal > 0 ? ` (${Math.round((Math.abs(d) / aVal) * 100)}%)` : "";
      return `<span class="fw-bold mono-num ${cls}">${isUp ? "+" : "−"}${window.AppUtils.formatCurrency(Math.abs(d))}${pct}</span>`;
    };

    // Categories union across Month A and Month B
    const allCatNames = Array.from(new Set([...Object.keys(statsA.categories), ...Object.keys(statsB.categories)]));
    const catCompareRows = allCatNames
      .map((cat) => {
        const a = statsA.categories[cat]?.total || 0;
        const b = statsB.categories[cat]?.total || 0;
        return { cat, a, b, diff: b - a, maxVal: Math.max(a, b) };
      })
      .sort((x, y) => y.maxVal - x.maxVal);

    const catLimit = window.AppState.compareCatLimit || 8;
    const shownCatRows = catCompareRows.slice(0, catLimit);

    // Owners union across Month A and Month B
    const allOwnerNames = Array.from(new Set([...Object.keys(statsA.owners), ...Object.keys(statsB.owners)]));
    const ownerCompareRows = allOwnerNames
      .map((who) => ({
        who,
        a: statsA.owners[who]?.total || 0,
        aCnt: (statsA.owners[who]?.count || 0) + (statsA.owners[who]?.billEntries || 0),
        b: statsB.owners[who]?.total || 0,
        bCnt: (statsB.owners[who]?.count || 0) + (statsB.owners[who]?.billEntries || 0),
      }))
      .sort((x, y) => Math.max(y.a, y.b) - Math.max(x.a, x.b));

    // Plain Takeaways between Month A & Month B
    const biggestIncrease = [...catCompareRows].filter((c) => c.diff > 0).sort((x, y) => y.diff - x.diff)[0];
    const biggestSaving = [...catCompareRows].filter((c) => c.diff < 0).sort((x, y) => x.diff - y.diff)[0];
    const weekChanges = [0, 1, 2, 3].map((i) => ({
      week: i + 1,
      diff: statsB.weeks[i].total - statsA.weeks[i].total,
    }));
    const topWeekShift = [...weekChanges].sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff))[0];

    return `
      <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-3 pb-2 border-bottom border-secondary-subtle">
        <div>
          <h3 class="h6 fw-bold mb-0"><i class="bi bi-arrow-left-right text-accent me-1"></i>Two-Month Detailed Expense Comparison</h3>
          <div class="text-secondary" style="font-size:11px;">Pick any 2 months to compare Monthly, Weekly (W1–W4), Categories, Bills &amp; Owners side-by-side</div>
        </div>
        <span class="pill-badge pill-emerald" style="font-size:10px;">${window.AppUtils.escapeHtml(shortA)} vs ${window.AppUtils.escapeHtml(shortB)}</span>
      </div>

      <!-- Month A vs Month B Selector Strip -->
      <div class="glass-inset p-3 mb-3">
        <div class="row g-2 align-items-end">
          <div class="col-12 col-sm-5">
            <label class="form-label mb-1 fw-bold" style="font-size:11px;">Month A (First Month)</label>
            <select id="cmpMonthASelect" class="form-select form-select-sm glass-input">
              ${window.AppConfig.MONTH_OPTIONS.map(
                (m) => `<option value="${m.value}" ${mA === m.value ? "selected" : ""}>${m.label}</option>`
              ).join("")}
            </select>
          </div>
          <div class="col-12 col-sm-2 text-center">
            <button type="button" id="swapCompareMonthsBtn" class="btn btn-glass-dark btn-sm w-100" title="Swap Month A & Month B">
              <i class="bi bi-arrow-left-right me-1"></i>Swap
            </button>
          </div>
          <div class="col-12 col-sm-5">
            <label class="form-label mb-1 fw-bold" style="font-size:11px;">Month B (Compare With)</label>
            <select id="cmpMonthBSelect" class="form-select form-select-sm glass-input">
              ${window.AppConfig.MONTH_OPTIONS.map(
                (m) => `<option value="${m.value}" ${mB === m.value ? "selected" : ""}>${m.label}</option>`
              ).join("")}
            </select>
          </div>
        </div>

        <div class="d-flex align-items-center gap-1 flex-wrap mt-2 pt-2 border-top border-secondary-subtle">
          <span class="text-muted me-1" style="font-size:10px;font-weight:700;">Quick Compare:</span>
          <button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 cmp-preset-btn" data-ma="2026-12" data-mb="2027-01" style="font-size:10px;">Dec 2026 vs Jan 2027</button>
          <button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 cmp-preset-btn" data-ma="${window.AppState.month}" data-mb="${window.AppState.month === "2026-12" ? "2027-01" : "2026-12"}" style="font-size:10px;">Current vs Reference</button>
        </div>
      </div>

      ${
        isLoadingA || isLoadingB
          ? `<div class="text-center py-4 small text-secondary"><span class="spinner-border spinner-border-sm me-2"></span>Loading comparison data for ${window.AppUtils.escapeHtml(labelA)} &amp; ${window.AppUtils.escapeHtml(labelB)}...</div>`
          : `
          <!-- 1. Hero Comparison Summary Cards -->
          <div class="kpi-grid mb-3">
            <div class="glass-inset p-3">
              <div class="text-muted fw-bold" style="font-size:10px;">MONTH A: ${window.AppUtils.escapeHtml(shortA.toUpperCase())}</div>
              <div class="fs-5 fw-bold mono-num text-primary mt-1">${window.AppUtils.formatCurrency(statsA.totalAmount)}</div>
              <div class="text-secondary" style="font-size:11px;">${statsA.entryCount} entries • ${statsA.billsCount} bill(s)</div>
            </div>
            <div class="glass-inset p-3">
              <div class="text-muted fw-bold" style="font-size:10px;">MONTH B: ${window.AppUtils.escapeHtml(shortB.toUpperCase())}</div>
              <div class="fs-5 fw-bold mono-num text-accent mt-1">${window.AppUtils.formatCurrency(statsB.totalAmount)}</div>
              <div class="text-secondary" style="font-size:11px;">${statsB.entryCount} entries • ${statsB.billsCount} bill(s)</div>
            </div>
            <div class="glass-inset p-3">
              <div class="text-muted fw-bold" style="font-size:10px;">NET DIFFERENCE (${window.AppUtils.escapeHtml(shortB)} − ${window.AppUtils.escapeHtml(shortA)})</div>
              <div class="fs-5 fw-bold mono-num mt-1 ${diffTotal === 0 ? "text-secondary" : diffTotal > 0 ? "text-danger" : "text-success"}">
                ${diffTotal === 0 ? "₹0" : `${diffTotal > 0 ? "+" : "−"}${window.AppUtils.formatCurrency(Math.abs(diffTotal))}`}
              </div>
              <div class="text-secondary" style="font-size:11px;">
                ${diffTotal === 0 ? "Exact same spend" : diffTotal > 0 ? `↑ ${diffPct}% Higher spend` : `↓ ${diffPct}% Lower (Saved)`}
              </div>
            </div>
            <div class="glass-inset p-3">
              <div class="text-muted fw-bold" style="font-size:10px;">HIGHEST SPEND WEEK</div>
              <div class="fw-bold mono-num mt-1" style="font-size:13px;">A: W${statsA.peakWeek} (${window.AppUtils.formatCurrency(statsA.peakVal)})</div>
              <div class="text-secondary mono-num" style="font-size:12px;">B: W${statsB.peakWeek} (${window.AppUtils.formatCurrency(statsB.peakVal)})</div>
            </div>
          </div>

          <!-- 2. Week-by-Week & Type Breakdown Side-by-Side Tables -->
          <div class="row g-2 mb-3">
            <div class="col-12 col-lg-7">
              <div class="glass-inset p-3 h-100">
                <div class="fw-bold small mb-2"><i class="bi bi-calendar3-week text-primary me-1"></i>Week-wise Comparison (Week 1 to Week 4)</div>
                <div class="quick-table-wrap">
                  <table class="quick-table">
                    <thead>
                      <tr>
                        <th>Period</th>
                        <th>${window.AppUtils.escapeHtml(shortA)}</th>
                        <th>${window.AppUtils.escapeHtml(shortB)}</th>
                        <th class="text-end">Difference</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${[0, 1, 2, 3]
                        .map((i) => {
                          const wA = statsA.weeks[i];
                          const wB = statsB.weeks[i];
                          return `
                            <tr>
                              <td class="fw-bold text-nowrap">Week ${i + 1} <span class="text-muted fw-normal" style="font-size:10px;">(${i === 0 ? "1–7" : i === 1 ? "8–14" : i === 2 ? "15–21" : "22+"})</span></td>
                              <td class="mono-num">${window.AppUtils.formatCurrency(wA.total)} <span class="text-muted" style="font-size:10px;">(${wA.count})</span></td>
                              <td class="mono-num">${window.AppUtils.formatCurrency(wB.total)} <span class="text-muted" style="font-size:10px;">(${wB.count})</span></td>
                              <td class="text-end text-nowrap">${renderDiffBadge(wA.total, wB.total)}</td>
                            </tr>
                          `;
                        })
                        .join("")}
                      <tr class="fw-bold">
                        <td>Total</td>
                        <td class="mono-num text-primary">${window.AppUtils.formatCurrency(statsA.totalAmount)}</td>
                        <td class="mono-num text-accent">${window.AppUtils.formatCurrency(statsB.totalAmount)}</td>
                        <td class="text-end text-nowrap">${renderDiffBadge(statsA.totalAmount, statsB.totalAmount)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div class="col-12 col-lg-5">
              <div class="glass-inset p-3 h-100">
                <div class="fw-bold small mb-2"><i class="bi bi-layers-fill text-accent me-1"></i>Expense Type &amp; Bills Comparison</div>
                <div class="quick-table-wrap">
                  <table class="quick-table">
                    <thead>
                      <tr>
                        <th>Type</th>
                        <th>${window.AppUtils.escapeHtml(shortA)}</th>
                        <th>${window.AppUtils.escapeHtml(shortB)}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td class="fw-semibold">Monthly Fixed</td>
                        <td class="mono-num">${window.AppUtils.formatCurrency(statsA.types["Monthly Expense"].total)} <span class="text-muted" style="font-size:10px;">(${statsA.types["Monthly Expense"].count})</span></td>
                        <td class="mono-num">${window.AppUtils.formatCurrency(statsB.types["Monthly Expense"].total)} <span class="text-muted" style="font-size:10px;">(${statsB.types["Monthly Expense"].count})</span></td>
                      </tr>
                      <tr>
                        <td class="fw-semibold">Daily Running</td>
                        <td class="mono-num">${window.AppUtils.formatCurrency(statsA.types["Daily Expense"].total)} <span class="text-muted" style="font-size:10px;">(${statsA.types["Daily Expense"].count})</span></td>
                        <td class="mono-num">${window.AppUtils.formatCurrency(statsB.types["Daily Expense"].total)} <span class="text-muted" style="font-size:10px;">(${statsB.types["Daily Expense"].count})</span></td>
                      </tr>
                      <tr>
                        <td class="fw-semibold">Uploaded Bills</td>
                        <td class="mono-num">${statsA.billsCount} file(s)</td>
                        <td class="mono-num">${statsB.billsCount} file(s)</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <hr class="my-2 border-secondary-subtle" />
                <div class="fw-bold small mb-1"><i class="bi bi-clipboard2-pulse text-warning me-1"></i>Comparison Notes</div>
                <ul class="ps-3 mb-0 small text-secondary">
                  ${
                    biggestIncrease
                      ? `<li class="mb-1"><strong>Highest Increase:</strong> ${window.AppUtils.escapeHtml(biggestIncrease.cat)} went up by +${window.AppUtils.formatCurrency(biggestIncrease.diff)}.</li>`
                      : ""
                  }
                  ${
                    biggestSaving
                      ? `<li class="mb-1"><strong>Biggest Saving:</strong> ${window.AppUtils.escapeHtml(biggestSaving.cat)} dropped by ${window.AppUtils.formatCurrency(Math.abs(biggestSaving.diff))}.</li>`
                      : ""
                  }
                  ${
                    topWeekShift && Math.abs(topWeekShift.diff) > 0
                      ? `<li><strong>Biggest Weekly Shift:</strong> Week ${topWeekShift.week} changed by ${topWeekShift.diff > 0 ? "+" : "−"}${window.AppUtils.formatCurrency(Math.abs(topWeekShift.diff))}.</li>`
                      : `<li>Select any 2 months with records to compare item-level trends.</li>`
                  }
                </ul>
              </div>
            </div>
          </div>

          <!-- 3. Detailed Category-wise + Owners/Staff Comparison -->
          <div class="row g-2">
            <div class="col-12 col-lg-7">
              <div class="glass-inset p-3 h-100">
                <div class="d-flex align-items-center justify-content-between mb-2">
                  <span class="fw-bold small"><i class="bi bi-tags-fill text-accent me-1"></i>Category-by-Category Comparison (${catCompareRows.length})</span>
                </div>
                ${
                  catCompareRows.length === 0
                    ? `<div class="small text-muted py-2">No expense categories recorded in ${window.AppUtils.escapeHtml(labelA)} or ${window.AppUtils.escapeHtml(labelB)}.</div>`
                    : `<div class="quick-table-wrap">
                        <table class="quick-table">
                          <thead>
                            <tr>
                              <th>Category</th>
                              <th>${window.AppUtils.escapeHtml(shortA)}</th>
                              <th>${window.AppUtils.escapeHtml(shortB)}</th>
                              <th class="text-end">Change</th>
                            </tr>
                          </thead>
                          <tbody>
                            ${shownCatRows
                              .map(
                                (r) => `
                              <tr>
                                <td class="fw-semibold">${window.AppUtils.escapeHtml(r.cat)}</td>
                                <td class="mono-num">${r.a > 0 ? window.AppUtils.formatCurrency(r.a) : "-"}</td>
                                <td class="mono-num">${r.b > 0 ? window.AppUtils.formatCurrency(r.b) : "-"}</td>
                                <td class="text-end text-nowrap">${renderDiffBadge(r.a, r.b)}</td>
                              </tr>
                            `
                              )
                              .join("")}
                          </tbody>
                        </table>
                      </div>
                      ${
                        catCompareRows.length > 8
                          ? `<div class="d-flex justify-content-center gap-2 mt-2">
                              ${shownCatRows.length < catCompareRows.length ? `<button type="button" id="cmpCatMoreBtn" class="btn btn-glass-soft btn-sm py-0 px-3" style="font-size:11px;">Show More (${catCompareRows.length - shownCatRows.length} left)</button>` : ""}
                              ${catLimit > 8 ? `<button type="button" id="cmpCatLessBtn" class="btn btn-glass-soft btn-sm py-0 px-3" style="font-size:11px;">Show Less</button>` : ""}
                            </div>`
                          : ""
                      }`
                }
              </div>
            </div>

            <div class="col-12 col-lg-5">
              <div class="glass-inset p-3 h-100">
                <div class="fw-bold small mb-2"><i class="bi bi-people-fill text-primary me-1"></i>Owners / Staff Comparison (${ownerCompareRows.length})</div>
                ${
                  ownerCompareRows.length === 0
                    ? `<div class="small text-muted py-2">No submissions found in either month.</div>`
                    : `<div class="quick-table-wrap">
                        <table class="quick-table">
                          <thead>
                            <tr>
                              <th>Owner / Staff</th>
                              <th>${window.AppUtils.escapeHtml(shortA)}</th>
                              <th>${window.AppUtils.escapeHtml(shortB)}</th>
                              <th class="text-end">Diff</th>
                            </tr>
                          </thead>
                          <tbody>
                            ${ownerCompareRows
                              .map(
                                (ow) => `
                              <tr>
                                <td class="fw-bold">${window.AppUtils.escapeHtml(ow.who)}</td>
                                <td class="mono-num">${ow.a > 0 ? window.AppUtils.formatCurrency(ow.a) : "-"} <span class="text-muted" style="font-size:10px;">(${ow.aCnt})</span></td>
                                <td class="mono-num">${ow.b > 0 ? window.AppUtils.formatCurrency(ow.b) : "-"} <span class="text-muted" style="font-size:10px;">(${ow.bCnt})</span></td>
                                <td class="text-end text-nowrap">${renderDiffBadge(ow.a, ow.b)}</td>
                              </tr>
                            `
                              )
                              .join("")}
                          </tbody>
                        </table>
                      </div>`
                }
              </div>
            </div>
          </div>
        `
      }
    `;
  },

  bindComparisonEvents() {
    const refreshCompare = () => {
      const wrap = document.getElementById("expCompareContainer");
      if (wrap) {
        wrap.innerHTML = this.buildComparisonInnerHtml();
        this.bindComparisonEvents();
      }
      this.ensureCompareMonthsLoaded();
    };

    document.getElementById("cmpMonthASelect")?.addEventListener("change", (e) => {
      window.AppState.compareMonthA = e.target.value;
      window.AppState.compareCatLimit = 8;
      refreshCompare();
    });
    document.getElementById("cmpMonthBSelect")?.addEventListener("change", (e) => {
      window.AppState.compareMonthB = e.target.value;
      window.AppState.compareCatLimit = 8;
      refreshCompare();
    });
    document.getElementById("swapCompareMonthsBtn")?.addEventListener("click", () => {
      const a = window.AppState.compareMonthA;
      const b = window.AppState.compareMonthB;
      window.AppState.compareMonthA = b;
      window.AppState.compareMonthB = a;
      refreshCompare();
    });
    document.querySelectorAll(".cmp-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AppState.compareMonthA = btn.dataset.ma;
        window.AppState.compareMonthB = btn.dataset.mb;
        window.AppState.compareCatLimit = 8;
        refreshCompare();
      });
    });
    document.getElementById("cmpCatMoreBtn")?.addEventListener("click", () => {
      window.AppState.compareCatLimit = (window.AppState.compareCatLimit || 8) + 12;
      refreshCompare();
    });
    document.getElementById("cmpCatLessBtn")?.addEventListener("click", () => {
      window.AppState.compareCatLimit = 8;
      refreshCompare();
    });
  },

  renderExpenseCard(item, isAdmin) {
    const cats = Object.entries(item.category_amounts || {}).filter(([, v]) => Number(v) > 0);
    const bills = this.getEntryBillsList(item);
    const displayFreq = this.normalizeFrequency(item.expense_frequency);
    const isBillOnly = Number(item.total_amount || 0) === 0 && bills.length > 0;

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
            ${
              isBillOnly
                ? `<span class="pill-badge pill-emerald" style="font-size:11px;"><i class="bi bi-images"></i> ${bills.length} Bill${bills.length === 1 ? "" : "s"}</span>`
                : `<div class="fs-5 fw-bold mono-num text-accent">${window.AppUtils.formatCurrency(item.total_amount)}</div>`
            }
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
            ${
              isBillOnly
                ? bills
                    .map(
                      (b) => `
                  <span class="glass-inset px-2 py-1" style="font-size:11px;">
                    <i class="bi bi-paperclip text-primary"></i> ${window.AppUtils.escapeHtml(b.label)}
                  </span>
                `
                    )
                    .join("")
                : ""
            }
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
      <div class="glass-card overflow-hidden mb-3">
        <div class="quick-table-wrap">
          <table class="quick-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Date</th>
                <th>Wk</th>
                <th>Name</th>
                <th>Type</th>
                <th>Items / Bills</th>
                <th>Total</th>
                <th class="text-end">Action</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map((item, idx) => {
                  const bills = this.getEntryBillsList(item);
                  const isBillOnly = Number(item.total_amount || 0) === 0 && bills.length > 0;
                  const summary = isBillOnly
                    ? bills.map((b) => b.label).join(", ")
                    : Object.entries(item.category_amounts || {})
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
                      <td class="fw-bold text-accent mono-num">
                        ${isBillOnly ? `${bills.length} Bill(s)` : window.AppUtils.formatCurrency(item.total_amount)}
                      </td>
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

    document.querySelectorAll(".exp-bill-gal-filter").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.billGalleryFilter = btn.dataset.btype || "all";
        window.AppState.billGalleryLimit = 4;
        rerender();
      });
    });

    document.getElementById("expCardsMoreBtn")?.addEventListener("click", () => {
      window.AppState.expenseCardLimit = (window.AppState.expenseCardLimit || 6) + 12;
      rerender();
    });
    document.getElementById("expCardsAllBtn")?.addEventListener("click", () => {
      window.AppState.expenseCardLimit = 9999;
      rerender();
    });
    document.getElementById("expCardsLessBtn")?.addEventListener("click", () => {
      window.AppState.expenseCardLimit = 6;
      rerender();
    });

    document.getElementById("billGalMoreBtn")?.addEventListener("click", () => {
      window.AppState.billGalleryLimit = (window.AppState.billGalleryLimit || 4) + 8;
      rerender();
    });
    document.getElementById("billGalAllBtn")?.addEventListener("click", () => {
      window.AppState.billGalleryLimit = 9999;
      rerender();
    });
    document.getElementById("billGalLessBtn")?.addEventListener("click", () => {
      window.AppState.billGalleryLimit = 4;
      rerender();
    });

    this.bindComparisonEvents();

    document.querySelectorAll(".exp-bill-open-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const item = (window.AppState.expenses || []).find((x) => x.id === Number(btn.dataset.id));
        if (item) this.openDetailModal(item);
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
      this.billGalleryFilter = "all";
      window.AppState.expenseCardLimit = 6;
      window.AppState.billGalleryLimit = 4;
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
        const label =
          Number(item.total_amount || 0) > 0
            ? `₹${item.total_amount} expense by ${item.submitted_by}`
            : `${this.getEntryBillsList(item).length} uploaded bill(s) by ${item.submitted_by}`;
        if (!window.confirm(`Delete ${label}?`)) return;
        try {
          await window.apiFetch(`/api/expenses?id=${id}`, { method: "DELETE" });
          this.monthCompareCache = {};
          await window.AppMain.loadDashboard();
          await window.AppExport.syncMonthlyExpensePdfBackup(
            window.AppState.month,
            window.AppState.expenses || [],
            window.AppState.settings?.pg_name,
            "auto_delete"
          );
          this.render();
          window.AppNotifications.showToast("Entry Deleted", "Updated monthly reports & PDF backup.", "warning");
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
        `${item.submitted_by}`,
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
    const bills = this.getEntryBillsList(item);
    const displayFreq = this.normalizeFrequency(item.expense_frequency);

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-start justify-content-between gap-2 mb-3">
          <div>
            <h5 class="fw-bold mb-0">
              ${window.AppUtils.escapeHtml(item.submitted_by)}
              ${Number(item.total_amount || 0) > 0 ? ` — ${window.AppUtils.formatCurrency(item.total_amount)}` : ` — ${bills.length} Bill(s) Uploaded`}
            </h5>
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

        ${
          cats.length > 0
            ? `<div class="glass-card p-3 mb-3">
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
              </div>`
            : ""
        }

        ${
          bills.length > 0
            ? `<div class="glass-card p-3 mb-3">
                <div class="fw-bold small text-primary mb-2"><i class="bi bi-images me-1"></i>Uploaded Bills &amp; Receipts (${bills.length})</div>
                <div class="row g-2">
                  ${bills
                    .map((b) => {
                      const isPdf = window.AppUtils.isPdfUrl(b.url);
                      return `
                        <div class="col-12 col-sm-6">
                          <div class="glass-inset p-2">
                            <div class="small fw-bold mb-1">${window.AppUtils.escapeHtml(b.label)}</div>
                            ${
                              isPdf
                                ? isAdmin
                                  ? `<a href="${window.AppUtils.escapeHtml(b.url)}" target="_blank" class="btn btn-glass-soft btn-sm"><i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>Open PDF Receipt</a>`
                                  : `<div class="small text-muted">PDF Receipt attached (Admin only)</div>`
                                : `<a href="${window.AppUtils.escapeHtml(window.AppUtils.getPreviewUrl(b.url))}" target="_blank" title="Open Full Image">
                                    <img src="${window.AppUtils.escapeHtml(window.AppUtils.getPreviewUrl(b.url))}" class="img-fluid rounded-3" style="max-height:220px;width:100%;object-fit:cover;" onerror="this.src='/assets/logo.svg'" />
                                  </a>`
                            }
                          </div>
                        </div>
                      `;
                    })
                    .join("")}
                </div>
              </div>`
            : ""
        }

        ${
          isAdmin
            ? `<div class="d-flex gap-2">
                <button type="button" id="expDetailEditBtn" class="btn btn-glass-emerald btn-sm flex-grow-1 py-2">
                  <i class="bi bi-pencil-square me-1"></i>Edit Entry / Upload Bills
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
              <div class="small text-secondary">Add or remove columns &amp; Owners anytime — syncs automatically across devices.</div>
            </div>
            <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
          </div>

          <div class="glass-inset p-2 px-3 mb-3 d-flex align-items-center justify-content-between gap-2 flex-wrap">
            <span class="small fw-semibold"><i class="bi bi-link-45deg text-primary me-1"></i>Linked Google Form (Daily / Monthly / Bills)</span>
            <a href="${this.GOOGLE_FORM_URL}" target="_blank" class="btn btn-glass-dark btn-sm py-1 px-2" style="font-size:11px;">
              Open Google Form <i class="bi bi-box-arrow-up-right ms-1"></i>
            </a>
          </div>

          <div class="glass-card p-3 mb-3">
            <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2">
              <span class="fw-bold small text-accent">1. Customize Expense &amp; Bill Columns</span>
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
              <input type="text" id="schemaNewColInput" class="form-control glass-input" placeholder="New column name (e.g. Security / Diesel / Inverter Bill)" />
              <button type="button" id="schemaAddColBtn" class="btn btn-glass-emerald px-3">+ Add Column</button>
            </div>
          </div>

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
        if (!window.confirm("Restore default Daily, Monthly & All Bills columns?")) return;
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
          bill_files: {},
          receipt_url: "",
          notes: "",
        };

    // Numeric Rupee Input (Daily Expense & Monthly Expense)
    const buildNumericColHtml = (cat, amount) => `
      <div class="col-6 col-sm-4 exp-cat-box" data-cat-wrap="${window.AppUtils.escapeHtml(cat)}">
        <div class="d-flex align-items-center justify-content-between mb-1">
          <label class="form-label mb-0 text-truncate" title="${window.AppUtils.escapeHtml(cat)}" style="font-size:11px;font-weight:700;">${window.AppUtils.escapeHtml(cat)} (₹)</label>
          <button type="button" class="btn btn-sm p-0 border-0 bg-transparent text-danger exp-remove-col-btn" data-cat="${window.AppUtils.escapeHtml(cat)}" title="Remove column" style="font-size:11px;line-height:1;">
            <i class="bi bi-x-circle"></i>
          </button>
        </div>
        <input type="number" min="0" step="1" class="form-control form-control-sm glass-input exp-cat-input" data-cat="${window.AppUtils.escapeHtml(cat)}" value="${Number(amount || 0) || ""}" placeholder="0" />
      </div>
    `;

    // File / Image Upload Slot (For "All Bills & Receipts" — NO rupee amount inputs!)
    const buildBillUploadColHtml = (billLabel, existingUrl = "") => {
      const safeLabel = window.AppUtils.escapeHtml(billLabel);
      const safeUrl = window.AppUtils.escapeHtml(existingUrl || "");
      return `
        <div class="col-12 col-sm-6 exp-cat-box" data-cat-wrap="${safeLabel}">
          <div class="glass-card p-2">
            <div class="d-flex align-items-center justify-content-between mb-1">
              <label class="form-label mb-0 fw-bold" style="font-size:11px;"><i class="bi bi-image text-primary me-1"></i>${safeLabel}</label>
              <button type="button" class="btn btn-sm p-0 border-0 bg-transparent text-danger exp-remove-col-btn" data-cat="${safeLabel}" title="Remove bill slot" style="font-size:11px;line-height:1;">
                <i class="bi bi-x-circle"></i>
              </button>
            </div>
            <div class="input-group input-group-sm">
              <input type="text" class="form-control glass-input exp-bill-file-input" data-bill="${safeLabel}" value="${safeUrl}" placeholder="Upload image/PDF or paste URL" />
              <label class="btn btn-glass-dark mb-0" title="Upload Photo or PDF">
                <i class="bi bi-upload me-1"></i>File
                <input type="file" accept="image/*,.pdf" class="d-none exp-slot-file-picker" data-bill="${safeLabel}" />
              </label>
            </div>
          </div>
        </div>
      `;
    };

    const renderDynamicFieldsSection = (freq, currentAmounts = {}, currentBills = {}) => {
      const liveGroups = this.getCategoryGroups();
      const base = liveGroups[freq] || liveGroups["Daily Expense"] || [];

      if (freq === "All Bills & Receipts") {
        const mergedBills = Array.from(new Set([...base, ...Object.keys(currentBills || {})]));
        return `
          <div class="d-flex justify-content-between align-items-center mb-2">
            <span class="fw-bold small text-primary"><i class="bi bi-cloud-upload-fill me-1"></i>Upload Monthly Bills (Image / PDF Only — No Amount Required)</span>
          </div>
          <div id="ef_cat_grid" class="row g-2">
            ${mergedBills.map((bLabel) => buildBillUploadColHtml(bLabel, currentBills[bLabel] || "")).join("")}
          </div>
          <div class="mt-3 pt-2 border-top border-secondary-subtle">
            <div class="small fw-bold text-secondary mb-1">+ Add New Bill Upload Slot</div>
            <div class="row g-1">
              <div class="col-9">
                <input type="text" id="ef_new_col_name" class="form-control form-control-sm glass-input" placeholder="e.g. Generator Bill / Maintenance Receipt" />
              </div>
              <div class="col-3">
                <button type="button" id="ef_add_col_btn" class="btn btn-glass-dark btn-sm w-100">+ Add</button>
              </div>
            </div>
          </div>
        `;
      }

      const mergedCats = Array.from(new Set([...base, ...Object.keys(currentAmounts || {})]));
      return `
        <div class="d-flex justify-content-between align-items-center mb-2">
          <span class="fw-bold small text-accent">Enter Category Amounts (₹)</span>
          <span class="fw-bold mono-num" id="ef_live_total">Total: ₹0</span>
        </div>
        <div id="ef_cat_grid" class="row g-2">
          ${mergedCats.map((cat) => buildNumericColHtml(cat, currentAmounts[cat])).join("")}
        </div>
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
      `;
    };

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h5 class="fw-bold mb-0">${existing ? "Edit Entry" : "Add New Expense / Upload Bills"}</h5>
            <div class="small text-secondary">Daily &amp; Monthly (₹ Amounts) • All Bills &amp; Receipts (Images/PDFs Only)</div>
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
            <label class="form-label small fw-bold mb-1">Expense Frequency *</label>
            <select id="ef_freq" class="form-select form-select-sm glass-input">
              ${Object.keys(groups)
                .map(
                  (freq) => `<option value="${freq}" ${eData.expense_frequency === freq ? "selected" : ""}>${freq}</option>`
                )
                .join("")}
            </select>
          </div>

          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Date *</label>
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
            <label class="form-label small fw-bold mb-1">Your Name (Owner / Staff) *</label>
            <input type="text" id="ef_name" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(eData.submitted_by || "")}" placeholder="e.g. Vishal / Rachit / Dev" required />
          </div>
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Email Address</label>
            <input type="email" id="ef_email" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(eData.email || "")}" placeholder="name@gmail.com" />
          </div>

          <div class="col-12 mt-2">
            <div id="ef_dynamic_wrap" class="glass-inset p-3">
              ${renderDynamicFieldsSection(eData.expense_frequency, eData.category_amounts, eData.bill_files)}
            </div>
          </div>

          <div class="col-12 col-sm-6" id="ef_single_receipt_wrap" style="${eData.expense_frequency === "All Bills & Receipts" ? "display:none;" : ""}">
            <label class="form-label small fw-bold mb-1">Bill / Receipt (Image or PDF)</label>
            <div class="input-group input-group-sm">
              <input type="text" id="ef_receipt" class="form-control glass-input" value="${window.AppUtils.escapeHtml(eData.receipt_url || "")}" placeholder="Paste URL or upload" />
              <label class="btn btn-glass-soft mb-0">
                <i class="bi bi-upload"></i>
                <input type="file" id="ef_receipt_upload" accept="image/*,.pdf" class="d-none" />
              </label>
            </div>
          </div>
          <div class="col-12 col-sm-${eData.expense_frequency === "All Bills & Receipts" ? "12" : "6"}" id="ef_notes_wrap">
            <label class="form-label small fw-bold mb-1">Notes</label>
            <input type="text" id="ef_notes" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(eData.notes || "")}" placeholder="Optional note" />
          </div>

          <div class="col-12 mt-3">
            <button type="submit" id="saveExpenseBtn" class="btn btn-glass-emerald w-100 py-2">
              <i class="bi bi-check2-circle me-1"></i>${existing ? "Update & Sync Report" : "Save & Sync Report"}
            </button>
          </div>
        </form>
      </div>
    `);

    const uploadFileToStorage = async (file, onDoneUrl) => {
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
        onDoneUrl(res.url);
        window.AppNotifications.showToast("Uploaded!", `${file.name} attached.`, "success");
      } catch (err) {
        window.AppNotifications.showToast("Upload Failed", err.message, "danger");
      }
    };

    const updateLiveTotal = () => {
      let sum = 0;
      document.querySelectorAll(".exp-cat-input").forEach((inp) => {
        sum += Math.max(0, Number(inp.value || 0));
      });
      const el = document.getElementById("ef_live_total");
      if (el) el.textContent = `Total: ₹${sum.toLocaleString("en-IN")}`;
    };

    const bindDynamicControls = () => {
      document.querySelectorAll(".exp-cat-input").forEach((inp) => {
        inp.addEventListener("input", updateLiveTotal);
      });

      document.querySelectorAll(".exp-slot-file-picker").forEach((picker) => {
        picker.addEventListener("change", async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const targetLabel = picker.dataset.bill;
          await uploadFileToStorage(file, (url) => {
            const urlInp = Array.from(document.querySelectorAll(".exp-bill-file-input")).find(
              (el) => el.dataset.bill === targetLabel
            );
            if (urlInp) urlInp.value = url;
          });
        });
      });

      document.querySelectorAll(".exp-remove-col-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const catName = btn.dataset.cat;
          const activeType = document.getElementById("ef_freq").value;
          if (!window.confirm(`Remove "${catName}" from ${activeType}?`)) return;
          const next = this.getCategoryGroups();
          next[activeType] = (next[activeType] || []).filter((c) => c !== catName);
          await this.persistColumnsSchema(next);
          btn.closest(".exp-cat-box")?.remove();
          updateLiveTotal();
          window.AppNotifications.showToast("Removed", `"${catName}" removed from ${activeType}.`, "warning");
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

        if (activeType === "All Bills & Receipts") {
          const exists = Array.from(document.querySelectorAll(".exp-bill-file-input")).some(
            (i) => i.dataset.bill.toLowerCase() === colName.toLowerCase()
          );
          if (!exists) {
            document.getElementById("ef_cat_grid").insertAdjacentHTML("beforeend", buildBillUploadColHtml(colName, ""));
            bindDynamicControls();
          }
        } else {
          const existingInp = Array.from(document.querySelectorAll(".exp-cat-input")).find(
            (i) => i.dataset.cat.toLowerCase() === colName.toLowerCase()
          );
          if (existingInp) {
            if (colVal > 0) existingInp.value = colVal;
          } else {
            document.getElementById("ef_cat_grid").insertAdjacentHTML("beforeend", buildNumericColHtml(colName, colVal));
            bindDynamicControls();
          }
        }
        nameInp.value = "";
        if (valInp) valInp.value = "";
        updateLiveTotal();
        window.AppNotifications.showToast("Column Added", `"${colName}" saved to ${activeType}.`, "success");
      });

      updateLiveTotal();
    };
    bindDynamicControls();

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

    document.getElementById("ef_date")?.addEventListener("change", (e) => {
      const day = Number(String(e.target.value || "").split("-")[2] || 1);
      const wk = day <= 7 ? "1" : day <= 14 ? "2" : day <= 21 ? "3" : "4";
      document.getElementById("ef_week").value = wk;
    });

    document.getElementById("ef_freq")?.addEventListener("change", (e) => {
      const freq = e.target.value;
      const wrap = document.getElementById("ef_dynamic_wrap");
      const singleRec = document.getElementById("ef_single_receipt_wrap");
      const notesWrap = document.getElementById("ef_notes_wrap");

      if (wrap) {
        wrap.innerHTML = renderDynamicFieldsSection(freq, {}, {});
        bindDynamicControls();
      }
      if (singleRec && notesWrap) {
        if (freq === "All Bills & Receipts") {
          singleRec.style.display = "none";
          notesWrap.className = "col-12";
        } else {
          singleRec.style.display = "";
          notesWrap.className = "col-12 col-sm-6";
        }
      }
    });

    document.getElementById("ef_receipt_upload")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      await uploadFileToStorage(file, (url) => {
        document.getElementById("ef_receipt").value = url;
      });
    });

    document.getElementById("expenseEntryForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const freq = document.getElementById("ef_freq").value;
      const catAmounts = {};
      const billFiles = {};

      if (freq === "All Bills & Receipts") {
        document.querySelectorAll(".exp-bill-file-input").forEach((inp) => {
          const url = String(inp.value || "").trim();
          if (url) billFiles[inp.dataset.bill] = url;
        });
      } else {
        document.querySelectorAll(".exp-cat-input").forEach((inp) => {
          const val = Number(inp.value || 0);
          if (val > 0) catAmounts[inp.dataset.cat] = val;
        });
      }

      const submittedName = document.getElementById("ef_name").value.trim();
      const submittedEmail = document.getElementById("ef_email").value.trim();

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

      const firstBillUrl = Object.values(billFiles)[0] || "";
      const receiptUrl =
        freq === "All Bills & Receipts" ? firstBillUrl : document.getElementById("ef_receipt").value.trim();

      const payload = {
        ...(existing ? { id: existing.id } : {}),
        billing_month: document.getElementById("ef_month").value,
        expense_date: document.getElementById("ef_date").value,
        expense_timestamp: new Date(document.getElementById("ef_date").value + "T12:00:00").toISOString(),
        week_number: Number(document.getElementById("ef_week").value),
        expense_frequency: freq,
        submitted_by: submittedName,
        email: submittedEmail,
        category_amounts: catAmounts,
        bill_files: billFiles,
        receipt_url: receiptUrl,
        notes: document.getElementById("ef_notes").value.trim(),
      };

      try {
        await window.apiFetch("/api/expenses", {
          method: existing ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        });
        this.monthCompareCache = {};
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
        window.AppNotifications.showToast("Saved!", "Expense & Bills reports updated.", "success");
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
        <div class="d-flex align-items-start justify-content-between mb-3 gap-2">
          <div>
            <h5 class="fw-bold mb-0"><i class="bi bi-table text-accent me-2"></i>Paste Rows from Expense Sheet</h5>
            <div class="small text-secondary">Handles Daily/Monthly amounts, All Bills file links, repeated columns &amp; any number of owners automatically!</div>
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
          Tip: If you add or remove columns in Google Sheets, copy <strong>Row 1 Headers + Data Rows</strong> together. For <strong>All Bills &amp; Receipts</strong> rows, uploaded file URLs are automatically saved in the Bills Gallery!
        </div>
        <button type="button" id="importExpenseRowsBtn" class="btn btn-glass-emerald w-100 py-2">
          <i class="bi bi-cloud-upload-fill me-1"></i>Import Expense &amp; Bill Rows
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
        /timestamp|email address|expense frequency|your name|petrol|property rent|electricity bill/i.test(c)
      );

      const rows = [];

      if (hasHeader) {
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
          const billFiles = {};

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
            } else if (/^https?:\/\//i.test(valRaw)) {
              // File URL (Bill upload column or general receipt column)
              if (/electricity|water|internet|wi-fi|wifi|gas|lpg|bill/i.test(hl) && !hl.includes("food service")) {
                billFiles[h] = valRaw;
              }
              receiptCandidates.push(valRaw);
            } else {
              const num = Number(valRaw.replace(/[^\d.]/g, ""));
              if (Number.isFinite(num) && num > 0) {
                catAmounts[h] = (catAmounts[h] || 0) + num;
              }
            }
          }

          const freq = this.normalizeFrequency(freqRaw);
          if (Object.keys(catAmounts).length === 0 && Object.keys(billFiles).length === 0 && receiptCandidates.length === 0) {
            continue;
          }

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
            expense_frequency: freq,
            submitted_by: nameCandidates.find(Boolean) || "Staff",
            category_amounts: catAmounts,
            bill_files: billFiles,
            receipt_url: receiptCandidates.find(Boolean) || "",
          });
        }
      } else {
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
          const billFiles = {};
          for (const [idx, label] of branchCols) {
            const rawCell = String(cols[idx] || "").trim();
            if (!rawCell) continue;
            if (/^https?:\/\//i.test(rawCell)) {
              billFiles[label] = rawCell;
            } else {
              const val = Number(rawCell.replace(/[^\d.]/g, ""));
              if (Number.isFinite(val) && val > 0) {
                catAmounts[label] = (catAmounts[label] || 0) + val;
              }
            }
          }

          const name = String(cols[nameIdx] || cols[3] || cols[18] || cols[25] || cols[34] || "Staff").trim();
          if (Object.keys(catAmounts).length === 0 && Object.keys(billFiles).length === 0) continue;

          rows.push({
            billing_month: `${yyyy}-${mm}`,
            expense_timestamp: validDate.toISOString(),
            expense_date: `${yyyy}-${mm}-${dd}`,
            email: String(cols[1] || "").trim(),
            expense_frequency: normalizedFreq,
            submitted_by: name,
            category_amounts: catAmounts,
            bill_files: billFiles,
            receipt_url: String(cols[receiptIdx] || cols[17] || cols[24] || cols[33] || Object.values(billFiles)[0] || "").trim(),
          });
        }
      }

      if (rows.length === 0) {
        window.AppNotifications.showToast("Nothing to Import", "No valid expense or bill rows found.", "warning");
        return;
      }

      try {
        const res = await window.apiFetch("/api/expenses", {
          method: "POST",
          body: JSON.stringify({ billing_month: window.AppState.month, expenses: rows }),
        });
        this.monthCompareCache = {};
        await window.AppMain.loadDashboard();
        await window.AppExport.syncMonthlyExpensePdfBackup(
          window.AppState.month,
          window.AppState.expenses || [],
          window.AppState.settings?.pg_name,
          "auto_add"
        );
        window.AppModal.close();
        this.render();
        window.AppNotifications.showToast("Imported!", `${res.inserted} rows imported & synced.`, "success");
      } catch (err) {
        window.AppNotifications.showToast("Import Failed", err.message, "danger");
      }
    });
  },
};
