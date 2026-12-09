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
  portalItems: [],
  loading: false,
  loadedMonth: null,
  loadedIncludePortal: null,

  CATEGORIES: [
    "PG Campus & Rooms",
    "Food / Mess",
    "Maintenance / Cleanliness",
    "Financial Report",
    "Attendance / Event",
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

  async loadItems(force = false) {
    const f = window.AppState.showcaseFilters;
    const month = f.month || window.AppState.month || "2026-12";
    const includePortal = window.AppState.role === "admin" && Boolean(f.includePortal);

    if (!force && this.loadedMonth === month && this.loadedIncludePortal === includePortal) {
      return;
    }

    this.loading = true;
    this.renderDomOnly();
    try {
      const url = `/api/storage?scope=showcase&month=${encodeURIComponent(month)}${includePortal ? "&includePortal=1" : ""}`;
      const res = await window.apiFetch(url);
      this.items = res.items || [];
      this.portalItems = res.portalItems || [];
      this.loadedMonth = month;
      this.loadedIncludePortal = includePortal;
    } catch (err) {
      window.AppNotifications.showToast("Load Error", err.message, "danger");
    } finally {
      this.loading = false;
      if (window.AppState.activeTab === "showcase") {
        this.renderDomOnly();
      }
    }
  },

  getFilteredList() {
    const f = window.AppState.showcaseFilters;
    const isAdmin = window.AppState.role === "admin";
    const combined =
      isAdmin && f.includePortal
        ? [...this.items, ...this.portalItems]
        : [...this.items];

    const q = String(f.search || "").trim().toLowerCase();

    return combined.filter((it) => {
      if (f.periodType !== "all" && it.period_type !== f.periodType) return false;
      if (f.weekNumber !== "all" && Number(it.week_number) !== Number(f.weekNumber)) return false;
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
    if (this._lastGlobalMonth !== window.AppState.month) {
      this._lastGlobalMonth = window.AppState.month;
      window.AppState.showcaseFilters.month = window.AppState.month || "2026-12";
    }
    this.renderDomOnly();
    this.loadItems(false);
  },

  renderDomOnly() {
    const container = document.getElementById("tab-showcase");
    if (!container) return;

    const isAdmin = window.AppState.role === "admin";
    const f = window.AppState.showcaseFilters;
    const monthLabel =
      f.month === "all"
        ? "All Months (Dec 2026 – Dec 2027)"
        : window.AppUtils.getMonthLabel(f.month);

    const isAllPortal = isAdmin && Boolean(f.includePortal);
    const baseList = isAllPortal ? [...this.items, ...this.portalItems] : [...this.items];
    const filtered = this.getFilteredList();

    const dailyCount = baseList.filter((x) => x.period_type === "daily").length;
    const weeklyCount = baseList.filter((x) => x.period_type === "weekly").length;
    const monthlyCount = baseList.filter((x) => x.period_type === "monthly").length;
    const photosCount = filtered.filter((x) => x.media_type === "image").length;
    const pdfCount = filtered.filter((x) => x.media_type === "pdf").length;

    container.innerHTML = `
      <!-- Header Strip -->
      <div class="glass-card p-3 mb-3">
        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
          <div class="d-flex align-items-center gap-2 flex-wrap">
            <button type="button" id="scBackToMoreBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
              <i class="bi bi-arrow-left me-1"></i>More
            </button>
            <div>
              <h2 class="h6 fw-bold mb-0"><i class="bi bi-images text-accent me-1"></i>PG Photos &amp; Reports Showcase</h2>
              <div class="text-secondary" style="font-size:11px;">
                Daily, Weekly &amp; Monthly Elite Stay PG Gallery &amp; PDFs • <strong>${window.AppUtils.escapeHtml(monthLabel)}</strong>
              </div>
            </div>
          </div>

          <div class="d-flex align-items-center gap-2 flex-wrap">
            <button type="button" id="scRefreshBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;" ${this.loading ? "disabled" : ""}>
              <i class="bi bi-arrow-clockwise me-1"></i>${this.loading ? "Loading..." : "Refresh"}
            </button>
            ${
              isAdmin
                ? `<button type="button" id="scSummaryPdfBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;" title="Download Showcase Index PDF">
                    <i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>Index PDF
                  </button>
                  <button type="button" id="scAddUploadBtn" class="btn btn-glass-emerald btn-sm px-3 py-1" style="font-size:11.5px;">
                    <i class="bi bi-cloud-arrow-up-fill me-1"></i>Add Photo / PDF
                  </button>`
                : ""
            }
          </div>
        </div>

        <!-- 4 Main Period Filter Tabs: Daily | Weekly | Monthly | All of Selected Month -->
        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mt-3 pt-2 border-top border-secondary-subtle">
          <div class="view-mode-switch flex-wrap">
            ${[
              ["daily", `Daily (${dailyCount})`],
              ["weekly", `Weekly (${weeklyCount})`],
              ["monthly", `Monthly (${monthlyCount})`],
              ["all", `All of Month (${baseList.length})`],
            ]
              .map(
                ([val, lbl]) => `
              <button type="button" class="view-mode-btn sc-period-tab ${f.periodType === val ? "active" : ""}" data-period="${val}">
                ${lbl}
              </button>
            `
              )
              .join("")}
          </div>

          ${
            isAdmin
              ? `<div class="form-check form-switch mb-0">
                  <input class="form-check-input" type="checkbox" id="scIncludePortalSwitch" ${f.includePortal ? "checked" : ""} />
                  <label class="form-check-label small fw-semibold" style="font-size:11px;" for="scIncludePortalSwitch">
                    Include Auto-Generated PDFs &amp; Bills
                  </label>
                </div>`
              : ""
          }
        </div>
      </div>

      <!-- Summary KPIs -->
      <div class="kpi-grid mb-3">
        <div class="glass-card p-3">
          <div class="text-muted fw-bold" style="font-size:10.5px;">SHOWING ITEMS</div>
          <div class="fs-4 fw-bold mono-num text-accent mt-1">${filtered.length}</div>
          <div class="text-secondary" style="font-size:11px;">${window.AppUtils.escapeHtml(monthLabel)}</div>
        </div>
        <div class="glass-card p-3">
          <div class="text-muted fw-bold" style="font-size:10.5px;">PG PHOTOS</div>
          <div class="fs-4 fw-bold mono-num text-primary mt-1">${photosCount}</div>
          <div class="text-secondary" style="font-size:11px;">Click any photo to zoom</div>
        </div>
        <div class="glass-card p-3">
          <div class="text-muted fw-bold" style="font-size:10.5px;">PDF REPORTS</div>
          <div class="fs-4 fw-bold mono-num text-danger mt-1">${pdfCount}</div>
          <div class="text-secondary" style="font-size:11px;">Instant View / Download</div>
        </div>
        <div class="glass-card p-3">
          <div class="text-muted fw-bold" style="font-size:10.5px;">PERIOD BREAKDOWN</div>
          <div class="fw-bold mono-num text-accent mt-1" style="font-size:13px;">D:${dailyCount} • W:${weeklyCount} • M:${monthlyCount}</div>
          <div class="text-secondary" style="font-size:11px;">Daily / Weekly / Monthly</div>
        </div>
      </div>

      <!-- Month (Dec 2026 - Dec 2027), Week, Date, Category & Search Filters -->
      <div class="glass-card p-3 mb-3">
        <div class="row g-2">
          <div class="col-12 col-sm-6 col-lg-3">
            <label class="form-label mb-1 fw-bold text-secondary" style="font-size:10.5px;">Month (Dec 2026 – Dec 2027)</label>
            <select id="scMonthSelect" class="form-select form-select-sm glass-input">
              <option value="all" ${f.month === "all" ? "selected" : ""}>All Months (Dec 2026 – Dec 2027)</option>
              ${window.AppConfig.MONTH_OPTIONS.map(
                (m) => `<option value="${m.value}" ${f.month === m.value ? "selected" : ""}>${m.label}</option>`
              ).join("")}
            </select>
          </div>

          <div class="col-6 col-sm-3 col-lg-2">
            <label class="form-label mb-1 fw-bold text-secondary" style="font-size:10.5px;">Week Wise</label>
            <select id="scWeekSelect" class="form-select form-select-sm glass-input">
              <option value="all" ${f.weekNumber === "all" ? "selected" : ""}>All Weeks</option>
              <option value="1" ${String(f.weekNumber) === "1" ? "selected" : ""}>Week 1 (1–7)</option>
              <option value="2" ${String(f.weekNumber) === "2" ? "selected" : ""}>Week 2 (8–14)</option>
              <option value="3" ${String(f.weekNumber) === "3" ? "selected" : ""}>Week 3 (15–21)</option>
              <option value="4" ${String(f.weekNumber) === "4" ? "selected" : ""}>Week 4 (22–31)</option>
            </select>
          </div>

          <div class="col-6 col-sm-3 col-lg-2">
            <label class="form-label mb-1 fw-bold text-secondary" style="font-size:10.5px;">Exact Date (Daily)</label>
            <input type="date" id="scDateFilter" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(f.entryDate || "")}" />
          </div>

          <div class="col-6 col-sm-4 col-lg-2">
            <label class="form-label mb-1 fw-bold text-secondary" style="font-size:10.5px;">Media Type</label>
            <select id="scMediaFilter" class="form-select form-select-sm glass-input">
              <option value="all" ${f.mediaType === "all" ? "selected" : ""}>All (Photos + PDFs)</option>
              <option value="image" ${f.mediaType === "image" ? "selected" : ""}>Photos Only</option>
              <option value="pdf" ${f.mediaType === "pdf" ? "selected" : ""}>PDF Reports Only</option>
            </select>
          </div>

          <div class="col-6 col-sm-4 col-lg-3">
            <label class="form-label mb-1 fw-bold text-secondary" style="font-size:10.5px;">Category / Search</label>
            <input type="text" id="scSearchInput" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(f.search || "")}" placeholder="Search title, category..." />
          </div>
        </div>

        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mt-2 pt-2 border-top border-secondary-subtle">
          <div class="d-flex flex-wrap gap-1">
            ${["all", ...this.CATEGORIES]
              .map(
                (cat) => `
              <button type="button" class="btn btn-sm py-0 px-2 sc-cat-pill ${f.category === cat ? "btn-glass-dark" : "btn-glass-soft"}" data-cat="${window.AppUtils.escapeHtml(cat)}" style="font-size:10.5px;">
                ${cat === "all" ? "All Categories" : window.AppUtils.escapeHtml(cat)}
              </button>
            `
              )
              .join("")}
          </div>
          <button type="button" id="scResetFiltersBtn" class="btn btn-glass-soft btn-sm py-0 px-2" style="font-size:11px;">
            Reset Filters
          </button>
        </div>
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
          : `<div class="row g-3 mb-3">
              ${filtered.map((item, idx) => this.renderCard(item, idx, isAdmin)).join("")}
            </div>`
      }
    `;

    this.bindEvents(filtered);
  },

  renderCard(item, idx, isAdmin) {
    const isPdf = item.media_type === "pdf";
    const isPortalSrc = item.source !== "showcase";
    const sizeLabel = item.size_bytes > 0 ? `${(Number(item.size_bytes) / 1024).toFixed(1)} KB` : "";

    return `
      <div class="col-12 col-sm-6 col-lg-4">
        <div class="glass-card glass-card-hover p-3 h-100 d-flex flex-column justify-content-between">
          <div>
            <div class="d-flex align-items-center justify-content-between gap-1 mb-2">
              <div class="d-flex align-items-center gap-1 flex-wrap">
                <span class="pill-badge ${this.getBadgeForPeriod(item.period_type)}" style="font-size:10px;padding:2px 8px;">
                  ${window.AppUtils.escapeHtml(String(item.period_type || "daily").toUpperCase())}
                </span>
                <span class="pill-badge pill-amber" style="font-size:10px;padding:2px 7px;">
                  Week ${Number(item.week_number || 1)}
                </span>
              </div>
              <span class="text-muted mono-num" style="font-size:10px;">
                ${window.AppUtils.escapeHtml(window.AppUtils.formatDate(item.entry_date))}
              </span>
            </div>

            ${
              isPdf
                ? `<div class="rounded-4 glass-inset text-center py-4 mb-2 sc-open-preview" data-idx="${idx}" style="cursor:pointer;">
                    <i class="bi bi-file-earmark-pdf-fill text-danger" style="font-size:2.4rem;"></i>
                    <div class="small fw-bold mt-1">PDF Report</div>
                    <div class="text-muted" style="font-size:10px;">Click to Preview / Download</div>
                  </div>`
                : `<div class="rounded-4 overflow-hidden mb-2 sc-open-preview" data-idx="${idx}" style="cursor:pointer;background:rgba(15,23,42,0.06);">
                    <img src="${window.AppUtils.escapeHtml(window.AppUtils.getPreviewUrl(item.view_url))}" alt="${window.AppUtils.escapeHtml(item.title)}" class="w-100" style="height:175px;object-fit:cover;display:block;" onerror="this.src='/assets/samples/receipt-sample.svg'" />
                  </div>`
            }

            <div class="fw-bold small text-truncate" title="${window.AppUtils.escapeHtml(item.title)}">${window.AppUtils.escapeHtml(item.title)}</div>
            <div class="d-flex align-items-center gap-2 flex-wrap mt-1">
              <span class="text-accent fw-semibold" style="font-size:10.5px;">${window.AppUtils.escapeHtml(item.category)}</span>
              ${sizeLabel ? `<span class="text-muted mono-num" style="font-size:10px;">• ${sizeLabel}</span>` : ""}
              ${isPortalSrc ? `<span class="badge bg-secondary" style="font-size:9px;">Auto Portal File</span>` : ""}
            </div>
            ${
              item.description
                ? `<div class="text-secondary mt-1" style="font-size:11px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
                    ${window.AppUtils.escapeHtml(item.description)}
                  </div>`
                : ""
            }
          </div>

          <div class="d-flex align-items-center justify-content-between gap-1 mt-2 pt-2 border-top border-secondary-subtle">
            <button type="button" class="btn btn-glass-soft btn-sm flex-grow-1 sc-open-preview" data-idx="${idx}" style="font-size:11px;">
              <i class="bi ${isPdf ? "bi-file-earmark-pdf text-danger" : "bi-arrows-fullscreen text-primary"} me-1"></i>${isPdf ? "View PDF" : "Full View"}
            </button>
            <a href="${window.AppUtils.escapeHtml(item.download_url)}" class="btn btn-glass-soft btn-sm px-2 text-accent" title="Download" style="font-size:11px;">
              <i class="bi bi-download"></i>
            </a>
            ${
              isAdmin && !isPortalSrc
                ? `<button type="button" class="btn btn-glass-soft btn-sm px-2 sc-edit-item-btn" data-id="${item.id}" title="Edit Details"><i class="bi bi-pencil-square text-primary"></i></button>
                   <button type="button" class="btn btn-glass-soft btn-sm px-2 sc-del-item-btn" data-id="${item.id}" title="Delete"><i class="bi bi-trash3-fill text-danger"></i></button>`
                : isAdmin && isPortalSrc && item.storage_path
                ? `<button type="button" class="btn btn-glass-emerald btn-sm px-2 sc-publish-item-btn" data-idx="${idx}" style="font-size:10.5px;" title="Copy into Public/Owner Showcase so Client view also shows it">
                    Publish
                  </button>`
                : ""
            }
          </div>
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

    document.getElementById("scIncludePortalSwitch")?.addEventListener("change", (e) => {
      f.includePortal = Boolean(e.target.checked);
      this.loadItems(true);
    });

    document.getElementById("scMonthSelect")?.addEventListener("change", (e) => {
      f.month = e.target.value;
      f.entryDate = "";
      this.loadItems(true);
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

    document.querySelectorAll(".sc-cat-pill").forEach((b) => {
      b.addEventListener("click", () => {
        f.category = b.dataset.cat || "all";
        this.renderDomOnly();
      });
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
        includePortal: Boolean(f.includePortal),
      };
      this.loadItems(true);
    });

    document.getElementById("scAddUploadBtn")?.addEventListener("click", () => this.openUploadModal());
    document.getElementById("scEmptyAddBtn")?.addEventListener("click", () => this.openUploadModal());
    document.getElementById("scSummaryPdfBtn")?.addEventListener("click", () => this.downloadShowcaseSummaryPdf(filtered));

    document.querySelectorAll(".sc-open-preview").forEach((el) => {
      el.addEventListener("click", () => {
        const idx = Number(el.dataset.idx);
        if (filtered[idx]) this.openPreviewModal(filtered, idx);
      });
    });

    document.querySelectorAll(".sc-edit-item-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const item = this.items.find((x) => Number(x.id) === Number(b.dataset.id));
        if (item) this.openEditModal(item);
      });
    });

    document.querySelectorAll(".sc-del-item-btn").forEach((b) => {
      b.addEventListener("click", async () => {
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

    document.querySelectorAll(".sc-publish-item-btn").forEach((b) => {
      b.addEventListener("click", async () => {
        const item = filtered[Number(b.dataset.idx)];
        if (!item || !item.storage_path) return;
        try {
          b.disabled = true;
          b.textContent = "Saving...";
          await window.apiFetch("/api/storage", {
            method: "POST",
            body: JSON.stringify({
              scope: "showcase",
              action: "publish_existing",
              sourcePath: item.storage_path,
              billingMonth: item.billing_month || window.AppState.month || "2026-12",
              entryDate: item.entry_date,
              weekNumber: item.week_number,
              periodType: item.period_type || "monthly",
              category: "Financial Report",
              title: item.title,
              description: item.description,
              fileName: item.file_name,
            }),
          });
          await this.loadItems(true);
          window.AppNotifications.showToast("Published!", "Added to PG Owner Showcase.", "success");
        } catch (err) {
          b.disabled = false;
          b.textContent = "Publish";
          window.AppNotifications.showToast("Publish Failed", err.message, "danger");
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
            <div class="text-muted mt-1" style="font-size:10px;">Max 4 MB per file (JPG, PNG, WEBP, GIF, PDF). Stored safely in Supabase Storage.</div>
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
      const files = Array.from(document.getElementById("sc_files").files || []);
      if (!files.length) return;

      const btn = document.getElementById("scUploadSubmitBtn");
      btn.disabled = true;

      const billingMonth = document.getElementById("sc_month").value;
      const entryDate = document.getElementById("sc_date").value;
      const periodType = document.getElementById("sc_period").value;
      const weekNumber = Number(document.getElementById("sc_week").value || 1);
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

        window.AppState.showcaseFilters.month = billingMonth;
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

    document.getElementById("scEditForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await window.apiFetch("/api/storage", {
          method: "PATCH",
          body: JSON.stringify({
            scope: "showcase",
            id: item.id,
            title: document.getElementById("sce_title").value.trim(),
            billingMonth: document.getElementById("sce_month").value,
            entryDate: document.getElementById("sce_date").value,
            periodType: document.getElementById("sce_period").value,
            weekNumber: Number(document.getElementById("sce_week").value),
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

      window.AppModal.open(`
        <div class="p-3 p-sm-4">
          <div class="d-flex align-items-start justify-content-between gap-2 mb-2">
            <div>
              <div class="d-flex align-items-center gap-1 flex-wrap mb-1">
                <span class="pill-badge ${this.getBadgeForPeriod(item.period_type)}" style="font-size:10px;">${window.AppUtils.escapeHtml(String(item.period_type || "daily").toUpperCase())}</span>
                <span class="pill-badge pill-amber" style="font-size:10px;">Week ${Number(item.week_number || 1)}</span>
                <span class="pill-badge pill-indigo" style="font-size:10px;">${window.AppUtils.escapeHtml(window.AppUtils.formatDate(item.entry_date))}</span>
              </div>
              <h5 class="fw-bold mb-0">${window.AppUtils.escapeHtml(item.title)}</h5>
              <div class="small text-secondary">${window.AppUtils.escapeHtml(item.category)}${item.description ? ` • ${window.AppUtils.escapeHtml(item.description)}` : ""}</div>
            </div>
            <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
          </div>

          <div class="glass-card p-2 text-center mb-3">
            ${
              isPdf
                ? `<iframe src="${window.AppUtils.escapeHtml(item.view_url)}" class="w-100 rounded-3 border" style="height:390px;" title="${window.AppUtils.escapeHtml(item.title)}"></iframe>`
                : `<img src="${window.AppUtils.escapeHtml(window.AppUtils.getPreviewUrl(item.view_url))}" class="img-fluid rounded-4" style="max-height:430px;object-fit:contain;" onerror="this.src='/assets/samples/receipt-sample.svg'" />`
            }
          </div>

          <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
            <div class="d-flex gap-1">
              <button type="button" id="scPrevSlideBtn" class="btn btn-glass-soft btn-sm px-3" ${idx <= 0 ? "disabled" : ""}>
                <i class="bi bi-chevron-left me-1"></i>Prev
              </button>
              <button type="button" id="scNextSlideBtn" class="btn btn-glass-soft btn-sm px-3" ${idx >= list.length - 1 ? "disabled" : ""}>
                Next<i class="bi bi-chevron-right ms-1"></i>
              </button>
            </div>
            <div class="d-flex gap-2">
              <a href="${window.AppUtils.escapeHtml(item.view_url)}" target="_blank" class="btn btn-glass-soft btn-sm px-3">
                <i class="bi bi-box-arrow-up-right me-1"></i>Open Full
              </a>
              <a href="${window.AppUtils.escapeHtml(item.download_url)}" class="btn btn-glass-emerald btn-sm px-3">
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
