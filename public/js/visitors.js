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
  _inFlight: {},
  _limit: 100,
  hasMore: false,

  ROOM_OPTIONS: ["One sharing", "Two sharing", "Three sharing", "Four sharing"],
  REFERRAL_OPTIONS: ["Friend/Reference", "Google Map", "Instagram", "Google"],
  STATUS_OPTIONS: ["New", "Contacted", "Visited", "Converted", "Closed"],

  getDiscussionText(v) {
    const raw = v?.raw_payload && typeof v.raw_payload === "object" ? v.raw_payload : {};
    const val = v?.discussion_notes ?? raw.discussionNotes ?? raw["Discussion Notes"] ?? "";
    const str = Array.isArray(val) ? String(val[0] || "") : String(val || "");
    if (str.trim()) return str.trim();
    const notes = String(v?.notes || "").trim();
    if (/Discussion:/i.test(notes)) {
      const m = notes.match(/Discussion:\s*(.*?)(?:\s*•\s*Response:|$)/i);
      return m ? String(m[1] || "").trim() : "";
    }
    return /Response:/i.test(notes) ? "" : notes;
  },

  getResponseText(v) {
    const raw = v?.raw_payload && typeof v.raw_payload === "object" ? v.raw_payload : {};
    const val = v?.visitor_response ?? raw.visitorResponse ?? raw["Visitor Response"] ?? "";
    const str = Array.isArray(val) ? String(val[0] || "") : String(val || "");
    if (str.trim()) return str.trim();
    const notes = String(v?.notes || "").trim();
    if (/Response:/i.test(notes)) {
      const m = notes.match(/Response:\s*(.*)$/i);
      return m ? String(m[1] || "").trim() : "";
    }
    return "";
  },

  formatDiscussionResponsePreview(v) {
    const disc = this.getDiscussionText(v);
    const resp = this.getResponseText(v);
    const parts = [];
    if (disc) parts.push(`Discussion: ${disc}`);
    if (resp) parts.push(`Response: ${resp}`);
    if (!parts.length && v?.notes) parts.push(String(v.notes).trim());
    return parts.join(" • ");
  },

  getCacheKey(monthParam) {
    const role = window.AppState.role || "client";
    return `elite_vis_v2_${role}_${monthParam}`;
  },

  readCachedScope(monthParam) {
    const mem = this._cache[monthParam];
    if (mem && Array.isArray(mem.visitors)) return mem;
    try {
      const raw = localStorage.getItem(this.getCacheKey(monthParam));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.visitors) && Date.now() - Number(parsed.ts || 0) < 24 * 60 * 60 * 1000) {
          this._cache[monthParam] = parsed;
          return parsed;
        }
      }
    } catch {
      // ignore storage errors
    }
    return null;
  },

  writeCachedScope(monthParam, payload) {
    const entry = { ...payload, ts: Date.now() };
    this._cache[monthParam] = entry;
    try {
      localStorage.setItem(this.getCacheKey(monthParam), JSON.stringify(entry));
    } catch {
      // ignore quota errors
    }
  },

  recomputeSummary(list) {
    const byRoom = Object.fromEntries(this.ROOM_OPTIONS.map((r) => [r, 0]));
    const byReferral = Object.fromEntries(this.REFERRAL_OPTIONS.map((r) => [r, 0]));
    const byStatus = { New: 0, Contacted: 0, Visited: 0, Converted: 0, Closed: 0 };
    for (const v of list || []) {
      const rm = v.room_required || "Two sharing";
      byRoom[rm] = (byRoom[rm] || 0) + 1;
      const rf = v.referral_source || "Google";
      byReferral[rf] = (byReferral[rf] || 0) + 1;
      const st = v.visit_status || "New";
      byStatus[st] = (byStatus[st] || 0) + 1;
    }
    return { total: (list || []).length, byRoom, byReferral, byStatus };
  },

  updateLocalVisitor(updatedVisitor) {
    if (!updatedVisitor || !updatedVisitor.id) return;
    const f = window.AppState.visitorFilters;
    const monthParam = f.scope === "month" ? (window.AppState.month || "2026-12") : "all";
    const matchScope = (sc, v) => sc === "all" || (v.billing_month || "2026-12") === sc;

    const applyToArr = (arr, shouldKeep) => {
      const next = (arr || []).filter((x) => Number(x.id) !== Number(updatedVisitor.id));
      if (shouldKeep) next.unshift(updatedVisitor);
      next.sort((a, b) => new Date(b.visit_timestamp) - new Date(a.visit_timestamp));
      return next;
    };

    this.visitors = applyToArr(this.visitors, matchScope(monthParam, updatedVisitor));
    this.summary = this.recomputeSummary(this.visitors);

    const existingCache = this.readCachedScope(monthParam) || {};
    this.writeCachedScope(monthParam, {
      visitors: this.visitors,
      summary: this.summary,
      totalAllMonths: this.totalAllMonths,
      monthCounts: this.monthCounts,
      hasMore: this.hasMore,
      lastSyncAt: updatedVisitor.updated_at || existingCache.lastSyncAt || new Date().toISOString(),
      formUrl: this.formUrl,
    });
    // Also update "all" cache if currently viewing single month
    if (monthParam !== "all") {
      const allCached = this.readCachedScope("all");
      if (allCached) {
        const allList = applyToArr(allCached.visitors, true);
        this.writeCachedScope("all", {
          ...allCached,
          visitors: allList,
          summary: this.recomputeSummary(allList),
        });
      }
    }
  },

  removeLocalVisitor(deletedId) {
    const f = window.AppState.visitorFilters;
    const monthParam = f.scope === "month" ? (window.AppState.month || "2026-12") : "all";
    const victim = this.visitors.find((x) => Number(x.id) === Number(deletedId));
    this.visitors = this.visitors.filter((x) => Number(x.id) !== Number(deletedId));
    this.summary = this.recomputeSummary(this.visitors);
    this.totalAllMonths = Math.max(0, Number(this.totalAllMonths || 0) - 1);
    if (victim?.billing_month && this.monthCounts?.[victim.billing_month]) {
      this.monthCounts[victim.billing_month] = Math.max(0, Number(this.monthCounts[victim.billing_month]) - 1);
    }
    const existingCache = this.readCachedScope(monthParam) || {};
    this.writeCachedScope(monthParam, {
      visitors: this.visitors,
      summary: this.summary,
      totalAllMonths: this.totalAllMonths,
      monthCounts: this.monthCounts,
      hasMore: this.hasMore,
      lastSyncAt: existingCache.lastSyncAt || new Date().toISOString(),
      formUrl: this.formUrl,
    });
    if (monthParam !== "all") {
      const allCached = this.readCachedScope("all");
      if (allCached) {
        const allList = (allCached.visitors || []).filter((x) => Number(x.id) !== Number(deletedId));
        this.writeCachedScope("all", {
          ...allCached,
          visitors: allList,
          summary: this.recomputeSummary(allList),
          totalAllMonths: this.totalAllMonths,
          monthCounts: this.monthCounts,
        });
      }
    }
  },

  async prefetch(month) {
    const f = window.AppState.visitorFilters || { scope: "month" };
    const monthParam = f.scope === "month" ? (month || window.AppState.month || "2026-12") : "all";
    const cached = this.readCachedScope(monthParam);
    // If cached recently (< 15s), skip prefetch
    if (cached && Date.now() - Number(cached.ts || 0) < 15000) return;
    if (this._inFlight[monthParam]) return;
    this._inFlight[monthParam] = true;
    try {
      const since = cached?.lastSyncAt ? `&since=${encodeURIComponent(cached.lastSyncAt)}` : "";
      const skipSetup = this.setupInfo ? "&skipSetup=1" : "";
      const res = await window.apiFetch(`/api/visitors?month=${encodeURIComponent(monthParam)}&limit=${this._limit}${since}${skipSetup}`);
      if (res?.incremental) {
        if (!res.noChanges && cached) {
          this.applyIncrementalResponse(monthParam, cached, res, false);
        }
      } else if (res?.visitors) {
        const nextPayload = {
          visitors: res.visitors || [],
          summary: res.summary || this.recomputeSummary(res.visitors || []),
          totalAllMonths: Number(res.totalAllMonths || (res.visitors || []).length || 0),
          monthCounts: res.monthCounts || {},
          hasMore: Boolean(res.hasMore),
          lastSyncAt: res.serverTime || new Date().toISOString(),
          formUrl: res.formUrl || this.formUrl,
        };
        if (res.setupInfo) this.setupInfo = res.setupInfo;
        this.writeCachedScope(monthParam, nextPayload);
        if (window.AppState.activeTab === "visitors") {
          this.applyCachedToView(nextPayload);
          this.renderDomOnly();
        }
      }
    } catch {
      // silent prefetch failure
    } finally {
      this._inFlight[monthParam] = false;
    }
  },

  applyCachedToView(cached) {
    this.visitors = cached.visitors || [];
    this.summary = cached.summary || this.recomputeSummary(this.visitors);
    this.totalAllMonths = Number(cached.totalAllMonths ?? this.visitors.length);
    this.monthCounts = cached.monthCounts || {};
    this.hasMore = Boolean(cached.hasMore);
    this.formUrl = cached.formUrl || this.formUrl;
  },

  applyIncrementalResponse(monthParam, baseCache, res, shouldRender = true) {
    const deletedSet = new Set((res.deletedIds || []).map((id) => Number(id)));
    const upsertedMap = new Map((res.upserted || []).map((v) => [Number(v.id), v]));
    const merged = (baseCache.visitors || []).filter((v) => !deletedSet.has(Number(v.id)) && !upsertedMap.has(Number(v.id)));
    for (const v of upsertedMap.values()) merged.unshift(v);
    merged.sort((a, b) => new Date(b.visit_timestamp) - new Date(a.visit_timestamp));

    const payload = {
      visitors: merged,
      summary: this.recomputeSummary(merged),
      totalAllMonths: Number(res.totalAllMonths ?? baseCache.totalAllMonths ?? merged.length),
      monthCounts: res.monthCounts || baseCache.monthCounts || {},
      hasMore: Boolean(baseCache.hasMore),
      lastSyncAt: res.serverTime || baseCache.lastSyncAt || new Date().toISOString(),
      formUrl: baseCache.formUrl || this.formUrl,
    };
    this.writeCachedScope(monthParam, payload);

    const activeParam = (window.AppState.visitorFilters?.scope || "month") === "month" ? (window.AppState.month || "2026-12") : "all";
    if (activeParam === monthParam) {
      this.applyCachedToView(payload);
      window.AppState.visitorSummary = {
        totalAll: this.totalAllMonths,
        monthCount: this.monthCounts?.[window.AppState.month || "2026-12"] ?? this.visitors.length,
        newCount: this.summary.byStatus?.New || 0,
        convertedCount: this.summary.byStatus?.Converted || 0,
      };
      if (shouldRender && window.AppState.activeTab === "visitors") {
        this.renderDomOnly();
      }
    }
  },

  startAutoPoll() {
    if (this._pollTimer) return;
    this._pollTimer = setInterval(() => {
      if (window.AppState.authenticated && window.AppState.activeTab === "visitors" && !this.loading) {
        this.load(true, false);
      }
    }, 25000);
  },

  async load(silent = false, forceSync = false) {
    const f = window.AppState.visitorFilters;
    const monthParam = f.scope === "month" ? (window.AppState.month || "2026-12") : "all";
    const existingCache = this.readCachedScope(monthParam);
    const useIncremental = !forceSync && Boolean(existingCache?.lastSyncAt) && this._limit <= 100;

    this.loading = !silent;
    if (!silent) this.renderDomOnly();
    try {
      const sinceParam = useIncremental ? `&since=${encodeURIComponent(existingCache.lastSyncAt)}` : "";
      const skipSetupParam = this.setupInfo && !forceSync ? "&skipSetup=1" : "";
      const qs = `month=${encodeURIComponent(monthParam)}&limit=${this._limit}${forceSync ? "&sync=1" : ""}${sinceParam}${skipSetupParam}`;
      const res = await window.apiFetch(`/api/visitors?${qs}`);

      if (res.incremental) {
        if (!res.noChanges && existingCache) {
          this.applyIncrementalResponse(monthParam, existingCache, res, true);
        }
        return;
      }

      const payload = {
        visitors: res.visitors || [],
        summary: res.summary || { total: 0, byRoom: {}, byReferral: {}, byStatus: {} },
        totalAllMonths: Number(res.totalAllMonths || (res.visitors || []).length || 0),
        monthCounts: res.monthCounts || {},
        hasMore: Boolean(res.hasMore),
        lastSyncAt: res.serverTime || new Date().toISOString(),
        formUrl: res.formUrl || this.formUrl,
      };
      this.setupInfo = res.setupInfo || this.setupInfo;
      this.sheetSyncStatus = res.sheetSyncStatus || null;
      this.applyCachedToView(payload);
      this.writeCachedScope(monthParam, payload);

      window.AppState.visitorSummary = {
        totalAll: this.totalAllMonths,
        monthCount: this.monthCounts?.[window.AppState.month || "2026-12"] ?? this.visitors.length,
        newCount: this.summary.byStatus?.New || 0,
        convertedCount: this.summary.byStatus?.Converted || 0,
      };
      if (forceSync && this.sheetSyncStatus?.imported > 0) {
        window.AppNotifications.showToast("Synced", `${this.sheetSyncStatus.imported} new visitor(s) imported.`, "success");
      } else if (forceSync && !this.sheetSyncStatus?.needsSharePermission) {
        window.AppNotifications.showToast("Up to date", "Checked for new entries.", "info");
      }
      this.renderDomOnly();
    } catch (err) {
      if (!silent) window.AppNotifications.showToast("Visitors", err.message, "danger");
    } finally {
      if (this.loading) {
        this.loading = false;
        this.renderDomOnly();
      }
    }
  },

  render() {
    this.startAutoPoll();
    const f = window.AppState.visitorFilters;
    const monthParam = f.scope === "month" ? (window.AppState.month || "2026-12") : "all";
    const cached = this.readCachedScope(monthParam);
    if (cached) {
      this.applyCachedToView(cached);
      this.loading = false;
      this.renderDomOnly();
      // Only fetch incremental updates if cache is > 4 seconds old
      if (Date.now() - Number(cached.ts || 0) > 4000) {
        this.load(true, false);
      }
    } else {
      this.loading = true;
      this.renderDomOnly();
      this.load(false, false);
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
        const hay = [
          v.full_name,
          v.mobile_number,
          v.room_required,
          v.referral_source,
          v.visit_status,
          this.getDiscussionText(v),
          this.getResponseText(v),
          v.notes,
          v.billing_month,
        ]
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
                  const waText = encodeURIComponent(this.buildVisitorWhatsAppText(v));
                  const cleanDigits = String(v.mobile_number || "").replace(/\D+/g, "");
                  const waNum = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
                  const shortDate = window.AppUtils.formatDate(v.visit_timestamp);
                  const isDelArmed = Number(this._armedDeleteId) === Number(v.id);

                  const previewNotes = this.formatDiscussionResponsePreview(v);
                  const isJoined = Boolean(v.converted_profile_id) || v.visit_status === "Converted";

                  return `
                    <div class="glass-card glass-card-hover vis-compact-card" data-vis-card="${v.id}" style="cursor:pointer;">
                      <div class="d-flex align-items-center justify-content-between gap-2 w-100" style="min-width:0;">
                        <!-- Left Details (Minimal text, fast scan) -->
                        <div style="min-width:0;flex:1;overflow:hidden;">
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
                            previewNotes
                              ? `<div class="text-muted text-truncate" style="font-size:10px;" title="${window.AppUtils.escapeHtml(previewNotes)}">${window.AppUtils.escapeHtml(previewNotes)}</div>`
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
                                ? !isJoined
                                  ? `<button type="button" class="btn btn-glass-soft btn-sm px-2 py-0 vis-convert-btn" data-id="${v.id}" style="font-size:10px;border-radius:8px;min-height:24px;">Convert</button>`
                                  : `<button type="button" class="btn btn-sm px-2 py-0 pill-badge pill-emerald border-0 vis-unconvert-btn" data-id="${v.id}" style="font-size:9.5px;padding:2px 6px;min-height:24px;cursor:pointer;" title="Click to Unconvert">Joined</button>`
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
        this.render();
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
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const v = this.visitors.find((x) => Number(x.id) === Number(btn.dataset.id));
        if (!v) return;
        try {
          const res = await window.apiFetch("/api/visitors", { method: "PATCH", body: { id: v.id, is_favorite: !v.is_favorite } });
          if (res?.visitor) {
            this.updateLocalVisitor(res.visitor);
            this.renderDomOnly();
          } else {
            this.load(true);
          }
        } catch (err) {
          window.AppNotifications.showToast("Error", err.message, "danger");
        }
      });
    });

    document.querySelectorAll(".vis-convert-btn").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const v = this.visitors.find((x) => Number(x.id) === Number(btn.dataset.id));
        if (!v) return;
        await this.toggleConvertVisitor(v, false);
      });
    });

    document.querySelectorAll(".vis-unconvert-btn").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const v = this.visitors.find((x) => Number(x.id) === Number(btn.dataset.id));
        if (!v) return;
        await this.toggleConvertVisitor(v, true);
      });
    });

    document.querySelectorAll("[data-vis-card]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("a, button")) return;
        const v = this.visitors.find((x) => Number(x.id) === Number(card.dataset.visCard));
        if (v) this.openDetailModal(v);
      });
    });

    document.querySelectorAll(".vis-edit-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const v = this.visitors.find((x) => Number(x.id) === Number(btn.dataset.id));
        if (v) this.openVisitorModal(v);
      });
    });

    // Zero native browser confirm() popups: inline 2-tap delete ("Delete" -> "Confirm?")
    document.querySelectorAll(".vis-del-btn").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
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
          this.removeLocalVisitor(id);
          window.AppNotifications.showToast("Deleted", "Visitor removed from portal (Google Form untouched).", "dark");
          this.renderDomOnly();
        } catch (err) {
          window.AppNotifications.showToast("Delete Failed", err.message, "danger");
        }
      });
    });
  },

  async toggleConvertVisitor(v, unconvert = false) {
    try {
      const res = await window.apiFetch("/api/visitors", {
        method: "PATCH",
        body: { id: v.id, action: unconvert ? "unconvert_from_profile" : "convert_to_profile" },
      });
      if (res?.visitor) {
        this.updateLocalVisitor(res.visitor);
        this.renderDomOnly();
      } else {
        await this.load(true);
      }
      window.AppNotifications.showToast(
        unconvert ? "Unconverted" : "Converted!",
        unconvert ? `${v.full_name} reverted back to enquiry` : `${v.full_name} added to PG Profiles`,
        unconvert ? "info" : "success"
      );
      window.AppMain.loadDashboard();
      return res?.visitor || v;
    } catch (err) {
      window.AppNotifications.showToast(unconvert ? "Unconvert Failed" : "Convert Failed", err.message, "danger");
      return null;
    }
  },

  buildVisitorWhatsAppText(v) {
    const name = String(v?.full_name || "").trim();
    const room = String(v?.room_required || "").trim();
    const greeting = name
      ? `Namaste ${name}! Thanks for enquiring at The Elite Stay PG${room ? ` (${room})` : ""}.\n\n`
      : "";
    return `${greeting}Looking for the best & affordable PG / Hostel in Greater Noida near Pari Chowk & Jagat Farm? 🏠✨

Welcome to The Elite Stay PG & Hostel – Beta 1, Greater Noida!
✅ 1, 2, 3 & 4 Seater Rooms Available
✅ Affordable Price & Student-Friendly Environment
✅ Near Pari Chowk, Jagat Farm & Knowledge Park Colleges
✅ Best Location for Sharda, Galgotias, GL Bajaj, NIET, GNIOT & Lloyd Students

📍 Address: The Elite Stay PG & Hostel, A-6, Beta 1 Block A Rd, Near Gate No 1, Near Jagat Farm, Beta I, Greater Noida, Uttar Pradesh 201310
🌐 Book a Visit / Contact Us: https://theelitestay.vercel.app/contact.html

DM or visit our website today for room details & pricing! 📩`;
  },

  openDetailModal(v) {
    const isAdmin = window.AppState.role === "admin";
    const disc = this.getDiscussionText(v) || "Pending";
    const resp = this.getResponseText(v);
    const cleanDigits = String(v.mobile_number || "").replace(/\D+/g, "");
    const waNum = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
    const waText = encodeURIComponent(this.buildVisitorWhatsAppText(v));
    const isJoined = Boolean(v.converted_profile_id) || v.visit_status === "Converted";

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex justify-content-between align-items-start gap-2 mb-3">
          <div>
            <div class="d-flex align-items-center gap-2 flex-wrap">
              <h5 class="fw-bold mb-0">${window.AppUtils.escapeHtml(v.full_name)}</h5>
              <span class="pill-badge ${this.statusBadgeClass(v.visit_status)}" style="font-size:10px;">${window.AppUtils.escapeHtml(v.visit_status || "New")}</span>
            </div>
            <div class="small text-secondary mt-1">
              ${window.AppUtils.escapeHtml(v.room_required || "")} • ${window.AppUtils.escapeHtml(v.referral_source || "")} • ${window.AppUtils.formatDate(v.visit_timestamp)}
            </div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal><i class="bi bi-x-lg"></i></button>
        </div>

        <div class="glass-card p-3 mb-3 small">
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle">
            <span class="text-secondary">Mobile</span>
            <strong class="mono-num">${cleanDigits ? `+${window.AppUtils.escapeHtml(waNum)}` : "No Phone"}</strong>
          </div>
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle">
            <span class="text-secondary">Enquiry Month</span>
            <span class="fw-semibold">${window.AppUtils.escapeHtml(window.AppUtils.getMonthLabel(v.billing_month || "2026-12"))}</span>
          </div>
          <div class="pt-2">
            <div class="text-secondary fw-semibold mb-1">Discussion Notes</div>
            <div class="glass-inset p-2" style="white-space:pre-wrap;word-break:break-word;">${window.AppUtils.escapeHtml(disc)}</div>
          </div>
          <div class="pt-2">
            <div class="text-secondary fw-semibold mb-1">Visitor Response</div>
            <div class="glass-inset p-2" style="white-space:pre-wrap;word-break:break-word;">${resp ? window.AppUtils.escapeHtml(resp) : '<span class="text-muted">No response added yet</span>'}</div>
          </div>
        </div>

        <div class="d-flex flex-wrap gap-2">
          ${
            cleanDigits
              ? `<a href="https://wa.me/${encodeURIComponent(waNum)}?text=${waText}" target="_blank" rel="noopener" class="btn btn-glass-emerald btn-sm flex-grow-1">
                   <i class="bi bi-whatsapp me-1"></i>WhatsApp
                 </a>
                 <a href="tel:${window.AppUtils.escapeHtml(v.mobile_number)}" class="btn btn-glass-soft btn-sm px-3">
                   <i class="bi bi-telephone-fill text-primary me-1"></i>Call
                 </a>`
              : ""
          }
          ${
            isAdmin
              ? `<button type="button" id="visDetailToggleConvertBtn" class="btn ${isJoined ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-3">
                   ${isJoined ? '<i class="bi bi-arrow-counterclockwise me-1"></i>Unconvert (Joined)' : '<i class="bi bi-person-check-fill me-1"></i>Convert'}
                 </button>
                 <button type="button" id="visDetailEditBtn" class="btn btn-glass-soft btn-sm px-3">
                   <i class="bi bi-pencil-square me-1"></i>Edit
                 </button>`
              : ""
          }
        </div>
      </div>
    `);

    document.getElementById("visDetailEditBtn")?.addEventListener("click", () => {
      this.openVisitorModal(v);
    });
    document.getElementById("visDetailToggleConvertBtn")?.addEventListener("click", async () => {
      const updated = await this.toggleConvertVisitor(v, isJoined);
      if (updated) this.openDetailModal(updated);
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
    const existingDisc = existing ? (this.getDiscussionText(existing) || "Pending") : "Pending";
    const existingResp = existing ? this.getResponseText(existing) : "";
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
            <div class="d-flex justify-content-between align-items-center mb-1">
              <label class="form-label mb-0 small fw-bold" for="visDiscussionInput">Discussion Notes</label>
              <button type="button" id="visDiscPendingBtn" class="btn btn-glass-soft btn-sm py-0 px-2" style="font-size:10px;">Pending</button>
            </div>
            <textarea id="visDiscussionInput" class="form-control form-control-sm glass-input" rows="2" placeholder="Pending">${window.AppUtils.escapeHtml(existingDisc)}</textarea>
          </div>
          <div class="col-12">
            <label class="form-label mb-1 small fw-bold" for="visResponseInput">Visitor Response</label>
            <textarea id="visResponseInput" class="form-control form-control-sm glass-input" rows="2" placeholder="Visitor response / follow-up note...">${window.AppUtils.escapeHtml(existingResp)}</textarea>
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

    document.getElementById("visDiscPendingBtn")?.addEventListener("click", () => {
      const inp = document.getElementById("visDiscussionInput");
      if (inp) inp.value = "Pending";
    });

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
      const discVal = (document.getElementById("visDiscussionInput")?.value || "").trim() || "Pending";
      const respVal = (document.getElementById("visResponseInput")?.value || "").trim();
      const payload = {
        full_name: document.getElementById("visNameInput").value.trim(),
        mobile_number: document.getElementById("visMobileInput").value.trim(),
        billing_month: document.getElementById("visMonthInput").value,
        visit_timestamp: dateStr ? `${dateStr}T12:00:00+05:30` : undefined,
        room_required: document.getElementById("visRoomInput").value,
        referral_source: document.getElementById("visRefInput").value,
        visit_status: document.getElementById("visStatusInput").value,
        discussion_notes: discVal,
        visitor_response: respVal,
      };
      try {
        let res;
        if (isEdit) {
          payload.id = existing.id;
          res = await window.apiFetch("/api/visitors", { method: "PATCH", body: payload });
          window.AppNotifications.showToast("Updated", "Visitor enquiry updated.", "success");
        } else {
          res = await window.apiFetch("/api/visitors", { method: "POST", body: payload });
          window.AppNotifications.showToast("Saved", "Visitor added.", "success");
        }
        window.AppModal.close();
        if (res?.visitor) {
          this.updateLocalVisitor(res.visitor);
          this.renderDomOnly();
        } else {
          this.load(false);
        }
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
