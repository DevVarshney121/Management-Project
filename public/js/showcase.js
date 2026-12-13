/* ==========================================================================
   PG DAILY / WEEKLY / MONTHLY PHOTOS & REPORTS SHOWCASE (LAUNCHED FROM MORE)
   - Built to present Elite Stay PG photos & PDFs cleanly to the Owner / Client
   - Period Filter Tabs: Daily | Weekly | Monthly | All of Selected Month
   - Month Selector: Dec 2026 to Dec 2027 (plus All Months)
   - Multi-file Upload (Images & PDFs -> Supabase Storage `pg-showcase`) [Admin Only]
   - Full Lightbox Preview Modal with Next/Prev + Optional Auto-Generated Portal Files toggle
   ========================================================================== */

window.AppShowcase = {
  items: [],
  loading: false,
  loadedMonth: null,
  _cache: {},
  _inFlight: {},

  CATEGORIES: [
    "PG Campus & Rooms",
    "Food / Mess",
    "Maintenance / Cleanliness",
    "Financial Report",
    "Expense",
    "Other",
  ],

  computeWeek(dateStr) {
    const m = String(dateStr || "").match(/^\d{4}-\d{2}-(\d{2})$/);
    if (!m) return 1;
    const d = Number(m[1]);
    if (d <= 7) return 1;
    if (d <= 14) return 2;
    if (d <= 21) return 3;
    return 4;
  },

  getBadgeForPeriod(pType) {
    if (pType === "monthly") return "pill-indigo";
    if (pType === "weekly") return "pill-amber";
    return "pill-emerald";
  },

  formatSize(bytes) {
    const b = Number(bytes || 0);
    if (!b) return "";
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    return `${(b / 1024).toFixed(1)} KB`;
  },

  readCachedMonth(month) {
    const mem = this._cache[month];
    if (mem && Date.now() - mem.ts < 40 * 60 * 1000) return mem.items;
    try {
      const raw = sessionStorage.getItem(`elite_sc_v1_${month}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Date.now() - Number(parsed.ts || 0) < 40 * 60 * 1000 && Array.isArray(parsed.items)) {
          this._cache[month] = parsed;
          return parsed.items;
        }
      }
    } catch {
      // ignore storage errors
    }
    return null;
  },

  writeCachedMonth(month, items) {
    const payload = { ts: Date.now(), items: items || [] };
    this._cache[month] = payload;
    try {
      sessionStorage.setItem(`elite_sc_v1_${month}`, JSON.stringify(payload));
    } catch {
      // ignore quota errors
    }
  },

  async prefetch(month) {
    const targetMonth = month || window.AppState.month || "2026-12";
    if (this._inFlight[targetMonth]) return this._inFlight[targetMonth];
    const run = (async () => {
      try {
        const res = await window.apiFetch(`/api/storage?scope=showcase&month=${encodeURIComponent(targetMonth)}`);
        const rows = res?.items || [];
        this.writeCachedMonth(targetMonth, rows);
        if ((window.AppState.month || "2026-12") === targetMonth) {
          this.items = rows;
          this.loadedMonth = targetMonth;
          if (window.AppState.activeTab === "showcase") {
            this.loading = false;
            this.renderDomOnly();
          }
        }
      } catch {
        // ignore prefetch failure
      } finally {
        delete this._inFlight[targetMonth];
      }
    })();
    this._inFlight[targetMonth] = run;
    return run;
  },

  async loadItems(force = false, background = false) {
    const f = window.AppState.showcaseFilters;
    const month = window.AppState.month || "2026-12";
    f.month = month;

    if (!force && this.loadedMonth === month && this.items.length > 0) {
      return;
    }

    if (!background) {
      this.loading = true;
      this.renderDomOnly();
    }
    try {
      if (this._inFlight[month]) {
        await this._inFlight[month];
        return;
      }
      const url = `/api/storage?scope=showcase&month=${encodeURIComponent(month)}`;
      const req = window.apiFetch(url);
      this._inFlight[month] = req;
      const res = await req;
      const rows = res?.items || [];
      this.items = rows;
      this.loadedMonth = month;
      this.writeCachedMonth(month, rows);
    } catch (err) {
      if (!background) {
        window.AppNotifications.showToast("Load Error", err.message, "danger");
      }
    } finally {
      delete this._inFlight[month];
      this.loading = false;
      if (window.AppState.activeTab === "showcase") {
        this.renderDomOnly();
      }
    }
  },

  getFilteredList() {
    const f = window.AppState.showcaseFilters;
    const combined = [...this.items];
    const q = String(f.search || "").trim().toLowerCase();

    return combined.filter((it) => {
      const derivedWeek = it.entry_date ? this.computeWeek(it.entry_date) : Number(it.week_number || 1);
      if (f.periodType !== "all" && it.period_type !== f.periodType) return false;
      if (f.weekNumber !== "all" && derivedWeek !== Number(f.weekNumber)) return false;
      if (f.entryDate && String(it.entry_date) !== String(f.entryDate)) return false;
      if (f.mediaType !== "all" && it.media_type !== f.mediaType) return false;
      if (f.category !== "all" && it.category !== f.category) return false;

      if (q) {
        const hay = [it.title, it.description, it.category, it.file_name, it.entry_date, it.billing_month]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  },

  render() {
    const month = window.AppState.month || "2026-12";
    window.AppState.showcaseFilters.month = month;
    if (this._lastGlobalMonth !== month) {
      this._lastGlobalMonth = month;
      window.AppState.showcaseFilters.entryDate = "";
    }
    const cached = this.readCachedMonth(month);
    if (cached) {
      this.items = cached;
      this.loadedMonth = month;
      this.loading = false;
      this.renderDomOnly();
      this.loadItems(true, true);
    } else {
      this.items = [];
      this.loading = true;
      this.renderDomOnly();
      this.loadItems(true, false);
    }
  },

  renderDomOnly() {
    const container = document.getElementById("tab-showcase");
    if (!container) return;

    const isAdmin = window.AppState.role === "admin";
    const f = window.AppState.showcaseFilters;
    const month = window.AppState.month || f.month || "2026-12";
    const monthLabel = window.AppUtils.getMonthLabel(month);

    const baseList = [...this.items];
    const filtered = this.getFilteredList();

    const dailyCount = baseList.filter((x) => x.period_type === "daily").length;
    const weeklyCount = baseList.filter((x) => x.period_type === "weekly").length;
    const monthlyCount = baseList.filter((x) => x.period_type === "monthly").length;
    const photosCount = filtered.filter((x) => x.media_type === "image").length;
    const pdfCount = filtered.filter((x) => x.media_type === "pdf").length;

    const shortMonth = (window.AppConfig?.MONTH_OPTIONS?.find((m) => m.value === month)?.short) || monthLabel;
    const showFilters = Boolean(window.AppState.showShowcaseFilters);
    const hasExtraFilter = f.weekNumber !== "all" || Boolean(f.entryDate) || f.mediaType !== "all" || f.category !== "all";

    container.innerHTML = `
      <!-- Compact Header Strip (Consistent with Visitor Enquiries) -->
      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-2">
          <div class="d-flex align-items-center gap-2" style="min-width:0;">
            <h2 class="h6 fw-bold mb-0 text-truncate"><i class="bi bi-images text-accent me-1"></i>PG Gallery</h2>
            <span class="pill-badge pill-emerald" style="font-size:10px;padding:2px 7px;">${window.AppUtils.escapeHtml(shortMonth)}</span>
          </div>
          ${
            isAdmin
              ? `<button type="button" id="scAddUploadBtn" class="btn btn-glass-emerald btn-sm px-2 py-1 flex-shrink-0" style="font-size:11px;">
                  <i class="bi bi-plus-lg me-1"></i>Add
                </button>`
              : ""
          }
        </div>

        <div class="d-flex align-items-center gap-1 flex-wrap mt-2">
          <button type="button" id="scRefreshBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;" ${this.loading ? "disabled" : ""}>
            <i class="bi bi-arrow-clockwise"></i> ${this.loading ? "..." : "Sync"}
          </button>
          ${
            isAdmin
              ? `<button type="button" id="scSummaryPdfBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;">
                  <i class="bi bi-file-earmark-pdf-fill text-danger"></i> Index PDF
                </button>`
              : ""
          }
        </div>
      </div>

      <!-- 1-Line Compact Stats Strip -->
      <div class="glass-card p-2 px-3 mb-2 d-flex align-items-center justify-content-between gap-2 flex-wrap" style="font-size:11px;">
        <div>
          <span class="text-secondary">Showing:</span> <strong class="text-accent">${filtered.length}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Photos:</span> <strong class="text-primary">${photosCount}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">PDFs:</span> <strong class="text-danger">${pdfCount}</strong>
        </div>
        <span class="text-secondary mono-num" style="font-size:10.5px;">D:${dailyCount} • W:${weeklyCount} • M:${monthlyCount}</span>
      </div>

      <!-- Compact Period + Search + Collapsible Filters -->
      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-1 flex-wrap">
          <div class="view-mode-switch flex-wrap">
            ${[
              ["daily", `Daily (${dailyCount})`],
              ["weekly", `Weekly (${weeklyCount})`],
              ["monthly", `Monthly (${monthlyCount})`],
              ["all", `All (${baseList.length})`],
            ]
              .map(
                ([val, lbl]) => `
                  <button type="button" class="view-mode-btn sc-period-tab ${f.periodType === val ? "active" : ""}" data-period="${val}" style="font-size:10.5px;padding:3px 8px;">
                    ${lbl}
                  </button>
                `
              )
              .join("")}
          </div>

          <div class="d-flex align-items-center gap-1">
            <button type="button" id="scToggleFiltersBtn" class="btn ${showFilters || hasExtraFilter ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-2 py-0" style="font-size:10.5px;min-height:26px;">
              <i class="bi bi-funnel-fill me-1"></i>Filters${hasExtraFilter ? " •" : ""}
            </button>
            <button type="button" id="scResetFiltersBtn" class="btn btn-glass-soft btn-sm px-2 py-0" style="font-size:10.5px;min-height:26px;" title="Reset">
              <i class="bi bi-arrow-counterclockwise"></i>
            </button>
          </div>
        </div>

        <div class="input-group input-group-sm mt-2">
          <span class="input-group-text glass-input border-end-0"><i class="bi bi-search"></i></span>
          <input type="text" id="scSearchInput" class="form-control glass-input border-start-0" style="min-height:30px;font-size:0.78rem;" value="${window.AppUtils.escapeHtml(f.search || "")}" placeholder="Search title, notes..." />
        </div>

        ${
          showFilters
            ? `<div class="showcase-filter-grid mt-2 pt-2 border-top border-secondary-subtle">
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="scWeekSelect">Week</label>
                  <select id="scWeekSelect" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.weekNumber === "all" ? "selected" : ""}>All Weeks</option>
                    <option value="1" ${String(f.weekNumber) === "1" ? "selected" : ""}>Week 1 (1–7)</option>
                    <option value="2" ${String(f.weekNumber) === "2" ? "selected" : ""}>Week 2 (8–14)</option>
                    <option value="3" ${String(f.weekNumber) === "3" ? "selected" : ""}>Week 3 (15–21)</option>
                    <option value="4" ${String(f.weekNumber) === "4" ? "selected" : ""}>Week 4 (22–31)</option>
                  </select>
                </div>

                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="scDateFilter">Date</label>
                  <input type="date" id="scDateFilter" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(f.entryDate || "")}" />
                </div>

                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="scMediaFilter">Media</label>
                  <select id="scMediaFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.mediaType === "all" ? "selected" : ""}>All</option>
                    <option value="image" ${f.mediaType === "image" ? "selected" : ""}>Photos</option>
                    <option value="pdf" ${f.mediaType === "pdf" ? "selected" : ""}>PDFs</option>
                  </select>
                </div>

                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="scCategorySelect">Category</label>
                  <select id="scCategorySelect" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.category === "all" ? "selected" : ""}>All</option>
                    ${this.CATEGORIES.map(
                      (cat) => `<option value="${window.AppUtils.escapeHtml(cat)}" ${f.category === cat ? "selected" : ""}>${window.AppUtils.escapeHtml(cat)}</option>`
                    ).join("")}
                  </select>
                </div>
              </div>`
            : ""
        }
      </div>

      <!-- Showcase Grid -->
      ${
        this.loading
          ? `<div class="glass-card p-5 text-center mb-3">
              <div class="spinner-border text-accent mb-2"></div>
              <div class="small text-secondary">Loading PG Photos &amp; Reports from Supabase Storage...</div>
            </div>`
          : filtered.length === 0
          ? `<div class="glass-card p-5 text-center mb-3">
              <i class="bi bi-images fs-1 text-secondary opacity-50"></i>
              <h6 class="fw-bold mt-2 mb-1">No Photos or PDFs Found for This Filter</h6>
              <p class="small text-secondary mb-3">
                ${window.AppUtils.escapeHtml(monthLabel)} me abhi is filter (${window.AppUtils.escapeHtml(f.periodType)}) ke liye koi photo ya report nahi hai.
              </p>
              ${
                isAdmin
                  ? `<button type="button" id="scEmptyAddBtn" class="btn btn-glass-emerald btn-sm px-4 py-2">
                      <i class="bi bi-cloud-arrow-up-fill me-1"></i>Upload First PG Photo / PDF
                    </button>`
                  : ""
              }
            </div>`
          : `<div class="sc-cards-grid mb-3">
              ${filtered.map((item, idx) => this.renderCard(item, idx, isAdmin)).join("")}
            </div>`
      }
    `;

    this.bindEvents(filtered);
  },

  renderCard(item, idx, isAdmin) {
    const isPdf = item.media_type === "pdf";
    const sizeLabel = this.formatSize(item.size_bytes);
    const periodRaw = String(item.period_type || "daily").toLowerCase();
    const periodLabel = periodRaw.charAt(0).toUpperCase() + periodRaw.slice(1);
    const periodTextCls = periodRaw === "monthly" ? "text-primary" : periodRaw === "weekly" ? "text-warning" : "text-accent";
    const subtitle = item.description ? item.description : item.category;
    const primaryUrl = window.AppUtils.getPreviewUrl(item.view_url);
    const fallbackUrl = item.fallback_url || "";

    return `
      <div class="glass-card glass-card-hover sc-gallery-card d-flex flex-column justify-content-between">
        <div>
          <div class="sc-thumb-box sc-open-preview mb-2" data-idx="${idx}">
            ${
              isPdf
                ? `<div class="w-100 h-100 d-flex flex-column align-items-center justify-content-center" style="background:rgba(15,23,42,0.04);">
                    <i class="bi bi-file-earmark-pdf-fill text-danger fs-3"></i>
                    <span class="fw-bold text-secondary mt-1" style="font-size:10px;">PDF</span>
                  </div>`
                : `<img src="${window.AppUtils.escapeHtml(primaryUrl)}" data-fallback="${window.AppUtils.escapeHtml(fallbackUrl)}" alt="${window.AppUtils.escapeHtml(item.title)}" loading="lazy" decoding="async" style="width:100%;height:100%;object-fit:cover;display:block;" onerror="if(!this.dataset.fb && this.dataset.fallback){this.dataset.fb='1';this.src=this.dataset.fallback;}else{this.src='/assets/samples/receipt-sample.svg';}" />`
            }
            <span class="sc-overlay-pill ${periodTextCls}">${window.AppUtils.escapeHtml(periodLabel)}</span>
            <span class="sc-overlay-date mono-num">${window.AppUtils.escapeHtml(window.AppUtils.formatDate(item.entry_date))}</span>
          </div>

          <div class="d-flex align-items-center justify-content-between gap-1">
            <div class="fw-bold text-truncate" style="font-size:12px;line-height:1.25;">${window.AppUtils.escapeHtml(item.title)}</div>
            ${sizeLabel ? `<span class="text-muted mono-num flex-shrink-0" style="font-size:9.5px;">${sizeLabel}</span>` : ""}
          </div>
          <div class="text-secondary text-truncate" style="font-size:10.5px;line-height:1.25;margin-top:2px;">${window.AppUtils.escapeHtml(subtitle || "-")}</div>
        </div>

        <div class="d-flex align-items-center gap-1 mt-2 pt-1 border-top border-secondary-subtle">
          <button type="button" class="btn btn-glass-soft btn-sm flex-grow-1 sc-open-preview text-nowrap" data-idx="${idx}" style="font-size:10.5px;padding:3px 6px;">
            <i class="bi bi-eye me-1"></i>Preview
          </button>
          <a href="${window.AppUtils.escapeHtml(item.download_url)}" class="btn btn-glass-soft btn-sm px-2 text-nowrap flex-shrink-0" style="font-size:10.5px;padding:3px 6px;" title="Download">
            <i class="bi bi-download"></i><span class="d-none d-sm-inline ms-1">Save</span>
          </a>
          ${
            isAdmin
              ? `<button type="button" class="btn btn-glass-soft btn-sm px-1 sc-edit-item-btn flex-shrink-0" data-id="${item.id}" style="padding:3px 5px;font-size:10.5px;" title="Edit"><i class="bi bi-pencil-square text-primary"></i></button>
                 <button type="button" class="btn btn-glass-soft btn-sm px-1 sc-del-item-btn flex-shrink-0" data-id="${item.id}" style="padding:3px 5px;font-size:10.5px;" title="Delete"><i class="bi bi-trash3-fill text-danger"></i></button>`
              : ""
          }
        </div>
      </div>
    `;
  },

  bindEvents(filtered) {
    const f = window.AppState.showcaseFilters;

    document.getElementById("scBackToMoreBtn")?.addEventListener("click", () => {
      window.AppMain.switchTab("more");
    });

    document.getElementById("scRefreshBtn")?.addEventListener("click", () => {
      this.loadItems(true);
    });

    document.querySelectorAll(".sc-period-tab").forEach((b) => {
      b.addEventListener("click", () => {
        f.periodType = b.dataset.period || "all";
        this.renderDomOnly();
      });
    });

    document.getElementById("scToggleFiltersBtn")?.addEventListener("click", () => {
      window.AppState.showShowcaseFilters = !window.AppState.showShowcaseFilters;
      this.renderDomOnly();
    });

    document.getElementById("scWeekSelect")?.addEventListener("change", (e) => {
      f.weekNumber = e.target.value;
      this.renderDomOnly();
    });

    document.getElementById("scDateFilter")?.addEventListener("change", (e) => {
      f.entryDate = e.target.value;
      this.renderDomOnly();
    });

    document.getElementById("scMediaFilter")?.addEventListener("change", (e) => {
      f.mediaType = e.target.value;
      this.renderDomOnly();
    });

    document.getElementById("scCategorySelect")?.addEventListener("change", (e) => {
      f.category = e.target.value || "all";
      this.renderDomOnly();
    });

    document.getElementById("scSearchInput")?.addEventListener("input", (e) => {
      f.search = e.target.value;
      clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(() => {
        const el = document.getElementById("scSearchInput");
        const pos = el ? el.selectionStart : 0;
        this.renderDomOnly();
        const next = document.getElementById("scSearchInput");
        if (next) {
          next.focus();
          next.setSelectionRange(pos, pos);
        }
      }, 140);
    });

    document.getElementById("scResetFiltersBtn")?.addEventListener("click", () => {
      window.AppState.showcaseFilters = {
        month: window.AppState.month || "2026-12",
        periodType: "all",
        weekNumber: "all",
        entryDate: "",
        mediaType: "all",
        category: "all",
        search: "",
      };
      this.renderDomOnly();
    });

    document.getElementById("scAddUploadBtn")?.addEventListener("click", () => this.openUploadModal());
    document.getElementById("scEmptyAddBtn")?.addEventListener("click", () => this.openUploadModal());
    document.getElementById("scSummaryPdfBtn")?.addEventListener("click", () => this.downloadShowcaseSummaryPdf(filtered));

    document.querySelectorAll(".sc-open-preview").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const idx = Number(el.dataset.idx);
        if (filtered[idx]) this.openPreviewModal(filtered, idx);
      });
    });

    document.querySelectorAll(".sc-edit-item-btn").forEach((b) => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const item = this.items.find((x) => Number(x.id) === Number(b.dataset.id));
        if (item) this.openEditModal(item);
      });
    });

    document.querySelectorAll(".sc-del-item-btn").forEach((b) => {
      b.addEventListener("click", async (e) => {
        e.stopPropagation();
        const item = this.items.find((x) => Number(x.id) === Number(b.dataset.id));
        if (!item || !window.confirm(`Delete "${item.title}" from PG Showcase & Storage?`)) return;
        try {
          await window.apiFetch(`/api/storage?scope=showcase&id=${item.id}`, { method: "DELETE" });
          await this.loadItems(true);
          window.AppNotifications.showToast("Removed", `"${item.title}" deleted cleanly.`, "warning");
        } catch (err) {
          window.AppNotifications.showToast("Delete Error", err.message, "danger");
        }
      });
    });
  },

  openUploadModal() {
    const f = window.AppState.showcaseFilters;
    const defaultMonth = f.month && f.month !== "all" ? f.month : window.AppState.month || "2026-12";
    const todayStr = new Date().toISOString().slice(0, 10);
    const defaultDate = todayStr.startsWith(defaultMonth) ? todayStr : `${defaultMonth}-01`;
    const defaultPeriod = ["daily", "weekly", "monthly"].includes(f.periodType) ? f.periodType : "daily";

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <div>
            <h5 class="fw-bold mb-0"><i class="bi bi-cloud-arrow-up-fill text-accent me-1"></i>Add Elite Stay PG Photos / PDFs</h5>
            <div class="small text-secondary">Upload daily, weekly or monthly PG photos &amp; PDFs (single or multi-select)</div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>

        <form id="scUploadForm" class="row g-2">
          <div class="col-12">
            <label class="form-label small fw-bold mb-1">Select Photos or PDF Reports *</label>
            <input type="file" id="sc_files" class="form-control form-control-sm glass-input" accept="image/*,.pdf" multiple required />
            <div class="text-muted mt-1" style="font-size:10px;">Max 200 KB per image/PDF (JPG, PNG, WEBP, GIF, PDF). Stored safely in Supabase Storage.</div>
          </div>

          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Month (Dec 2026 – Dec 2027)</label>
            <select id="sc_month" class="form-select form-select-sm glass-input">
              ${window.AppConfig.MONTH_OPTIONS.map((m) => `<option value="${m.value}" ${defaultMonth === m.value ? "selected" : ""}>${m.label}</option>`).join("")}
            </select>
          </div>
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Entry Date</label>
            <input type="date" id="sc_date" class="form-control form-control-sm glass-input" value="${defaultDate}" required />
          </div>

          <div class="col-4">
            <label class="form-label small fw-bold mb-1">Period Type</label>
            <select id="sc_period" class="form-select form-select-sm glass-input">
              <option value="daily" ${defaultPeriod === "daily" ? "selected" : ""}>Daily</option>
              <option value="weekly" ${defaultPeriod === "weekly" ? "selected" : ""}>Weekly</option>
              <option value="monthly" ${defaultPeriod === "monthly" ? "selected" : ""}>Monthly</option>
            </select>
          </div>
          <div class="col-4">
            <label class="form-label small fw-bold mb-1">Week (1–4)</label>
            <select id="sc_week" class="form-select form-select-sm glass-input">
              ${[1, 2, 3, 4].map((w) => `<option value="${w}" ${this.computeWeek(defaultDate) === w ? "selected" : ""}>Week ${w}</option>`).join("")}
            </select>
          </div>
          <div class="col-4">
            <label class="form-label small fw-bold mb-1">Category</label>
            <select id="sc_category" class="form-select form-select-sm glass-input">
              ${this.CATEGORIES.map((c) => `<option value="${window.AppUtils.escapeHtml(c)}">${window.AppUtils.escapeHtml(c)}</option>`).join("")}
            </select>
          </div>

          <div class="col-12">
            <label class="form-label small fw-bold mb-1">Title (Optional for multi-file upload)</label>
            <input type="text" id="sc_title" class="form-control form-control-sm glass-input" placeholder="e.g. Room Inspection, Daily Food Menu, Week 1 Report" />
          </div>
          <div class="col-12">
            <label class="form-label small fw-bold mb-1">Owner Notes / Caption</label>
            <input type="text" id="sc_desc" class="form-control form-control-sm glass-input" placeholder="Optional details for owner presentation..." />
          </div>

          <div class="col-12 mt-3">
            <button type="submit" id="scUploadSubmitBtn" class="btn btn-glass-emerald w-100 py-2">
              <i class="bi bi-cloud-arrow-up-fill me-1"></i>Upload to Owner Showcase
            </button>
          </div>
        </form>
      </div>
    `);

    document.getElementById("sc_files")?.addEventListener("change", (e) => {
      const inp = e.target;
      const files = Array.from(inp.files || []);
      for (const file of files) {
        const check = window.AppUtils.validateUploadFile(file, inp, true);
        if (!check.ok) return;
      }
    });

    document.getElementById("sc_date")?.addEventListener("change", (e) => {
      const val = e.target.value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        const w = this.computeWeek(val);
        document.getElementById("sc_week").value = String(w);
        const ym = val.slice(0, 7);
        const mSel = document.getElementById("sc_month");
        if (Array.from(mSel.options).some((o) => o.value === ym)) mSel.value = ym;
      }
    });

    document.getElementById("scUploadForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const filesInp = document.getElementById("sc_files");
      const files = Array.from(filesInp?.files || []);
      if (!files.length) return;
      for (const f of files) {
        const check = window.AppUtils.validateUploadFile(f, filesInp, true);
        if (!check.ok) return;
      }

      const btn = document.getElementById("scUploadSubmitBtn");
      btn.disabled = true;

      const billingMonth = document.getElementById("sc_month").value;
      const entryDate = document.getElementById("sc_date").value;
      const periodType = document.getElementById("sc_period").value;
      const weekNumber = /^\d{4}-\d{2}-\d{2}$/.test(entryDate)
        ? this.computeWeek(entryDate)
        : Number(document.getElementById("sc_week").value || 1);
      const category = document.getElementById("sc_category").value;
      const customTitle = document.getElementById("sc_title").value.trim();
      const description = document.getElementById("sc_desc").value.trim();

      let uploadedCount = 0;
      try {
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Uploading ${i + 1}/${files.length}...`;

          const base64Data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });

          const mimeType = file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/jpeg");
          const itemTitle = customTitle
            ? files.length > 1
              ? `${customTitle} (${i + 1})`
              : customTitle
            : file.name.replace(/\.[^.]+$/, "");

          await window.apiFetch("/api/storage", {
            method: "POST",
            body: JSON.stringify({
              scope: "showcase",
              billingMonth,
              entryDate,
              weekNumber,
              periodType,
              category,
              title: itemTitle,
              description,
              fileName: file.name,
              mimeType,
              base64Data,
            }),
          });
          uploadedCount += 1;
        }

        window.AppState.month = billingMonth;
        window.AppState.showcaseFilters.month = billingMonth;
        const monthSel = document.getElementById("monthSelect");
        if (monthSel) monthSel.value = billingMonth;
        window.AppModal.close();
        await this.loadItems(true);
        window.AppNotifications.showToast("Uploaded!", `Added ${uploadedCount} item(s) to PG Showcase.`, "success");
      } catch (err) {
        btn.disabled = false;
        btn.innerHTML = `<i class="bi bi-cloud-arrow-up-fill me-1"></i>Retry Upload`;
        window.AppNotifications.showToast("Upload Error", err.message, "danger");
      }
    });
  },

  openEditModal(item) {
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-pencil-square text-primary me-1"></i>Edit Showcase Item</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>
        <form id="scEditForm" class="row g-2">
          <div class="col-12">
            <label class="form-label small fw-bold mb-1">Title *</label>
            <input type="text" id="sce_title" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(item.title)}" required />
          </div>
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Month</label>
            <select id="sce_month" class="form-select form-select-sm glass-input">
              ${window.AppConfig.MONTH_OPTIONS.map((m) => `<option value="${m.value}" ${item.billing_month === m.value ? "selected" : ""}>${m.label}</option>`).join("")}
            </select>
          </div>
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Date</label>
            <input type="date" id="sce_date" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(item.entry_date)}" required />
          </div>
          <div class="col-4">
            <label class="form-label small fw-bold mb-1">Period</label>
            <select id="sce_period" class="form-select form-select-sm glass-input">
              <option value="daily" ${item.period_type === "daily" ? "selected" : ""}>Daily</option>
              <option value="weekly" ${item.period_type === "weekly" ? "selected" : ""}>Weekly</option>
              <option value="monthly" ${item.period_type === "monthly" ? "selected" : ""}>Monthly</option>
            </select>
          </div>
          <div class="col-4">
            <label class="form-label small fw-bold mb-1">Week</label>
            <select id="sce_week" class="form-select form-select-sm glass-input">
              ${[1, 2, 3, 4].map((w) => `<option value="${w}" ${Number(item.week_number) === w ? "selected" : ""}>Week ${w}</option>`).join("")}
            </select>
          </div>
          <div class="col-4">
            <label class="form-label small fw-bold mb-1">Category</label>
            <select id="sce_category" class="form-select form-select-sm glass-input">
              ${this.CATEGORIES.map((c) => `<option value="${window.AppUtils.escapeHtml(c)}" ${item.category === c ? "selected" : ""}>${window.AppUtils.escapeHtml(c)}</option>`).join("")}
            </select>
          </div>
          <div class="col-12">
            <label class="form-label small fw-bold mb-1">Notes</label>
            <input type="text" id="sce_desc" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(item.description || "")}" />
          </div>
          <div class="col-12 mt-3">
            <button type="submit" class="btn btn-glass-emerald w-100 py-2">Save Changes</button>
          </div>
        </form>
      </div>
    `);

    document.getElementById("sce_date")?.addEventListener("change", (e) => {
      const val = e.target.value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        const w = this.computeWeek(val);
        document.getElementById("sce_week").value = String(w);
        const ym = val.slice(0, 7);
        const mSel = document.getElementById("sce_month");
        if (mSel && Array.from(mSel.options).some((o) => o.value === ym)) mSel.value = ym;
      }
    });

    document.getElementById("scEditForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const entryDate = document.getElementById("sce_date").value;
      const computedWeek = /^\d{4}-\d{2}-\d{2}$/.test(entryDate)
        ? this.computeWeek(entryDate)
        : Number(document.getElementById("sce_week").value);
      try {
        await window.apiFetch("/api/storage", {
          method: "PATCH",
          body: JSON.stringify({
            scope: "showcase",
            id: item.id,
            title: document.getElementById("sce_title").value.trim(),
            billingMonth: document.getElementById("sce_month").value,
            entryDate,
            periodType: document.getElementById("sce_period").value,
            weekNumber: computedWeek,
            category: document.getElementById("sce_category").value,
            description: document.getElementById("sce_desc").value.trim(),
          }),
        });
        window.AppModal.close();
        await this.loadItems(true);
        window.AppNotifications.showToast("Updated", "Showcase entry saved.", "success");
      } catch (err) {
        window.AppNotifications.showToast("Update Error", err.message, "danger");
      }
    });
  },

  openPreviewModal(list, startIndex) {
    let idx = startIndex;
    const renderPreview = () => {
      const item = list[idx];
      if (!item) return;
      const isPdf = item.media_type === "pdf";
      const weekNum = item.entry_date ? this.computeWeek(item.entry_date) : Number(item.week_number || 1);
      const sizeLabel = this.formatSize(item.size_bytes);
      const primaryUrl = window.AppUtils.getPreviewUrl(item.view_url);
      const fallbackUrl = item.fallback_url || "";

      window.AppModal.open(`
        <div class="p-3">
          <div class="d-flex align-items-center justify-content-between gap-2 mb-2">
            <div class="d-flex align-items-center gap-2 small fw-bold text-secondary">
              <i class="bi ${isPdf ? "bi-file-earmark-pdf-fill text-danger" : "bi-image-fill text-accent"}"></i>
              <span>${isPdf ? "PDF Preview" : "Photo Preview"}</span>
              ${sizeLabel ? `<span class="pill-badge pill-indigo mono-num" style="font-size:10px;padding:1px 7px;">${sizeLabel}</span>` : ""}
            </div>
            <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
          </div>

          <div class="rounded-4 overflow-hidden mb-2 text-center" style="background:rgba(15,23,42,0.05);border:1px solid rgba(15,23,42,0.08);">
            ${
              isPdf
                ? `<iframe src="${window.AppUtils.escapeHtml(primaryUrl)}" class="w-100 border-0" style="height:min(44dvh,300px);display:block;" title="${window.AppUtils.escapeHtml(item.title)}"></iframe>`
                : `<img src="${window.AppUtils.escapeHtml(primaryUrl)}" data-fallback="${window.AppUtils.escapeHtml(fallbackUrl)}" style="max-height:min(44dvh,300px);width:100%;object-fit:contain;display:block;margin:0 auto;" onerror="if(!this.dataset.fb && this.dataset.fallback){this.dataset.fb='1';this.src=this.dataset.fallback;}else{this.src='/assets/samples/receipt-sample.svg';}" />`
            }
          </div>

          <h6 class="fw-bold mb-1" style="word-break:break-word;line-height:1.3;font-size:14px;">${window.AppUtils.escapeHtml(item.title)}</h6>
          <div class="d-flex align-items-center gap-1 flex-wrap mb-2">
            <span class="pill-badge ${this.getBadgeForPeriod(item.period_type)}" style="font-size:10px;padding:2px 7px;">${window.AppUtils.escapeHtml(String(item.period_type || "daily").toUpperCase())}</span>
            <span class="pill-badge pill-emerald" style="font-size:10px;padding:2px 7px;">${window.AppUtils.escapeHtml(item.category || "")}</span>
            <span class="pill-badge pill-amber" style="font-size:10px;padding:2px 7px;">Week ${weekNum}</span>
            <span class="pill-badge pill-indigo" style="font-size:10px;padding:2px 7px;">${window.AppUtils.escapeHtml(window.AppUtils.formatDate(item.entry_date))}</span>
          </div>

          ${
            item.description
              ? `<div class="glass-inset p-2 mb-2 text-secondary" style="font-size:12px;max-height:82px;overflow-y:auto;white-space:pre-wrap;word-break:break-word;line-height:1.4;">${window.AppUtils.escapeHtml(item.description)}</div>`
              : ""
          }

          <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap pt-1 border-top border-secondary-subtle">
            <div class="d-flex gap-1">
              <button type="button" id="scPrevSlideBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;" ${idx <= 0 ? "disabled" : ""}>
                <i class="bi bi-chevron-left me-1"></i>Prev
              </button>
              <button type="button" id="scNextSlideBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;" ${idx >= list.length - 1 ? "disabled" : ""}>
                Next<i class="bi bi-chevron-right ms-1"></i>
              </button>
            </div>
            <div class="d-flex gap-1">
              <a href="${window.AppUtils.escapeHtml(primaryUrl)}" target="_blank" rel="noopener" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
                <i class="bi bi-box-arrow-up-right me-1"></i>Open Full
              </a>
              <a href="${window.AppUtils.escapeHtml(item.download_url)}" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:11px;">
                <i class="bi bi-download me-1"></i>Download
              </a>
            </div>
          </div>
        </div>
      `);

      document.getElementById("scPrevSlideBtn")?.addEventListener("click", () => {
        if (idx > 0) { idx -= 1; renderPreview(); }
      });
      document.getElementById("scNextSlideBtn")?.addEventListener("click", () => {
        if (idx < list.length - 1) { idx += 1; renderPreview(); }
      });
    };

    renderPreview();
  },

  downloadShowcaseSummaryPdf(list) {
    if (window.AppState.role !== "admin") return;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const f = window.AppState.showcaseFilters;
    const monthLabel = f.month === "all" ? "Dec 2026 - Dec 2027" : window.AppUtils.getMonthLabel(f.month);
    const pgName = window.AppState.settings?.pg_name || "The Elite Stay PG";

    doc.setFillColor(11, 44, 94);
    doc.roundedRect(12, 10, 273, 22, 4, 4, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13.5);
    doc.text(`${pgName} — Owner Photos & Reports Showcase Index`, 18, 19);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.text(`Period: ${monthLabel} | Filter: ${String(f.periodType).toUpperCase()} | Total Entries: ${list.length}`, 18, 27);

    const rows = (list || []).map((it, i) => [
      i + 1,
      it.entry_date || "-",
      `Week ${it.week_number || 1}`,
      String(it.period_type || "daily").toUpperCase(),
      String(it.media_type || "image").toUpperCase(),
      it.category || "-",
      it.title || "-",
      it.description || "-",
    ]);

    doc.autoTable({
      startY: 36,
      head: [["#", "Date", "Week", "Period", "Type", "Category", "Title", "Description"]],
      body: rows.length ? rows : [["-", "-", "-", "-", "-", "-", "No showcase items", "-"]],
      styles: { fontSize: 7.6, cellPadding: 2 },
      headStyles: { fillColor: [11, 44, 94], textColor: 255 },
      margin: { left: 12, right: 12 },
    });

    const tag = (f.month || "all").replace(/[^a-zA-Z0-9_-]/g, "_");
    doc.save(`EliteStay-Showcase-Index-${tag}.pdf`);
    window.AppNotifications.showToast("Index PDF Saved", "Downloaded Showcase index PDF.", "success");
  },
};
