/* ==========================================================================
   VISITOR ENQUIRIES PORTAL & ONE-WAY GOOGLE FORM / SHEET AUTO-SYNC
   Once fetched, records stay 100% independent (Admin Add/Edit/Delete never alters Google Sheet).
   ========================================================================== */

window.AppVisitors = {
  visitors: [],
  summary: { total: 0, byRoom: {}, byReferral: {}, byStatus: {} },
  totalAllMonths: 0,
  monthCounts: {},
  setupInfo: null,
  sheetSyncStatus: null,
  formUrl: "https://forms.gle/sQusQkz8KfgMtGpJ9",
  loading: false,
  charts: {},
  _pollTimer: null,
  _armedDeleteId: null,
  _armedDeleteTimer: null,
  _cache: {},
  _limit: 100,
  hasMore: false,

  ROOM_OPTIONS: ["One sharing", "Two sharing", "Three sharing", "Four sharing"],
  REFERRAL_OPTIONS: ["Friend/Reference", "Google Map", "Instagram", "Google"],
  STATUS_OPTIONS: ["New", "Contacted", "Visited", "Converted", "Closed"],

  startAutoPoll() {
    if (this._pollTimer) return;
    this._pollTimer = setInterval(() => {
      if (window.AppState.authenticated && window.AppState.activeTab === "visitors" && !this.loading) {
        this.load(true, false);
      }
    }, 20000);
  },

  async load(silent = false, forceSync = false) {
    this.loading = true;
    if (!silent) this.renderDomOnly();
    try {
      const f = window.AppState.visitorFilters;
      const monthParam = f.scope === "month" ? (window.AppState.month || "2026-12") : "all";
      const qs = `month=${encodeURIComponent(monthParam)}&limit=${this._limit}${forceSync ? "&sync=1" : ""}`;
      const res = await window.apiFetch(`/api/visitors?${qs}`);
      this.visitors = res.visitors || [];
      this.summary = res.summary || { total: 0, byRoom: {}, byReferral: {}, byStatus: {} };
      this.totalAllMonths = Number(res.totalAllMonths || this.visitors.length || 0);
      this.monthCounts = res.monthCounts || {};
      this.hasMore = Boolean(res.hasMore);
      this.setupInfo = res.setupInfo || this.setupInfo;
      this.sheetSyncStatus = res.sheetSyncStatus || null;
      this.formUrl = res.formUrl || this.formUrl;
      this._cache[monthParam] = {
        visitors: this.visitors,
        summary: this.summary,
        totalAllMonths: this.totalAllMonths,
        monthCounts: this.monthCounts,
        hasMore: this.hasMore,
      };
      window.AppState.visitorSummary = {
        totalAll: this.totalAllMonths,
        monthCount: this.monthCounts?.[window.AppState.month || "2026-12"] ?? this.visitors.length,
        newCount: this.summary.byStatus?.New || 0,
        convertedCount: this.summary.byStatus?.Converted || 0,
      };
      if (forceSync && this.sheetSyncStatus?.imported > 0) {
        window.AppNotifications.showToast("Synced", `${this.sheetSyncStatus.imported} new visitor(s) imported.`, "success");
      }
    } catch (err) {
      window.AppNotifications.showToast("Visitors", err.message, "danger");
    } finally {
      this.loading = false;
      this.renderDomOnly();
    }
  },

  render() {
    this.startAutoPoll();
    const f = window.AppState.visitorFilters;
    const monthParam = f.scope === "month" ? (window.AppState.month || "2026-12") : "all";
    const cached = this._cache[monthParam];
    if (cached) {
      this.visitors = cached.visitors;
      this.summary = cached.summary;
      this.totalAllMonths = cached.totalAllMonths;
      this.monthCounts = cached.monthCounts;
      this.hasMore = cached.hasMore;
      this.loading = false;
      this.renderDomOnly();
      this.load(true, false);
    } else {
      this.loading = true;
      this.renderDomOnly();
      this.load(true, false);
    }
  },

  getFilteredVisitors() {
    const f = window.AppState.visitorFilters;
    const q = String(f.search || "").trim().toLowerCase();

    const list = this.visitors.filter((v) => {
      if (f.status !== "all" && v.visit_status !== f.status) return false;
      if (f.roomRequired !== "all" && v.room_required !== f.roomRequired) return false;
      if (f.referralSource !== "all" && v.referral_source !== f.referralSource) return false;
      if (f.favoritesOnly && !v.is_favorite) return false;
      if (q) {
        const hay = [v.full_name, v.mobile_number, v.room_required, v.referral_source, v.visit_status, v.notes, v.billing_month]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (f.sortBy === "oldest") {
      list.sort((a, b) => new Date(a.visit_timestamp) - new Date(b.visit_timestamp));
    } else if (f.sortBy === "name_asc") {
      list.sort((a, b) => String(a.full_name || "").localeCompare(String(b.full_name || "")));
    } else {
      list.sort((a, b) => new Date(b.visit_timestamp) - new Date(a.visit_timestamp));
    }
    return list;
  },

  statusBadgeClass(status) {
    if (status === "Converted") return "pill-emerald";
    if (status === "Visited") return "pill-indigo";
    if (status === "Contacted") return "pill-amber";
    if (status === "Closed") return "pill-rose";
    return "pill-emerald";
  },

  renderDomOnly() {
    const container = document.getElementById("tab-visitors");
    if (!container) return;

    const isAdmin = window.AppState.role === "admin";
    const f = window.AppState.visitorFilters;
    const month = window.AppState.month || "2026-12";
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const shortMonth = (window.AppConfig?.MONTH_OPTIONS?.find((m) => m.value === month)?.short) || monthLabel;
    const filtered = this.getFilteredVisitors();

    const totalCount = this.visitors.length;
    const newCount = this.visitors.filter((v) => v.visit_status === "New").length;
    const followupCount = this.visitors.filter((v) => ["Contacted", "Visited"].includes(v.visit_status)).length;
    const convertedCount = this.visitors.filter((v) => v.visit_status === "Converted").length;

    const roomEntries = Object.entries(this.summary.byRoom || {}).sort((a, b) => b[1] - a[1]);
    const topRoom = roomEntries[0]?.[1] > 0 ? roomEntries[0][0] : "-";
    const selectedMonthCount = this.monthCounts?.[month] ?? (f.scope === "month" ? totalCount : 0);
    const hasExtraFilter = f.status !== "all" || f.roomRequired !== "all" || f.referralSource !== "all" || f.sortBy !== "newest";

    container.innerHTML = `
      <!-- Slim Compact Header -->
      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-2">
          <div class="d-flex align-items-center gap-2" style="min-width:0;">
            <button type="button" id="visBackToMoreBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
              <i class="bi bi-arrow-left"></i>
            </button>
            <h2 class="h6 fw-bold mb-0 text-truncate"><i class="bi bi-person-plus-fill text-accent me-1"></i>Visitors</h2>
            <span class="pill-badge pill-emerald" style="font-size:10px;padding:2px 7px;">${window.AppUtils.escapeHtml(shortMonth)}</span>
          </div>
          ${
            isAdmin
              ? `<button type="button" id="visAddBtn" class="btn btn-glass-emerald btn-sm px-2 py-1 flex-shrink-0" style="font-size:11px;">
                  <i class="bi bi-plus-lg me-1"></i>Add
                </button>`
              : ""
          }
        </div>

        <div class="d-flex align-items-center gap-1 flex-wrap mt-2">
          <button type="button" id="visRefreshBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;" ${this.loading ? "disabled" : ""}>
            <i class="bi bi-arrow-clockwise"></i> ${this.loading ? "..." : "Sync"}
          </button>
          <a href="${window.AppUtils.escapeHtml(this.formUrl)}" target="_blank" rel="noopener" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;">
            <i class="bi bi-box-arrow-up-right text-accent"></i> Form
          </a>
          <button type="button" id="visToggleChartsBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;">
            <i class="bi bi-bar-chart-fill text-primary"></i> ${window.AppState.showVisitorCharts ? "Hide" : "Charts"}
          </button>
          <button type="button" id="visPdfBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;">
            <i class="bi bi-file-earmark-pdf-fill text-danger"></i> PDF
          </button>
          ${
            isAdmin
              ? `<button type="button" id="visGoogleSetupBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;">
                  <i class="bi bi-google text-accent"></i> Setup
                </button>`
              : ""
          }
        </div>
      </div>

      ${
        isAdmin && this.sheetSyncStatus?.configured && this.sheetSyncStatus?.needsSharePermission
          ? `<div class="glass-inset p-2 px-3 mb-2 d-flex align-items-center justify-content-between gap-2" style="border-left:3px solid #d97706;">
              <span class="small text-secondary text-truncate" style="font-size:11px;">
                <i class="bi bi-lock-fill text-warning me-1"></i>Sheet Private — Share "Anyone with link" to sync
              </span>
              <button type="button" id="visCheckSyncNowBtn" class="btn btn-glass-soft btn-sm px-2 py-0 flex-shrink-0" style="font-size:10.5px;">Retry</button>
            </div>`
          : ""
      }

      <!-- 1-Line Compact Stats Strip (Saves >100px vertical space on mobile) -->
      <div class="glass-card p-2 px-3 mb-2 d-flex align-items-center justify-content-between gap-2 flex-wrap" style="font-size:11px;">
        <div>
          <span class="text-secondary">Leads:</span> <strong class="text-accent">${totalCount}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">New:</span> <strong>${newCount}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Follow:</span> <strong>${followupCount}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Joined:</span> <strong class="text-accent">${convertedCount}</strong>
        </div>
        <span class="text-secondary" style="font-size:10.5px;">Top: <strong>${window.AppUtils.escapeHtml(topRoom)}</strong></span>
      </div>

      <!-- Optional Charts Panel -->
      ${
        window.AppState.showVisitorCharts
          ? `<div class="charts-grid mb-2">
              <div class="glass-card p-3">
                <div class="fw-bold small mb-2"><i class="bi bi-door-open-fill text-accent me-1"></i>Room Demand</div>
                <div style="height:190px;position:relative;"><canvas id="visRoomChart"></canvas></div>
              </div>
              <div class="glass-card p-3">
                <div class="fw-bold small mb-2"><i class="bi bi-megaphone-fill text-primary me-1"></i>Referral Sources</div>
                <div style="height:190px;position:relative;"><canvas id="visReferralChart"></canvas></div>
              </div>
            </div>`
          : ""
      }

      <!-- Compact Month + Search + Collapsible Filters Bar -->
      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-1 flex-wrap">
          <div class="view-mode-switch flex-wrap">
            <button type="button" class="view-mode-btn vis-scope-btn ${f.scope === "month" ? "active" : ""}" data-scope="month">
              ${window.AppUtils.escapeHtml(shortMonth)} (${selectedMonthCount})
            </button>
            <button type="button" class="view-mode-btn vis-scope-btn ${f.scope === "all" ? "active" : ""}" data-scope="all">
              All (${this.totalAllMonths})
            </button>
          </div>

          <div class="d-flex align-items-center gap-1">
            <button type="button" id="visFavToggleBtn" class="btn ${f.favoritesOnly ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-2 py-0" style="font-size:10.5px;min-height:26px;" title="Starred">
              <i class="bi ${f.favoritesOnly ? "bi-star-fill text-warning" : "bi-star"}"></i>
            </button>
            <button type="button" id="visToggleFiltersBtn" class="btn ${window.AppState.showVisitorFilters || hasExtraFilter ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-2 py-0" style="font-size:10.5px;min-height:26px;">
              <i class="bi bi-funnel-fill me-1"></i>Filters${hasExtraFilter ? " •" : ""}
            </button>
            <button type="button" id="visResetBtn" class="btn btn-glass-soft btn-sm px-2 py-0" style="font-size:10.5px;min-height:26px;" title="Reset">
              <i class="bi bi-arrow-counterclockwise"></i>
            </button>
          </div>
        </div>

        <div class="input-group input-group-sm mt-2">
          <span class="input-group-text glass-input border-end-0"><i class="bi bi-search"></i></span>
          <input type="text" id="visSearchInput" class="form-control glass-input border-start-0" style="min-height:30px;font-size:0.78rem;" value="${window.AppUtils.escapeHtml(f.search || "")}" placeholder="Search name, phone, room..." />
        </div>

        ${
          window.AppState.showVisitorFilters
            ? `<div class="showcase-filter-grid mt-2 pt-2 border-top border-secondary-subtle">
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="visStatusSelect">Status</label>
                  <select id="visStatusSelect" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.status === "all" ? "selected" : ""}>All Status</option>
                    ${this.STATUS_OPTIONS.map((s) => `<option value="${s}" ${f.status === s ? "selected" : ""}>${s}</option>`).join("")}
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="visRoomSelect">Room</label>
                  <select id="visRoomSelect" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.roomRequired === "all" ? "selected" : ""}>All Rooms</option>
                    ${this.ROOM_OPTIONS.map((r) => `<option value="${r}" ${f.roomRequired === r ? "selected" : ""}>${r}</option>`).join("")}
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="visRefSelect">Source</label>
                  <select id="visRefSelect" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.referralSource === "all" ? "selected" : ""}>All Sources</option>
                    ${this.REFERRAL_OPTIONS.map((r) => `<option value="${r}" ${f.referralSource === r ? "selected" : ""}>${r}</option>`).join("")}
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="visSortSelect">Sort</label>
                  <select id="visSortSelect" class="form-select form-select-sm glass-input">
                    <option value="newest" ${f.sortBy === "newest" ? "selected" : ""}>Newest</option>
                    <option value="oldest" ${f.sortBy === "oldest" ? "selected" : ""}>Oldest</option>
                    <option value="name_asc" ${f.sortBy === "name_asc" ? "selected" : ""}>Name A–Z</option>
                  </select>
                </div>
              </div>`
            : ""
        }
      </div>

      <!-- Compact Horizontal Visitor Cards -->
      ${
        this.loading && this.visitors.length === 0
          ? `<div class="glass-card p-3 text-center mb-3"><div class="spinner-border spinner-border-sm text-accent me-2"></div><span class="small text-secondary">Loading...</span></div>`
          : filtered.length === 0
          ? `<div class="glass-card p-3 text-center mb-3">
              <div class="fw-bold small mb-1">No enquiries for ${f.scope === "month" ? window.AppUtils.escapeHtml(shortMonth) : "filter"}</div>
              <div class="d-flex justify-content-center gap-2 flex-wrap mt-2">
                ${
                  f.scope === "month" && this.totalAllMonths > 0
                    ? `<button type="button" id="visShowAllMonthsBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">View All (${this.totalAllMonths})</button>`
                    : ""
                }
                ${
                  isAdmin
                    ? `<button type="button" id="visEmptyAddBtn" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:11px;"><i class="bi bi-plus-lg me-1"></i>Add</button>`
                    : ""
                }
              </div>
            </div>`
          : `<div class="vis-list-grid mb-3">
              ${filtered
                .map((v) => {
                  const waText = encodeURIComponent(
                    `Namaste ${v.full_name}! Thanks for enquiring at The Elite Stay PG (${v.room_required}).`
                  );
                  const cleanDigits = String(v.mobile_number || "").replace(/\D+/g, "");
                  const waNum = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
                  const shortDate = window.AppUtils.formatDate(v.visit_timestamp);
                  const isDelArmed = Number(this._armedDeleteId) === Number(v.id);

                  return `
                    <div class="glass-card glass-card-hover vis-compact-card">
                      <div class="d-flex align-items-center justify-content-between gap-2">
                        <!-- Left Details (Minimal text, fast scan) -->
                        <div style="min-width:0;flex:1;">
                          <div class="d-flex align-items-center gap-1 flex-wrap">
                            <span class="fw-bold text-truncate" style="font-size:13px;">${window.AppUtils.escapeHtml(v.full_name)}</span>
                            <span class="pill-badge" style="font-size:9px;padding:1px 6px;background:rgba(15,138,95,0.1);color:var(--accent);">${window.AppUtils.escapeHtml(v.room_required)}</span>
                            <span class="pill-badge ${this.statusBadgeClass(v.visit_status)}" style="font-size:9px;padding:1px 6px;">${window.AppUtils.escapeHtml(v.visit_status)}</span>
                          </div>

                          <div class="text-secondary mono-num text-truncate" style="font-size:10.5px;">
                            ${cleanDigits ? `+${window.AppUtils.escapeHtml(waNum)}` : "No Phone"} • ${window.AppUtils.escapeHtml(v.referral_source)}
                          </div>

                          <div class="d-flex align-items-center gap-2 flex-wrap mt-1" style="font-size:10px;">
                            <span class="text-accent fw-semibold mono-num">${window.AppUtils.escapeHtml(shortDate)}</span>
                            ${
                              isAdmin
                                ? `<button type="button" class="btn btn-link p-0 text-secondary text-decoration-none vis-edit-btn" data-id="${v.id}" style="font-size:10.5px;">
                                     <i class="bi bi-pencil"></i> Edit
                                   </button>
                                   <button type="button" class="btn btn-link p-0 ${isDelArmed ? "text-danger fw-bold" : "text-danger"} text-decoration-none vis-del-btn" data-id="${v.id}" style="font-size:10.5px;">
                                     <i class="bi bi-trash"></i>${isDelArmed ? " Confirm?" : ""}
                                   </button>
                                   <button type="button" class="btn btn-link p-0 text-decoration-none vis-fav-btn" data-id="${v.id}" style="font-size:10.5px;">
                                     <i class="bi ${v.is_favorite ? "bi-star-fill text-warning" : "bi-star text-secondary"}"></i>
                                   </button>`
                                : ""
                            }
                          </div>
                          ${
                            v.notes
                              ? `<div class="text-muted text-truncate" style="font-size:10px;" title="${window.AppUtils.escapeHtml(v.notes)}">${window.AppUtils.escapeHtml(v.notes)}</div>`
                              : ""
                          }
                        </div>

                        <!-- Right Action Pills -->
                        <div class="d-flex flex-column align-items-end gap-1 flex-shrink-0">
                          ${
                            cleanDigits
                              ? `<a href="https://wa.me/${encodeURIComponent(waNum)}?text=${waText}" target="_blank" rel="noopener" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:10.5px;border-radius:10px;min-width:86px;text-align:center;">
                                   <i class="bi bi-whatsapp me-1"></i>WhatsApp
                                 </a>`
                              : `<span class="pill-badge" style="font-size:9.5px;">No Phone</span>`
                          }
                          <div class="d-flex align-items-center gap-1">
                            ${
                              cleanDigits
                                ? `<a href="tel:${window.AppUtils.escapeHtml(v.mobile_number)}" class="btn btn-glass-soft btn-sm px-2 py-0" style="font-size:10.5px;border-radius:8px;min-height:24px;" title="Call"><i class="bi bi-telephone-fill text-primary"></i></a>`
                                : ""
                            }
                            ${
                              isAdmin
                                ? !v.converted_profile_id
                                  ? `<button type="button" class="btn btn-glass-soft btn-sm px-2 py-0 vis-convert-btn" data-id="${v.id}" style="font-size:10px;border-radius:8px;min-height:24px;">Convert</button>`
                                  : `<span class="pill-badge pill-emerald" style="font-size:9.5px;padding:2px 6px;">Joined</span>`
                                : ""
                            }
                          </div>
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>
            ${
              this.hasMore
                ? `<div class="text-center mb-3">
                    <button type="button" id="visLoadMoreBtn" class="btn btn-glass-soft btn-sm px-3 py-1" style="font-size:11px;">
                      <i class="bi bi-chevron-down me-1"></i>Load More
                    </button>
                  </div>`
                : ""
            }`
      }
    `;

    this.bindEvents();
    if (window.AppState.showVisitorCharts) {
      this.renderCharts();
    }
  },

  renderCharts() {
    if (typeof Chart === "undefined") return;
    if (this.charts.room) this.charts.room.destroy();
    if (this.charts.ref) this.charts.ref.destroy();

    const roomCtx = document.getElementById("visRoomChart");
    const refCtx = document.getElementById("visReferralChart");
    if (roomCtx) {
      this.charts.room = new Chart(roomCtx, {
        type: "bar",
        data: {
          labels: this.ROOM_OPTIONS,
          datasets: [{
            label: "Enquiries",
            data: this.ROOM_OPTIONS.map((r) => this.summary.byRoom?.[r] || 0),
            backgroundColor: ["#0f8a5f", "#2563eb", "#7c3aed", "#d97706"],
            borderRadius: 8,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
        },
      });
    }

    if (refCtx) {
      this.charts.ref = new Chart(refCtx, {
        type: "doughnut",
        data: {
          labels: this.REFERRAL_OPTIONS,
          datasets: [{
            data: this.REFERRAL_OPTIONS.map((r) => this.summary.byReferral?.[r] || 0),
            backgroundColor: ["#0f8a5f", "#2563eb", "#ec4899", "#f59e0b"],
            borderWidth: 0,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } } },
        },
      });
    }
  },

  bindEvents() {
    document.getElementById("visBackToMoreBtn")?.addEventListener("click", () => window.AppMain.switchTab("more"));
    document.getElementById("visRefreshBtn")?.addEventListener("click", () => this.load(false, true));
    document.getElementById("visCheckSyncNowBtn")?.addEventListener("click", () => this.load(false, true));
    document.getElementById("visLoadMoreBtn")?.addEventListener("click", () => {
      this._limit += 100;
      this.load(false, false);
    });
    document.getElementById("visToggleChartsBtn")?.addEventListener("click", () => {
      window.AppState.showVisitorCharts = !window.AppState.showVisitorCharts;
      this.renderDomOnly();
    });
    document.getElementById("visToggleFiltersBtn")?.addEventListener("click", () => {
      window.AppState.showVisitorFilters = !window.AppState.showVisitorFilters;
      this.renderDomOnly();
    });
    document.getElementById("visPdfBtn")?.addEventListener("click", () => this.exportPdf());
    document.getElementById("visGoogleSetupBtn")?.addEventListener("click", () => this.openGoogleSetupModal());
    document.getElementById("visAddBtn")?.addEventListener("click", () => this.openVisitorModal(null));
    document.getElementById("visEmptyAddBtn")?.addEventListener("click", () => this.openVisitorModal(null));
    document.getElementById("visShowAllMonthsBtn")?.addEventListener("click", () => {
      window.AppState.visitorFilters.scope = "all";
      this.load(false);
    });

    document.querySelectorAll(".vis-scope-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AppState.visitorFilters.scope = btn.dataset.scope || "month";
        this.load(false);
      });
    });

    document.getElementById("visFavToggleBtn")?.addEventListener("click", () => {
      window.AppState.visitorFilters.favoritesOnly = !window.AppState.visitorFilters.favoritesOnly;
      this.renderDomOnly();
    });

    document.getElementById("visResetBtn")?.addEventListener("click", () => {
      window.AppState.visitorFilters = {
        scope: window.AppState.visitorFilters.scope,
        search: "",
        status: "all",
        roomRequired: "all",
        referralSource: "all",
        sortBy: "newest",
        favoritesOnly: false,
      };
      this.renderDomOnly();
    });

    document.getElementById("visSearchInput")?.addEventListener("input", (e) => {
      window.AppState.visitorFilters.search = e.target.value;
      const pos = e.target.selectionStart || 0;
      this.renderDomOnly();
      const el = document.getElementById("visSearchInput");
      if (el) { el.focus(); el.setSelectionRange(pos, pos); }
    });
    document.getElementById("visStatusSelect")?.addEventListener("change", (e) => {
      window.AppState.visitorFilters.status = e.target.value;
      this.renderDomOnly();
    });
    document.getElementById("visRoomSelect")?.addEventListener("change", (e) => {
      window.AppState.visitorFilters.roomRequired = e.target.value;
      this.renderDomOnly();
    });
    document.getElementById("visRefSelect")?.addEventListener("change", (e) => {
      window.AppState.visitorFilters.referralSource = e.target.value;
      this.renderDomOnly();
    });
    document.getElementById("visSortSelect")?.addEventListener("change", (e) => {
      window.AppState.visitorFilters.sortBy = e.target.value;
      this.renderDomOnly();
    });

    document.querySelectorAll(".vis-fav-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const v = this.visitors.find((x) => Number(x.id) === Number(btn.dataset.id));
        if (!v) return;
        try {
          await window.apiFetch("/api/visitors", { method: "PATCH", body: { id: v.id, is_favorite: !v.is_favorite } });
          this.load(true);
        } catch (err) {
          window.AppNotifications.showToast("Error", err.message, "danger");
        }
      });
    });

    document.querySelectorAll(".vis-convert-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const v = this.visitors.find((x) => Number(x.id) === Number(btn.dataset.id));
        if (!v) return;
        try {
          await window.apiFetch("/api/visitors", { method: "PATCH", body: { id: v.id, action: "convert_to_profile" } });
          window.AppNotifications.showToast("Converted!", `${v.full_name} added to PG Profiles`, "success");
          this.load(true);
          window.AppMain.loadDashboard();
        } catch (err) {
          window.AppNotifications.showToast("Convert Failed", err.message, "danger");
        }
      });
    });

    document.querySelectorAll(".vis-edit-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const v = this.visitors.find((x) => Number(x.id) === Number(btn.dataset.id));
        if (v) this.openVisitorModal(v);
      });
    });

    // Zero native browser confirm() popups: inline 2-tap delete ("Delete" -> "Confirm?")
    document.querySelectorAll(".vis-del-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.dataset.id);
        if (Number(this._armedDeleteId) !== id) {
          this._armedDeleteId = id;
          if (this._armedDeleteTimer) clearTimeout(this._armedDeleteTimer);
          this._armedDeleteTimer = setTimeout(() => {
            this._armedDeleteId = null;
            this.renderDomOnly();
          }, 3000);
          this.renderDomOnly();
          return;
        }
        this._armedDeleteId = null;
        if (this._armedDeleteTimer) clearTimeout(this._armedDeleteTimer);
        try {
          await window.apiFetch(`/api/visitors?id=${id}`, { method: "DELETE" });
          window.AppNotifications.showToast("Deleted", "Visitor removed from portal (Google Form untouched).", "dark");
          this.load(false);
        } catch (err) {
          window.AppNotifications.showToast("Delete Failed", err.message, "danger");
        }
      });
    });
  },

  openVisitorModal(existing = null) {
    const isEdit = Boolean(existing);
    const activeMonth = existing?.billing_month || window.AppState.month || "2026-12";
    const activeDate = existing?.visit_timestamp ? new Date(existing.visit_timestamp).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    const extraMonths = [{ value: "2026-11", label: "Nov 2026" }, ...(window.AppConfig?.MONTH_OPTIONS || [])];
    if (activeMonth && !extraMonths.some((m) => m.value === activeMonth)) {
      extraMonths.push({ value: activeMonth, label: window.AppUtils.getMonthLabel(activeMonth) });
    }
    const body = `
      <form id="visForm">
        <div class="row g-2">
          <div class="col-12 col-sm-6">
            <label class="form-label mb-1 small fw-bold">Full Name *</label>
            <input type="text" id="visNameInput" class="form-control form-control-sm glass-input" required value="${window.AppUtils.escapeHtml(existing?.full_name || "")}" placeholder="Visitor Name" />
          </div>
          <div class="col-12 col-sm-6">
            <label class="form-label mb-1 small fw-bold">Mobile *</label>
            <input type="tel" id="visMobileInput" class="form-control form-control-sm glass-input" required value="${window.AppUtils.escapeHtml(existing?.mobile_number || "")}" placeholder="9876543210" />
          </div>
          <div class="col-6">
            <label class="form-label mb-1 small fw-bold">Visit Date</label>
            <input type="date" id="visDateInput" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(activeDate)}" />
          </div>
          <div class="col-6">
            <label class="form-label mb-1 small fw-bold">Month</label>
            <select id="visMonthInput" class="form-select form-select-sm glass-input">
              ${extraMonths.map((m) => `<option value="${m.value}" ${activeMonth === m.value ? "selected" : ""}>${m.short || m.label}</option>`).join("")}
            </select>
          </div>
          <div class="col-6">
            <label class="form-label mb-1 small fw-bold">Room</label>
            <select id="visRoomInput" class="form-select form-select-sm glass-input">
              ${this.ROOM_OPTIONS.map((r) => `<option value="${r}" ${(existing?.room_required || "Two sharing") === r ? "selected" : ""}>${r}</option>`).join("")}
            </select>
          </div>
          <div class="col-6">
            <label class="form-label mb-1 small fw-bold">Source</label>
            <select id="visRefInput" class="form-select form-select-sm glass-input">
              ${this.REFERRAL_OPTIONS.map((r) => `<option value="${r}" ${(existing?.referral_source || "Google") === r ? "selected" : ""}>${r}</option>`).join("")}
            </select>
          </div>
          <div class="col-12">
            <label class="form-label mb-1 small fw-bold">Status</label>
            <select id="visStatusInput" class="form-select form-select-sm glass-input">
              ${this.STATUS_OPTIONS.map((s) => `<option value="${s}" ${(existing?.visit_status || "New") === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </div>
          <div class="col-12">
            <label class="form-label mb-1 small fw-bold">Notes</label>
            <textarea id="visNotesInput" class="form-control form-control-sm glass-input" rows="2" placeholder="Remarks...">${window.AppUtils.escapeHtml(existing?.notes || "")}</textarea>
          </div>
        </div>
        <div class="d-flex justify-content-end gap-2 mt-3 pt-2 border-top border-secondary-subtle">
          <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
          <button type="submit" class="btn btn-glass-emerald btn-sm px-4">${isEdit ? "Save Changes" : "Save Visitor"}</button>
        </div>
      </form>
    `;

    const modalTitle = isEdit ? `Edit: ${window.AppUtils.escapeHtml(existing.full_name)}` : "Add Visitor";
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-person-plus-fill text-accent me-2"></i>${modalTitle}</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        ${body}
      </div>
    `);

    document.getElementById("visDateInput")?.addEventListener("change", (e) => {
      const val = e.target.value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        const ym = val.slice(0, 7);
        const sel = document.getElementById("visMonthInput");
        if (sel) {
          if (![...sel.options].some((o) => o.value === ym)) {
            sel.add(new Option(window.AppUtils.getMonthLabel(ym), ym));
          }
          sel.value = ym;
        }
      }
    });

    document.getElementById("visForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const dateStr = document.getElementById("visDateInput")?.value || "";
      const payload = {
        full_name: document.getElementById("visNameInput").value.trim(),
        mobile_number: document.getElementById("visMobileInput").value.trim(),
        billing_month: document.getElementById("visMonthInput").value,
        visit_timestamp: dateStr ? `${dateStr}T12:00:00+05:30` : undefined,
        room_required: document.getElementById("visRoomInput").value,
        referral_source: document.getElementById("visRefInput").value,
        visit_status: document.getElementById("visStatusInput").value,
        notes: document.getElementById("visNotesInput").value.trim(),
      };
      try {
        if (isEdit) {
          payload.id = existing.id;
          await window.apiFetch("/api/visitors", { method: "PATCH", body: payload });
          window.AppNotifications.showToast("Updated", "Visitor enquiry updated.", "success");
        } else {
          await window.apiFetch("/api/visitors", { method: "POST", body: payload });
          window.AppNotifications.showToast("Saved", "Visitor added.", "success");
        }
        window.AppModal.close();
        this.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },

  openGoogleSetupModal() {
    const info = this.setupInfo || {};
    const webhookUrl = info.webhookUrl || "";
    const scriptCode = info.appsScriptCode || "";
    const sheetCsvUrl = info.sheetCsvUrl || "";

    const body = `
      <div class="small">
        <div class="glass-inset p-2 px-3 mb-2">
          <div class="fw-bold mb-1"><i class="bi bi-google text-accent me-1"></i>Google Form Link</div>
          <a href="${window.AppUtils.escapeHtml(this.formUrl)}" target="_blank" rel="noopener" class="fw-semibold">${window.AppUtils.escapeHtml(this.formUrl)}</a>
        </div>

        <div class="glass-card p-3 mb-2">
          <div class="d-flex justify-content-between align-items-center mb-2">
            <span class="fw-bold">Option A: Apps Script Trigger</span>
            <button type="button" id="visRegenTokenBtn" class="btn btn-glass-soft btn-sm px-2 py-0" style="font-size:10.5px;">Regenerate Key</button>
          </div>
          <ol class="ps-3 mb-2 text-secondary" style="font-size:11px;">
            <li>Open Sheet -> <strong>Extensions -> Apps Script</strong> -> Paste code -> <strong>Save</strong>.</li>
            <li>Run <code>syncAllExistingVisitors</code> once, then Add Trigger <code>onVisitorFormSubmit</code> (On form submit).</li>
          </ol>
          <div class="input-group input-group-sm mb-2">
            <input type="text" id="visWebhookUrlBox" class="form-control form-control-sm glass-input mono-num" readonly value="${window.AppUtils.escapeHtml(webhookUrl)}" />
            <button type="button" id="visCopyUrlBtn" class="btn btn-glass-soft">Copy URL</button>
          </div>
          <textarea id="visScriptBox" class="form-control form-control-sm glass-input mono-num mb-2" rows="5" readonly style="font-size:10px;">${window.AppUtils.escapeHtml(scriptCode)}</textarea>
          <button type="button" id="visCopyScriptBtn" class="btn btn-glass-emerald btn-sm px-3">
            <i class="bi bi-clipboard-check me-1"></i>Copy Script
          </button>
        </div>

        <div class="glass-card p-3">
          <div class="fw-bold mb-1">Option B: Direct Google Sheet CSV Sync</div>
          <div class="text-secondary mb-2" style="font-size:11px;">
            Sheet Share: <strong>Anyone with the link (Viewer)</strong>, then save URL below:
          </div>
          <div class="input-group input-group-sm">
            <input type="url" id="visSheetCsvInput" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(sheetCsvUrl)}" placeholder="https://docs.google.com/spreadsheets/d/.../edit?gid=..." />
            <button type="button" id="visSyncCsvBtn" class="btn btn-glass-dark">Save &amp; Sync</button>
          </div>
        </div>
      </div>
    `;

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h5 class="fw-bold mb-0"><i class="bi bi-google text-accent me-2"></i>Google Form Auto-Sync</h5>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>
        ${body}
      </div>
    `);

    document.getElementById("visCopyUrlBtn")?.addEventListener("click", () => {
      navigator.clipboard?.writeText(document.getElementById("visWebhookUrlBox").value);
      window.AppNotifications.showToast("Copied", "Webhook URL copied!", "success");
    });

    document.getElementById("visCopyScriptBtn")?.addEventListener("click", () => {
      navigator.clipboard?.writeText(document.getElementById("visScriptBox").value);
      window.AppNotifications.showToast("Copied", "Apps Script copied!", "success");
    });

    document.getElementById("visRegenTokenBtn")?.addEventListener("click", async () => {
      const res = await window.apiFetch("/api/visitors", { method: "POST", body: { action: "regenerate_token" } });
      document.getElementById("visWebhookUrlBox").value = res.webhookUrl || "";
      document.getElementById("visScriptBox").value = res.appsScriptCode || "";
      this.setupInfo = { ...(this.setupInfo || {}), webhookUrl: res.webhookUrl, appsScriptCode: res.appsScriptCode };
      window.AppNotifications.showToast("Regenerated", "New webhook URL active.", "success");
    });

    document.getElementById("visSyncCsvBtn")?.addEventListener("click", async () => {
      const csvUrl = document.getElementById("visSheetCsvInput").value.trim();
      try {
        const res = await window.apiFetch("/api/visitors", { method: "POST", body: { action: "sync_sheet_csv", csv_url: csvUrl } });
        window.AppNotifications.showToast("Synced", `Imported ${res.imported || 0} new visitors.`, "success");
        window.AppModal.close();
        this.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Sync Error", err.message, "danger");
      }
    });
  },

  exportPdf() {
    if (!window.jspdf?.jsPDF) {
      return window.AppNotifications.showToast("PDF", "jsPDF loading...", "warning");
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    doc.setFontSize(15);
    doc.text(`${window.AppState.settings?.pg_name || "The Elite Stay PG"} — Visitor Enquiries`, 40, 42);
    doc.setFontSize(10);
    doc.text(`Total Enquiries: ${this.visitors.length} | Generated: ${new Date().toLocaleDateString("en-IN")}`, 40, 60);

    const rows = this.getFilteredVisitors().map((v, i) => [
      i + 1,
      v.full_name || "",
      v.mobile_number || "",
      v.room_required || "",
      v.referral_source || "",
      v.visit_status || "New",
      window.AppUtils.formatDate(v.visit_timestamp),
    ]);

    doc.autoTable({
      startY: 75,
      head: [["#", "Name", "Mobile", "Room", "Source", "Status", "Date"]],
      body: rows,
      styles: { fontSize: 8.5, cellPadding: 5 },
      headStyles: { fillColor: [15, 138, 95] },
    });
    doc.save(`EliteStay_Visitors_${window.AppState.month || "all"}.pdf`);
  },
};
