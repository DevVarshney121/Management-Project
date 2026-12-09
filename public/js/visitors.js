/* ==========================================================================
   VISITOR ENQUIRIES PORTAL & DYNAMIC GOOGLE FORM LIVE SYNC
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

  ROOM_OPTIONS: ["One sharing", "Two sharing", "Three sharing", "Four sharing"],
  REFERRAL_OPTIONS: ["Friend/Reference", "Google Map", "Instagram", "Google"],
  STATUS_OPTIONS: ["New", "Contacted", "Visited", "Converted", "Closed"],

  startAutoPoll() {
    if (this._pollTimer) return;
    this._pollTimer = setInterval(() => {
      if (window.AppState.authenticated && window.AppState.activeTab === "visitors" && !this.loading) {
        this.load(true);
      }
    }, 18000);
  },

  async load(silent = false) {
    this.loading = true;
    if (!silent) this.renderDomOnly();
    try {
      const f = window.AppState.visitorFilters;
      const monthParam = f.scope === "month" ? (window.AppState.month || "2026-12") : "all";
      const res = await window.apiFetch(`/api/visitors?month=${encodeURIComponent(monthParam)}`);
      this.visitors = res.visitors || [];
      this.summary = res.summary || { total: 0, byRoom: {}, byReferral: {}, byStatus: {} };
      this.totalAllMonths = Number(res.totalAllMonths || this.visitors.length || 0);
      this.monthCounts = res.monthCounts || {};
      this.setupInfo = res.setupInfo || null;
      this.sheetSyncStatus = res.sheetSyncStatus || null;
      this.formUrl = res.formUrl || this.formUrl;
      window.AppState.visitorSummary = {
        totalAll: this.totalAllMonths,
        monthCount: this.visitors.length,
        newCount: this.summary.byStatus?.New || 0,
        convertedCount: this.summary.byStatus?.Converted || 0,
      };
    } catch (err) {
      window.AppNotifications.showToast("Visitors", err.message, "danger");
    } finally {
      this.loading = false;
      this.renderDomOnly();
    }
  },

  render() {
    this.startAutoPoll();
    this.renderDomOnly();
    this.load(true);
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

  sourceBadgeHtml(source) {
    if (source === "google_form") {
      return `<span class="pill-badge pill-emerald" style="font-size:10px;"><i class="bi bi-google"></i>Google Form</span>`;
    }
    if (source === "google_sheet") {
      return `<span class="pill-badge pill-indigo" style="font-size:10px;"><i class="bi bi-file-earmark-spreadsheet"></i>Google Sheet</span>`;
    }
    return `<span class="pill-badge" style="font-size:10px;background:rgba(148,163,184,0.16);color:var(--ink-secondary);"><i class="bi bi-pencil-square"></i>Manual</span>`;
  },

  renderDomOnly() {
    const container = document.getElementById("tab-visitors");
    if (!container) return;

    const isAdmin = window.AppState.role === "admin";
    const f = window.AppState.visitorFilters;
    const month = window.AppState.month || "2026-12";
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const filtered = this.getFilteredVisitors();

    const totalCount = this.visitors.length;
    const newCount = this.visitors.filter((v) => v.visit_status === "New").length;
    const followupCount = this.visitors.filter((v) => ["Contacted", "Visited"].includes(v.visit_status)).length;
    const convertedCount = this.visitors.filter((v) => v.visit_status === "Converted").length;

    const roomEntries = Object.entries(this.summary.byRoom || {}).sort((a, b) => b[1] - a[1]);
    const refEntries = Object.entries(this.summary.byReferral || {}).sort((a, b) => b[1] - a[1]);
    const topRoom = roomEntries[0]?.[1] > 0 ? roomEntries[0][0] : "—";
    const topRef = refEntries[0]?.[1] > 0 ? refEntries[0][0] : "—";

    const selectedMonthCount = this.monthCounts?.[month] ?? (f.scope === "month" ? totalCount : 0);

    container.innerHTML = `
      <!-- Compact Header Strip -->
      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
          <div class="d-flex align-items-center gap-2 flex-wrap">
            <button type="button" id="visBackToMoreBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
              <i class="bi bi-arrow-left me-1"></i>More
            </button>
            <div>
              <h2 class="h6 fw-bold mb-0"><i class="bi bi-person-plus-fill text-accent me-1"></i>Visitor Enquiries</h2>
              <div class="text-secondary" style="font-size:10.5px;">
                Month-wise Google Form Sync • <strong>${f.scope === "month" ? window.AppUtils.escapeHtml(monthLabel) : "All Months"}</strong>
              </div>
            </div>
          </div>

          <div class="d-flex align-items-center gap-1 flex-wrap">
            <button type="button" id="visRefreshBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;" ${this.loading ? "disabled" : ""}>
              <i class="bi bi-arrow-clockwise me-1"></i>${this.loading ? "Sync..." : "Refresh"}
            </button>
            <a href="${window.AppUtils.escapeHtml(this.formUrl)}" target="_blank" rel="noopener" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
              <i class="bi bi-box-arrow-up-right text-accent me-1"></i>Form
            </a>
            <button type="button" id="visToggleChartsBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
              <i class="bi bi-bar-chart-fill text-primary me-1"></i>${window.AppState.showVisitorCharts ? "Hide" : "Charts"}
            </button>
            <button type="button" id="visPdfBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
              <i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>PDF
            </button>
            ${
              isAdmin
                ? `<button type="button" id="visGoogleSetupBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
                    <i class="bi bi-google text-accent me-1"></i>Sync Setup
                  </button>
                  <button type="button" id="visAddBtn" class="btn btn-glass-emerald btn-sm px-3 py-1" style="font-size:11px;">
                    <i class="bi bi-plus-circle-fill me-1"></i>Add Visitor
                  </button>`
                : ""
            }
          </div>
        </div>
      </div>

      ${
        isAdmin && this.sheetSyncStatus?.configured && this.sheetSyncStatus?.needsSharePermission
          ? `<div class="glass-inset p-2 px-3 mb-2 d-flex align-items-center justify-content-between gap-2 flex-wrap" style="border-left:4px solid #d97706;">
              <div class="small" style="font-size:11px;line-height:1.35;">
                <strong style="color:#b45309;"><i class="bi bi-lock-fill me-1"></i>Google Sheet Private (🔒):</strong>
                <span class="text-secondary">Sheet -> <strong>Share -> Anyone with the link (Viewer)</strong> set karein, phir <strong>Check Sync Now</strong> dabayein.</span>
              </div>
              <div class="d-flex gap-1 flex-wrap">
                <a href="https://docs.google.com/spreadsheets/d/1rfsn0opAu7LOUx29jpGI5nxiA8zqXt3L7fSLST2tiBY/edit?gid=1487696435" target="_blank" rel="noopener" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;">
                  Open Sheet
                </a>
                <button type="button" id="visCheckSyncNowBtn" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:10.5px;">
                  Check Sync Now
                </button>
              </div>
            </div>`
          : isAdmin && this.sheetSyncStatus?.configured && this.sheetSyncStatus?.ok
          ? `<div class="glass-inset p-2 px-3 mb-2 d-flex align-items-center justify-content-between gap-2 flex-wrap" style="border-left:3px solid #0f8a5f;">
              <div class="small text-accent fw-semibold" style="font-size:11px;">
                <i class="bi bi-check-circle-fill me-1"></i>Live Google Sheet Auto-Sync Active (Updates automatically every 18s)${this.sheetSyncStatus.imported > 0 ? ` • +${this.sheetSyncStatus.imported} synced!` : ""}
              </div>
            </div>`
          : ""
      }

      <!-- Compact KPIs -->
      <div class="kpi-grid mb-2" style="gap:8px;">
        <div class="glass-card p-2 px-3">
          <div class="text-muted fw-bold" style="font-size:9.5px;">${f.scope === "month" ? window.AppUtils.escapeHtml(monthLabel.toUpperCase()) : "ALL MONTHS"}</div>
          <div class="fs-5 fw-bold mono-num text-accent">${totalCount} <span class="fw-normal text-secondary" style="font-size:10.5px;">(${newCount} New • ${this.totalAllMonths} total)</span></div>
        </div>
        <div class="glass-card p-2 px-3">
          <div class="text-muted fw-bold" style="font-size:9.5px;">FOLLOW-UP &amp; JOINED</div>
          <div class="fs-5 fw-bold mono-num text-primary">${followupCount} <span class="fw-normal text-accent" style="font-size:10.5px;">• ${convertedCount} Joined PG</span></div>
        </div>
        <div class="glass-card p-2 px-3">
          <div class="text-muted fw-bold" style="font-size:9.5px;">TOP ROOM DEMAND</div>
          <div class="fw-bold text-dark text-truncate" style="font-size:12.5px;">${window.AppUtils.escapeHtml(topRoom)}</div>
        </div>
        <div class="glass-card p-2 px-3">
          <div class="text-muted fw-bold" style="font-size:9.5px;">TOP SOURCE</div>
          <div class="fw-bold text-dark text-truncate" style="font-size:12.5px;">${window.AppUtils.escapeHtml(topRef)}</div>
        </div>
      </div>

      <!-- Optional Charts Panel (Hidden by Default) -->
      ${
        window.AppState.showVisitorCharts
          ? `<div class="charts-grid mb-2">
              <div class="glass-card p-3">
                <div class="fw-bold small mb-2"><i class="bi bi-door-open-fill text-accent me-1"></i>Room Required Split</div>
                <div style="height:200px;position:relative;"><canvas id="visRoomChart"></canvas></div>
              </div>
              <div class="glass-card p-3">
                <div class="fw-bold small mb-2"><i class="bi bi-megaphone-fill text-primary me-1"></i>How Visitors Found Us</div>
                <div style="height:200px;position:relative;"><canvas id="visReferralChart"></canvas></div>
              </div>
            </div>`
          : ""
      }

      <!-- Compact Single Unified Filter Card -->
      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap pb-2 mb-2 border-bottom border-secondary-subtle">
          <div class="view-mode-switch flex-wrap">
            <button type="button" class="view-mode-btn vis-scope-btn ${f.scope === "month" ? "active" : ""}" data-scope="month">
              ${window.AppUtils.escapeHtml(monthLabel)} (${selectedMonthCount})
            </button>
            <button type="button" class="view-mode-btn vis-scope-btn ${f.scope === "all" ? "active" : ""}" data-scope="all">
              All Months (${this.totalAllMonths})
            </button>
          </div>

          <div class="d-flex align-items-center gap-1 flex-wrap">
            <button type="button" id="visFavToggleBtn" class="btn ${f.favoritesOnly ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-2 py-0" style="font-size:10.5px;min-height:26px;">
              <i class="bi ${f.favoritesOnly ? "bi-star-fill text-warning" : "bi-star"} me-1"></i>Starred
            </button>
            <button type="button" id="visResetBtn" class="btn btn-glass-soft btn-sm px-2 py-0" style="font-size:10.5px;min-height:26px;">
              <i class="bi bi-arrow-counterclockwise me-1"></i>Reset
            </button>
          </div>
        </div>

        <div class="showcase-filter-grid">
          <div class="showcase-filter-span2">
            <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="visSearchInput">Search</label>
            <div class="input-group input-group-sm">
              <span class="input-group-text glass-input border-end-0"><i class="bi bi-search"></i></span>
              <input type="text" id="visSearchInput" class="form-control glass-input border-start-0" value="${window.AppUtils.escapeHtml(f.search || "")}" placeholder="Name, phone, room, notes..." />
            </div>
          </div>

          <div>
            <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="visStatusSelect">Status</label>
            <select id="visStatusSelect" class="form-select form-select-sm glass-input">
              <option value="all" ${f.status === "all" ? "selected" : ""}>All Statuses</option>
              ${this.STATUS_OPTIONS.map((s) => `<option value="${s}" ${f.status === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </div>

          <div>
            <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="visRoomSelect">Room Required</label>
            <select id="visRoomSelect" class="form-select form-select-sm glass-input">
              <option value="all" ${f.roomRequired === "all" ? "selected" : ""}>All Room Types</option>
              ${this.ROOM_OPTIONS.map((r) => `<option value="${r}" ${f.roomRequired === r ? "selected" : ""}>${r}</option>`).join("")}
            </select>
          </div>

          <div>
            <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="visRefSelect">Referral Source</label>
            <select id="visRefSelect" class="form-select form-select-sm glass-input">
              <option value="all" ${f.referralSource === "all" ? "selected" : ""}>All Sources</option>
              ${this.REFERRAL_OPTIONS.map((r) => `<option value="${r}" ${f.referralSource === r ? "selected" : ""}>${r}</option>`).join("")}
            </select>
          </div>

          <div>
            <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="visSortSelect">Sort Order</label>
            <select id="visSortSelect" class="form-select form-select-sm glass-input">
              <option value="newest" ${f.sortBy === "newest" ? "selected" : ""}>Newest Visit First</option>
              <option value="oldest" ${f.sortBy === "oldest" ? "selected" : ""}>Oldest Visit First</option>
              <option value="name_asc" ${f.sortBy === "name_asc" ? "selected" : ""}>Name (A–Z)</option>
            </select>
          </div>
        </div>
      </div>

      <!-- Compact Horizontal Visitor Cards (Styled Like Reference Image) -->
      ${
        this.loading && this.visitors.length === 0
          ? `<div class="glass-card p-4 text-center mb-3"><div class="spinner-border text-accent mb-2"></div><div class="small text-secondary">Loading visitor enquiries...</div></div>`
          : filtered.length === 0
          ? `<div class="glass-card p-4 text-center mb-3">
              <i class="bi bi-person-lines-fill fs-2 text-secondary opacity-50"></i>
              <h6 class="fw-bold mt-2 mb-1">No Visitor Enquiries for ${f.scope === "month" ? window.AppUtils.escapeHtml(monthLabel) : "This Filter"}</h6>
              <p class="small text-secondary mb-3">
                ${f.scope === "month" && this.totalAllMonths > 0 ? `Click <strong>All Months (${this.totalAllMonths})</strong> to view entries from other months, or add a visitor below.` : `Any Google Form submission in ${window.AppUtils.escapeHtml(monthLabel)} will save directly into this month.`}
              </p>
              <div class="d-flex justify-content-center gap-2 flex-wrap">
                ${
                  f.scope === "month" && this.totalAllMonths > 0
                    ? `<button type="button" id="visShowAllMonthsBtn" class="btn btn-glass-soft btn-sm px-3 py-1">Show All Months (${this.totalAllMonths})</button>`
                    : ""
                }
                ${
                  isAdmin
                    ? `<button type="button" id="visEmptyAddBtn" class="btn btn-glass-emerald btn-sm px-3 py-1">
                        <i class="bi bi-plus-circle-fill me-1"></i>Add Visitor
                      </button>`
                    : ""
                }
              </div>
            </div>`
          : `<div class="vis-list-grid mb-3">
              ${filtered
                .map((v) => {
                  const waText = encodeURIComponent(
                    `Namaste ${v.full_name}! Thanks for visiting/enquiring at The Elite Stay PG for ${v.room_required}. Let us know when you would like to schedule a room visit or confirm booking.`
                  );
                  const cleanDigits = String(v.mobile_number || "").replace(/\D+/g, "");
                  const waNum = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
                  const shortDate = window.AppUtils.formatDate(v.visit_timestamp);

                  return `
                    <div class="glass-card glass-card-hover vis-compact-card">
                      <div class="d-flex align-items-center justify-content-between gap-2">
                        <!-- Left Details -->
                        <div style="min-width:0;flex:1;">
                          <div class="d-flex align-items-center gap-1 flex-wrap mb-1">
                            <span class="fw-bold text-truncate" style="font-size:13.5px;">${window.AppUtils.escapeHtml(v.full_name)}</span>
                            <span class="pill-badge" style="font-size:9.5px;padding:2px 7px;background:rgba(15,138,95,0.1);color:var(--accent);">${window.AppUtils.escapeHtml(v.room_required)}</span>
                            <span class="pill-badge ${this.statusBadgeClass(v.visit_status)}" style="font-size:9.5px;padding:2px 7px;">${window.AppUtils.escapeHtml(v.visit_status)}</span>
                          </div>

                          <div class="text-secondary mono-num d-flex align-items-center gap-2 flex-wrap" style="font-size:11px;">
                            <span>${cleanDigits ? `+${window.AppUtils.escapeHtml(waNum)}` : "No Phone"} • ${window.AppUtils.escapeHtml(v.referral_source)}</span>
                          </div>

                          <div class="d-flex align-items-center gap-2 flex-wrap mt-1" style="font-size:10.5px;">
                            <span class="text-accent fw-semibold mono-num">${window.AppUtils.escapeHtml(shortDate)}</span>
                            <span class="text-muted">(${window.AppUtils.escapeHtml(v.billing_month)})</span>
                            ${
                              isAdmin
                                ? `<button type="button" class="btn btn-link p-0 text-secondary text-decoration-none vis-edit-btn" data-id="${v.id}" style="font-size:10.5px;" title="Edit Visitor">
                                     <i class="bi bi-pencil"></i> Edit
                                   </button>
                                   <button type="button" class="btn btn-link p-0 text-danger text-decoration-none vis-del-btn" data-id="${v.id}" style="font-size:10.5px;" title="Delete Visitor">
                                     <i class="bi bi-trash"></i>
                                   </button>
                                   <button type="button" class="btn btn-link p-0 text-decoration-none vis-fav-btn" data-id="${v.id}" style="font-size:11px;" title="Star">
                                     <i class="bi ${v.is_favorite ? "bi-star-fill text-warning" : "bi-star text-secondary"}"></i>
                                   </button>`
                                : ""
                            }
                          </div>
                          ${
                            v.notes
                              ? `<div class="text-secondary text-truncate mt-1" style="font-size:10.5px;" title="${window.AppUtils.escapeHtml(v.notes)}">${window.AppUtils.escapeHtml(v.notes)}</div>`
                              : ""
                          }
                        </div>

                        <!-- Right Action Pills (Stacked like reference card) -->
                        <div class="d-flex flex-column align-items-end gap-1 flex-shrink-0">
                          ${
                            cleanDigits
                              ? `<a href="https://wa.me/${encodeURIComponent(waNum)}?text=${waText}" target="_blank" rel="noopener" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:11px;border-radius:10px;min-width:96px;text-align:center;">
                                   <i class="bi bi-whatsapp me-1"></i>WhatsApp
                                 </a>`
                              : `<span class="pill-badge" style="font-size:10px;">No Phone</span>`
                          }

                          <div class="d-flex align-items-center gap-1">
                            ${
                              cleanDigits
                                ? `<a href="tel:${window.AppUtils.escapeHtml(v.mobile_number)}" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;border-radius:10px;" title="Call"><i class="bi bi-telephone-fill text-primary"></i></a>`
                                : ""
                            }
                            ${
                              isAdmin
                                ? !v.converted_profile_id
                                  ? `<button type="button" class="btn btn-glass-soft btn-sm px-2 py-1 vis-convert-btn" data-id="${v.id}" style="font-size:10.5px;border-radius:10px;">
                                       <i class="bi bi-person-check me-1"></i>Convert
                                     </button>`
                                  : `<span class="pill-badge pill-emerald" style="font-size:10px;padding:3px 8px;"><i class="bi bi-check2-all me-1"></i>Joined</span>`
                                : ""
                            }
                          </div>
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>`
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
    document.getElementById("visRefreshBtn")?.addEventListener("click", () => this.load(false));
    document.getElementById("visCheckSyncNowBtn")?.addEventListener("click", () => this.load(false));
    document.getElementById("visToggleChartsBtn")?.addEventListener("click", () => {
      window.AppState.showVisitorCharts = !window.AppState.showVisitorCharts;
      this.renderDomOnly();
    });
    document.getElementById("visPdfBtn")?.addEventListener("click", () => this.exportPdf());
    document.getElementById("visGoogleSetupBtn")?.addEventListener("click", () => this.openGoogleSetupModal());
    document.getElementById("visEmptySetupBtn")?.addEventListener("click", () => this.openGoogleSetupModal());
    document.getElementById("visAddBtn")?.addEventListener("click", () => this.openVisitorModal(null));
    document.getElementById("visEmptyAddBtn")?.addEventListener("click", () => this.openVisitorModal(null));
    document.getElementById("visShowAllMonthsBtn")?.addEventListener("click", () => {
      window.AppState.visitorFilters.scope = "all";
      this.load(false);
    });

    document.querySelectorAll(".vis-scope-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AppState.visitorFilters.scope = btn.dataset.scope || "all";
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
        await window.apiFetch("/api/visitors", { method: "PATCH", body: { id: v.id, is_favorite: !v.is_favorite } });
        this.load(true);
      });
    });

    document.querySelectorAll(".vis-quick-status").forEach((sel) => {
      sel.addEventListener("change", async () => {
        await window.apiFetch("/api/visitors", { method: "PATCH", body: { id: Number(sel.dataset.id), visit_status: sel.value } });
        window.AppNotifications.showToast("Updated", `Status set to ${sel.value}`, "success");
        this.load(true);
      });
    });

    document.querySelectorAll(".vis-convert-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const v = this.visitors.find((x) => Number(x.id) === Number(btn.dataset.id));
        if (!v || !confirm(`Convert ${v.full_name} (${v.room_required}) into an Active PG Resident Profile for ${window.AppUtils.getMonthLabel(v.billing_month)}?`)) return;
        try {
          await window.apiFetch("/api/visitors", { method: "PATCH", body: { id: v.id, action: "convert_to_profile" } });
          window.AppNotifications.showToast("Converted!", `${v.full_name} added to Profiles`, "success");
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

    document.querySelectorAll(".vis-del-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.dataset.id);
        if (!confirm("Delete this visitor enquiry?")) return;
        await window.apiFetch(`/api/visitors?id=${id}`, { method: "DELETE" });
        window.AppNotifications.showToast("Deleted", "Visitor enquiry removed.", "dark");
        this.load(true);
      });
    });
  },

  openVisitorModal(existing = null) {
    const isEdit = Boolean(existing);
    const activeMonth = existing?.billing_month || window.AppState.month || "2026-12";
    const activeDate = existing?.visit_timestamp ? new Date(existing.visit_timestamp).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    const extraMonths = [{ value: "2026-11", label: "November 2026" }, ...(window.AppConfig?.MONTH_OPTIONS || [])];
    if (activeMonth && !extraMonths.some((m) => m.value === activeMonth)) {
      extraMonths.push({ value: activeMonth, label: window.AppUtils.getMonthLabel(activeMonth) });
    }
    const body = `
      <form id="visForm">
        <div class="row g-2">
          <div class="col-12">
            <label class="form-label small fw-bold">Full Name *</label>
            <input type="text" id="visNameInput" class="form-control glass-input" required value="${window.AppUtils.escapeHtml(existing?.full_name || "")}" placeholder="Visitor Full Name" />
          </div>
          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold">Mobile Number *</label>
            <input type="tel" id="visMobileInput" class="form-control glass-input" required value="${window.AppUtils.escapeHtml(existing?.mobile_number || "")}" placeholder="e.g. 9876543210" />
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold">Visit Date</label>
            <input type="date" id="visDateInput" class="form-control glass-input" value="${window.AppUtils.escapeHtml(activeDate)}" />
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold">Month</label>
            <select id="visMonthInput" class="form-select glass-input">
              ${extraMonths.map((m) => `<option value="${m.value}" ${activeMonth === m.value ? "selected" : ""}>${m.label}</option>`).join("")}
            </select>
          </div>
          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold">Room Required</label>
            <select id="visRoomInput" class="form-select glass-input">
              ${this.ROOM_OPTIONS.map((r) => `<option value="${r}" ${(existing?.room_required || "Two sharing") === r ? "selected" : ""}>${r}</option>`).join("")}
            </select>
          </div>
          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold">How did you hear about us</label>
            <select id="visRefInput" class="form-select glass-input">
              ${this.REFERRAL_OPTIONS.map((r) => `<option value="${r}" ${(existing?.referral_source || "Google") === r ? "selected" : ""}>${r}</option>`).join("")}
            </select>
          </div>
          <div class="col-12">
            <label class="form-label small fw-bold">Enquiry Status</label>
            <select id="visStatusInput" class="form-select glass-input">
              ${this.STATUS_OPTIONS.map((s) => `<option value="${s}" ${(existing?.visit_status || "New") === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </div>
          <div class="col-12">
            <label class="form-label small fw-bold">Discussion Notes / Visitor Response</label>
            <textarea id="visNotesInput" class="form-control glass-input" rows="2" placeholder="Budget, shifting date, discussion notes...">${window.AppUtils.escapeHtml(existing?.notes || "")}</textarea>
          </div>
        </div>
        <div class="d-flex justify-content-end gap-2 mt-3">
          <button type="button" class="btn btn-glass-soft btn-sm px-3" onclick="window.AppModal.close()">Cancel</button>
          <button type="submit" class="btn btn-glass-emerald btn-sm px-4">${isEdit ? "Save Changes" : "Save Visitor"}</button>
        </div>
      </form>
    `;

    const modalTitle = isEdit ? `Edit Visitor: ${window.AppUtils.escapeHtml(existing.full_name)}` : "Add New Visitor Enquiry";
    window.AppModal.open(`
      <div class="d-flex justify-content-between align-items-center mb-3">
        <h5 class="fw-bold mb-0"><i class="bi bi-person-plus-fill text-accent me-2"></i>${modalTitle}</h5>
        <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
      </div>
      ${body}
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
        <div class="glass-inset p-3 mb-3">
          <div class="fw-bold mb-1"><i class="bi bi-google text-accent me-1"></i>Connected Google Form</div>
          <div class="mb-2"><a href="${window.AppUtils.escapeHtml(this.formUrl)}" target="_blank" rel="noopener" class="fw-semibold">${window.AppUtils.escapeHtml(this.formUrl)}</a></div>
          <div class="text-secondary" style="font-size:11px;">
            Fields detected: <strong>Full Name</strong> • <strong>Mobile Number</strong> • <strong>Room Required</strong> • <strong>How did you hear about us</strong>
          </div>
        </div>

        <div class="glass-card p-3 mb-3">
          <div class="d-flex justify-content-between align-items-center mb-2">
            <span class="fw-bold"><i class="bi bi-lightning-charge-fill text-accent me-1"></i>Option A: Instant Auto-Sync (Recommended)</span>
            <button type="button" id="visRegenTokenBtn" class="btn btn-glass-soft btn-sm px-2 py-0" style="font-size:10.5px;">Regenerate Key</button>
          </div>
          <ol class="ps-3 mb-2 text-secondary" style="font-size:11.5px;">
            <li>Open your Visitor Form Sheet -> <strong>Extensions -> Apps Script</strong> -> Delete old code, paste ALL code below &amp; click <strong>Save</strong>.</li>
            <li>Select function <code>syncAllExistingVisitors</code> at top -> click <strong>Run</strong> (Allow permission -> syncs all existing rows like <em>Ansg</em> immediately!).</li>
            <li>Click <strong>Triggers (Clock icon left)</strong> -> <strong>+ Add Trigger</strong> -> Function: <code>onVisitorFormSubmit</code> -> Event: <strong>From spreadsheet -> On form submit</strong> -> <strong>Save</strong>!</li>
          </ol>
          <div class="mb-2">
            <label class="form-label fw-bold mb-1" style="font-size:11px;">Live Webhook URL</label>
            <div class="input-group input-group-sm">
              <input type="text" id="visWebhookUrlBox" class="form-control glass-input mono-num" readonly value="${window.AppUtils.escapeHtml(webhookUrl)}" />
              <button type="button" id="visCopyUrlBtn" class="btn btn-glass-soft">Copy URL</button>
            </div>
          </div>
          <label class="form-label fw-bold mb-1" style="font-size:11px;">Apps Script Trigger Code</label>
          <textarea id="visScriptBox" class="form-control glass-input mono-num mb-2" rows="7" readonly style="font-size:10.5px;">${window.AppUtils.escapeHtml(scriptCode)}</textarea>
          <button type="button" id="visCopyScriptBtn" class="btn btn-glass-emerald btn-sm px-3">
            <i class="bi bi-clipboard-check me-1"></i>Copy Apps Script Code
          </button>
        </div>

        <div class="glass-card p-3">
          <div class="fw-bold mb-1"><i class="bi bi-file-earmark-spreadsheet-fill text-primary me-1"></i>Option B: Auto-Sync Directly From Google Sheet Link</div>
          <div class="text-secondary mb-2" style="font-size:11px;">
            Open your Visitor Google Sheet -> click <strong>Share -> Anyone with the link (Viewer)</strong>, then paste the Sheet URL (normal <code>/edit</code> link works automatically!).
          </div>
          <div class="input-group input-group-sm mb-2">
            <input type="url" id="visSheetCsvInput" class="form-control glass-input" value="${window.AppUtils.escapeHtml(sheetCsvUrl)}" placeholder="https://docs.google.com/spreadsheets/d/.../edit?gid=..." />
            <button type="button" id="visSyncCsvBtn" class="btn btn-glass-dark">Save &amp; Sync CSV</button>
          </div>
        </div>
      </div>
    `;

    window.AppModal.open(`
      <div class="d-flex justify-content-between align-items-center mb-3">
        <h5 class="fw-bold mb-0"><i class="bi bi-google text-accent me-2"></i>Visitor Google Form Auto-Sync Setup</h5>
        <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
      </div>
      ${body}
    `);

    document.getElementById("visCopyUrlBtn")?.addEventListener("click", () => {
      navigator.clipboard?.writeText(document.getElementById("visWebhookUrlBox").value);
      window.AppNotifications.showToast("Copied", "Webhook URL copied!", "success");
    });

    document.getElementById("visCopyScriptBtn")?.addEventListener("click", () => {
      navigator.clipboard?.writeText(document.getElementById("visScriptBox").value);
      window.AppNotifications.showToast("Copied", "Apps Script pasted to clipboard!", "success");
    });

    document.getElementById("visRegenTokenBtn")?.addEventListener("click", async () => {
      if (!confirm("Regenerate Webhook key? Old Apps Script trigger URL will stop working until updated.")) return;
      const res = await window.apiFetch("/api/visitors", { method: "POST", body: { action: "regenerate_token" } });
      document.getElementById("visWebhookUrlBox").value = res.webhookUrl || "";
      document.getElementById("visScriptBox").value = res.appsScriptCode || "";
      this.setupInfo = { ...(this.setupInfo || {}), webhookUrl: res.webhookUrl, appsScriptCode: res.appsScriptCode };
      window.AppNotifications.showToast("Regenerated", "New webhook URL generated.", "success");
    });

    document.getElementById("visSyncCsvBtn")?.addEventListener("click", async () => {
      const csvUrl = document.getElementById("visSheetCsvInput").value.trim();
      try {
        const res = await window.apiFetch("/api/visitors", { method: "POST", body: { action: "sync_sheet_csv", csv_url: csvUrl } });
        window.AppNotifications.showToast("Synced Sheet", `Imported ${res.imported || 0} new visitors (${res.skipped || 0} skipped).`, "success");
        window.AppModal.close();
        this.load(false);
      } catch (err) {
        window.AppNotifications.showToast("Sync Error", err.message, "danger");
      }
    });
  },

  exportPdf() {
    if (!window.jspdf?.jsPDF) {
      return window.AppNotifications.showToast("PDF", "jsPDF library loading...", "warning");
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
      head: [["#", "Name", "Mobile", "Room Required", "Source", "Status", "Date"]],
      body: rows,
      styles: { fontSize: 8.5, cellPadding: 5 },
      headStyles: { fillColor: [15, 138, 95] },
    });
    doc.save(`EliteStay_Visitors_${window.AppState.month || "all"}.pdf`);
  },
};
