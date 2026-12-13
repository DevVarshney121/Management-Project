/* ==========================================================================
   PAYMENT MANAGEMENT MODULE (PAID / UNPAID / 1-CLICK EMAIL & WHATSAPP / BILLS & RECEIPTS)
   - Matches Student Payment Sheet 15 Columns (+ Dynamic Custom Columns Add/Delete):
     Timestamp, Email Address, Are you a Student or Employee, Full Name, Mobile Number,
     Room Number, Room Type, Fee Month, Monthly Rent, Amount Type, Amount Paid,
     Payment Date, Payment Mode, Payment Screenshot / Receipt, Rating
   - Includes Room Sharing Rent Breakdown (Single / Double / Triple / Four)
   - Includes Payment Bill & Receipt Modal (Screenshot inside Bill popup)
   - Includes 1-Click Paid/Unpaid Toggle (Zero Confirm Popups) + Email Already Sent Tracker
   ========================================================================== */

window.AppPayments = {
  monthCompareCache: {},
  compareLoadingMonths: new Set(),
  loading: false,

  normalizeRoomType(val) {
    const s = String(val || "").trim().toLowerCase();
    if (!s) return "";
    if (s.includes("one") || s === "single" || s.startsWith("1")) return "Single";
    if (s.includes("two") || s.includes("double") || s.startsWith("2")) return "Two sharing";
    if (s.includes("three") || s.includes("triple") || s.startsWith("3")) return "Three sharing";
    if (s.includes("four") || s.startsWith("4")) return "Four sharing";
    return String(val || "").trim();
  },

  calcBalance(p) {
    const normStatus = p.payment_status === "Overdue" ? "Unpaid" : (p.payment_status || "Paid");
    if (normStatus === "Paid") return 0;
    return Math.max(0, Number(p.monthly_rent || 0) - Number(p.amount_paid || 0));
  },

  async refreshPayments(silent = false) {
    if (this.loading) return;
    const month = window.AppState.month || "2026-12";
    this.loading = true;
    this.render();
    try {
      const res = await window.apiFetch(`/api/payments?month=${encodeURIComponent(month)}`);
      const rows = res?.payments || [];
      window.AppState.payments = rows;
      this.monthCompareCache[month] = rows;
      if (!silent) {
        window.AppNotifications.showToast("Synced", `${rows.length} payment records loaded.`, "success");
      }
    } catch (err) {
      window.AppNotifications.showToast("Payments", err.message, "danger");
    } finally {
      this.loading = false;
      this.render();
    }
  },

  DEFAULT_PAYMENT_COLUMNS: [
    { key: "payment_timestamp", label: "Timestamp", core: true, isCustom: false },
    { key: "email", label: "Email Address", core: true, isCustom: false },
    { key: "resident_type", label: "Are you a Student or Employee", core: true, isCustom: false },
    { key: "full_name", label: "Full Name", core: true, isCustom: false },
    { key: "mobile_number", label: "Mobile Number", core: true, isCustom: false },
    { key: "room_number", label: "Room Number", core: true, isCustom: false },
    { key: "room_type", label: "Room Type", core: true, isCustom: false },
    { key: "fee_month_label", label: "Fee Month", core: true, isCustom: false },
    { key: "monthly_rent", label: "Monthly Rent", core: true, isCustom: false },
    { key: "amount_type", label: "Amount Type", core: true, isCustom: false },
    { key: "amount_paid", label: "Amount Paid", core: true, isCustom: false },
    { key: "payment_date", label: "Payment Date", core: true, isCustom: false },
    { key: "payment_mode", label: "Payment Mode", core: true, isCustom: false },
    { key: "receipt_url", label: "Payment Screenshot / Receipt", core: true, isCustom: false },
    { key: "rating", label: "Rating", core: true, isCustom: false },
  ],

  getColumnsSchema() {
    const saved = window.AppState.settings?.payment_columns;
    if (Array.isArray(saved) && saved.length > 0) {
      return saved
        .filter((c) => c && c.key && c.label)
        .map((c) => ({
          key: String(c.key).trim(),
          label: String(c.label).trim(),
          core: Boolean(c.core) || String(c.key) === "full_name",
          isCustom: Boolean(c.isCustom),
        }));
    }
    return this.DEFAULT_PAYMENT_COLUMNS.map((c) => ({ ...c }));
  },

  getStatusBadgeClass(status) {
    if (status === "Paid") return "pill-emerald";
    if (status === "Partial") return "pill-amber";
    return "pill-rose";
  },

  getFilteredPayments(list) {
    const f = window.AppState.paymentFilters;
    const q = f.search.trim().toLowerCase();

    const filtered = (list || []).filter((p) => {
      if (f.favoritesOnly && !p.is_favorite) return false;
      const normStatus = p.payment_status === "Overdue" ? "Unpaid" : p.payment_status;
      if (f.status === "pending_any") {
        if (normStatus === "Paid") return false;
      } else if (f.status !== "all" && normStatus !== f.status) {
        return false;
      }
      if (f.residentType !== "all" && p.resident_type !== f.residentType) return false;
      if (f.roomType !== "all" && this.normalizeRoomType(p.room_type) !== f.roomType) return false;
      if (f.paymentMode !== "all" && p.payment_mode !== f.paymentMode) return false;
      if (f.amountType !== "all" && p.amount_type !== f.amountType) return false;

      if (q) {
        const customVals = p.custom_fields && typeof p.custom_fields === "object" ? Object.values(p.custom_fields) : [];
        const hay = [
          p.full_name,
          p.mobile_number,
          p.room_number,
          p.room_type,
          p.email,
          p.payment_mode,
          p.amount_type,
          normStatus,
          p.notes,
          ...customVals,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (f.sortBy === "pending_desc") {
        const balA = this.calcBalance(a);
        const balB = this.calcBalance(b);
        return balB - balA || b.id - a.id;
      }
      if (f.sortBy === "name") return String(a.full_name || "").localeCompare(String(b.full_name || ""));
      if (f.sortBy === "room") {
        return String(a.room_number || "").localeCompare(String(b.room_number || ""), undefined, {
          numeric: true,
          sensitivity: "base",
        });
      }
      if (f.sortBy === "rating_desc") return Number(b.rating || 0) - Number(a.rating || 0);
      return String(b.payment_timestamp || "").localeCompare(String(a.payment_timestamp || "")) || b.id - a.id;
    });

    return filtered;
  },

  render() {
    const container = document.getElementById("tab-payments");
    if (!container) return;

    const isAdmin = window.AppState.role === "admin";
    const isTableMode = window.AppState.paymentViewMode === "table";
    const showCharts = Boolean(window.AppState.showPaymentCharts);
    const showFilters = Boolean(window.AppState.showPaymentFilters);
    const showExports = Boolean(window.AppState.showPaymentExports);
    const showInsights = Boolean(window.AppState.showPaymentInsights);
    const month = window.AppState.month;
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const shortMonth = (window.AppConfig?.MONTH_OPTIONS?.find((m) => m.value === month)?.short) || monthLabel;
    const allMonthPayments = window.AppState.payments || [];
    const filtered = this.getFilteredPayments(allMonthPayments);
    const f = window.AppState.paymentFilters;
    const settings = window.AppState.settings || {};

    this.monthCompareCache[month] = allMonthPayments;
    if (!window.AppState.payCompareMonthA) window.AppState.payCompareMonthA = month;
    if (!window.AppState.payCompareMonthB) window.AppState.payCompareMonthB = month === "2026-12" ? "2027-01" : "2026-12";

    const payBackups = (window.AppState.backups || []).filter(
      (b) => b.billing_month === month && b.module === "payments"
    );
    const visibleLimit = window.AppState.paymentVaultLimit || 5;
    const visibleBackups = payBackups.slice(0, visibleLimit);

    const sum = window.AppExport.summarizePayments(allMonthPayments);
    const filteredSum = window.AppExport.summarizePayments(filtered);
    const pendingList = allMonthPayments.filter((p) => p.payment_status !== "Paid");
    const remindedList = allMonthPayments
      .filter((p) => Boolean(p.last_reminded_at))
      .slice()
      .sort((a, b) => String(b.last_reminded_at || "").localeCompare(String(a.last_reminded_at || "")));
    const showRemindedList = Boolean(window.AppState.showRemindedEmailsList);
    const savedCount = allMonthPayments.filter((p) => Boolean(p.is_favorite)).length;
    const colRate = sum.expectedRent > 0 ? Math.min(100, Math.round((sum.totalCollected / sum.expectedRent) * 100)) : 0;
    const colsSchema = this.getColumnsSchema();
    const hasExtraFilter =
      f.residentType !== "all" ||
      f.roomType !== "all" ||
      f.paymentMode !== "all" ||
      f.amountType !== "all" ||
      f.sortBy !== "newest" ||
      ["Paid", "Partial", "Unpaid"].includes(f.status);

    container.innerHTML = `
      <!-- Compact Header Strip (Consistent with Visitor Enquiries) -->
      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-2">
          <div class="d-flex align-items-center gap-2" style="min-width:0;">
            <button type="button" id="payBackToMoreBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
              <i class="bi bi-arrow-left"></i>
            </button>
            <h2 class="h6 fw-bold mb-0 text-truncate"><i class="bi bi-wallet2 text-accent me-1"></i>Payments</h2>
            <span class="pill-badge pill-emerald" style="font-size:10px;padding:2px 7px;">${window.AppUtils.escapeHtml(shortMonth)}</span>
          </div>
          ${
            isAdmin
              ? `<button type="button" id="addPaymentBtn" class="btn btn-glass-emerald btn-sm px-2 py-1 flex-shrink-0" style="font-size:11px;">
                  <i class="bi bi-plus-lg me-1"></i>Add
                </button>`
              : ""
          }
        </div>

        <div class="d-flex align-items-center gap-1 flex-wrap mt-2">
          <div class="view-mode-switch">
            <button type="button" class="view-mode-btn ${!isTableMode ? "active" : ""}" data-pay-view="cards" style="font-size:10.5px;padding:3px 8px;">Cards</button>
            <button type="button" class="view-mode-btn ${isTableMode ? "active" : ""}" data-pay-view="table" style="font-size:10.5px;padding:3px 8px;">Table</button>
          </div>
          <button type="button" id="payRefreshBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;" ${this.loading ? "disabled" : ""}>
            <i class="bi bi-arrow-clockwise"></i> ${this.loading ? "..." : "Sync"}
          </button>
          <button type="button" id="togglePayChartsBtn" class="btn ${showCharts && !isTableMode ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-2 py-1" style="font-size:10.5px;">
            <i class="bi bi-bar-chart-fill text-primary"></i> ${showCharts && !isTableMode ? "Hide" : "Charts"}
          </button>
          <button type="button" id="togglePayInsightsBtn" class="btn ${showInsights ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-2 py-1" style="font-size:10.5px;">
            <i class="bi bi-pie-chart-fill text-accent"></i> ${showInsights ? "Hide Info" : "Summary"}
          </button>
          <button type="button" id="togglePaySavedBtn" class="btn btn-glass-soft btn-sm fav-btn px-2 py-1 ${f.favoritesOnly ? "is-saved" : ""}" style="font-size:10.5px;">
            <i class="bi ${f.favoritesOnly ? "bi-bookmark-fill" : "bi-bookmark"}"></i> (${savedCount})
          </button>
          ${
            isAdmin
              ? `<button type="button" id="togglePayExportsBtn" class="btn ${showExports ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-2 py-1" style="font-size:10.5px;">
                  <i class="bi bi-download"></i> Exports
                </button>`
              : ""
          }
        </div>

        ${
          isAdmin && showExports
            ? `<div class="d-flex align-items-center gap-1 flex-wrap mt-2 pt-2 border-top border-secondary-subtle">
                <button type="button" id="dlPayPdfBtn" class="btn btn-glass-soft btn-sm py-1 px-2" style="font-size:10.5px;" title="Normal Payment PDF">
                  <i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>PDF
                </button>
                <button type="button" id="dlPayDetailedPdfBtn" class="btn btn-glass-soft btn-sm py-1 px-2" style="font-size:10.5px;" title="Detailed PDF">
                  <i class="bi bi-journal-richtext text-primary me-1"></i>Detailed
                </button>
                <button type="button" id="dlPayExcelPdfBtn" class="btn btn-glass-soft btn-sm py-1 px-2" style="font-size:10.5px;" title="Excel Sheet PDF">
                  <i class="bi bi-file-earmark-spreadsheet-fill text-success me-1"></i>Excel
                </button>
                <button type="button" id="dlPayPngBtn" class="btn btn-glass-soft btn-sm py-1 px-2" style="font-size:10.5px;" title="Payment PNG Infographic">
                  <i class="bi bi-image-fill text-primary me-1"></i>Image
                </button>
                <button type="button" id="syncPayFromProfilesBtn" class="btn btn-glass-soft btn-sm py-1 px-2" style="font-size:10.5px;" title="Auto-add Unpaid entries from Resident Profiles">
                  <i class="bi bi-people-fill text-accent me-1"></i>Sync Profiles
                </button>
                <button type="button" id="payManageColsBtn" class="btn btn-glass-soft btn-sm py-1 px-2" style="font-size:10.5px;" title="Manage Columns (${colsSchema.length})">
                  <i class="bi bi-layout-three-columns text-primary me-1"></i>Columns (${colsSchema.length})
                </button>
              </div>`
            : ""
        }
      </div>

      <!-- 1-Line Compact Stats Strip (Consistent with Visitor Enquiries) -->
      <div class="glass-card p-2 px-3 mb-2 d-flex align-items-center justify-content-between gap-2 flex-wrap" style="font-size:11px;">
        <div>
          <span class="text-secondary">Collected:</span> <strong class="text-accent mono-num">${window.AppUtils.formatCurrency(sum.totalCollected)}</strong>
          <span class="text-muted">(${sum.paidCount}/${allMonthPayments.length} • ${colRate}%)</span>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Due:</span> <strong class="mono-num ${sum.totalBalance > 0 ? "text-danger" : "text-success"}">${window.AppUtils.formatCurrency(sum.totalBalance)}</strong>
        </div>
        <div class="text-secondary mono-num" style="font-size:10.5px;">
          Expected: <strong>${window.AppUtils.formatCurrency(sum.expectedRent)}</strong> • ★ <strong>${sum.avgRating}</strong>
        </div>
      </div>

      ${
        isAdmin
          ? `
          <!-- Compact 1-Click Email + WhatsApp Reminder Bar -->
          <div class="glass-card p-2 px-3 mb-2">
            <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
              <div class="d-flex align-items-center gap-2 flex-wrap" style="font-size:11px;">
                <span class="fw-bold"><i class="bi bi-send-check-fill text-accent me-1"></i>Reminders:</span>
                <span class="text-secondary">
                  ${
                    pendingList.length > 0
                      ? `<strong class="text-danger">${pendingList.length} unpaid</strong> (${window.AppUtils.formatCurrency(sum.totalBalance)})`
                      : `All ${sum.paidCount} PAID`
                  }
                </span>
                ${
                  remindedList.length > 0
                    ? `<button type="button" id="toggleRemindedListBtn" class="btn btn-sm ${showRemindedList ? "btn-glass-dark" : "btn-glass-soft"} py-0 px-2" style="font-size:10px;">
                        <i class="bi bi-envelope-check-fill text-success me-1"></i>Sent (${remindedList.length})
                      </button>`
                    : ""
                }
              </div>

              <div class="d-flex align-items-center gap-1">
                <button type="button" id="openEmailReminderHubBtn" class="btn btn-glass-dark btn-sm px-2 py-1" style="font-size:10.5px;">
                  <i class="bi bi-envelope-fill me-1"></i>Email
                </button>
                <button type="button" id="openWaReminderHubBtn" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:10.5px;">
                  <i class="bi bi-whatsapp me-1"></i>WhatsApp
                </button>
              </div>
            </div>

            ${
              showRemindedList && remindedList.length > 0
                ? `<div class="glass-inset p-2 mt-2 pt-2 border-top border-secondary-subtle">
                    <div class="small fw-bold mb-1 text-secondary" style="font-size:10.5px;">
                      <i class="bi bi-check2-all text-success me-1"></i>Email Already Sent (${remindedList.length}) — click to re-send:
                    </div>
                    <div class="d-flex flex-wrap gap-1">
                      ${remindedList
                        .map(
                          (rp) => `
                        <button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 pay-resend-chip" data-id="${rp.id}" style="font-size:10.5px;" title="Last sent: ${window.AppUtils.formatDateTime(rp.last_reminded_at)}">
                          <i class="bi bi-envelope-check-fill text-success me-1"></i><strong>${window.AppUtils.escapeHtml(rp.full_name)}</strong>
                          <span class="text-primary ms-1">↻</span>
                        </button>
                      `
                        )
                        .join("")}
                    </div>
                  </div>`
                : ""
            }
          </div>
        `
          : ""
      }

      ${
        !isTableMode && showCharts
          ? `
          <!-- Collapsible Charts & Admin Payment PDF Safety Vault (Shown inside Charts tab) -->
          <div id="payChartsSection" class="charts-grid mb-2">
            <div class="glass-card p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="fw-bold small"><i class="bi bi-pie-chart-fill text-accent me-1"></i>Paid vs Pending Split</span>
                <span class="text-muted" style="font-size:10px;">${window.AppUtils.escapeHtml(monthLabel)}</span>
              </div>
              <div style="height:185px;"><canvas id="chartPaymentStatus"></canvas></div>
            </div>

            <div class="glass-card p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="fw-bold small"><i class="bi bi-bar-chart-fill text-primary me-1"></i>Rent by Room Sharing</span>
                <span class="text-muted" style="font-size:10px;">Collected Amount</span>
              </div>
              <div style="height:185px;"><canvas id="chartPaymentRooms"></canvas></div>
            </div>

            <div class="glass-card p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="fw-bold small"><i class="bi bi-graph-up-arrow text-warning me-1"></i>Dec 2026 – Dec 2027 Rent Trend</span>
                <span class="text-muted" style="font-size:10px;">Collected vs Expected</span>
              </div>
              <div style="height:180px;"><canvas id="chartPaymentMonthlyTrend"></canvas></div>
            </div>

            ${
              isAdmin
                ? `
                <div class="glass-card p-3 d-flex flex-column justify-content-between">
                  <div>
                    <div class="d-flex align-items-center justify-content-between mb-2">
                      <span class="fw-bold small"><i class="bi bi-shield-fill-check text-accent me-1"></i>Payment PDF Safety Vault</span>
                      <span class="pill-badge pill-emerald" style="font-size:10px;">${payBackups.length} Saved</span>
                    </div>
                    <p class="text-secondary mb-2" style="font-size:11px;">
                      Auto-saves PDF snapshots (latest ${Math.min(visibleLimit, payBackups.length || 5)}).
                    </p>
                    <div style="max-height:130px;overflow-y:auto;">
                      ${
                        visibleBackups.length === 0
                          ? `<div class="glass-inset p-2 text-center text-muted" style="font-size:11px;">No payment PDF backup yet for ${window.AppUtils.escapeHtml(monthLabel)}.</div>`
                          : visibleBackups
                              .map((b) => {
                                const isExcel = /excel/i.test(String(b.file_name || "") + " " + String(b.trigger_event || ""));
                                return `
                                  <div class="glass-inset px-2 py-1 mb-1 d-flex align-items-center justify-content-between gap-2" style="font-size:11px;">
                                    <div class="text-truncate">
                                      <span class="badge ${isExcel ? "bg-success" : "bg-primary"} me-1" style="font-size:9px;">${isExcel ? "Excel PDF" : "Normal PDF"}</span>
                                      <strong>${b.record_count} Rows</strong> • ${window.AppUtils.formatDateTime(b.created_at)}
                                    </div>
                                    <a href="${b.download_url}" class="btn btn-sm btn-link text-accent fw-bold p-0 text-decoration-none">Download</a>
                                  </div>
                                `;
                              })
                              .join("")
                      }
                    </div>
                    ${
                      payBackups.length > 5
                        ? `<div class="d-flex justify-content-center gap-2 mt-2">
                            ${visibleLimit < payBackups.length ? `<button type="button" id="payVaultMoreBtn" class="btn btn-glass-soft btn-sm py-1 px-3" style="font-size:11px;">Show More (${payBackups.length - visibleLimit} left)</button>` : ""}
                            ${visibleLimit > 5 ? `<button type="button" id="payVaultLessBtn" class="btn btn-glass-soft btn-sm py-1 px-3" style="font-size:11px;">Show Less</button>` : ""}
                          </div>`
                        : ""
                    }
                  </div>
                  <button type="button" id="savePayBackupNowBtn" class="btn btn-glass-dark btn-sm w-100 mt-2 py-2">
                    <i class="bi bi-cloud-arrow-up-fill me-1"></i>Save Monthly Payment PDF Backup
                  </button>
                </div>
              `
                : ""
            }
          </div>
        `
          : ""
      }

      ${!isTableMode && showInsights ? this.renderBottomPaymentInsights(allMonthPayments, monthLabel, isAdmin) : ""}
      ${!isTableMode && showInsights ? this.renderTwoMonthComparisonWrapper() : ""}

      <!-- Compact Search & Collapsible Filters (Visitor Enquiries Pattern) -->
      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-1 flex-wrap">
          <div class="view-mode-switch flex-wrap">
            ${[
              ["all", `All (${allMonthPayments.length})`],
              ["pending_any", `Unpaid (${sum.partialCount + sum.unpaidCount})`],
              ["Paid", `Paid (${sum.paidCount})`],
            ]
              .map(
                ([val, lbl]) => `
              <button type="button" class="view-mode-btn pay-status-pill ${f.status === val ? "active" : ""}" data-status="${val}" style="font-size:10.5px;padding:3px 8px;">
                ${lbl}
              </button>
            `
              )
              .join("")}
          </div>

          <div class="d-flex align-items-center gap-1">
            <span class="text-secondary fw-semibold me-1" style="font-size:10.5px;">${filtered.length} • <strong class="text-accent mono-num">${window.AppUtils.formatCurrency(filteredSum.totalCollected)}</strong></span>
            <button type="button" id="togglePayFiltersBtn" class="btn ${showFilters || hasExtraFilter ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-2 py-0" style="font-size:10.5px;min-height:26px;">
              <i class="bi bi-funnel-fill me-1"></i>Filters${hasExtraFilter ? " •" : ""}
            </button>
            <button type="button" id="payResetFiltersBtn" class="btn btn-glass-soft btn-sm px-2 py-0" style="font-size:10.5px;min-height:26px;" title="Reset">
              <i class="bi bi-arrow-counterclockwise"></i>
            </button>
          </div>
        </div>

        <div class="input-group input-group-sm mt-2">
          <span class="input-group-text glass-input border-end-0"><i class="bi bi-search"></i></span>
          <input type="text" id="paySearch" class="form-control glass-input border-start-0" style="min-height:30px;font-size:0.78rem;" value="${window.AppUtils.escapeHtml(f.search)}" placeholder="Search name, mobile, room, email..." />
        </div>

        ${
          showFilters
            ? `<div class="showcase-filter-grid mt-2 pt-2 border-top border-secondary-subtle">
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="payStatusFilter">Status</label>
                  <select id="payStatusFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.status === "all" ? "selected" : ""}>All Status</option>
                    <option value="pending_any" ${f.status === "pending_any" ? "selected" : ""}>Pending (Unpaid + Partial)</option>
                    <option value="Paid" ${f.status === "Paid" ? "selected" : ""}>Paid</option>
                    <option value="Partial" ${f.status === "Partial" ? "selected" : ""}>Partial</option>
                    <option value="Unpaid" ${f.status === "Unpaid" ? "selected" : ""}>Unpaid</option>
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="payResTypeFilter">Resident</label>
                  <select id="payResTypeFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.residentType === "all" ? "selected" : ""}>All Residents</option>
                    <option value="Student" ${f.residentType === "Student" ? "selected" : ""}>Student</option>
                    <option value="Employee" ${f.residentType === "Employee" ? "selected" : ""}>Employee</option>
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="payRoomTypeFilter">Room</label>
                  <select id="payRoomTypeFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.roomType === "all" ? "selected" : ""}>All Rooms</option>
                    <option value="Single" ${f.roomType === "Single" ? "selected" : ""}>Single</option>
                    <option value="Two sharing" ${f.roomType === "Two sharing" ? "selected" : ""}>Two sharing</option>
                    <option value="Three sharing" ${f.roomType === "Three sharing" ? "selected" : ""}>Three sharing</option>
                    <option value="Four sharing" ${f.roomType === "Four sharing" ? "selected" : ""}>Four sharing</option>
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="payModeFilter">Mode</label>
                  <select id="payModeFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.paymentMode === "all" ? "selected" : ""}>All Modes</option>
                    <option value="UPI" ${f.paymentMode === "UPI" ? "selected" : ""}>UPI</option>
                    <option value="Online" ${f.paymentMode === "Online" ? "selected" : ""}>Online</option>
                    <option value="Cash" ${f.paymentMode === "Cash" ? "selected" : ""}>Cash</option>
                    <option value="Online & Cash" ${f.paymentMode === "Online & Cash" ? "selected" : ""}>Online &amp; Cash</option>
                    <option value="Pending" ${f.paymentMode === "Pending" ? "selected" : ""}>Pending</option>
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="payAmtTypeFilter">Amount Type</label>
                  <select id="payAmtTypeFilter" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.amountType === "all" ? "selected" : ""}>All Types</option>
                    <option value="Monthly Rent" ${f.amountType === "Monthly Rent" ? "selected" : ""}>Monthly Rent</option>
                    <option value="Monthly Rent & Security" ${f.amountType === "Monthly Rent & Security" ? "selected" : ""}>Rent &amp; Security</option>
                    <option value="Booking Amount" ${f.amountType === "Booking Amount" ? "selected" : ""}>Booking Amount</option>
                    <option value="Security Deposit" ${f.amountType === "Security Deposit" ? "selected" : ""}>Security Deposit</option>
                    <option value="Balance Rent" ${f.amountType === "Balance Rent" ? "selected" : ""}>Balance Rent</option>
                    <option value="Other" ${f.amountType === "Other" ? "selected" : ""}>Other</option>
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="paySortBy">Sort</label>
                  <select id="paySortBy" class="form-select form-select-sm glass-input">
                    <option value="newest" ${f.sortBy === "newest" ? "selected" : ""}>Newest First</option>
                    <option value="pending_desc" ${f.sortBy === "pending_desc" ? "selected" : ""}>Pending Due High–Low</option>
                    <option value="room" ${f.sortBy === "room" ? "selected" : ""}>Room Number</option>
                    <option value="name" ${f.sortBy === "name" ? "selected" : ""}>Name (A–Z)</option>
                    <option value="rating_desc" ${f.sortBy === "rating_desc" ? "selected" : ""}>Rating High–Low</option>
                  </select>
                </div>
              </div>`
            : ""
        }
      </div>

      <!-- Cards View (With Show More Limit) OR Full Quick View Table -->
      ${
        filtered.length === 0
          ? `
          <div class="glass-card p-5 text-center mb-3">
            <i class="bi bi-wallet2 fs-1 text-secondary opacity-50"></i>
            <h6 class="fw-bold mt-2 mb-1">No Payment Records for ${window.AppUtils.escapeHtml(monthLabel)}</h6>
            <p class="small text-secondary mb-3">
              ${allMonthPayments.length === 0 ? "No payments added for this month yet." : "Try resetting status or search filters."}
            </p>
            ${
              isAdmin
                ? `<div class="d-flex justify-content-center gap-2 flex-wrap">
                    <button type="button" id="emptySyncProfilesBtn" class="btn btn-glass-dark btn-sm px-3 py-2"><i class="bi bi-people-fill me-1"></i>Sync From Profiles</button>
                    <button type="button" id="emptyAddPaymentBtn" class="btn btn-glass-emerald btn-sm px-4 py-2"><i class="bi bi-plus-lg me-1"></i>Add Payment</button>
                  </div>`
                : ""
            }
          </div>
        `
          : isTableMode
          ? this.renderQuickTable(filtered, isAdmin)
          : (() => {
              const cardLimit = window.AppState.paymentCardLimit || 6;
              const visibleCards = filtered.slice(0, cardLimit);
              return `
                <div class="profiles-grid mb-2">
                  ${visibleCards.map((p) => this.renderPaymentCard(p, isAdmin)).join("")}
                </div>
                ${
                  filtered.length > 6
                    ? `<div class="d-flex align-items-center justify-content-center gap-2 flex-wrap mb-3">
                        <span class="small text-secondary me-1">Showing ${visibleCards.length} of ${filtered.length}</span>
                        ${visibleCards.length < filtered.length ? `<button type="button" id="payCardsMoreBtn" class="btn btn-glass-soft btn-sm px-3 py-1"><i class="bi bi-chevron-down me-1"></i>Show More (${filtered.length - visibleCards.length} left)</button>` : ""}
                        ${visibleCards.length < filtered.length ? `<button type="button" id="payCardsAllBtn" class="btn btn-glass-soft btn-sm px-3 py-1">Show All (${filtered.length})</button>` : ""}
                        ${cardLimit > 6 ? `<button type="button" id="payCardsLessBtn" class="btn btn-glass-soft btn-sm px-3 py-1"><i class="bi bi-chevron-up me-1"></i>Show Less</button>` : ""}
                      </div>`
                    : `<div class="mb-3"></div>`
                }
              `;
            })()
      }
    `;

    this.bindEvents();
    if (!isTableMode && showInsights) this.ensureCompareMonthsLoaded();
    if (!isTableMode && showCharts) {
      window.AppCharts.renderPaymentCharts(allMonthPayments, window.AppState.paymentTrends);
    } else if (window.AppCharts?.destroyAll) {
      window.AppCharts.destroyAll();
    }
  },

  renderPaymentCard(p, isAdmin) {
    const rent = Number(p.monthly_rent || 0);
    const paid = Number(p.amount_paid || 0);
    const bal = this.calcBalance(p);
    const normStatus = p.payment_status === "Overdue" ? "Unpaid" : (p.payment_status || "Paid");
    const isPaid = normStatus === "Paid";
    const emailSent = Boolean(p.last_reminded_at);

    return `
      <div class="glass-card glass-card-hover p-3 d-flex flex-column justify-content-between" data-pay-card="${p.id}" style="cursor:pointer;">
        <div>
          <div class="d-flex align-items-start justify-content-between gap-2 mb-2">
            <div class="d-flex align-items-center gap-2 min-w-0">
              <div class="avatar-circle">${window.AppUtils.getInitials(p.full_name)}</div>
              <div class="min-w-0">
                <div class="fw-bold text-truncate">${window.AppUtils.escapeHtml(p.full_name)}</div>
                <div class="text-muted" style="font-size:11px;">
                  Room <strong>${window.AppUtils.escapeHtml(p.room_number || "-")}</strong> • ${window.AppUtils.escapeHtml(p.room_type)}
                </div>
              </div>
            </div>
            <span class="pill-badge ${this.getStatusBadgeClass(normStatus)}" style="font-size:10px;">
              ${window.AppUtils.escapeHtml(normStatus)}
            </span>
          </div>

          <div class="d-flex flex-wrap gap-1 mb-2">
            <span class="pill-badge pill-indigo" style="font-size:10px;">${window.AppUtils.escapeHtml(p.resident_type)}</span>
            <span class="pill-badge pill-amber" style="font-size:10px;">${window.AppUtils.escapeHtml(p.payment_mode || "UPI")}</span>
            ${Number(p.rating || 0) > 0 ? `<span class="pill-badge pill-emerald" style="font-size:10px;">★ ${p.rating}</span>` : ""}
            ${emailSent ? `<span class="pill-badge pill-emerald" style="font-size:10px;"><i class="bi bi-envelope-check-fill me-1"></i>Email Sent</span>` : ""}
          </div>

          <div class="glass-inset p-2 mb-2">
            <div class="d-flex justify-content-between small">
              <span class="text-secondary">Rent: <strong class="mono-num">${window.AppUtils.formatCurrency(rent)}</strong></span>
              <span class="text-accent fw-bold mono-num">Paid: ${window.AppUtils.formatCurrency(paid)}</span>
            </div>
            ${
              bal > 0
                ? `<div class="d-flex justify-content-between mt-1 pt-1 border-top border-secondary-subtle" style="font-size:11px;">
                    <span class="text-danger fw-bold">Balance Due: ${window.AppUtils.formatCurrency(bal)}</span>
                    <span class="text-muted">${window.AppUtils.escapeHtml(p.amount_type || "Monthly Rent")}</span>
                  </div>`
                : `<div class="text-muted mt-1" style="font-size:10px;">
                    <i class="bi bi-telephone-fill me-1"></i>${window.AppUtils.escapeHtml(p.mobile_number)} • Paid ${p.payment_date ? window.AppUtils.formatDate(p.payment_date) : "-"}
                  </div>`
            }
          </div>
        </div>

        <div class="d-flex flex-column gap-1 pt-1">
          ${
            isAdmin
              ? isPaid
                ? `<div class="d-flex align-items-center justify-content-between gap-1">
                    <button type="button" class="btn btn-glass-emerald btn-sm flex-grow-1 pay-resend-thanks-btn" data-id="${p.id}" style="font-size:11px;" title="${emailSent ? "Email already sent — click to re-send confirmation" : "Send Paid Thank You / Receipt Email"}">
                      <i class="bi bi-send-fill me-1"></i>${emailSent ? "Resend Thanks" : "Send Thanks"}
                    </button>
                    <button type="button" class="btn btn-glass-soft btn-sm pay-mark-unpaid-btn px-2" data-id="${p.id}" style="font-size:11px;" title="1-Click Mark Unpaid (No Popup)">
                      <i class="bi bi-arrow-counterclockwise me-1"></i>Mark Unpaid
                    </button>
                  </div>`
                : `<button type="button" class="btn btn-glass-emerald btn-sm w-100 pay-mark-paid-btn" data-id="${p.id}" style="font-size:11px;" title="1-Click Mark Paid (No Popup)">
                    <i class="bi bi-check-circle-fill me-1"></i>Mark Paid (${window.AppUtils.formatCurrency(rent)})
                  </button>`
              : ""
          }
          <div class="d-flex align-items-center justify-content-between gap-1">
            <button type="button" class="btn btn-glass-soft btn-sm flex-grow-1" style="font-size:11px;">
              <i class="bi bi-receipt me-1"></i>Payment Bill
            </button>
            <button type="button" class="btn btn-glass-soft btn-sm fav-btn pay-fav-btn px-2 ${p.is_favorite ? "is-saved" : ""}" data-id="${p.id}" title="Save / Bookmark">
              <i class="bi ${p.is_favorite ? "bi-bookmark-fill" : "bi-bookmark"}"></i>
            </button>
            ${
              isAdmin
                ? `
                <button type="button" class="btn btn-glass-soft btn-sm pay-email-btn px-2" data-id="${p.id}" title="${emailSent ? "Email Already Sent — Click to Re-send" : "1-Click Email Reminder"}">
                  <i class="bi ${emailSent ? "bi-envelope-check-fill text-success" : "bi-envelope-fill text-primary"}"></i>
                </button>
                <button type="button" class="btn btn-glass-emerald btn-sm pay-wa-btn px-2" data-id="${p.id}" title="1-Click WhatsApp Reminder">
                  <i class="bi bi-whatsapp"></i>
                </button>
                <button type="button" class="btn btn-glass-soft btn-sm pay-edit-btn px-2" data-id="${p.id}" title="Edit"><i class="bi bi-pencil-square text-primary"></i></button>
                <button type="button" class="btn btn-glass-soft btn-sm pay-del-btn px-2" data-id="${p.id}" title="Delete"><i class="bi bi-trash3-fill text-danger"></i></button>
              `
                : ""
            }
          </div>
        </div>
      </div>
    `;
  },

  renderQuickTable(list, isAdmin) {
    const schemaCols = this.getColumnsSchema();
    const month = window.AppState.month;

    const formatCellHtml = (p, col) => {
      if (col.isCustom) {
        const val = p.custom_fields?.[col.key];
        return window.AppUtils.escapeHtml(val !== undefined && val !== "" ? String(val) : "-");
      }
      switch (col.key) {
        case "payment_timestamp":
          return `<span class="text-nowrap" style="font-size:10px;">${window.AppUtils.escapeHtml(window.AppUtils.formatDateTime(p.payment_timestamp))}</span>`;
        case "email":
          return `<span class="text-nowrap" style="font-size:11px;">${window.AppUtils.escapeHtml(p.email || "-")}</span>`;
        case "full_name":
          return `<div class="fw-bold text-nowrap">${window.AppUtils.escapeHtml(p.full_name)}${p.last_reminded_at ? ` <span class="badge bg-success" style="font-size:9px;">Sent</span>` : ""}</div>`;
        case "mobile_number":
          return `<span class="text-nowrap mono-num" style="font-size:11px;">${window.AppUtils.escapeHtml(p.mobile_number)}</span>`;
        case "monthly_rent":
          return `<span class="mono-num">${window.AppUtils.formatCurrency(p.monthly_rent)}</span>`;
        case "amount_paid":
          return `<span class="fw-bold text-accent mono-num">${window.AppUtils.formatCurrency(p.amount_paid)}</span>`;
        case "fee_month_label":
          return `<span class="text-nowrap">${window.AppUtils.escapeHtml(p.fee_month_label || month)}</span>`;
        case "payment_date":
          return `<span class="text-nowrap">${p.payment_date ? window.AppUtils.formatDate(p.payment_date) : "-"}</span>`;
        case "receipt_url":
          return p.receipt_url
            ? `<button type="button" class="btn btn-link btn-sm p-0 fw-bold text-primary text-decoration-none pay-open-receipt-btn" data-id="${p.id}" style="font-size:11px;">View Bill</button>`
            : `<span class="text-muted">-</span>`;
        case "rating":
          return `<span class="mono-num">${p.rating ? `★${p.rating}` : "-"}</span>`;
        default:
          return `<span class="text-nowrap">${window.AppUtils.escapeHtml(p[col.key] || "-")}</span>`;
      }
    };

    return `
      <div class="glass-card overflow-hidden mb-3">
        <div class="quick-table-wrap">
          <table class="quick-table">
            <thead>
              <tr>
                <th>#</th>
                ${schemaCols.map((c) => `<th class="text-nowrap">${window.AppUtils.escapeHtml(c.label)}</th>`).join("")}
                <th>Balance Due</th>
                <th>Status</th>
                <th class="text-end">Action</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map((p, idx) => {
                  const bal = this.calcBalance(p);
                  const normStatus = p.payment_status === "Overdue" ? "Unpaid" : (p.payment_status || "Paid");
                  const isPaid = normStatus === "Paid";
                  return `
                    <tr data-pay-card="${p.id}">
                      <td class="fw-bold">${idx + 1}</td>
                      ${schemaCols.map((c) => `<td>${formatCellHtml(p, c)}</td>`).join("")}
                      <td class="mono-num ${bal > 0 ? "text-danger fw-bold" : "text-muted"}">${bal > 0 ? window.AppUtils.formatCurrency(bal) : "-"}</td>
                      <td><span class="pill-badge ${this.getStatusBadgeClass(normStatus)}" style="font-size:10px;padding:2px 7px;">${window.AppUtils.escapeHtml(normStatus)}</span></td>
                      <td class="text-end text-nowrap">
                        <button type="button" class="btn btn-glass-soft btn-sm fav-btn pay-fav-btn px-2 py-1 ${p.is_favorite ? "is-saved" : ""}" data-id="${p.id}">
                          <i class="bi ${p.is_favorite ? "bi-bookmark-fill" : "bi-bookmark"}"></i>
                        </button>
                        ${
                          isAdmin
                            ? `
                            <button type="button" class="btn btn-glass-soft btn-sm pay-email-btn px-2 py-1" data-id="${p.id}" title="${p.last_reminded_at ? "Email Already Sent — Re-send" : "1-Click Email"}"><i class="bi ${p.last_reminded_at ? "bi-envelope-check-fill text-success" : "bi-envelope-fill text-primary"}"></i></button>
                            <button type="button" class="btn btn-glass-emerald btn-sm pay-wa-btn px-2 py-1" data-id="${p.id}" title="WhatsApp"><i class="bi bi-whatsapp"></i></button>
                            ${
                              isPaid
                                ? `<button type="button" class="btn btn-glass-soft btn-sm pay-mark-unpaid-btn px-2 py-1" data-id="${p.id}" style="font-size:10px;" title="Mark Unpaid"><i class="bi bi-arrow-counterclockwise me-1"></i>Unpaid</button>`
                                : `<button type="button" class="btn btn-glass-emerald btn-sm pay-mark-paid-btn px-2 py-1" data-id="${p.id}" style="font-size:10px;" title="Mark Paid"><i class="bi bi-check-circle-fill me-1"></i>Paid</button>`
                            }
                            <button type="button" class="btn btn-glass-soft btn-sm pay-edit-btn px-2 py-1" data-id="${p.id}"><i class="bi bi-pencil-square"></i></button>
                            <button type="button" class="btn btn-glass-soft btn-sm pay-del-btn px-2 py-1" data-id="${p.id}"><i class="bi bi-trash3-fill text-danger"></i></button>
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

  renderBottomPaymentInsights(allMonthPayments, monthLabel, isAdmin) {
    const sum = window.AppExport.summarizePayments(allMonthPayments);
    const colRate = sum.expectedRent > 0 ? Math.min(100, Math.round((sum.totalCollected / sum.expectedRent) * 100)) : 0;
    const unpaidPct = sum.expectedRent > 0 ? Math.max(0, 100 - colRate) : 0;

    const studentsCount = allMonthPayments.filter((p) => p.resident_type !== "Employee").length;
    const employeesCount = allMonthPayments.filter((p) => p.resident_type === "Employee").length;
    const unpaidRows = allMonthPayments.filter((p) => p.payment_status !== "Paid");

    const baseRoomOrder = ["Single", "Two sharing", "Three sharing", "Four sharing"];
    const extraRooms = Object.keys(sum.roomStats || {}).filter((k) => !baseRoomOrder.includes(k));
    const roomBreakdownList = [...baseRoomOrder, ...extraRooms].map((rt) => {
      const st = sum.roomStats?.[rt] || { count: 0, expected: 0, collected: 0, pending: 0 };
      return { roomType: rt, ...st };
    });

    return `
      <section class="glass-card p-3 mt-2 mb-2 border border-primary-subtle">
        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-2 pb-2 border-bottom border-secondary-subtle">
          <h3 class="h6 fw-bold mb-0"><i class="bi bi-lightbulb-fill text-warning me-1"></i>Payment Summary (${window.AppUtils.escapeHtml(monthLabel)})</h3>
          <span class="pill-badge pill-indigo" style="font-size:10px;">${colRate}% Collected</span>
        </div>

        <!-- Collection Rate Bar + Pending Watchlist -->
        <div class="row g-2 mb-3">
          <div class="col-12 col-lg-6">
            <div class="glass-inset p-3 h-100">
              <div class="d-flex justify-content-between align-items-center mb-1">
                <span class="small fw-bold">Monthly Rent Collection Progress</span>
                <span class="mono-num fw-bold small text-accent">${colRate}% Collected</span>
              </div>
              <div class="progress rounded-pill my-2" style="height:10px;background:rgba(15,23,42,0.08);">
                <div class="progress-bar bg-success" style="width:${colRate}%"></div>
                <div class="progress-bar bg-danger" style="width:${unpaidPct}%"></div>
              </div>
              <div class="d-flex justify-content-between small flex-wrap gap-2">
                <span>Collected (${sum.paidCount} Paid): <strong class="mono-num text-accent">${window.AppUtils.formatCurrency(sum.totalCollected)}</strong></span>
                <span>Pending Balance: <strong class="mono-num text-danger">${window.AppUtils.formatCurrency(sum.totalBalance)}</strong></span>
              </div>
              <div class="text-muted mt-2" style="font-size:11px;">
                Students: <strong>${studentsCount}</strong> • Employees: <strong>${employeesCount}</strong> • Avg Rating: <strong class="text-warning">${sum.avgRating} ★</strong>
              </div>
            </div>
          </div>

          <div class="col-12 col-lg-6">
            <div class="glass-inset p-3 h-100">
              <div class="d-flex justify-content-between align-items-center mb-2">
                <span class="small fw-bold"><i class="bi bi-exclamation-triangle-fill text-danger me-1"></i>Pending Rent Watchlist (${unpaidRows.length})</span>
                <span class="mono-num small fw-bold text-danger">Balance Due: ${window.AppUtils.formatCurrency(sum.totalBalance)}</span>
              </div>
              ${
                unpaidRows.length === 0
                  ? `<div class="small text-success fw-semibold py-2"><i class="bi bi-check-circle-fill me-1"></i>All residents in ${window.AppUtils.escapeHtml(monthLabel)} have paid cleanly!</div>`
                  : `<div style="max-height:110px;overflow-y:auto;">
                      ${unpaidRows
                        .map((u) => {
                          const bal = this.calcBalance(u);
                          return `
                            <div class="d-flex justify-content-between align-items-center py-1 border-bottom border-secondary-subtle" style="font-size:11px;">
                              <span><strong>${window.AppUtils.escapeHtml(u.full_name)}</strong> (Rm ${window.AppUtils.escapeHtml(u.room_number)} • ${window.AppUtils.escapeHtml(u.room_type)})</span>
                              <span class="mono-num text-danger fw-bold">${window.AppUtils.formatCurrency(bal)}</span>
                            </div>
                          `;
                        })
                        .join("")}
                    </div>`
              }
            </div>
          </div>
        </div>

        <!-- Room Sharing Rent Breakdown (Single / Double / Triple / Four) -->
        <div class="glass-inset p-3">
          <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-2">
            <div class="fw-bold small"><i class="bi bi-door-open-fill text-accent me-1"></i>Room Sharing Rent Breakdown (Single / Double / Triple)</div>
            <span class="text-muted" style="font-size:11px;">Collected vs Expected by sharing type</span>
          </div>
          <div class="row g-2">
            ${roomBreakdownList
              .map(
                (rb) => `
              <div class="col-6 col-lg-3">
                <div class="glass-card p-2 h-100">
                  <div class="d-flex justify-content-between align-items-center mb-1">
                    <span class="fw-bold small">${window.AppUtils.escapeHtml(rb.roomType === "Two sharing" ? "Double (2-Sh)" : rb.roomType === "Three sharing" ? "Triple (3-Sh)" : rb.roomType === "Four sharing" ? "Four (4-Sh)" : rb.roomType)}</span>
                    <span class="pill-badge pill-indigo" style="font-size:10px;padding:1px 6px;">${rb.count} Res</span>
                  </div>
                  <div class="mono-num fw-bold text-accent fs-6">${window.AppUtils.formatCurrency(rb.collected)}</div>
                  <div class="text-muted" style="font-size:10px;">
                    Expected: ${window.AppUtils.formatCurrency(rb.expected)} • Due: <strong class="${rb.pending > 0 ? "text-danger" : "text-success"}">${window.AppUtils.formatCurrency(rb.pending)}</strong>
                  </div>
                </div>
              </div>
            `
              )
              .join("")}
          </div>
        </div>
      </section>
    `;
  },

  /* ========================================================================
     BOTTOM SECTION 2: TWO-MONTH DETAILED PAYMENT COMPARISON (CLIENT + ADMIN)
     ======================================================================== */

  renderTwoMonthComparisonWrapper() {
    return `
      <section class="glass-card p-3 p-sm-4 mt-3 mb-3 border border-success-subtle">
        <div id="payCompareContainer">
          ${this.buildComparisonInnerHtml()}
        </div>
      </section>
    `;
  },

  async ensureCompareMonthsLoaded() {
    const mA = window.AppState.payCompareMonthA || window.AppState.month;
    const mB = window.AppState.payCompareMonthB || (mA === "2026-12" ? "2027-01" : "2026-12");
    const needed = Array.from(new Set([mA, mB])).filter(
      (m) => m && !Object.prototype.hasOwnProperty.call(this.monthCompareCache, m) && !this.compareLoadingMonths.has(m)
    );
    if (needed.length === 0) return;

    for (const m of needed) this.compareLoadingMonths.add(m);
    try {
      await Promise.all(
        needed.map(async (m) => {
          try {
            const res = await window.apiFetch(`/api/payments?month=${encodeURIComponent(m)}`);
            this.monthCompareCache[m] = res?.payments || [];
          } catch {
            this.monthCompareCache[m] = [];
          } finally {
            this.compareLoadingMonths.delete(m);
          }
        })
      );
      const wrap = document.getElementById("payCompareContainer");
      if (wrap) {
        wrap.innerHTML = this.buildComparisonInnerHtml();
        this.bindComparisonEvents();
      }
    } catch {
      for (const m of needed) this.compareLoadingMonths.delete(m);
    }
  },

  buildComparisonInnerHtml() {
    const mA = window.AppState.payCompareMonthA || window.AppState.month;
    const mB = window.AppState.payCompareMonthB || (mA === "2026-12" ? "2027-01" : "2026-12");
    const labelA = window.AppUtils.getMonthLabel(mA);
    const labelB = window.AppUtils.getMonthLabel(mB);
    const shortA = window.AppConfig.MONTH_OPTIONS.find((m) => m.value === mA)?.short || mA;
    const shortB = window.AppConfig.MONTH_OPTIONS.find((m) => m.value === mB)?.short || mB;

    const loadingA = this.compareLoadingMonths.has(mA) || !Object.prototype.hasOwnProperty.call(this.monthCompareCache, mA);
    const loadingB = this.compareLoadingMonths.has(mB) || !Object.prototype.hasOwnProperty.call(this.monthCompareCache, mB);
    const listA = this.monthCompareCache[mA] || [];
    const listB = this.monthCompareCache[mB] || [];

    const sA = window.AppExport.summarizePayments(listA);
    const sB = window.AppExport.summarizePayments(listB);
    const diffCol = sB.totalCollected - sA.totalCollected;
    const diffPct = sA.totalCollected > 0 ? Math.round((Math.abs(diffCol) / sA.totalCollected) * 100) : sB.totalCollected > 0 ? 100 : 0;

    // Student-by-Student union map (by lowercased full_name + mobile or full_name)
    const mapA = new Map();
    const mapB = new Map();
    for (const p of listA) mapA.set(String(p.full_name || "").trim().toLowerCase(), p);
    for (const p of listB) mapB.set(String(p.full_name || "").trim().toLowerCase(), p);
    const allNames = Array.from(new Set([...mapA.keys(), ...mapB.keys()]));
    const compareRows = allNames.map((k) => {
      const a = mapA.get(k);
      const b = mapB.get(k);
      return {
        name: a?.full_name || b?.full_name || k,
        room: b?.room_number || a?.room_number || "-",
        aPaid: Number(a?.amount_paid || 0),
        aStatus: a ? a.payment_status : "Not Listed",
        bPaid: Number(b?.amount_paid || 0),
        bStatus: b ? b.payment_status : "Not Listed",
      };
    });

    const rowLimit = window.AppState.payCompareLimit || 8;
    const visibleCompareRows = compareRows.slice(0, rowLimit);

    return `
      <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-3 pb-2 border-bottom border-secondary-subtle">
        <div>
          <h3 class="h6 fw-bold mb-0"><i class="bi bi-arrow-left-right text-accent me-1"></i>Two-Month Detailed Payment Comparison</h3>
          <div class="text-secondary" style="font-size:11px;">Compare any 2 months side-by-side: Collection, Pending Balance &amp; Resident status</div>
        </div>
        <span class="pill-badge pill-emerald" style="font-size:10px;">${window.AppUtils.escapeHtml(shortA)} vs ${window.AppUtils.escapeHtml(shortB)}</span>
      </div>

      <div class="glass-inset p-3 mb-3">
        <div class="row g-2 align-items-end">
          <div class="col-12 col-sm-5">
            <label class="form-label mb-1 fw-bold" style="font-size:11px;">Month A</label>
            <select id="payCmpMonthASelect" class="form-select form-select-sm glass-input">
              ${window.AppConfig.MONTH_OPTIONS.map((m) => `<option value="${m.value}" ${mA === m.value ? "selected" : ""}>${m.label}</option>`).join("")}
            </select>
          </div>
          <div class="col-12 col-sm-2 text-center">
            <button type="button" id="swapPayCompareBtn" class="btn btn-glass-dark btn-sm w-100"><i class="bi bi-arrow-left-right me-1"></i>Swap</button>
          </div>
          <div class="col-12 col-sm-5">
            <label class="form-label mb-1 fw-bold" style="font-size:11px;">Month B</label>
            <select id="payCmpMonthBSelect" class="form-select form-select-sm glass-input">
              ${window.AppConfig.MONTH_OPTIONS.map((m) => `<option value="${m.value}" ${mB === m.value ? "selected" : ""}>${m.label}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="d-flex align-items-center gap-1 flex-wrap mt-2 pt-2 border-top border-secondary-subtle">
          <span class="text-muted me-1" style="font-size:10px;font-weight:700;">Quick Compare:</span>
          <button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 pay-cmp-preset" data-ma="2026-12" data-mb="2027-01" style="font-size:10px;">Dec 2026 vs Jan 2027</button>
          <button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 pay-cmp-preset" data-ma="${window.AppState.month}" data-mb="${window.AppState.month === "2026-12" ? "2027-01" : "2026-12"}" style="font-size:10px;">Current vs Reference</button>
        </div>
      </div>

      ${
        loadingA || loadingB
          ? `<div class="text-center py-4 small text-secondary"><span class="spinner-border spinner-border-sm me-2"></span>Loading payment comparison (${window.AppUtils.escapeHtml(labelA)} vs ${window.AppUtils.escapeHtml(labelB)})...</div>`
          : `
          <div class="kpi-grid mb-3">
            <div class="glass-inset p-3">
              <div class="text-muted fw-bold" style="font-size:10px;">${window.AppUtils.escapeHtml(shortA.toUpperCase())} COLLECTED</div>
              <div class="fs-5 fw-bold mono-num text-primary mt-1">${window.AppUtils.formatCurrency(sA.totalCollected)}</div>
              <div class="text-secondary" style="font-size:11px;">${sA.paidCount} Paid • ${sA.partialCount + sA.unpaidCount} Due</div>
            </div>
            <div class="glass-inset p-3">
              <div class="text-muted fw-bold" style="font-size:10px;">${window.AppUtils.escapeHtml(shortB.toUpperCase())} COLLECTED</div>
              <div class="fs-5 fw-bold mono-num text-accent mt-1">${window.AppUtils.formatCurrency(sB.totalCollected)}</div>
              <div class="text-secondary" style="font-size:11px;">${sB.paidCount} Paid • ${sB.partialCount + sB.unpaidCount} Due</div>
            </div>
            <div class="glass-inset p-3">
              <div class="text-muted fw-bold" style="font-size:10px;">COLLECTION DIFF</div>
              <div class="fs-5 fw-bold mono-num mt-1 ${diffCol === 0 ? "text-secondary" : diffCol > 0 ? "text-success" : "text-danger"}">
                ${diffCol === 0 ? "₹0" : `${diffCol > 0 ? "+" : "−"}${window.AppUtils.formatCurrency(Math.abs(diffCol))}`}
              </div>
              <div class="text-secondary" style="font-size:11px;">${diffCol === 0 ? "Equal" : `${diffCol > 0 ? "↑ Up" : "↓ Down"} by ${diffPct}%`}</div>
            </div>
            <div class="glass-inset p-3">
              <div class="text-muted fw-bold" style="font-size:10px;">PENDING BALANCE SHIFT</div>
              <div class="fw-bold mono-num mt-1" style="font-size:13px;">A: ${window.AppUtils.formatCurrency(sA.totalBalance)}</div>
              <div class="text-danger mono-num fw-bold" style="font-size:12px;">B: ${window.AppUtils.formatCurrency(sB.totalBalance)}</div>
            </div>
          </div>

          <!-- Resident-by-Resident Side-by-Side Comparison -->
          <div class="glass-inset p-3">
            <div class="fw-bold small mb-2"><i class="bi bi-people-fill text-primary me-1"></i>Resident-by-Resident Payment Comparison (${compareRows.length})</div>
            ${
              compareRows.length === 0
                ? `<div class="small text-muted py-2">No payment records in either month yet.</div>`
                : `<div class="quick-table-wrap">
                    <table class="quick-table">
                      <thead>
                        <tr>
                          <th>Resident</th>
                          <th>Room</th>
                          <th>${window.AppUtils.escapeHtml(shortA)} Paid</th>
                          <th>${window.AppUtils.escapeHtml(shortB)} Paid</th>
                          <th class="text-end">Status B</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${visibleCompareRows
                          .map(
                            (r) => `
                          <tr>
                            <td class="fw-bold">${window.AppUtils.escapeHtml(r.name)}</td>
                            <td>${window.AppUtils.escapeHtml(r.room)}</td>
                            <td class="mono-num">${r.aPaid > 0 ? window.AppUtils.formatCurrency(r.aPaid) : r.aStatus}</td>
                            <td class="mono-num">${r.bPaid > 0 ? window.AppUtils.formatCurrency(r.bPaid) : "-"}</td>
                            <td class="text-end">
                              <span class="pill-badge ${r.bStatus === "Paid" ? "pill-emerald" : r.bStatus === "Not Listed" ? "pill-indigo" : "pill-rose"}" style="font-size:10px;padding:2px 7px;">
                                ${window.AppUtils.escapeHtml(r.bStatus)}
                              </span>
                            </td>
                          </tr>
                        `
                          )
                          .join("")}
                      </tbody>
                    </table>
                  </div>
                  ${
                    compareRows.length > 8
                      ? `<div class="d-flex justify-content-center gap-2 mt-2">
                          ${visibleCompareRows.length < compareRows.length ? `<button type="button" id="payCmpMoreBtn" class="btn btn-glass-soft btn-sm py-0 px-3" style="font-size:11px;">Show More (${compareRows.length - visibleCompareRows.length} left)</button>` : ""}
                          ${rowLimit > 8 ? `<button type="button" id="payCmpLessBtn" class="btn btn-glass-soft btn-sm py-0 px-3" style="font-size:11px;">Show Less</button>` : ""}
                        </div>`
                      : ""
                  }`
            }
          </div>
        `
      }
    `;
  },

  bindComparisonEvents() {
    const refreshCompare = () => {
      const wrap = document.getElementById("payCompareContainer");
      if (wrap) {
        wrap.innerHTML = this.buildComparisonInnerHtml();
        this.bindComparisonEvents();
      }
      this.ensureCompareMonthsLoaded();
    };

    document.getElementById("payCmpMonthASelect")?.addEventListener("change", (e) => {
      window.AppState.payCompareMonthA = e.target.value;
      window.AppState.payCompareLimit = 8;
      refreshCompare();
    });
    document.getElementById("payCmpMonthBSelect")?.addEventListener("change", (e) => {
      window.AppState.payCompareMonthB = e.target.value;
      window.AppState.payCompareLimit = 8;
      refreshCompare();
    });
    document.getElementById("swapPayCompareBtn")?.addEventListener("click", () => {
      const a = window.AppState.payCompareMonthA;
      window.AppState.payCompareMonthA = window.AppState.payCompareMonthB;
      window.AppState.payCompareMonthB = a;
      refreshCompare();
    });
    document.querySelectorAll(".pay-cmp-preset").forEach((b) => {
      b.addEventListener("click", () => {
        window.AppState.payCompareMonthA = b.dataset.ma;
        window.AppState.payCompareMonthB = b.dataset.mb;
        window.AppState.payCompareLimit = 8;
        refreshCompare();
      });
    });
    document.getElementById("payCmpMoreBtn")?.addEventListener("click", () => {
      window.AppState.payCompareLimit = (window.AppState.payCompareLimit || 8) + 12;
      refreshCompare();
    });
    document.getElementById("payCmpLessBtn")?.addEventListener("click", () => {
      window.AppState.payCompareLimit = 8;
      refreshCompare();
    });
  },

  bindEvents() {
    const f = window.AppState.paymentFilters;
    const rerender = () => this.render();

    document.getElementById("payBackToMoreBtn")?.addEventListener("click", () => {
      window.AppMain.switchTab("more");
    });

    document.getElementById("payRefreshBtn")?.addEventListener("click", () => {
      this.refreshPayments(false);
    });

    document.getElementById("togglePayInsightsBtn")?.addEventListener("click", () => {
      if (window.AppState.paymentViewMode === "table") {
        window.AppState.paymentViewMode = "cards";
        window.AppState.showPaymentInsights = true;
      } else {
        window.AppState.showPaymentInsights = !Boolean(window.AppState.showPaymentInsights);
      }
      rerender();
    });

    document.getElementById("togglePayExportsBtn")?.addEventListener("click", () => {
      window.AppState.showPaymentExports = !Boolean(window.AppState.showPaymentExports);
      rerender();
    });

    document.getElementById("togglePayFiltersBtn")?.addEventListener("click", () => {
      window.AppState.showPaymentFilters = !Boolean(window.AppState.showPaymentFilters);
      rerender();
    });

    document.querySelectorAll("[data-pay-view]").forEach((b) => {
      b.addEventListener("click", () => {
        window.AppState.paymentViewMode = b.dataset.payView;
        rerender();
      });
    });

    document.querySelectorAll(".pay-status-pill").forEach((b) => {
      b.addEventListener("click", () => {
        f.status = b.dataset.status || "all";
        window.AppState.paymentCardLimit = 6;
        rerender();
      });
    });

    document.getElementById("togglePayChartsBtn")?.addEventListener("click", () => {
      if (window.AppState.paymentViewMode === "table") {
        window.AppState.paymentViewMode = "cards";
        window.AppState.showPaymentCharts = true;
      } else {
        window.AppState.showPaymentCharts = !Boolean(window.AppState.showPaymentCharts);
      }
      rerender();
    });

    document.getElementById("togglePaySavedBtn")?.addEventListener("click", () => {
      f.favoritesOnly = !f.favoritesOnly;
      rerender();
    });

    document.getElementById("paySearch")?.addEventListener("input", (e) => {
      f.search = e.target.value;
      clearTimeout(this._paySearchTimer);
      this._paySearchTimer = setTimeout(() => {
        const el = document.getElementById("paySearch");
        const pos = el ? el.selectionStart : 0;
        this.render();
        const next = document.getElementById("paySearch");
        if (next) {
          next.focus();
          next.setSelectionRange(pos, pos);
        }
      }, 150);
    });

    document.getElementById("payStatusFilter")?.addEventListener("change", (e) => { f.status = e.target.value; window.AppState.paymentCardLimit = 6; rerender(); });
    document.getElementById("payResTypeFilter")?.addEventListener("change", (e) => { f.residentType = e.target.value; window.AppState.paymentCardLimit = 6; rerender(); });
    document.getElementById("payRoomTypeFilter")?.addEventListener("change", (e) => { f.roomType = e.target.value; window.AppState.paymentCardLimit = 6; rerender(); });
    document.getElementById("payModeFilter")?.addEventListener("change", (e) => { f.paymentMode = e.target.value; window.AppState.paymentCardLimit = 6; rerender(); });
    document.getElementById("payAmtTypeFilter")?.addEventListener("change", (e) => { f.amountType = e.target.value; window.AppState.paymentCardLimit = 6; rerender(); });
    document.getElementById("paySortBy")?.addEventListener("change", (e) => { f.sortBy = e.target.value; rerender(); });
    document.getElementById("payResetFiltersBtn")?.addEventListener("click", () => {
      window.AppState.paymentFilters = {
        status: "all", residentType: "all", roomType: "all", paymentMode: "all",
        amountType: "all", search: "", sortBy: "newest", favoritesOnly: false,
      };
      window.AppState.paymentCardLimit = 6;
      rerender();
    });

    document.getElementById("payCardsMoreBtn")?.addEventListener("click", () => { window.AppState.paymentCardLimit = (window.AppState.paymentCardLimit || 6) + 12; rerender(); });
    document.getElementById("payCardsAllBtn")?.addEventListener("click", () => { window.AppState.paymentCardLimit = 9999; rerender(); });
    document.getElementById("payCardsLessBtn")?.addEventListener("click", () => { window.AppState.paymentCardLimit = 6; rerender(); });

    document.getElementById("payVaultMoreBtn")?.addEventListener("click", () => { window.AppState.paymentVaultLimit = (window.AppState.paymentVaultLimit || 5) + 5; rerender(); });
    document.getElementById("payVaultLessBtn")?.addEventListener("click", () => { window.AppState.paymentVaultLimit = 5; rerender(); });

    this.bindComparisonEvents();

    const getExportPayload = () => {
      const filtered = this.getFilteredPayments(window.AppState.payments || []);
      const mA = window.AppState.payCompareMonthA || window.AppState.month;
      const mB = window.AppState.payCompareMonthB || "2027-01";
      let compareSummary = null;
      if (this.monthCompareCache[mA] && this.monthCompareCache[mB]) {
        const sA = window.AppExport.summarizePayments(this.monthCompareCache[mA]);
        const sB = window.AppExport.summarizePayments(this.monthCompareCache[mB]);
        const d = sB.totalCollected - sA.totalCollected;
        const bd = sB.totalBalance - sA.totalBalance;
        compareSummary = {
          labelA: window.AppUtils.getMonthLabel(mA),
          labelB: window.AppUtils.getMonthLabel(mB),
          collectedA: sA.totalCollected,
          collectedB: sB.totalCollected,
          balanceA: sA.totalBalance,
          balanceB: sB.totalBalance,
          diffLabel: `${d >= 0 ? "+" : "-"}${window.AppUtils.formatRs(Math.abs(d))}`,
          balDiffLabel: `${bd >= 0 ? "+" : "-"}${window.AppUtils.formatRs(Math.abs(bd))}`,
        };
      }
      return {
        filtered,
        meta: {
          month: window.AppState.month,
          pgName: window.AppState.settings?.pg_name,
          periodLabel: `${window.AppUtils.getMonthLabel(window.AppState.month)} (Payments)`,
          fileTag: `${window.AppState.month}-Payments`,
          compareSummary,
        },
      };
    };

    document.getElementById("dlPayPngBtn")?.addEventListener("click", () => {
      const { filtered, meta } = getExportPayload();
      window.AppExport.downloadPaymentReportImage(filtered, meta);
    });
    document.getElementById("dlPayPdfBtn")?.addEventListener("click", () => {
      const { filtered, meta } = getExportPayload();
      window.AppExport.downloadPaymentReportPdf(filtered, meta);
    });
    document.getElementById("dlPayDetailedPdfBtn")?.addEventListener("click", () => {
      const { filtered, meta } = getExportPayload();
      window.AppExport.downloadDetailedPaymentReportPdf(filtered, meta);
    });
    document.getElementById("dlPayExcelPdfBtn")?.addEventListener("click", () => {
      const { filtered, meta } = getExportPayload();
      window.AppExport.downloadPaymentExcelPdf(filtered, meta);
    });

    document.getElementById("savePayBackupNowBtn")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Saving...`;
      await window.AppExport.syncMonthlyPaymentPdfBackup(window.AppState.month, window.AppState.payments || [], window.AppState.settings?.pg_name, "manual");
      window.AppNotifications.showToast("Backups Saved!", "Normal & Excel Sheet Payment PDFs saved.", "success");
      rerender();
    });

    const doSyncFromProfiles = async () => {
      try {
        const res = await window.apiFetch("/api/payments", {
          method: "POST",
          body: JSON.stringify({ action: "sync_from_profiles", billing_month: window.AppState.month }),
        });
        this.monthCompareCache = {};
        await window.AppMain.loadDashboard();
        window.AppNotifications.showToast("Profiles Synced", res.inserted ? `${res.inserted} unpaid residents added!` : "All residents already listed.", "success");
      } catch (err) {
        window.AppNotifications.showToast("Sync Error", err.message, "danger");
      }
    };
    document.getElementById("syncPayFromProfilesBtn")?.addEventListener("click", doSyncFromProfiles);
    document.getElementById("emptySyncProfilesBtn")?.addEventListener("click", doSyncFromProfiles);

    document.getElementById("payManageColsBtn")?.addEventListener("click", () => this.openManageColumnsModal());
    document.getElementById("toggleRemindedListBtn")?.addEventListener("click", () => {
      window.AppState.showRemindedEmailsList = !Boolean(window.AppState.showRemindedEmailsList);
      rerender();
    });
    document.querySelectorAll(".pay-resend-chip").forEach((b) => {
      b.addEventListener("click", () => {
        const item = (window.AppState.payments || []).find((x) => x.id === Number(b.dataset.id));
        if (item) {
          this.openReminderModal(item, item.payment_status === "Paid" ? "paid_receipt" : "unpaid", "email");
        }
      });
    });

    document.getElementById("addPaymentBtn")?.addEventListener("click", () => this.openFormModal(null));
    document.getElementById("emptyAddPaymentBtn")?.addEventListener("click", () => this.openFormModal(null));

    document.getElementById("openEmailReminderHubBtn")?.addEventListener("click", () => {
      const pending = (window.AppState.payments || []).some((p) => p.payment_status !== "Paid");
      this.openReminderModal(null, pending ? "unpaid" : "pre_month_2days", "email");
    });
    document.getElementById("openWaReminderHubBtn")?.addEventListener("click", () => {
      const pending = (window.AppState.payments || []).some((p) => p.payment_status !== "Paid");
      this.openReminderModal(null, pending ? "unpaid" : "pre_month_2days", "whatsapp");
    });

    document.querySelectorAll(".pay-fav-btn").forEach((b) => {
      b.addEventListener("click", async (e) => {
        e.stopPropagation();
        await this.toggleFavorite(Number(b.dataset.id));
      });
    });

    document.querySelectorAll(".pay-email-btn").forEach((b) => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const item = (window.AppState.payments || []).find((x) => x.id === Number(b.dataset.id));
        if (item) {
          this.openReminderModal(item, item.payment_status === "Paid" ? "paid_receipt" : "unpaid", "email");
        }
      });
    });

    document.querySelectorAll(".pay-resend-thanks-btn").forEach((b) => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const item = (window.AppState.payments || []).find((x) => x.id === Number(b.dataset.id));
        if (item) {
          this.openReminderModal(item, "paid_receipt", "email");
        }
      });
    });

    document.querySelectorAll(".pay-wa-btn").forEach((b) => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const item = (window.AppState.payments || []).find((x) => x.id === Number(b.dataset.id));
        if (item) {
          this.openReminderModal(item, item.payment_status === "Paid" ? "paid_receipt" : "unpaid", "whatsapp");
        }
      });
    });

    document.querySelectorAll(".pay-mark-paid-btn").forEach((b) => {
      b.addEventListener("click", async (e) => {
        e.stopPropagation();
        const item = (window.AppState.payments || []).find((x) => x.id === Number(b.dataset.id));
        if (!item) return;
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
          const rentAmt = Number(item.monthly_rent || 0);
          await window.apiFetch("/api/payments", {
            method: "PATCH",
            body: JSON.stringify({ id: item.id, quickMarkPaid: true, amount_paid: rentAmt }),
          });
          this.monthCompareCache = {};
          await window.AppMain.loadDashboard();
          await window.AppExport.syncMonthlyPaymentPdfBackup(window.AppState.month, window.AppState.payments || [], window.AppState.settings?.pg_name, "mark_paid");
          window.AppNotifications.showToast("Marked Paid!", `${item.full_name} updated to Paid.`, "success");
        } catch (err) {
          btn.disabled = false;
          window.AppNotifications.showToast("Update Error", err.message, "danger");
        }
      });
    });

    document.querySelectorAll(".pay-mark-unpaid-btn").forEach((b) => {
      b.addEventListener("click", async (e) => {
        e.stopPropagation();
        const item = (window.AppState.payments || []).find((x) => x.id === Number(b.dataset.id));
        if (!item) return;
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
          await window.apiFetch("/api/payments", {
            method: "PATCH",
            body: JSON.stringify({ id: item.id, quickMarkUnpaid: true }),
          });
          this.monthCompareCache = {};
          await window.AppMain.loadDashboard();
          await window.AppExport.syncMonthlyPaymentPdfBackup(window.AppState.month, window.AppState.payments || [], window.AppState.settings?.pg_name, "mark_unpaid");
          window.AppNotifications.showToast("Marked Unpaid", `${item.full_name} switched back to Unpaid.`, "warning");
        } catch (err) {
          btn.disabled = false;
          window.AppNotifications.showToast("Update Error", err.message, "danger");
        }
      });
    });

    document.querySelectorAll(".pay-edit-btn").forEach((b) => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const item = (window.AppState.payments || []).find((x) => x.id === Number(b.dataset.id));
        if (item) this.openFormModal(item);
      });
    });

    document.querySelectorAll(".pay-del-btn").forEach((b) => {
      b.addEventListener("click", async (e) => {
        e.stopPropagation();
        const item = (window.AppState.payments || []).find((x) => x.id === Number(b.dataset.id));
        if (!item || !window.confirm(`Delete payment entry for ${item.full_name}?`)) return;
        try {
          await window.apiFetch(`/api/payments?id=${item.id}`, { method: "DELETE" });
          this.monthCompareCache = {};
          await window.AppMain.loadDashboard();
          await window.AppExport.syncMonthlyPaymentPdfBackup(window.AppState.month, window.AppState.payments || [], window.AppState.settings?.pg_name, "auto_delete");
          window.AppNotifications.showToast("Deleted", `${item.full_name} payment removed.`, "warning");
        } catch (err) {
          window.AppNotifications.showToast("Delete Error", err.message, "danger");
        }
      });
    });

    document.querySelectorAll(".pay-open-receipt-btn").forEach((b) => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const item = (window.AppState.payments || []).find((x) => x.id === Number(b.dataset.id));
        if (item) this.openDetailModal(item);
      });
    });

    document.querySelectorAll("[data-pay-card]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (
          e.target.closest(".pay-edit-btn") ||
          e.target.closest(".pay-del-btn") ||
          e.target.closest(".pay-fav-btn") ||
          e.target.closest(".pay-email-btn") ||
          e.target.closest(".pay-wa-btn") ||
          e.target.closest(".pay-mark-paid-btn") ||
          e.target.closest(".pay-mark-unpaid-btn") ||
          e.target.closest(".pay-resend-thanks-btn")
        )
          return;
        const id = Number(card.getAttribute("data-pay-card"));
        const item = (window.AppState.payments || []).find((x) => x.id === id);
        if (item) this.openDetailModal(item);
      });
    });
  },

  async toggleFavorite(id) {
    const item = (window.AppState.payments || []).find((x) => x.id === id);
    if (!item) return;
    const nextVal = !Boolean(item.is_favorite);
    item.is_favorite = nextVal;
    this.render();
    try {
      await window.apiFetch("/api/favorites", {
        method: "POST",
        body: JSON.stringify({ type: "payment", id, is_favorite: nextVal }),
      });
      window.AppNotifications.showToast(nextVal ? "Saved Payment" : "Removed Bookmark", item.full_name, nextVal ? "success" : "dark");
    } catch {
      item.is_favorite = !nextVal;
      this.render();
    }
  },

  openManageColumnsModal() {
    let workingCols = this.getColumnsSchema().map((c) => ({ ...c }));

    const renderModal = () => {
      window.AppModal.open(`
        <div class="p-3 p-sm-4">
          <div class="d-flex justify-content-between align-items-center mb-2">
            <div>
              <h5 class="fw-bold mb-0"><i class="bi bi-layout-three-columns text-primary me-1"></i>Manage Payment Sheet Columns</h5>
              <div class="small text-secondary">Add new custom columns or remove extra columns (${workingCols.length} active)</div>
            </div>
            <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
          </div>

          <div class="glass-inset p-2 mb-3">
            <div class="input-group input-group-sm">
              <input type="text" id="newPayColLabel" class="form-control glass-input" placeholder="New column name (e.g., Electricity Meter, Discount)..." />
              <button type="button" id="addPayColBtn" class="btn btn-glass-emerald px-3">
                <i class="bi bi-plus-lg me-1"></i>Add Column
              </button>
            </div>
          </div>

          <div style="max-height:260px;overflow-y:auto;" class="mb-3">
            ${workingCols
              .map(
                (col, idx) => `
              <div class="glass-inset px-2 py-2 mb-1 d-flex align-items-center justify-content-between gap-2">
                <div class="d-flex align-items-center gap-2 min-w-0">
                  <span class="badge bg-secondary" style="font-size:10px;">${idx + 1}</span>
                  <span class="fw-bold small text-truncate">${window.AppUtils.escapeHtml(col.label)}</span>
                  <span class="pill-badge ${col.isCustom ? "pill-indigo" : "pill-emerald"}" style="font-size:9px;padding:1px 6px;">${col.isCustom ? "Custom" : "Sheet Col"}</span>
                </div>
                ${
                  col.key === "full_name"
                    ? `<span class="text-muted" style="font-size:10px;">Required</span>`
                    : `<button type="button" class="btn btn-glass-soft btn-sm text-danger py-0 px-2 pay-col-del-btn" data-idx="${idx}" title="Remove Column">
                        <i class="bi bi-trash3"></i>
                      </button>`
                }
              </div>
            `
              )
              .join("")}
          </div>

          <div class="d-flex gap-2 flex-wrap">
            <button type="button" id="resetPayColsBtn" class="btn btn-glass-soft btn-sm py-2 px-3">Restore 15 Defaults</button>
            <button type="button" id="savePayColsBtn" class="btn btn-glass-dark btn-sm flex-grow-1 py-2">
              <i class="bi bi-check2-circle me-1"></i>Save Column Layout
            </button>
          </div>
        </div>
      `);

      document.getElementById("addPayColBtn")?.addEventListener("click", () => {
        const inp = document.getElementById("newPayColLabel");
        const label = String(inp?.value || "").trim();
        if (!label) return;
        let slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 28) || "col";
        let key = `c_${slug}`;
        let suffix = 2;
        while (workingCols.some((c) => c.key === key)) {
          key = `c_${slug}_${suffix}`;
          suffix += 1;
        }
        workingCols.push({ key, label, core: false, isCustom: true });
        renderModal();
      });

      document.querySelectorAll(".pay-col-del-btn").forEach((b) => {
        b.addEventListener("click", () => {
          const idx = Number(b.dataset.idx);
          if (workingCols[idx] && workingCols[idx].key !== "full_name") {
            workingCols.splice(idx, 1);
            renderModal();
          }
        });
      });

      document.getElementById("resetPayColsBtn")?.addEventListener("click", () => {
        workingCols = this.DEFAULT_PAYMENT_COLUMNS.map((c) => ({ ...c }));
        renderModal();
      });

      document.getElementById("savePayColsBtn")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Saving...`;
        try {
          const res = await window.apiFetch("/api/settings", {
            method: "PATCH",
            body: JSON.stringify({ payment_columns: workingCols }),
          });
          window.AppState.settings = res.settings;
          window.AppModal.close();
          this.render();
          window.AppNotifications.showToast("Columns Updated!", `Saved ${workingCols.length} payment sheet columns.`, "success");
        } catch (err) {
          btn.disabled = false;
          btn.innerHTML = `<i class="bi bi-check2-circle me-1"></i>Save Column Layout`;
          window.AppNotifications.showToast("Save Error", err.message, "danger");
        }
      });
    };

    renderModal();
  },

  /**
   * Unified 1-Click Email + WhatsApp & Notification Hub
   * - Supports Channel: 1-Click Email | WhatsApp | Both
   * - Supports Templates: 2 Days Before Month, Unpaid, Paid Receipt, Custom
   * - Shows Already Sent Email students with 1-click Re-send option
   */
  openReminderModal(singleResident = null, initialTemplate = "auto", initialChannel = "whatsapp") {
    const all = window.AppState.payments || [];
    let selectedChannel = ["email", "whatsapp", "both"].includes(initialChannel) ? initialChannel : "whatsapp";
    let selectedTemplate = initialTemplate === "penalty" ? "unpaid" : (initialTemplate || "auto");
    let skipRemindedToday = !singleResident;
    let maxBatchSize = 50;
    let scope = singleResident
      ? "single"
      : initialTemplate === "pre_month_2days"
      ? "all"
      : initialTemplate === "paid_receipt"
      ? "paid"
      : "pending";
    let savedCustomMsg = null;

    const getIstDay = (val) => {
      const d = val ? new Date(val) : new Date();
      if (Number.isNaN(d.getTime())) return "";
      return new Date(d.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
    };
    const todayIst = getIstDay();
    const isDummyEmail = (em) => {
      const s = String(em || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return true;
      const dom = s.split("@")[1] || "";
      return ["example.com", "example.org", "example.net", "test.com", "demo.local", "dummy.com", "localhost"].includes(dom);
    };

    const buildBody = () => {
      const baseList = singleResident
        ? [singleResident]
        : scope === "all"
        ? all
        : scope === "paid"
        ? all.filter((p) => p.payment_status === "Paid")
        : all.filter((p) => p.payment_status !== "Paid");

      const alreadyRemindedTodayList = baseList.filter((p) => getIstDay(p.last_reminded_at) === todayIst);
      const alreadySentAnyList = baseList.filter((p) => Boolean(p.last_reminded_at));
      const alreadyRemindedTodayCount = alreadyRemindedTodayList.length;
      const nonRepeatList = skipRemindedToday
        ? baseList.filter((p) => getIstDay(p.last_reminded_at) !== todayIst)
        : baseList;

      const wantsEmail = selectedChannel === "email" || selectedChannel === "both";
      const wantsWa = selectedChannel === "whatsapp" || selectedChannel === "both";
      const targetBatch = wantsEmail ? nonRepeatList.slice(0, maxBatchSize) : nonRepeatList;
      const dummyEmailCount = targetBatch.filter((p) => isDummyEmail(p.email)).length;
      const realEmailCount = Math.max(0, targetBatch.length - dummyEmailCount);

      if (savedCustomMsg === null) {
        savedCustomMsg = `Namaste {name} (Room {room}), aapka {month} rent ₹{balance} reminder hai. Kripya jaldi clear karein. — {pg_name}`;
      }

      const emailProv = window.AppState.settings?.email_provider || {};

      window.AppModal.open(`
        <div class="p-3 p-sm-4">
          <div class="d-flex align-items-start justify-content-between gap-2 mb-3">
            <div>
              <h5 class="fw-bold mb-0">
                <i class="bi ${selectedChannel === "email" ? "bi-envelope-fill text-primary" : selectedChannel === "both" ? "bi-send-check-fill text-accent" : "bi-whatsapp text-success"} me-1"></i>
                1-Click Reminder Hub
              </h5>
              <div class="small text-secondary">
                ${
                  singleResident
                    ? `Sending to: <strong>${window.AppUtils.escapeHtml(singleResident.full_name)}</strong> (${window.AppUtils.escapeHtml(singleResident.email || singleResident.mobile_number)})${singleResident.last_reminded_at ? ` • <span class="text-success fw-bold">Email Already Sent (${window.AppUtils.formatDateTime(singleResident.last_reminded_at)})</span>` : ""}`
                    : `Send personalized Rent, Paid, Unpaid, or Custom notices`
                }
              </div>
            </div>
            <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
          </div>

          <!-- Channel Picker: 1-Click Email | WhatsApp | Both -->
          <div class="view-mode-switch w-100 mb-2">
            ${[
              ["email", "bi-envelope-fill", "1-Click Email"],
              ["whatsapp", "bi-whatsapp", "WhatsApp"],
              ["both", "bi-send-check-fill", "Both"],
            ]
              .map(
                ([ch, ico, lbl]) => `
              <button type="button" class="view-mode-btn flex-grow-1 ${selectedChannel === ch ? "active" : ""} rem-chan-btn" data-channel="${ch}">
                <i class="bi ${ico} me-1"></i>${lbl}
              </button>
            `
              )
              .join("")}
          </div>

          ${
            !singleResident
              ? `<div class="d-flex flex-wrap gap-1 mb-2">
                  <button type="button" class="btn btn-sm ${scope === "pending" ? "btn-glass-emerald" : "btn-glass-soft"} rem-scope-btn" data-scope="pending" style="font-size:11px;">Unpaid / Pending (${all.filter((p) => p.payment_status !== "Paid").length})</button>
                  <button type="button" class="btn btn-sm ${scope === "all" ? "btn-glass-emerald" : "btn-glass-soft"} rem-scope-btn" data-scope="all" style="font-size:11px;">All Residents (${all.length})</button>
                  <button type="button" class="btn btn-sm ${scope === "paid" ? "btn-glass-emerald" : "btn-glass-soft"} rem-scope-btn" data-scope="paid" style="font-size:11px;">Paid Only (${all.filter((p) => p.payment_status === "Paid").length})</button>
                </div>`
              : ""
          }

          <div class="glass-inset p-2 mb-2">
            <div class="small fw-bold mb-1">Select Message Template:</div>
            <div class="d-flex flex-wrap gap-1">
              ${[
                ["pre_month_2days", "2 Days Before New Month"],
                ["unpaid", "Unpaid / Due"],
                ["paid_receipt", "Paid Confirmation"],
                ["custom", "Custom Message"],
              ]
                .map(
                  ([k, lbl]) => `
                <button type="button" class="btn btn-sm ${selectedTemplate === k ? "btn-glass-dark" : "btn-glass-soft"} rem-tpl-btn py-1 px-2" data-tpl="${k}" style="font-size:11px;">
                  ${lbl}
                </button>
              `
                )
                .join("")}
            </div>
          </div>

          ${
            selectedTemplate === "custom"
              ? `<div class="mb-2">
                  <label class="form-label small fw-bold mb-1">Custom Message (Variables: {name}, {room}, {rent}, {paid}, {balance}, {total_due}, {month}, {next_month}, {pg_name})</label>
                  <textarea id="remCustomText" rows="3" class="form-control form-control-sm glass-input">${window.AppUtils.escapeHtml(savedCustomMsg)}</textarea>
                </div>`
              : ""
          }

          <!-- No-Repeat, Batch & Already Sent Student Re-send Chips -->
          <div class="glass-inset p-2 mb-3">
            ${
              wantsEmail
                ? `<div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-1" style="font-size:11px;">
                    <span><i class="bi bi-envelope-check-fill text-primary me-1"></i><strong>${window.AppUtils.escapeHtml(emailProv.label || "Preview & mailto: Mode")}</strong></span>
                    <span class="pill-badge pill-amber" style="font-size:10px;">${realEmailCount} Real • ${dummyEmailCount} Dummy (@example.com skipped)</span>
                  </div>`
                : ""
            }
            <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
              <div class="form-check form-switch mb-0">
                <input class="form-check-input" type="checkbox" id="remNoRepeatCheck" ${skipRemindedToday ? "checked" : ""} />
                <label class="form-check-label" style="font-size:11px;" for="remNoRepeatCheck">
                  Skip already emailed today (No Repeat • ${alreadyRemindedTodayCount} skipped)
                </label>
              </div>
              ${
                wantsEmail && !singleResident
                  ? `<div class="d-flex align-items-center gap-1">
                      <span class="text-muted" style="font-size:10px;">Batch:</span>
                      <select id="remBatchSizeSelect" class="form-select form-select-sm glass-input py-0 px-2" style="width:auto;font-size:11px;">
                        ${[25, 50, 100].map((n) => `<option value="${n}" ${maxBatchSize === n ? "selected" : ""}>Max ${n}</option>`).join("")}
                      </select>
                    </div>`
                  : ""
              }
            </div>
            ${
              !singleResident && alreadySentAnyList.length > 0
                ? `<div class="mt-2 pt-1 border-top border-secondary-subtle">
                    <div class="text-secondary fw-bold mb-1" style="font-size:10px;">
                      <i class="bi bi-envelope-check-fill text-success me-1"></i>Email Already Sent (${alreadySentAnyList.length}) — click any student to open &amp; re-send:
                    </div>
                    <div class="d-flex flex-wrap gap-1" style="max-height:76px;overflow-y:auto;">
                      ${alreadySentAnyList
                        .map(
                          (sr) => `
                        <button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 rem-single-resend-btn" data-id="${sr.id}" style="font-size:10px;">
                          <i class="bi bi-check2-circle text-success me-1"></i>${window.AppUtils.escapeHtml(sr.full_name)} <span class="text-primary ms-1">↻</span>
                        </button>
                      `
                        )
                        .join("")}
                    </div>
                  </div>`
                : ""
            }
            <div class="form-check form-switch mt-1 mb-0">
              <input class="form-check-input" type="checkbox" id="remNotifyOwnerCheck" checked />
              <label class="form-check-label" style="font-size:11px;" for="remNotifyOwnerCheck">Log summary to Notification Bell</label>
            </div>
          </div>

          <button type="button" id="remPrepareLinksBtn" class="btn ${selectedChannel === "email" ? "btn-glass-dark" : "btn-glass-emerald"} w-100 py-2 mb-2">
            <i class="bi ${selectedChannel === "email" ? "bi-envelope-fill" : "bi-send-check-fill"} me-1"></i>
            ${
              selectedChannel === "email"
                ? `${singleResident?.last_reminded_at ? "Re-Send 1-Click Email" : "Send 1-Click Emails"} (${targetBatch.length} Resident${targetBatch.length === 1 ? "" : "s"})`
                : selectedChannel === "both"
                ? `Send Email + Prepare WhatsApp (${targetBatch.length})`
                : `Prepare WhatsApp & Log (${targetBatch.length} Resident${targetBatch.length === 1 ? "" : "s"})`
            }
          </button>

          <div id="remResultsBox" class="d-none"></div>
        </div>
      `);

      const captureCustomText = () => {
        const box = document.getElementById("remCustomText");
        if (box) savedCustomMsg = box.value;
      };

      document.querySelectorAll(".rem-single-resend-btn").forEach((b) => {
        b.addEventListener("click", () => {
          const item = (window.AppState.payments || []).find((x) => x.id === Number(b.dataset.id));
          if (item) {
            this.openReminderModal(item, item.payment_status === "Paid" ? "paid_receipt" : "unpaid", selectedChannel);
          }
        });
      });

      document.querySelectorAll(".rem-chan-btn").forEach((b) => {
        b.addEventListener("click", () => { captureCustomText(); selectedChannel = b.dataset.channel; buildBody(); });
      });
      document.querySelectorAll(".rem-scope-btn").forEach((b) => {
        b.addEventListener("click", () => { captureCustomText(); scope = b.dataset.scope; buildBody(); });
      });
      document.querySelectorAll(".rem-tpl-btn").forEach((b) => {
        b.addEventListener("click", () => { captureCustomText(); selectedTemplate = b.dataset.tpl; buildBody(); });
      });
      document.getElementById("remNoRepeatCheck")?.addEventListener("change", (e) => {
        captureCustomText();
        skipRemindedToday = e.target.checked;
        buildBody();
      });
      document.getElementById("remBatchSizeSelect")?.addEventListener("change", (e) => {
        captureCustomText();
        maxBatchSize = Number(e.target.value || 50);
        buildBody();
      });

      document.getElementById("remPrepareLinksBtn")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        captureCustomText();
        if (targetBatch.length === 0) {
          window.AppNotifications.showToast("No Eligible Students", "All selected students were already reminded today or none matched.", "warning");
          return;
        }
        btn.disabled = true;
        btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Processing (${targetBatch.length})...`;
        try {
          const res = await window.apiFetch("/api/payment-reminder", {
            method: "POST",
            body: JSON.stringify({
              recipients: targetBatch,
              channel: selectedChannel,
              templateType: selectedTemplate === "auto" ? "unpaid" : selectedTemplate,
              customMessage: savedCustomMsg || "",
              notifyOwnerToo: document.getElementById("remNotifyOwnerCheck")?.checked,
              skipAlreadyRemindedToday: skipRemindedToday,
              maxBatchSize,
            }),
          });

          if (res.notification) {
            window.AppState.notifications.unshift(res.notification);
            window.AppNotifications.updateUnreadBadge();
          }

          // Update local last_reminded_at timestamps so repeated clicks respect No Repeat immediately
          const nowIso = new Date().toISOString();
          const stampedIds = new Set(
            (res.results || [])
              .filter((r) => r.id && ((wantsWa && r.phone_cleaned) || (wantsEmail && r.emailStatus === "sent")))
              .map((r) => Number(r.id))
          );
          if (stampedIds.size > 0) {
            for (const p of window.AppState.payments || []) {
              if (stampedIds.has(Number(p.id))) p.last_reminded_at = nowIso;
            }
            this.render();
          }

          const box = document.getElementById("remResultsBox");
          if (box) {
            box.classList.remove("d-none");
            const summaryParts = [];
            if (wantsEmail) {
              summaryParts.push(`Emails Sent Live: <strong>${res.emailSentCount || 0}</strong>`);
              if (res.emailQuotaLeft !== null && res.emailQuotaLeft !== undefined) {
                summaryParts.push(`Apps Script Quota Left: <strong>${res.emailQuotaLeft}</strong>`);
              }
              if (res.emailSkippedDummyCount) summaryParts.push(`Dummy Skipped: <strong>${res.emailSkippedDummyCount}</strong>`);
            }
            if (wantsWa) {
              summaryParts.push(res.cloudSentCount > 0 ? `Cloud WhatsApp Sent: <strong>${res.cloudSentCount}</strong>` : `WhatsApp Ready: <strong>${res.count}</strong>`);
            }
            if (res.skippedAlreadyRemindedCount) summaryParts.push(`Already Reminded Skipped: <strong>${res.skippedAlreadyRemindedCount}</strong>`);
            if (res.deferredBatchCount) summaryParts.push(`Next Batch Remaining: <strong>${res.deferredBatchCount}</strong>`);

            const isEmailPreviewOnly = wantsEmail && !wantsWa && res.emailProvider === "preview_mailto";
            const isEmailErrorOnly = wantsEmail && !wantsWa && res.emailProvider !== "preview_mailto" && Number(res.emailSentCount || 0) === 0 && Number(res.emailSkippedDummyCount || 0) === 0;
            const firstFailure = (res.results || []).find((x) => String(x.emailStatus || "").startsWith("failed:"));
            const primaryErrText = String(res.emailPrimaryError || (firstFailure ? String(firstFailure.emailStatus).slice(7) : "") || "");
            const isBrevoIpBlocked = /unrecognized ip|authorized ip|ip address/i.test(primaryErrText);

            box.innerHTML = `
              <div class="alert ${isEmailPreviewOnly ? "alert-warning" : isEmailErrorOnly ? "alert-danger" : "alert-success"} py-2 small rounded-4 mb-2">
                <i class="bi ${isEmailPreviewOnly ? "bi-exclamation-triangle-fill" : isEmailErrorOnly ? "bi-x-octagon-fill" : "bi-check-circle-fill"} me-1"></i>
                ${isEmailPreviewOnly ? `<strong>Email Provider Not Connected Yet — Sent Live: 0</strong>` : summaryParts.join(" • ") || `Processed ${res.count} alert(s)`}
                ${
                  res.emailFallbackUsed === "apps_script" && Number(res.emailSentCount || 0) > 0
                    ? `<div class="mt-1 fw-semibold text-primary" style="font-size:11px;">Auto-delivered via Google Apps Script Backup!</div>`
                    : ""
                }
                ${
                  isBrevoIpBlocked
                    ? `<div class="mt-1 text-danger" style="font-size:11px;">
                        <strong>Brevo IP Lock Active:</strong> Brevo ne Vercel server IP block kiya hai. Fix karne ke liye Brevo mein <strong>Settings → Security → Authorized IPs → Disable IP Blocking</strong> kar dein (ya sender Gmail inbox mein <em>"Validate your IP address"</em> link click karein).
                      </div>`
                    : primaryErrText && isEmailErrorOnly
                    ? `<div class="mt-1" style="font-size:11px;">Error: ${window.AppUtils.escapeHtml(primaryErrText)}</div>`
                    : ""
                }
                ${
                  wantsEmail && res.emailProvider === "preview_mailto"
                    ? `<div class="mt-1" style="font-size:11px;">
                        Auto-email abhi off hai. Turant bhejne ke liye neeche <strong>Mail App</strong> click karein, ya 2 min mein <strong>Free Gmail / Brevo</strong> setup karein:
                        <div class="mt-1">
                          <button type="button" id="remOpenSetupBtn" class="btn btn-glass-dark btn-sm py-1 px-2" style="font-size:11px;">
                            <i class="bi bi-envelope-check me-1"></i>Setup Email Delivery (Brevo / Gmail)
                          </button>
                        </div>
                      </div>`
                    : wantsEmail && res.emailProvider === "apps_script" && Number(res.emailSentCount || 0) > 0 && !isBrevoIpBlocked
                    ? `<div class="mt-1 text-secondary" style="font-size:11px;">
                        Sent from your Gmail via Apps Script. Agar student ko <strong>Primary Inbox</strong> mein na dikhe toh unka <strong>Spam / Updates</strong> folder check karein, ya Brevo connect karein:
                        <div class="mt-1">
                          <button type="button" id="remOpenSetupBtn" class="btn btn-glass-dark btn-sm py-1 px-2" style="font-size:11px;">
                            <i class="bi bi-shield-check me-1"></i>Email Setup (Brevo / Apps Script)
                          </button>
                        </div>
                      </div>`
                    : ""
                }
              </div>
              <div style="max-height:220px;overflow-y:auto;">
                ${(res.results || [])
                  .map((r) => {
                    const failReason = String(r.emailStatus || "").startsWith("failed:")
                      ? String(r.emailStatus).slice(7)
                      : "";
                    const emailBadge =
                      r.emailStatus === "sent"
                        ? `<span class="badge bg-success">Email Sent</span>`
                        : r.emailStatus === "skipped_dummy"
                        ? `<span class="badge bg-secondary">Dummy Skipped</span>`
                        : r.emailStatus === "invalid_email"
                        ? `<span class="badge bg-danger">No Email</span>`
                        : failReason
                        ? `<span class="badge bg-danger" title="${window.AppUtils.escapeHtml(failReason)}">Failed</span>`
                        : r.mailtoUrl && wantsEmail
                        ? `<a href="${window.AppUtils.escapeHtml(r.mailtoUrl)}" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;"><i class="bi bi-envelope me-1"></i>Mail App</a>`
                        : "";
                    const waBtn =
                      wantsWa && r.whatsappUrl
                        ? `<a href="${window.AppUtils.escapeHtml(r.whatsappUrl)}" target="_blank" class="btn btn-glass-emerald btn-sm px-2 py-1" style="font-size:11px;">
                            <i class="bi bi-whatsapp me-1"></i>WhatsApp
                          </a>`
                        : "";
                    return `
                      <div class="glass-inset p-2 mb-1 d-flex align-items-center justify-content-between gap-2">
                        <div class="min-w-0">
                          <div class="fw-bold small text-truncate">${window.AppUtils.escapeHtml(r.full_name)}</div>
                          <div class="text-muted mono-num text-truncate" style="font-size:10px;">
                            ${window.AppUtils.escapeHtml(r.email || "")}${r.email && r.mobile_number ? " • " : ""}${window.AppUtils.escapeHtml(r.mobile_number || "")}
                          </div>
                        </div>
                        <div class="d-flex align-items-center gap-1 flex-shrink-0">
                          ${emailBadge}
                          ${waBtn}
                        </div>
                      </div>
                    `;
                  })
                  .join("")}
              </div>
            `;
          }

          // If single WhatsApp resident, open WhatsApp directly
          if (singleResident && selectedChannel === "whatsapp" && res.results?.[0]?.whatsappUrl) {
            window.open(res.results[0].whatsappUrl, "_blank");
          }

          document.getElementById("remOpenSetupBtn")?.addEventListener("click", () => {
            if (window.AppBackupCenter?.openModal) {
              window.AppBackupCenter.openModal("google");
            }
          });

          btn.disabled = false;
          btn.innerHTML = `<i class="bi bi-check2-all me-1"></i>Done! Run Next Eligible Batch`;
        } catch (err) {
          window.AppNotifications.showToast("Reminder Failed", err.message, "danger");
          btn.disabled = false;
          btn.innerHTML = `<i class="bi bi-send-check-fill me-1"></i>Retry`;
        }
      });
    };

    buildBody();
  },

  openDetailModal(p) {
    const isAdmin = window.AppState.role === "admin";
    const bal = this.calcBalance(p);
    const normStatus = p.payment_status === "Overdue" ? "Unpaid" : (p.payment_status || "Paid");
    const hasReceipt = Boolean(p.receipt_url);
    const isPdf = window.AppUtils.isPdfUrl(p.receipt_url);
    const customCols = this.getColumnsSchema().filter((c) => c.isCustom);

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-start justify-content-between gap-2 mb-3">
          <div>
            <div class="text-accent fw-bold" style="font-size:11px;letter-spacing:0.4px;"><i class="bi bi-receipt me-1"></i>PAYMENT BILL &amp; RECEIPT</div>
            <h5 class="fw-bold mb-0">${window.AppUtils.escapeHtml(p.full_name)} <span class="pill-badge ${this.getStatusBadgeClass(normStatus)} ms-1" style="font-size:11px;">${window.AppUtils.escapeHtml(normStatus)}</span></h5>
            <div class="small text-secondary">${window.AppUtils.escapeHtml(p.resident_type)} • Room ${window.AppUtils.escapeHtml(p.room_number || "-")} (${window.AppUtils.escapeHtml(p.room_type)})</div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>

        <div class="glass-card p-3 mb-3">
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small"><span class="text-secondary">Timestamp</span><span style="font-size:11px;">${window.AppUtils.escapeHtml(window.AppUtils.formatDateTime(p.payment_timestamp))}</span></div>
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small"><span class="text-secondary">Mobile Number</span><strong class="mono-num">${window.AppUtils.escapeHtml(p.mobile_number)}</strong></div>
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small"><span class="text-secondary">Email Address</span><span>${window.AppUtils.escapeHtml(p.email || "-")}</span></div>
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small"><span class="text-secondary">Fee Month &amp; Type</span><span>${window.AppUtils.escapeHtml(p.fee_month_label || p.billing_month)} • ${window.AppUtils.escapeHtml(p.amount_type)}</span></div>
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small"><span class="text-secondary">Monthly Rent</span><strong class="mono-num">${window.AppUtils.formatCurrency(p.monthly_rent)}</strong></div>
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small"><span class="text-secondary">Amount Paid (${window.AppUtils.escapeHtml(p.payment_mode)})</span><strong class="mono-num text-accent">${window.AppUtils.formatCurrency(p.amount_paid)}</strong></div>
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small"><span class="text-secondary">Balance Due</span><strong class="mono-num ${bal > 0 ? "text-danger" : ""}">${window.AppUtils.formatCurrency(bal)}</strong></div>
          <div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small"><span class="text-secondary">Payment Date</span><span>${p.payment_date ? window.AppUtils.formatDate(p.payment_date) : "Unpaid"}</span></div>
          ${customCols
            .map(
              (c) => `<div class="d-flex justify-content-between py-1 border-bottom border-secondary-subtle small"><span class="text-secondary">${window.AppUtils.escapeHtml(c.label)}</span><span>${window.AppUtils.escapeHtml(p.custom_fields?.[c.key] || "-")}</span></div>`
            )
            .join("")}
          <div class="d-flex justify-content-between py-1 small"><span class="text-secondary">Rating / Notes</span><span>${p.rating ? `★ ${p.rating}/5 • ` : ""}${window.AppUtils.escapeHtml(p.notes || "-")}</span></div>
        </div>

        <div class="glass-card p-3 mb-3">
          <div class="fw-bold small mb-2"><i class="bi bi-image text-primary me-1"></i>Payment Bill / Screenshot Receipt</div>
          ${
            !hasReceipt
              ? `<div class="small text-muted py-2">No receipt screenshot uploaded yet.${isAdmin ? " Click <strong>Edit</strong> below to upload or attach one." : ""}</div>`
              : isPdf
              ? isAdmin
                ? `<a href="${window.AppUtils.escapeHtml(p.receipt_url)}" target="_blank" class="btn btn-glass-soft btn-sm"><i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>Open PDF Receipt</a>`
                : `<div class="small text-muted">PDF Receipt attached (Admin only)</div>`
              : `<a href="${window.AppUtils.escapeHtml(window.AppUtils.getPreviewUrl(p.receipt_url))}" target="_blank">
                  <img src="${window.AppUtils.escapeHtml(window.AppUtils.getPreviewUrl(p.receipt_url))}" class="img-fluid rounded-4" style="max-height:260px;" onerror="this.src='/assets/samples/receipt-sample.svg'" />
                </a>`
          }
        </div>

        ${
          isAdmin
            ? `<div class="d-flex gap-2 flex-wrap">
                <button type="button" id="payDetEmailBtn" class="btn btn-glass-soft btn-sm flex-grow-1 py-2"><i class="bi bi-envelope-fill text-primary me-1"></i>${p.last_reminded_at ? "Re-send Email" : "Email"}</button>
                <button type="button" id="payDetWaBtn" class="btn btn-glass-emerald btn-sm flex-grow-1 py-2"><i class="bi bi-whatsapp me-1"></i>WhatsApp</button>
                <button type="button" id="payDetEditBtn" class="btn btn-glass-dark btn-sm flex-grow-1 py-2"><i class="bi bi-pencil-square me-1"></i>Edit</button>
              </div>`
            : ""
        }
      </div>
    `);

    document.getElementById("payDetEmailBtn")?.addEventListener("click", () => {
      this.openReminderModal(p, normStatus === "Paid" ? "paid_receipt" : "unpaid", "email");
    });
    document.getElementById("payDetWaBtn")?.addEventListener("click", () => {
      this.openReminderModal(p, normStatus === "Paid" ? "paid_receipt" : "unpaid", "whatsapp");
    });
    document.getElementById("payDetEditBtn")?.addEventListener("click", () => {
      this.openFormModal(p);
    });
  },

  openFormModal(existing = null) {
    const m = existing?.billing_month || window.AppState.month;
    const customCols = this.getColumnsSchema().filter((c) => c.isCustom);
    const pData = existing || {
      billing_month: m,
      full_name: "",
      mobile_number: "",
      email: "",
      resident_type: "Student",
      room_number: "",
      room_type: "Three sharing",
      monthly_rent: 12000,
      amount_type: "Monthly Rent",
      amount_paid: 12000,
      payment_date: `${m}-01`,
      payment_mode: "UPI",
      payment_status: "Paid",
      receipt_url: "",
      rating: 3,
      notes: "",
      custom_fields: {},
    };
    const normStatus = pData.payment_status === "Overdue" ? "Unpaid" : (pData.payment_status || "Paid");

    const profiles = window.AppState.profiles || [];

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h5 class="fw-bold mb-0">${existing ? "Edit Student Payment" : "Add Payment Entry"}</h5>
            <div class="small text-secondary">Matches Student Payment Sheet (15 Columns + Custom Columns)</div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>

        ${
          !existing && profiles.length > 0
            ? `<div class="glass-inset p-2 mb-3">
                <div class="small fw-bold mb-1">Quick Auto-Fill from Resident Profiles:</div>
                <select id="pf_quick_profile" class="form-select form-select-sm glass-input">
                  <option value="">-- Optional: Select Resident --</option>
                  ${profiles.map((pr, i) => `<option value="${i}">${window.AppUtils.escapeHtml(pr.full_name)} (Room ${window.AppUtils.escapeHtml(pr.room_number || "-")} • ₹${pr.monthly_rent})</option>`).join("")}
                </select>
              </div>`
            : ""
        }

        <form id="paymentEntryForm" class="row g-2">
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Fee Month</label>
            <select id="pf_month" class="form-select form-select-sm glass-input">
              ${window.AppConfig.MONTH_OPTIONS.map((opt) => `<option value="${opt.value}" ${pData.billing_month === opt.value ? "selected" : ""}>${opt.label}</option>`).join("")}
            </select>
          </div>
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Are you a Student or Employee</label>
            <select id="pf_res_type" class="form-select form-select-sm glass-input">
              <option value="Student" ${pData.resident_type === "Student" ? "selected" : ""}>Student</option>
              <option value="Employee" ${pData.resident_type === "Employee" ? "selected" : ""}>Employee</option>
            </select>
          </div>

          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Full Name *</label>
            <input type="text" id="pf_name" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(pData.full_name)}" required />
          </div>
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Mobile Number *</label>
            <input type="text" id="pf_mobile" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(pData.mobile_number)}" required />
          </div>

          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Email Address</label>
            <input type="email" id="pf_email" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(pData.email || "")}" />
          </div>
          <div class="col-3">
            <label class="form-label small fw-bold mb-1">Room No.</label>
            <input type="text" id="pf_room" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(pData.room_number || "")}" />
          </div>
          <div class="col-3">
            <label class="form-label small fw-bold mb-1">Room Type</label>
            <select id="pf_room_type" class="form-select form-select-sm glass-input">
              ${["Single", "Two sharing", "Three sharing", "Four sharing"].map((rt) => `<option value="${rt}" ${pData.room_type === rt ? "selected" : ""}>${rt}</option>`).join("")}
            </select>
          </div>

          <div class="col-4">
            <label class="form-label small fw-bold mb-1">Monthly Rent (₹)</label>
            <input type="number" min="0" id="pf_rent" class="form-control form-control-sm glass-input" value="${Number(pData.monthly_rent || 0)}" required />
          </div>
          <div class="col-4">
            <label class="form-label small fw-bold mb-1">Amount Paid (₹)</label>
            <input type="number" min="0" id="pf_paid" class="form-control form-control-sm glass-input" value="${Number(pData.amount_paid || 0)}" required />
          </div>
          <div class="col-4">
            <label class="form-label small fw-bold mb-1">Amount Type</label>
            <select id="pf_amt_type" class="form-select form-select-sm glass-input">
              ${["Monthly Rent", "Monthly Rent & Security", "Booking Amount", "Security Deposit", "Balance Rent", "Other"].map((t) => `<option value="${t}" ${pData.amount_type === t ? "selected" : ""}>${t}</option>`).join("")}
            </select>
          </div>

          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Status</label>
            <select id="pf_status" class="form-select form-select-sm glass-input">
              ${["Paid", "Partial", "Unpaid"].map((st) => `<option value="${st}" ${normStatus === st ? "selected" : ""}>${st}</option>`).join("")}
            </select>
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Payment Mode</label>
            <select id="pf_mode" class="form-select form-select-sm glass-input">
              ${["UPI", "Online", "Cash", "Online & Cash", "Pending"].map((md) => `<option value="${md}" ${pData.payment_mode === md ? "selected" : ""}>${md}</option>`).join("")}
            </select>
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Payment Date</label>
            <input type="date" id="pf_pay_date" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(pData.payment_date || "")}" />
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Rating (1–5)</label>
            <input type="number" min="0" max="5" step="0.5" id="pf_rating" class="form-control form-control-sm glass-input" value="${Number(pData.rating || 0)}" />
          </div>

          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold mb-1">Payment Screenshot / Receipt</label>
            <div class="input-group input-group-sm">
              <input type="text" id="pf_receipt" class="form-control glass-input" value="${window.AppUtils.escapeHtml(pData.receipt_url || "")}" placeholder="Paste URL or upload" />
              <label class="btn btn-glass-soft mb-0">
                <i class="bi bi-upload"></i>
                <input type="file" id="pf_receipt_upload" accept="image/*,.pdf" class="d-none" />
              </label>
            </div>
          </div>
          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold mb-1">Notes</label>
            <input type="text" id="pf_notes" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(pData.notes || "")}" placeholder="Optional note" />
          </div>

          ${customCols
            .map(
              (c) => `
            <div class="col-12 col-sm-6">
              <label class="form-label small fw-bold mb-1">${window.AppUtils.escapeHtml(c.label)}</label>
              <input type="text" id="pf_custom_${window.AppUtils.escapeHtml(c.key)}" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(String(pData.custom_fields?.[c.key] || ""))}" placeholder="Enter ${window.AppUtils.escapeHtml(c.label)}" />
            </div>
          `
            )
            .join("")}

          <div class="col-12 mt-3">
            <button type="submit" id="savePaymentBtn" class="btn btn-glass-emerald w-100 py-2">
              <i class="bi bi-check2-circle me-1"></i>${existing ? "Update Payment & Sync Report" : "Save Payment & Sync Report"}
            </button>
          </div>
        </form>
      </div>
    `);

    document.getElementById("pf_quick_profile")?.addEventListener("change", (e) => {
      const idx = e.target.value;
      if (idx === "") return;
      const pr = profiles[Number(idx)];
      if (!pr) return;
      document.getElementById("pf_name").value = pr.full_name || "";
      document.getElementById("pf_mobile").value = pr.mobile_number || "";
      document.getElementById("pf_email").value = pr.email || "";
      document.getElementById("pf_res_type").value = pr.resident_type || "Student";
      document.getElementById("pf_room").value = pr.room_number || "";
      document.getElementById("pf_room_type").value = this.normalizeRoomType(pr.room_type) || "Three sharing";
      document.getElementById("pf_rent").value = Number(pr.monthly_rent || 0);
      document.getElementById("pf_paid").value = Number(pr.monthly_rent || 0);
      document.getElementById("pf_status").value = "Paid";
    });

    const syncStatusFromPaid = () => {
      const rent = Number(document.getElementById("pf_rent")?.value || 0);
      const paid = Number(document.getElementById("pf_paid")?.value || 0);
      const statusEl = document.getElementById("pf_status");
      const modeEl = document.getElementById("pf_mode");
      if (!statusEl) return;
      if (rent > 0 && paid >= rent) {
        statusEl.value = "Paid";
        if (modeEl && modeEl.value === "Pending") modeEl.value = "UPI";
      } else if (paid > 0) {
        statusEl.value = "Partial";
        if (modeEl && modeEl.value === "Pending") modeEl.value = "UPI";
      } else {
        statusEl.value = "Unpaid";
        if (modeEl) modeEl.value = "Pending";
      }
    };
    document.getElementById("pf_paid")?.addEventListener("input", syncStatusFromPaid);
    document.getElementById("pf_status")?.addEventListener("change", (e) => {
      const rent = Number(document.getElementById("pf_rent")?.value || 0);
      const paidEl = document.getElementById("pf_paid");
      const modeEl = document.getElementById("pf_mode");
      if (e.target.value === "Paid" && paidEl) {
        if (Number(paidEl.value || 0) < rent) paidEl.value = rent;
        if (modeEl && modeEl.value === "Pending") modeEl.value = "UPI";
      } else if (e.target.value === "Unpaid" && paidEl) {
        paidEl.value = 0;
        if (modeEl) modeEl.value = "Pending";
      }
    });

    document.getElementById("pf_receipt_upload")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const check = window.AppUtils.validateUploadFile(file, e.target, true);
      if (!check.ok) return;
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
            folder: "payment-receipts",
            base64Data,
          }),
        });
        document.getElementById("pf_receipt").value = res.url;
        window.AppNotifications.showToast("Uploaded!", "Receipt attached.", "success");
      } catch (err) {
        window.AppNotifications.showToast("Upload Failed", err.message, "danger");
      }
    });

    document.getElementById("paymentEntryForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = document.getElementById("savePaymentBtn");
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Saving...`;

      const customFields = { ...(existing?.custom_fields || {}) };
      for (const c of customCols) {
        const el = document.getElementById(`pf_custom_${c.key}`);
        if (el) customFields[c.key] = el.value.trim();
      }

      const payload = {
        ...(existing ? { id: existing.id } : {}),
        billing_month: document.getElementById("pf_month").value,
        resident_type: document.getElementById("pf_res_type").value,
        full_name: document.getElementById("pf_name").value.trim(),
        mobile_number: document.getElementById("pf_mobile").value.trim(),
        email: document.getElementById("pf_email").value.trim(),
        room_number: document.getElementById("pf_room").value.trim(),
        room_type: document.getElementById("pf_room_type").value,
        monthly_rent: Number(document.getElementById("pf_rent").value || 0),
        amount_paid: Number(document.getElementById("pf_paid").value || 0),
        amount_type: document.getElementById("pf_amt_type").value,
        payment_status: document.getElementById("pf_status").value,
        payment_mode: document.getElementById("pf_mode").value,
        rating: Number(document.getElementById("pf_rating").value || 0),
        payment_date: document.getElementById("pf_pay_date").value || null,
        receipt_url: document.getElementById("pf_receipt").value.trim(),
        notes: document.getElementById("pf_notes").value.trim(),
        custom_fields: customFields,
      };

      try {
        await window.apiFetch("/api/payments", {
          method: existing ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        });
        this.monthCompareCache = {};
        window.AppState.month = payload.billing_month;
        document.getElementById("monthSelect").value = payload.billing_month;

        await window.AppMain.loadDashboard();
        await window.AppExport.syncMonthlyPaymentPdfBackup(
          window.AppState.month,
          window.AppState.payments || [],
          window.AppState.settings?.pg_name,
          existing ? "auto_update" : "auto_add"
        );
        window.AppModal.close();
        this.render();
        window.AppNotifications.showToast("Payment Saved!", "Payment dashboard & PDF backups synced.", "success");
      } catch (err) {
        window.AppNotifications.showToast("Save Error", err.message, "danger");
        btn.disabled = false;
        btn.innerHTML = `<i class="bi bi-check2-circle me-1"></i>Try Again`;
      }
    });
  },
};
