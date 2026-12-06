/* ==========================================================================
   EXPENSE MANAGEMENT MODULE — SIMPLE, CLIENT & OWNER FRIENDLY
   - Weekly (Week 1–4), Monthly & Custom Date Reports
   - Clean Numbered Category Sheet + Frequency Summary + Dynamic Workers Card
   - Future-Proof: Handles dynamic Google Sheet columns & changing workers/owners
   - PDF Reports & Safety Vault: Strictly Admin-Only
   - Owner Infographic PNG: Available for Weekly, Monthly & Custom Periods
   ========================================================================== */

window.AppExpenses = {
  // Base categories per frequency (automatically extended by any custom/Excel columns in DB)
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

  STORAGE_WORKERS_KEY: "elite_mgmt_workers_v1",
  STORAGE_CUSTOM_CATS_KEY: "elite_mgmt_custom_cats_v1",

  getKnownWorkers() {
    const map = new Map();
    const defaults = [
      { name: "Vishal", email: "vishalchawla5555@gmail.com" },
      { name: "Rachit", email: "gujjarrachit41@gmail.com" },
      { name: "Owner", email: "" },
    ];
    for (const d of defaults) map.set(d.name.toLowerCase(), d);

    try {
      const saved = JSON.parse(localStorage.getItem(this.STORAGE_WORKERS_KEY) || "[]");
      if (Array.isArray(saved)) {
        for (const w of saved) {
          if (w && w.name) {
            map.set(w.name.trim().toLowerCase(), {
              name: w.name.trim(),
              email: String(w.email || "").trim(),
            });
          }
        }
      }
    } catch {
      // ignore storage restrictions
    }

    for (const e of window.AppState.expenses || []) {
      const n = String(e.submitted_by || "").trim();
      if (n) {
        const key = n.toLowerCase();
        const prev = map.get(key) || { name: n, email: "" };
        map.set(key, { name: n, email: String(e.email || prev.email || "").trim() });
      }
    }
    return Array.from(map.values());
  },

  rememberWorker(name, email) {
    const clean = String(name || "").trim();
    if (!clean) return;
    try {
      const saved = JSON.parse(localStorage.getItem(this.STORAGE_WORKERS_KEY) || "[]");
      const list = Array.isArray(saved) ? saved : [];
      const filtered = list.filter((w) => String(w?.name || "").trim().toLowerCase() !== clean.toLowerCase());
      filtered.unshift({ name: clean, email: String(email || "").trim() });
      localStorage.setItem(this.STORAGE_WORKERS_KEY, JSON.stringify(filtered.slice(0, 25)));
    } catch {
      // ignore
    }
  },

  getSavedCustomCategories() {
    const set = new Set();
    try {
      const saved = JSON.parse(localStorage.getItem(this.STORAGE_CUSTOM_CATS_KEY) || "[]");
      if (Array.isArray(saved)) {
        for (const c of saved) {
          if (String(c || "").trim()) set.add(String(c).trim());
        }
      }
    } catch {
      // ignore
    }
    for (const e of window.AppState.expenses || []) {
      for (const k of Object.keys(e.category_amounts || {})) {
        if (k && String(k).trim()) set.add(String(k).trim());
      }
    }
    return Array.from(set);
  },

  rememberCustomCategories(catNames = []) {
    try {
      const allBase = new Set(Object.values(this.CATEGORY_GROUPS).flat());
      const saved = new Set(
        JSON.parse(localStorage.getItem(this.STORAGE_CUSTOM_CATS_KEY) || "[]").filter(Boolean)
      );
      for (const c of catNames) {
        const clean = String(c || "").trim();
        if (clean && !allBase.has(clean)) saved.add(clean);
      }
      localStorage.setItem(this.STORAGE_CUSTOM_CATS_KEY, JSON.stringify(Array.from(saved).slice(0, 60)));
    } catch {
      // ignore
    }
  },

  getPeriodMeta() {
    const month = window.AppState.month;
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const f = window.AppState.expenseFilters;
    const parts = month.split("-");
    const year = parts[0] || "2026";
    const monShort = (window.AppConfig.MONTH_OPTIONS.find((m) => m.value === month)?.short || month).split(" ")[0];

    if (f.period === "week1") return { label: `Week 1 (1 – 7 ${monShort} ${year})`, shortLabel: "Week 1", tag: `${month}-Week1`, days: 7 };
    if (f.period === "week2") return { label: `Week 2 (8 – 14 ${monShort} ${year})`, shortLabel: "Week 2", tag: `${month}-Week2`, days: 7 };
    if (f.period === "week3") return { label: `Week 3 (15 – 21 ${monShort} ${year})`, shortLabel: "Week 3", tag: `${month}-Week3`, days: 7 };
    if (f.period === "week4") return { label: `Week 4 (22 – End ${monShort} ${year})`, shortLabel: "Week 4", tag: `${month}-Week4`, days: 9 };
    if (f.period === "custom" && (f.dateFrom || f.dateTo)) {
      const from = f.dateFrom ? window.AppUtils.formatDate(f.dateFrom) : "Start";
      const to = f.dateTo ? window.AppUtils.formatDate(f.dateTo) : "End";
      return { label: `${from} – ${to}`, shortLabel: "Custom", tag: `${month}-Custom`, days: 1 };
    }
    return { label: `${monthLabel} (Full Month)`, shortLabel: "Full Month", tag: `${month}-FullMonth`, days: 30 };
  },

  getPeriodExpenses(list) {
    const f = window.AppState.expenseFilters;
    return (list || []).filter((item) => {
      if (f.period === "week1" && Number(item.week_number) !== 1) return false;
      if (f.period === "week2" && Number(item.week_number) !== 2) return false;
      if (f.period === "week3" && Number(item.week_number) !== 3) return false;
      if (f.period === "week4" && Number(item.week_number) !== 4) return false;
      if (f.period === "custom") {
        const d = String(item.expense_date || "");
        if (f.dateFrom && d < f.dateFrom) return false;
        if (f.dateTo && d > f.dateTo) return false;
      }
      return true;
    });
  },

  getFilteredExpenses(list) {
    const f = window.AppState.expenseFilters;
    const q = f.search.trim().toLowerCase();

    const filtered = this.getPeriodExpenses(list).filter((item) => {
      if (f.favoritesOnly && !item.is_favorite) return false;
      if (f.frequency !== "all" && item.expense_frequency !== f.frequency) return false;
      if (f.submittedBy !== "all" && item.submitted_by !== f.submittedBy) return false;
      if (f.categoryFilter && f.categoryFilter !== "all") {
        const val = Number((item.category_amounts || {})[f.categoryFilter] || 0);
        if (val <= 0) return false;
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
    const chartsOpen = Boolean(window.AppState.expenseChartsOpen);
    const month = window.AppState.month;
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const allMonthExpenses = window.AppState.expenses || [];
    const periodEntries = this.getPeriodExpenses(allMonthExpenses);
    const filtered = this.getFilteredExpenses(allMonthExpenses);
    const f = window.AppState.expenseFilters;
    const periodMeta = this.getPeriodMeta();

    const expBackups = (window.AppState.backups || []).filter(
      (b) => b.billing_month === month && b.module === "expenses"
    );
    const visibleLimit = window.AppState.expenseVaultLimit || 5;
    const visibleBackups = expBackups.slice(0, visibleLimit);

    // 4-Week breakdown (always computed on full selected month so Owner sees every week at a glance)
    const weekStats = [1, 2, 3, 4].map((w) => {
      const items = allMonthExpenses.filter((e) => Number(e.week_number || 1) === w);
      return {
        week: w,
        total: items.reduce((s, e) => s + Number(e.total_amount || 0), 0),
        count: items.length,
      };
    });
    const monthTotal = allMonthExpenses.reduce((s, e) => s + Number(e.total_amount || 0), 0);

    // Summaries for active period (respects search/worker/frequency/category filter too)
    const activeSummary = window.AppExport.summarizeExpenses(filtered);
    const periodTotalSummary = window.AppExport.summarizeExpenses(periodEntries);
    const savedCount = allMonthExpenses.filter((e) => Boolean(e.is_favorite)).length;

    // Category rows (sorted highest spend first, includes custom future columns automatically)
    const catRows = Object.entries(activeSummary.categoryTotals)
      .sort((a, b) => b[1] - a[1])
      .map(([cat, amt]) => {
        const count = filtered.filter((e) => Number((e.category_amounts || {})[cat] || 0) > 0).length;
        return { cat, amt, count };
      });

    // Frequency breakdown for active period
    const freqOrder = ["Monthly Expense", "Weekly Expense", "Daily Expense", "Utility / Bill"];
    const freqStats = freqOrder.map((freq) => {
      const items = periodEntries.filter((e) => e.expense_frequency === freq);
      return {
        freq,
        total: items.reduce((s, e) => s + Number(e.total_amount || 0), 0),
        count: items.length,
      };
    });

    // Dynamic Workers / Paid By breakdown (from periodEntries so owner always sees who spent in that period)
    const workerStats = Object.entries(periodTotalSummary.submitterTotals)
      .sort((a, b) => b[1] - a[1])
      .map(([name, total]) => ({
        name,
        total,
        count: periodEntries.filter((e) => (e.submitted_by || "Staff") === name).length,
      }));

    // All distinct submitters & categories across the month for clean filter dropdowns
    const monthWorkers = Array.from(new Set(allMonthExpenses.map((e) => e.submitted_by).filter(Boolean)));
    const monthCategories = Array.from(
      new Set(allMonthExpenses.flatMap((e) => Object.keys(e.category_amounts || {})))
    ).sort();

    // Average per day for clean Owner Hero insight
    const avgPerEntry = filtered.length > 0 ? Math.round(activeSummary.totalAmount / filtered.length) : 0;
    const hasSubFilter =
      f.frequency !== "all" || f.submittedBy !== "all" || f.categoryFilter !== "all" || Boolean(f.search.trim()) || f.favoritesOnly;

    container.innerHTML = `
      <!-- 1. OWNER-FRIENDLY TOP HEADER & PERIOD BAR -->
      <div class="glass-card p-3 mb-3">
        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
          <div class="d-flex align-items-center gap-2 flex-wrap">
            <h2 class="h6 fw-bold mb-0"><i class="bi bi-receipt-cutoff text-accent me-1"></i>Expense Reports</h2>
            <span class="pill-badge pill-emerald">${window.AppUtils.escapeHtml(monthLabel)}</span>
          </div>

          <div class="d-flex align-items-center gap-2 flex-wrap">
            <div class="view-mode-switch">
              <button type="button" class="view-mode-btn ${!isTableMode ? "active" : ""}" data-exp-view="cards">
                <i class="bi bi-layout-text-window-reverse me-1"></i>Owner Summary
              </button>
              <button type="button" class="view-mode-btn ${isTableMode ? "active" : ""}" data-exp-view="table">
                <i class="bi bi-table me-1"></i>Full Ledger
              </button>
            </div>

            <button type="button" id="toggleExpChartsBtn" class="btn ${chartsOpen ? "btn-glass-emerald" : "btn-glass-soft"} btn-sm px-2 py-1" title="Show/Hide Charts">
              <i class="bi bi-bar-chart-fill me-1"></i>Charts
            </button>

            <button type="button" id="toggleExpSavedBtn" class="btn btn-glass-soft btn-sm fav-btn px-2 py-1 ${f.favoritesOnly ? "is-saved" : ""}">
              <i class="bi ${f.favoritesOnly ? "bi-bookmark-fill" : "bi-bookmark"} me-1"></i>Saved (${savedCount})
            </button>

            <button type="button" id="dlExpensePngBtn" class="btn btn-glass-dark btn-sm px-2 py-1" title="Download Clean Owner Report Image">
              <i class="bi bi-image-fill me-1"></i>Owner PNG
            </button>

            ${
              isAdmin
                ? `
                <button type="button" id="dlExpensePdfBtn" class="btn btn-glass-soft btn-sm px-2 py-1">
                  <i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>PDF
                </button>
                <button type="button" id="pasteExpenseExcelBtn" class="btn btn-glass-soft btn-sm px-2 py-1">
                  <i class="bi bi-file-earmark-spreadsheet me-1"></i>Sheet Paste
                </button>
                <button type="button" id="addExpenseBtn" class="btn btn-glass-emerald btn-sm px-3 py-1">
                  <i class="bi bi-plus-lg me-1"></i>Add Expense
                </button>
              `
                : ""
            }
          </div>
        </div>

        <!-- Simple Week 1–4 + Full Month Selector -->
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
            <button type="button" class="btn btn-sm ${f.period === val ? "btn-glass-emerald" : "btn-glass-soft"} py-1 px-2" data-exp-period="${val}" style="font-size:11px;font-weight:700;">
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

      <!-- 2. HERO CALLOUT BANNER + 4 CLICKABLE WEEKLY CARDS -->
      <div class="glass-card p-3 mb-3">
        <div class="exp-hero-banner d-flex align-items-center justify-content-between gap-3 flex-wrap mb-3">
          <div>
            <div class="text-secondary fw-bold" style="font-size:11px;text-transform:uppercase;letter-spacing:.04em;">
              ${window.AppUtils.escapeHtml(periodMeta.label)}
            </div>
            <div class="fs-2 fw-bold mono-num text-primary mt-1">${window.AppUtils.formatCurrency(activeSummary.totalAmount)}</div>
            <div class="small text-secondary">
              ${filtered.length} ${filtered.length === 1 ? "entry" : "entries"} • Avg per entry: <strong class="mono-num">${window.AppUtils.formatCurrency(avgPerEntry)}</strong>
              ${f.period !== "all" ? ` • Month Total: <strong class="mono-num">${window.AppUtils.formatCurrency(monthTotal)}</strong>` : ""}
            </div>
          </div>

          <div class="d-flex flex-column align-items-sm-end gap-1">
            ${
              hasSubFilter
                ? `<button type="button" id="expQuickClearBtn" class="btn btn-glass-soft btn-sm py-1 px-3">
                    <i class="bi bi-x-circle me-1"></i>Clear Active Filter
                  </button>`
                : `<span class="pill-badge pill-indigo"><i class="bi bi-people-fill"></i>${workerStats.length} Active Worker${workerStats.length === 1 ? "" : "s"}</span>`
            }
          </div>
        </div>

        <div class="exp-weeks-strip">
          ${weekStats
            .map((ws) => {
              const wKey = `week${ws.week}`;
              const isAct = f.period === wKey;
              return `
                <button type="button" class="exp-week-tile ${isAct ? "active" : ""}" data-week-toggle="${wKey}">
                  <div class="d-flex align-items-center justify-content-between mb-1">
                    <span class="fw-bold" style="font-size:12px;">Week ${ws.week}</span>
                    <span class="badge ${isAct ? "bg-primary" : "bg-secondary-subtle text-dark"}" style="font-size:10px;">${ws.count}</span>
                  </div>
                  <div class="fw-bold mono-num fs-6 ${ws.total > 0 ? "text-primary" : "text-muted"}">${window.AppUtils.formatCurrency(ws.total)}</div>
                  <div class="text-muted" style="font-size:10px;">${ws.week === 1 ? "1–7" : ws.week === 2 ? "8–14" : ws.week === 3 ? "15–21" : "22–End"} ${monthLabel.split(" ")[0]}</div>
                </button>
              `;
            })
            .join("")}
        </div>
      </div>

      ${
        !isTableMode
          ? `
          <!-- 3. REFERENCE-STYLE TWO-COLUMN CLEAN BREAKDOWN (CATEGORY SHEET + FREQUENCY & WORKERS) -->
          <div class="exp-split-grid mb-3">
            <!-- LEFT: Numbered Category-wise Breakdown (Adapts automatically to ANY future Excel columns) -->
            <div class="glass-card overflow-hidden">
              <div class="p-3 border-bottom border-secondary-subtle d-flex align-items-center justify-content-between gap-2">
                <div>
                  <h3 class="h6 fw-bold mb-0"><i class="bi bi-list-ol text-primary me-1"></i>Category-wise Expense</h3>
                  <div class="text-secondary" style="font-size:11px;">${window.AppUtils.escapeHtml(periodMeta.label)}</div>
                </div>
                ${
                  f.categoryFilter !== "all"
                    ? `<button type="button" id="expClearCatBtn" class="btn btn-glass-soft btn-sm py-1 px-2" style="font-size:11px;">Show All</button>`
                    : `<span class="pill-badge pill-emerald" style="font-size:10px;">${catRows.length} Items</span>`
                }
              </div>

              ${
                catRows.length === 0
                  ? `<div class="p-4 text-center text-muted small">No expense items recorded for this selection.</div>`
                  : `
                  <div>
                    ${catRows
                      .map(
                        (row, idx) => `
                      <div class="exp-clean-row">
                        <div class="d-flex align-items-center gap-2 min-w-0">
                          <span class="text-muted fw-bold mono-num" style="width:22px;">${idx + 1}.</span>
                          <div class="min-w-0">
                            <div class="fw-semibold text-truncate">${window.AppUtils.escapeHtml(row.cat)}</div>
                            <div class="text-muted" style="font-size:10px;">${row.count} ${row.count === 1 ? "bill" : "bills"}</div>
                          </div>
                        </div>
                        <div class="d-flex align-items-center gap-2 flex-shrink-0">
                          <strong class="mono-num">${window.AppUtils.formatCurrency(row.amt)}</strong>
                          <button type="button" class="btn btn-glass-soft btn-sm py-1 px-2 exp-cat-view-btn" data-cat-name="${window.AppUtils.escapeHtml(row.cat)}" style="font-size:11px;">
                            <i class="bi bi-receipt me-1 text-primary"></i>View
                          </button>
                        </div>
                      </div>
                    `
                      )
                      .join("")}
                  </div>
                `
              }

              <div class="exp-clean-footer">
                <span>Total (${window.AppUtils.escapeHtml(periodMeta.shortLabel)})</span>
                <span class="text-primary mono-num fs-5">${window.AppUtils.formatCurrency(activeSummary.totalAmount)}</span>
              </div>
            </div>

            <!-- RIGHT: Frequency Summary + Workers / Paid By (Dynamic Workers!) -->
            <div class="d-flex flex-column gap-3">
              <!-- Frequency Breakdown Card -->
              <div class="glass-card overflow-hidden">
                <div class="p-3 border-bottom border-secondary-subtle d-flex align-items-center justify-content-between">
                  <h3 class="h6 fw-bold mb-0"><i class="bi bi-calendar2-week-fill text-accent me-1"></i>Expense Type Summary</h3>
                  ${
                    f.frequency !== "all"
                      ? `<button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 exp-freq-pick" data-freq="all" style="font-size:10px;">Reset</button>`
                      : ""
                  }
                </div>
                <div>
                  ${freqStats
                    .map(
                      (fs) => `
                    <button type="button" class="exp-clean-row w-100 border-0 bg-transparent text-start exp-freq-pick ${f.frequency === fs.freq ? "bg-primary-subtle" : ""}" data-freq="${fs.freq}">
                      <div>
                        <div class="fw-semibold">${fs.freq}</div>
                        <div class="text-muted" style="font-size:10px;">${fs.count} ${fs.count === 1 ? "submission" : "submissions"}</div>
                      </div>
                      <strong class="mono-num ${fs.total > 0 ? "text-primary" : "text-muted"}">${window.AppUtils.formatCurrency(fs.total)}</strong>
                    </button>
                  `
                    )
                    .join("")}
                </div>
                <div class="exp-clean-footer">
                  <span>Combined Period Total</span>
                  <span class="text-primary mono-num">${window.AppUtils.formatCurrency(periodTotalSummary.totalAmount)}</span>
                </div>
              </div>

              <!-- Dynamic Workers / Paid By Card -->
              <div class="glass-card overflow-hidden">
                <div class="p-3 border-bottom border-secondary-subtle d-flex align-items-center justify-content-between">
                  <div>
                    <h3 class="h6 fw-bold mb-0"><i class="bi bi-person-badge-fill text-primary me-1"></i>Recorded By (Workers / Owner)</h3>
                    <div class="text-muted" style="font-size:10px;">Tap a name to view their bills • Automatically updates as team changes</div>
                  </div>
                  ${
                    f.submittedBy !== "all"
                      ? `<button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 exp-worker-pick" data-worker="all" style="font-size:10px;">All</button>`
                      : ""
                  }
                </div>
                ${
                  workerStats.length === 0
                    ? `<div class="p-3 text-center text-muted small">No worker entries in this period.</div>`
                    : `<div>
                        ${workerStats
                          .map((ws) => {
                            const isSelected = f.submittedBy === ws.name;
                            return `
                              <div class="exp-clean-row ${isSelected ? "bg-primary-subtle" : ""}">
                                <div class="d-flex align-items-center gap-2 min-w-0">
                                  <span class="avatar-circle" style="width:30px;height:30px;font-size:12px;border-radius:10px;">${window.AppUtils.escapeHtml(ws.name.slice(0, 1).toUpperCase())}</span>
                                  <div class="min-w-0">
                                    <div class="fw-bold text-truncate">${window.AppUtils.escapeHtml(ws.name)}</div>
                                    <div class="text-muted" style="font-size:10px;">${ws.count} ${ws.count === 1 ? "bill" : "bills"}</div>
                                  </div>
                                </div>
                                <div class="d-flex align-items-center gap-2 flex-shrink-0">
                                  <strong class="mono-num text-accent">${window.AppUtils.formatCurrency(ws.total)}</strong>
                                  <button type="button" class="btn ${isSelected ? "btn-glass-emerald" : "btn-glass-soft"} btn-sm py-1 px-2 exp-worker-pick" data-worker="${window.AppUtils.escapeHtml(ws.name)}" style="font-size:10px;">
                                    ${isSelected ? "Selected" : "Filter"}
                                  </button>
                                </div>
                              </div>
                            `;
                          })
                          .join("")}
                      </div>`
                }
              </div>
            </div>
          </div>
        `
          : ""
      }

      <!-- 4. COLLAPSIBLE VISUAL CHARTS (Optional Charts View so Default Dashboard Stays Simple) -->
      ${
        chartsOpen && !isTableMode
          ? `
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
                <span class="fw-bold small"><i class="bi bi-graph-up-arrow text-warning me-1"></i>Dec 2026 – Dec 2027 Trend</span>
                <span class="text-muted" style="font-size:10px;">Monthly Spend</span>
              </div>
              <div style="height:180px;"><canvas id="chartExpenseMonthlyTrend"></canvas></div>
            </div>
          </div>
        `
          : ""
      }

      <!-- 5. SIMPLE SEARCH & BILL ENTRIES SECTION -->
      <div class="glass-card p-3 mb-3">
        <div class="row g-2 align-items-center">
          <div class="col-12 col-lg-4">
            <div class="input-group input-group-sm">
              <span class="input-group-text glass-input border-end-0"><i class="bi bi-search"></i></span>
              <input type="text" id="expSearch" class="form-control glass-input border-start-0" value="${window.AppUtils.escapeHtml(f.search)}" placeholder="Search name, item, date, notes..." />
            </div>
          </div>
          <div class="col-6 col-sm-4 col-lg-2">
            <select id="expFreqFilter" class="form-select form-select-sm glass-input w-100">
              <option value="all" ${f.frequency === "all" ? "selected" : ""}>All Types</option>
              <option value="Daily Expense" ${f.frequency === "Daily Expense" ? "selected" : ""}>Daily Expense</option>
              <option value="Weekly Expense" ${f.frequency === "Weekly Expense" ? "selected" : ""}>Weekly Expense</option>
              <option value="Monthly Expense" ${f.frequency === "Monthly Expense" ? "selected" : ""}>Monthly Expense</option>
              <option value="Utility / Bill" ${f.frequency === "Utility / Bill" ? "selected" : ""}>Utility / Bill</option>
            </select>
          </div>
          <div class="col-6 col-sm-4 col-lg-2">
            <select id="expSubmitterFilter" class="form-select form-select-sm glass-input w-100">
              <option value="all" ${f.submittedBy === "all" ? "selected" : ""}>All Workers</option>
              ${monthWorkers
                .map(
                  (name) => `<option value="${window.AppUtils.escapeHtml(name)}" ${f.submittedBy === name ? "selected" : ""}>${window.AppUtils.escapeHtml(name)}</option>`
                )
                .join("")}
            </select>
          </div>
          <div class="col-6 col-sm-4 col-lg-2">
            <select id="expCatFilter" class="form-select form-select-sm glass-input w-100">
              <option value="all" ${f.categoryFilter === "all" ? "selected" : ""}>All Categories</option>
              ${monthCategories
                .map(
                  (cat) => `<option value="${window.AppUtils.escapeHtml(cat)}" ${f.categoryFilter === cat ? "selected" : ""}>${window.AppUtils.escapeHtml(cat)}</option>`
                )
                .join("")}
            </select>
          </div>
          <div class="col-6 col-sm-12 col-lg-2">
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
            Showing ${filtered.length} bills • Total <strong class="text-accent mono-num">${window.AppUtils.formatCurrency(activeSummary.totalAmount)}</strong>
          </span>
        </div>
      </div>

      <!-- 6. ENTRIES LIST OR FULL LEDGER TABLE -->
      ${
        filtered.length === 0
          ? `
          <div class="glass-card p-5 text-center mb-3">
            <i class="bi bi-receipt-cutoff fs-1 text-secondary opacity-50"></i>
            <h6 class="fw-bold mt-2 mb-1">No Expenses for ${window.AppUtils.escapeHtml(periodMeta.label)}</h6>
            <p class="small text-secondary mb-3">
              ${allMonthExpenses.length === 0 ? "No expense entries recorded for this month yet." : "Try picking Full Month or resetting filters above."}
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
          <div class="profiles-grid mb-3">
            ${filtered.map((item) => this.renderExpenseCard(item, isAdmin)).join("")}
          </div>
        `
      }

      <!-- 7. ADMIN-ONLY EXPENSE PDF SAFETY VAULT -->
      ${
        isAdmin
          ? `
          <div class="glass-card p-3 mt-3">
            <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2">
              <div>
                <span class="fw-bold small"><i class="bi bi-shield-fill-check text-accent me-1"></i>Admin Monthly Expense PDF Vault</span>
                <span class="pill-badge pill-emerald ms-2" style="font-size:10px;">${expBackups.length} Saved</span>
              </div>
              <button type="button" id="saveExpBackupNowBtn" class="btn btn-glass-dark btn-sm px-3 py-1">
                <i class="bi bi-cloud-arrow-up-fill me-1"></i>Save PDF Snapshot Now
              </button>
            </div>
            <div>
              ${
                visibleBackups.length === 0
                  ? `<div class="glass-inset p-2 text-center text-muted" style="font-size:11px;">No expense PDF backup yet for ${window.AppUtils.escapeHtml(monthLabel)}.</div>`
                  : visibleBackups
                      .map(
                        (b) => `
                  <div class="glass-inset px-3 py-2 mb-1 d-flex align-items-center justify-content-between gap-2" style="font-size:12px;">
                    <div class="text-truncate">
                      <strong>${b.record_count} Entries</strong> • ${window.AppUtils.formatDateTime(b.created_at)}
                    </div>
                    <a href="${b.download_url}" class="btn btn-sm btn-link text-accent fw-bold p-0 text-decoration-none">Download PDF</a>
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
        `
          : ""
      }
    `;

    this.bindEvents();
    if (chartsOpen && !isTableMode) {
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
                ${window.AppUtils.formatDate(item.expense_date)}
                ${item.receipt_url ? ` • <span class="text-success fw-semibold"><i class="bi bi-paperclip"></i> Receipt</span>` : ""}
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
            <i class="bi bi-eye-fill me-1 text-primary"></i>View Bill &amp; Details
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
                <th>Worker / Name</th>
                <th>Frequency</th>
                <th>Items Breakdown</th>
                <th>Total</th>
                <th class="text-end">Action</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map((item, idx) => {
                  const summary = Object.entries(item.category_amounts || {})
                    .map(([k, v]) => `${k}: ₹${Number(v).toLocaleString("en-IN")}`)
                    .join(" • ");
                  return `
                    <tr data-exp-card="${item.id}">
                      <td class="fw-bold">${idx + 1}</td>
                      <td class="text-nowrap">${window.AppUtils.formatDate(item.expense_date)}</td>
                      <td><span class="pill-badge pill-indigo" style="font-size:10px;padding:2px 6px;">W${item.week_number}</span></td>
                      <td class="fw-bold">${window.AppUtils.escapeHtml(item.submitted_by)}</td>
                      <td class="text-nowrap" style="font-size:11px;">${window.AppUtils.escapeHtml(item.expense_frequency)}</td>
                      <td style="min-width:180px;font-size:11px;">${window.AppUtils.escapeHtml(summary)}</td>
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

    document.getElementById("toggleExpChartsBtn")?.addEventListener("click", () => {
      window.AppState.expenseChartsOpen = !window.AppState.expenseChartsOpen;
      rerender();
    });

    document.querySelectorAll("[data-exp-period]").forEach((btn) => {
      btn.addEventListener("click", () => {
        f.period = btn.dataset.expPeriod;
        rerender();
      });
    });

    document.querySelectorAll("[data-week-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const w = btn.dataset.weekToggle;
        f.period = f.period === w ? "all" : w;
        rerender();
      });
    });

    document.querySelectorAll(".exp-freq-pick").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.dataset.freq;
        f.frequency = f.frequency === val ? "all" : val;
        rerender();
      });
    });

    document.querySelectorAll(".exp-worker-pick").forEach((btn) => {
      btn.addEventListener("click", () => {
        const w = btn.dataset.worker;
        f.submittedBy = f.submittedBy === w ? "all" : w;
        rerender();
      });
    });

    document.querySelectorAll(".exp-cat-view-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.openCategoryModal(btn.dataset.catName);
      });
    });

    document.getElementById("expClearCatBtn")?.addEventListener("click", () => {
      f.categoryFilter = "all";
      rerender();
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
    document.getElementById("expCatFilter")?.addEventListener("change", (e) => {
      f.categoryFilter = e.target.value;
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

    const resetFilters = () => {
      window.AppState.expenseFilters = {
        period: f.period,
        dateFrom: f.dateFrom,
        dateTo: f.dateTo,
        frequency: "all",
        categoryFilter: "all",
        submittedBy: "all",
        search: "",
        sortBy: "date_asc",
        favoritesOnly: false,
      };
      rerender();
    };
    document.getElementById("expQuickClearBtn")?.addEventListener("click", resetFilters);
    document.getElementById("expResetFiltersBtn")?.addEventListener("click", () => {
      f.period = "all";
      f.dateFrom = "";
      f.dateTo = "";
      resetFilters();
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

  openCategoryModal(catName) {
    const periodEntries = this.getPeriodExpenses(window.AppState.expenses || []);
    const matching = periodEntries.filter((e) => Number((e.category_amounts || {})[catName] || 0) > 0);
    const total = matching.reduce((s, e) => s + Number((e.category_amounts || {})[catName] || 0), 0);
    const periodMeta = this.getPeriodMeta();

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-start justify-content-between gap-2 mb-3">
          <div>
            <h5 class="fw-bold mb-0">${window.AppUtils.escapeHtml(catName)}</h5>
            <div class="small text-secondary">${window.AppUtils.escapeHtml(periodMeta.label)} • ${matching.length} entries • Total <strong class="text-accent">${window.AppUtils.formatCurrency(total)}</strong></div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>

        <div class="d-flex flex-column gap-2 mb-3">
          ${
            matching.length === 0
              ? `<div class="glass-card p-3 text-center small text-muted">No bills for this category in selected period.</div>`
              : matching
                  .map(
                    (item) => `
                <div class="glass-card p-3 d-flex align-items-center justify-content-between gap-2">
                  <div>
                    <div class="fw-bold">${window.AppUtils.escapeHtml(item.submitted_by)} <span class="pill-badge pill-indigo ms-1" style="font-size:10px;">Week ${item.week_number}</span></div>
                    <div class="small text-secondary">${window.AppUtils.formatDate(item.expense_date)} • ${window.AppUtils.escapeHtml(item.expense_frequency)}</div>
                    ${item.notes ? `<div class="text-muted" style="font-size:11px;">${window.AppUtils.escapeHtml(item.notes)}</div>` : ""}
                  </div>
                  <div class="text-end">
                    <div class="fw-bold mono-num text-accent fs-6">${window.AppUtils.formatCurrency((item.category_amounts || {})[catName])}</div>
                    <button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 mt-1 cat-entry-open" data-id="${item.id}" style="font-size:10px;">
                      <i class="bi bi-eye-fill me-1"></i>View Bill
                    </button>
                  </div>
                </div>
              `
                  )
                  .join("")
          }
        </div>

        <button type="button" id="filterByThisCatBtn" class="btn btn-glass-emerald w-100 py-2">
          <i class="bi bi-funnel-fill me-1"></i>Filter Dashboard by "${window.AppUtils.escapeHtml(catName)}"
        </button>
      </div>
    `);

    document.querySelectorAll(".cat-entry-open").forEach((b) => {
      b.addEventListener("click", () => {
        const id = Number(b.dataset.id);
        const item = (window.AppState.expenses || []).find((x) => x.id === id);
        if (item) this.openDetailModal(item);
      });
    });

    document.getElementById("filterByThisCatBtn")?.addEventListener("click", () => {
      window.AppState.expenseFilters.categoryFilter = catName;
      window.AppModal.close();
      this.render();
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
              ${window.AppUtils.escapeHtml(item.expense_frequency)} • Week ${item.week_number} • ${window.AppUtils.formatDate(item.expense_date)}
            </div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>

        <div class="glass-card p-3 mb-3">
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small">
            <span class="text-secondary">Recorded By / Worker</span>
            <span class="fw-semibold">${window.AppUtils.escapeHtml(item.submitted_by || "-")}</span>
          </div>
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small">
            <span class="text-secondary">Email</span>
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

    const workers = this.getKnownWorkers();
    const customCatSet = this.getSavedCustomCategories();

    const buildCategoryFieldHtml = (cat, val) => `
      <div class="col-6 col-sm-4">
        <label class="form-label mb-1 text-truncate d-block" title="${window.AppUtils.escapeHtml(cat)}" style="font-size:11px;font-weight:700;">${window.AppUtils.escapeHtml(cat)} (₹)</label>
        <input type="number" min="0" step="1" class="form-control form-control-sm glass-input exp-cat-input" data-cat="${window.AppUtils.escapeHtml(cat)}" value="${Number(val || 0) || ""}" placeholder="0" />
      </div>
    `;

    const renderCategoryInputs = (freq, currentAmounts = {}) => {
      const base = this.CATEGORY_GROUPS[freq] || this.CATEGORY_GROUPS["Daily Expense"];
      // Merge frequency base fields + any custom/entry keys present so future columns never disappear
      const merged = Array.from(
        new Set([
          ...base,
          ...customCatSet.filter((c) => !Object.values(this.CATEGORY_GROUPS).flat().includes(c)),
          ...Object.keys(currentAmounts || {}),
        ])
      );
      return merged.map((cat) => buildCategoryFieldHtml(cat, currentAmounts[cat])).join("");
    };

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h5 class="fw-bold mb-0">${existing ? "Edit Expense Entry" : "Add New Expense"}</h5>
            <div class="small text-secondary">Supports changing workers/owners &amp; custom expense columns</div>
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
            <label class="form-label small fw-bold mb-1">Expense Type</label>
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

          <div class="col-12 mt-1">
            <label class="form-label small fw-bold mb-1">Quick Pick Worker / Owner (or type new below)</label>
            <div class="d-flex flex-wrap gap-1 mb-1">
              ${workers
                .map(
                  (w) => `
                <button type="button" class="worker-chip-btn ${eData.submitted_by === w.name ? "active" : ""}" data-wname="${window.AppUtils.escapeHtml(w.name)}" data-wemail="${window.AppUtils.escapeHtml(w.email)}">
                  ${window.AppUtils.escapeHtml(w.name)}
                </button>
              `
                )
                .join("")}
            </div>
          </div>

          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Worker / Owner Name *</label>
            <input type="text" id="ef_name" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(eData.submitted_by || "")}" placeholder="Type any worker or owner name" required />
          </div>
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Email (Optional)</label>
            <input type="email" id="ef_email" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(eData.email || "")}" placeholder="name@gmail.com" />
          </div>

          <div class="col-12 mt-2">
            <div class="glass-inset p-3">
              <div class="d-flex justify-content-between align-items-center mb-2">
                <span class="fw-bold small text-accent">Expense Categories (₹)</span>
                <span class="fw-bold mono-num" id="ef_live_total">Total: ₹0</span>
              </div>
              <div id="ef_cat_grid" class="row g-2">
                ${renderCategoryInputs(eData.expense_frequency, eData.category_amounts)}
              </div>

              <!-- Dynamic Custom Column Adder (Future-Proof for New Excel Columns) -->
              <div class="mt-3 pt-2 border-top border-secondary-subtle">
                <div class="small fw-bold text-secondary mb-1">+ Add New / Custom Category Column</div>
                <div class="row g-1">
                  <div class="col-6">
                    <input type="text" id="ef_custom_cat_name" class="form-control form-control-sm glass-input" placeholder="e.g. Diesel / Security" />
                  </div>
                  <div class="col-4">
                    <input type="number" min="0" step="1" id="ef_custom_cat_val" class="form-control form-control-sm glass-input" placeholder="₹ Amount" />
                  </div>
                  <div class="col-2">
                    <button type="button" id="ef_add_custom_cat_btn" class="btn btn-glass-dark btn-sm w-100">Add</button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold mb-1">Bill / Receipt (Photo or PDF)</label>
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

    document.querySelectorAll(".worker-chip-btn").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.getElementById("ef_name").value = chip.dataset.wname || "";
        if (chip.dataset.wemail) {
          document.getElementById("ef_email").value = chip.dataset.wemail;
        }
        document.querySelectorAll(".worker-chip-btn").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
      });
    });

    document.getElementById("ef_add_custom_cat_btn")?.addEventListener("click", () => {
      const nameInput = document.getElementById("ef_custom_cat_name");
      const valInput = document.getElementById("ef_custom_cat_val");
      const cName = String(nameInput.value || "").trim();
      const cVal = Number(valInput.value || 0);
      if (!cName) return;

      const existingInp = Array.from(document.querySelectorAll(".exp-cat-input")).find(
        (i) => i.dataset.cat.toLowerCase() === cName.toLowerCase()
      );
      if (existingInp) {
        if (cVal > 0) existingInp.value = cVal;
      } else {
        const grid = document.getElementById("ef_cat_grid");
        grid.insertAdjacentHTML("beforeend", buildCategoryFieldHtml(cName, cVal));
        this.rememberCustomCategories([cName]);
        bindCatInputs();
      }
      nameInput.value = "";
      valInput.value = "";
      updateLiveTotal();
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

      const workerName = document.getElementById("ef_name").value.trim();
      const workerEmail = document.getElementById("ef_email").value.trim();
      this.rememberWorker(workerName, workerEmail);
      this.rememberCustomCategories(Object.keys(catAmounts));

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
        submitted_by: workerName,
        email: workerEmail,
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
   * Future-Proof Smart Excel / Google Sheet Importer:
   * - If header row is included, dynamically maps ANY column names (even if added/reordered later!)
   * - If no header row is pasted, falls back smoothly to the 4-branch Expense Sheet layout.
   */
  openPasteModal() {
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-start justify-content-between mb-3">
          <div>
            <h5 class="fw-bold mb-0"><i class="bi bi-file-earmark-spreadsheet text-accent me-2"></i>Smart Paste from Google Sheet / Excel</h5>
            <div class="small text-secondary">Paste with OR without column headers — automatically adapts if you add/change Excel columns or workers!</div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>

        <textarea id="bulkExpenseText" rows="8" class="form-control glass-input mb-2 mono-num" style="font-size:11px;" placeholder="Copy from Google Sheets (including row 1 headers if columns changed!) and paste here..."></textarea>
        <div class="small text-muted mb-3">
          Tip: If you add new columns in your sheet later, copy <strong>Header Row + Data Rows</strong> together so the portal auto-learns your new columns!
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
      const hasHeader = firstCols.some((c) => /timestamp|email address|expense frequency|your name|petrol|property rent/i.test(c));

      const rows = [];
      const discoveredCats = [];

      if (hasHeader) {
        // DYNAMIC HEADER-DRIVEN IMPORT (100% Future-Proof for Added / Renamed / Moved Columns!)
        const headers = firstCols;
        for (let r = 1; r < lines.length; r++) {
          const cols = lines[r].split("\t");
          if (cols.every((c) => !c.trim())) continue;

          let timestampVal = "";
          let emailVal = "";
          let freqRaw = "Daily Expense";
          const nameCandidates = [];
          let receiptUrl = "";
          const catAmounts = {};

          for (let c = 0; c < headers.length; c++) {
            const h = String(headers[c] || "").trim();
            const valRaw = String(cols[c] || "").trim();
            if (!h || !valRaw) continue;

            const hl = h.toLowerCase();
            if (hl.includes("timestamp") || hl === "date") {
              timestampVal = valRaw;
            } else if (hl.includes("email")) {
              emailVal = valRaw;
            } else if (hl.includes("frequency") || hl === "type") {
              freqRaw = valRaw;
            } else if (hl.includes("your name") || hl.includes("submitted by") || hl === "worker" || hl === "name") {
              nameCandidates.push(valRaw);
            } else if (hl.includes("receipt") || hl.includes("bill / receipt") || /^https?:\/\//i.test(valRaw)) {
              if (!receiptUrl && /^https?:\/\//i.test(valRaw)) receiptUrl = valRaw;
            } else {
              const num = Number(valRaw.replace(/[^\d.]/g, ""));
              if (Number.isFinite(num) && num > 0) {
                catAmounts[h] = (catAmounts[h] || 0) + num;
                discoveredCats.push(h);
              }
            }
          }

          if (Object.keys(catAmounts).length === 0) continue;
          const parsedDate = new Date(timestampVal);
          const validDate = !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();
          const yyyy = validDate.getFullYear();
          const mm = String(validDate.getMonth() + 1).padStart(2, "0");
          const dd = String(validDate.getDate()).padStart(2, "0");

          let freq = "Daily Expense";
          if (/monthly/i.test(freqRaw)) freq = "Monthly Expense";
          else if (/weekly/i.test(freqRaw)) freq = "Weekly Expense";
          else if (/utility|bill/i.test(freqRaw)) freq = "Utility / Bill";

          const workerName = nameCandidates.find(Boolean) || "Staff";
          this.rememberWorker(workerName, emailVal);

          rows.push({
            billing_month: `${yyyy}-${mm}`,
            expense_timestamp: validDate.toISOString(),
            expense_date: `${yyyy}-${mm}-${dd}`,
            email: emailVal,
            expense_frequency: freq,
            submitted_by: workerName,
            category_amounts: catAmounts,
            receipt_url: receiptUrl,
          });
        }
      } else {
        // FALLBACK FIXED-COLUMN IMPORT (Original 40-Column Layout)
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
          this.rememberWorker(name, String(cols[1] || "").trim());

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
      }

      if (rows.length === 0) {
        window.AppNotifications.showToast("Nothing to Import", "No valid expense rows found.", "warning");
        return;
      }

      this.rememberCustomCategories(discoveredCats);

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
