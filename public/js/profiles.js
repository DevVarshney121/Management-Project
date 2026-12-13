/* ==========================================================================
   PHASE 1: RESIDENT PROFILES MODULE
   - View Modes: "Cards & Analytics" OR "Quick Table" (hides charts/KPIs so no scrolling!)
   - PDF Downloads & Monthly Safety Vault: Strictly Admin-Only (Limit 5 + Show More)
   ========================================================================== */

window.AppProfiles = {
  loading: false,
  _cache: {},

  normalizeRoomType(val) {
    const s = String(val || "").trim().toLowerCase();
    if (!s) return "";
    if (s.includes("one") || s === "single" || s.startsWith("1")) return "Single";
    if (s.includes("two") || s.includes("double") || s.startsWith("2")) return "Two sharing";
    if (s.includes("three") || s.includes("triple") || s.startsWith("3")) return "Three sharing";
    if (s.includes("four") || s.startsWith("4")) return "Four sharing";
    return String(val || "").trim();
  },

  async refreshProfiles(silent = false) {
    if (this.loading) return;
    const month = window.AppState.month || "2026-12";
    this.loading = true;
    this.render();
    try {
      const res = await window.apiFetch(`/api/profiles?month=${encodeURIComponent(month)}`);
      const rows = res?.profiles || [];
      this._cache[month] = rows;
      window.AppState.profiles = rows;
      if (!silent) {
        window.AppNotifications.showToast("Synced", `${rows.length} resident profiles loaded.`, "success");
      }
    } catch (err) {
      window.AppNotifications.showToast("Profiles", err.message, "danger");
    } finally {
      this.loading = false;
      this.render();
    }
  },

  render() {
    const container = document.getElementById("tab-profiles");
    if (!container) return;

    const isAdmin = window.AppState.role === "admin";
    const isTableMode = window.AppState.profileViewMode === "table";
    const showCharts = Boolean(window.AppState.showProfileCharts);
    const showFilters = Boolean(window.AppState.showProfileFilters);
    const showExports = Boolean(window.AppState.showProfileExports);
    const month = window.AppState.month;
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const shortMonth = (window.AppConfig?.MONTH_OPTIONS?.find((m) => m.value === month)?.short) || monthLabel;
    const allProfiles = window.AppState.profiles || [];
    this._cache[month] = allProfiles;
    const filtered = this.getFilteredProfiles(allProfiles);
    const monthBackups = (window.AppState.backups || []).filter(
      (b) => b.billing_month === month && b.module !== "expenses" && b.module !== "payments"
    );
    const visibleLimit = window.AppState.vaultShowLimit || 5;
    const visibleBackups = monthBackups.slice(0, visibleLimit);

    // Mathematical Calculations
    const totalCount = allProfiles.length;
    const savedCount = allProfiles.filter((p) => Boolean(p.is_favorite)).length;
    const studentCount = allProfiles.filter((p) => p.resident_type !== "Employee").length;
    const employeeCount = allProfiles.filter((p) => p.resident_type === "Employee").length;
    const totalRent = allProfiles.reduce((sum, p) => sum + Number(p.monthly_rent || 0), 0);
    const totalSecurity = allProfiles.reduce((sum, p) => sum + Number(p.security_deposit || 0), 0);
    const totalUpfront = allProfiles.reduce(
      (sum, p) => sum + Number(p.booking_amount || 0) + Number(p.registration_fee || 0),
      0
    );

    const f = window.AppState.filters;
    const hasExtraFilter = f.roomType !== "all" || f.paymentMode !== "all" || f.docStatus !== "all" || f.sortBy !== "newest";

    container.innerHTML = `
      <!-- Compact Header Strip (Consistent with Visitor Enquiries) -->
      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-2">
          <div class="d-flex align-items-center gap-2" style="min-width:0;">
            <button type="button" id="profBackToMoreBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
              <i class="bi bi-arrow-left"></i>
            </button>
            <h2 class="h6 fw-bold mb-0 text-truncate"><i class="bi bi-people-fill text-accent me-1"></i>Profiles</h2>
            <span class="pill-badge pill-emerald" style="font-size:10px;padding:2px 7px;">${window.AppUtils.escapeHtml(shortMonth)}</span>
          </div>
          ${
            isAdmin
              ? `<button type="button" id="addProfileBtn" class="btn btn-glass-emerald btn-sm px-2 py-1 flex-shrink-0" style="font-size:11px;">
                  <i class="bi bi-plus-lg me-1"></i>Add
                </button>`
              : ""
          }
        </div>

        <div class="d-flex align-items-center gap-1 flex-wrap mt-2">
          <div class="view-mode-switch">
            <button type="button" class="view-mode-btn ${!isTableMode ? "active" : ""}" data-view-mode="cards" style="font-size:10.5px;padding:3px 8px;">Cards</button>
            <button type="button" class="view-mode-btn ${isTableMode ? "active" : ""}" data-view-mode="table" style="font-size:10.5px;padding:3px 8px;">Table</button>
          </div>
          <button type="button" id="profRefreshBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;" ${this.loading ? "disabled" : ""}>
            <i class="bi bi-arrow-clockwise"></i> ${this.loading ? "..." : "Sync"}
          </button>
          <button type="button" id="toggleProfChartsBtn" class="btn ${showCharts && !isTableMode ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-2 py-1" style="font-size:10.5px;">
            <i class="bi bi-bar-chart-fill text-primary"></i> ${showCharts && !isTableMode ? "Hide" : "Charts"}
          </button>
          <button type="button" id="toggleSavedFilterBtn" class="btn btn-glass-soft btn-sm fav-btn px-2 py-1 ${f.favoritesOnly ? "is-saved" : ""}" style="font-size:10.5px;" title="Show Saved Profiles">
            <i class="bi ${f.favoritesOnly ? "bi-bookmark-fill" : "bi-bookmark"}"></i> (${savedCount})
          </button>
          ${
            isAdmin
              ? `<button type="button" id="toggleProfExportsBtn" class="btn ${showExports ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-2 py-1" style="font-size:10.5px;">
                  <i class="bi bi-download"></i> Exports
                </button>`
              : ""
          }
        </div>

        ${
          isAdmin && showExports
            ? `<div class="d-flex align-items-center gap-1 flex-wrap mt-2 pt-2 border-top border-secondary-subtle">
                <button type="button" id="downloadMasterPdfBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;">
                  <i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>Month PDF
                </button>
                <button type="button" id="bulkPasteBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;">
                  <i class="bi bi-table text-primary me-1"></i>Paste Excel
                </button>
                <button type="button" id="openBackupCenterHeaderBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:10.5px;">
                  <i class="bi bi-file-earmark-zip-fill text-accent me-1"></i>Backup ZIP
                </button>
              </div>`
            : ""
        }
      </div>

      <!-- 1-Line Compact Stats Strip (Consistent with Visitor Enquiries) -->
      <div class="glass-card p-2 px-3 mb-2 d-flex align-items-center justify-content-between gap-2 flex-wrap" style="font-size:11px;">
        <div>
          <span class="text-secondary">Residents:</span> <strong class="text-accent">${totalCount}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Stu:</span> <strong>${studentCount}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Emp:</span> <strong>${employeeCount}</strong>
        </div>
        <div class="mono-num" style="font-size:10.5px;">
          <span class="text-secondary">Rent:</span> <strong class="text-accent">${window.AppUtils.formatCurrency(totalRent)}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Dep:</span> <strong class="text-primary">${window.AppUtils.formatCurrency(totalSecurity)}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Reg:</span> <strong style="color:#b45309;">${window.AppUtils.formatCurrency(totalUpfront)}</strong>
        </div>
      </div>

      ${
        !isTableMode && showCharts
          ? `
          <!-- Collapsible Charts & Admin PDF Safety Vault (Hidden by default) -->
          <div class="charts-grid mb-2">
            <div class="glass-card p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="fw-bold small"><i class="bi bi-bar-chart-line-fill text-accent me-1"></i>Dec 2026 – Dec 2027 Trend</span>
                <span class="text-muted" style="font-size:10px;">Residents &amp; Rent</span>
              </div>
              <div style="height:190px;">
                <canvas id="chartMonthlyTrend"></canvas>
              </div>
            </div>

            <div class="glass-card p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="fw-bold small"><i class="bi bi-pie-chart-fill text-primary me-1"></i>Room Sharing Split</span>
                <span class="text-muted" style="font-size:10px;">${window.AppUtils.escapeHtml(monthLabel)}</span>
              </div>
              <div style="height:190px;">
                <canvas id="chartRoomTypes"></canvas>
              </div>
            </div>

            <div class="glass-card p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="fw-bold small"><i class="bi bi-credit-card-2-front-fill text-warning me-1"></i>Payment Modes &amp; Categories</span>
                <span class="text-muted" style="font-size:10px;">Live Breakdown</span>
              </div>
              <div style="height:180px;">
                <canvas id="chartPaymentModes"></canvas>
              </div>
            </div>

            ${
              isAdmin
                ? `
                <!-- Monthly PDF Safety Vault Card -->
                <div class="glass-card p-3 d-flex flex-column justify-content-between">
                  <div>
                    <div class="d-flex align-items-center justify-content-between mb-2">
                      <span class="fw-bold small"><i class="bi bi-shield-fill-check text-accent me-1"></i>Monthly PDF Safety Vault</span>
                      <span class="pill-badge pill-emerald" style="font-size:10px;">${monthBackups.length} Saved</span>
                    </div>
                    <p class="text-secondary mb-2" style="font-size:11px;">
                      Auto-saves PDF snapshots (latest ${Math.min(visibleLimit, monthBackups.length || 5)}).
                    </p>
                    <div style="max-height:130px;overflow-y:auto;">
                      ${
                        visibleBackups.length === 0
                          ? `<div class="glass-inset p-2 text-center text-muted" style="font-size:11px;">No backup snapshot yet for ${window.AppUtils.escapeHtml(monthLabel)}.</div>`
                          : visibleBackups
                              .map(
                                (b) => `
                          <div class="glass-inset px-2 py-1 mb-1 d-flex align-items-center justify-content-between gap-2" style="font-size:11px;">
                            <div class="text-truncate">
                              <strong>${b.record_count} Profiles</strong> • ${window.AppUtils.formatDateTime(b.created_at)}
                            </div>
                            <a href="${b.download_url}" class="btn btn-sm btn-link text-accent fw-bold p-0 text-decoration-none">Download</a>
                          </div>
                        `
                              )
                              .join("")
                      }
                    </div>
                    ${
                      monthBackups.length > 5
                        ? `<div class="d-flex justify-content-center gap-2 mt-2">
                            ${
                              visibleLimit < monthBackups.length
                                ? `<button type="button" id="vaultShowMoreBtn" class="btn btn-glass-soft btn-sm py-1 px-3" style="font-size:11px;">
                                    Show More (${monthBackups.length - visibleLimit} left)
                                  </button>`
                                : ""
                            }
                            ${
                              visibleLimit > 5
                                ? `<button type="button" id="vaultShowLessBtn" class="btn btn-glass-soft btn-sm py-1 px-3" style="font-size:11px;">
                                    Show Less (Top 5)
                                  </button>`
                                : ""
                            }
                          </div>`
                        : ""
                    }
                  </div>
                  <div class="d-grid gap-2 mt-2">
                    <button type="button" id="saveBackupNowBtn" class="btn btn-glass-dark btn-sm py-2">
                      <i class="bi bi-cloud-arrow-up-fill me-1"></i>Save Safety PDF Snapshot Now
                    </button>
                    <button type="button" id="openBackupCenterBtn" class="btn btn-glass-emerald btn-sm py-2">
                      <i class="bi bi-file-earmark-zip-fill me-1"></i>Full Backup (.ZIP) &amp; Restore Center
                    </button>
                  </div>
                </div>
              `
                : ""
            }
          </div>
        `
          : ""
      }

      <!-- Compact Search & Collapsible Filters (Visitor Enquiries Pattern) -->
      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-1 flex-wrap">
          <div class="view-mode-switch flex-wrap">
            ${[
              ["all", `All (${totalCount})`],
              ["Student", `Students (${studentCount})`],
              ["Employee", `Emp (${employeeCount})`],
            ]
              .map(
                ([val, lbl]) => `
                  <button type="button" class="view-mode-btn prof-type-pill ${f.residentType === val ? "active" : ""}" data-res-type="${val}" style="font-size:10.5px;padding:3px 8px;">${lbl}</button>
                `
              )
              .join("")}
          </div>

          <div class="d-flex align-items-center gap-1">
            <span class="text-secondary fw-semibold me-1" style="font-size:10.5px;">${filtered.length}/${totalCount}</span>
            <button type="button" id="toggleProfFiltersBtn" class="btn ${showFilters || hasExtraFilter ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-2 py-0" style="font-size:10.5px;min-height:26px;">
              <i class="bi bi-funnel-fill me-1"></i>Filters${hasExtraFilter ? " •" : ""}
            </button>
            <button type="button" id="resetFiltersBtn" class="btn btn-glass-soft btn-sm px-2 py-0" style="font-size:10.5px;min-height:26px;" title="Reset">
              <i class="bi bi-arrow-counterclockwise"></i>
            </button>
          </div>
        </div>

        <div class="input-group input-group-sm mt-2">
          <span class="input-group-text glass-input border-end-0"><i class="bi bi-search"></i></span>
          <input type="text" id="filterSearch" class="form-control glass-input border-start-0" style="min-height:30px;font-size:0.78rem;" value="${window.AppUtils.escapeHtml(f.search)}" placeholder="Search name, room, mobile, college..." />
        </div>

        ${
          showFilters
            ? `<div class="showcase-filter-grid mt-2 pt-2 border-top border-secondary-subtle">
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="filterResidentType">Type</label>
                  <select id="filterResidentType" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.residentType === "all" ? "selected" : ""}>All Types</option>
                    <option value="Student" ${f.residentType === "Student" ? "selected" : ""}>Students</option>
                    <option value="Employee" ${f.residentType === "Employee" ? "selected" : ""}>Employees</option>
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="filterRoomType">Room Sharing</label>
                  <select id="filterRoomType" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.roomType === "all" ? "selected" : ""}>All Rooms</option>
                    <option value="Single" ${f.roomType === "Single" ? "selected" : ""}>Single</option>
                    <option value="Two sharing" ${f.roomType === "Two sharing" ? "selected" : ""}>Two sharing</option>
                    <option value="Three sharing" ${f.roomType === "Three sharing" ? "selected" : ""}>Three sharing</option>
                    <option value="Four sharing" ${f.roomType === "Four sharing" ? "selected" : ""}>Four sharing</option>
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="filterPaymentMode">Payment Mode</label>
                  <select id="filterPaymentMode" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.paymentMode === "all" ? "selected" : ""}>All Modes</option>
                    <option value="Online" ${f.paymentMode === "Online" ? "selected" : ""}>Online</option>
                    <option value="Cash" ${f.paymentMode === "Cash" ? "selected" : ""}>Cash</option>
                    <option value="Online & Cash" ${f.paymentMode === "Online & Cash" ? "selected" : ""}>Online &amp; Cash</option>
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="filterDocStatus">Docs Status</label>
                  <select id="filterDocStatus" class="form-select form-select-sm glass-input">
                    <option value="all" ${f.docStatus === "all" ? "selected" : ""}>Docs: All</option>
                    <option value="complete" ${f.docStatus === "complete" ? "selected" : ""}>All 4 Attached</option>
                    <option value="missing" ${f.docStatus === "missing" ? "selected" : ""}>Missing Any</option>
                  </select>
                </div>
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="filterSortBy">Sort</label>
                  <select id="filterSortBy" class="form-select form-select-sm glass-input">
                    <option value="newest" ${f.sortBy === "newest" ? "selected" : ""}>Newest First</option>
                    <option value="name" ${f.sortBy === "name" ? "selected" : ""}>Name (A–Z)</option>
                    <option value="room" ${f.sortBy === "room" ? "selected" : ""}>Room Number</option>
                    <option value="rent_desc" ${f.sortBy === "rent_desc" ? "selected" : ""}>Rent High–Low</option>
                  </select>
                </div>
              </div>`
            : ""
        }
      </div>

      <!-- Resident List: Either Quick Table View OR Full Cards Grid -->
      ${
        filtered.length === 0
          ? `
          <div class="glass-card p-5 text-center">
            <i class="bi bi-person-lines-fill fs-1 text-secondary opacity-50"></i>
            <h6 class="fw-bold mt-2 mb-1">No Profiles Found for ${window.AppUtils.escapeHtml(monthLabel)}</h6>
            <p class="small text-secondary mb-3">
              ${totalCount === 0 ? "This month is currently empty. Admin can add new residents anytime." : "Try clearing your search or filter selections."}
            </p>
            ${
              isAdmin && totalCount === 0
                ? `<button type="button" id="emptyAddBtn" class="btn btn-glass-emerald btn-sm px-4 py-2"><i class="bi bi-plus-lg me-1"></i>Add First Resident</button>`
                : ""
            }
          </div>
        `
          : isTableMode
          ? this.renderQuickTable(filtered, isAdmin)
          : `
          <div class="profiles-grid">
            ${filtered.map((p) => this.renderProfileCard(p, isAdmin)).join("")}
          </div>
        `
      }
    `;

    this.bindEvents();
    if (!isTableMode && showCharts) {
      window.AppCharts.renderProfileCharts(allProfiles, window.AppState.monthlyTrends);
    } else if (window.AppCharts?.destroyAll) {
      window.AppCharts.destroyAll();
    }
  },

  renderQuickTable(list, isAdmin) {
    return `
      <div class="glass-card overflow-hidden">
        <div class="quick-table-wrap">
          <table class="quick-table">
            <thead>
              <tr>
                <th>Resident</th>
                <th>Mobile</th>
                <th>Room</th>
                <th>Type</th>
                <th>Rent</th>
                <th class="text-end">Action</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map(
                  (p) => `
                <tr data-profile-card="${p.id}">
                  <td class="fw-bold">${window.AppUtils.escapeHtml(p.full_name)}</td>
                  <td class="mono-num text-secondary">${window.AppUtils.escapeHtml(p.mobile_number)}</td>
                  <td class="fw-semibold">${window.AppUtils.escapeHtml(p.room_number || "-")}</td>
                  <td>
                    <span class="pill-badge ${p.resident_type === "Employee" ? "pill-indigo" : "pill-emerald"}" style="font-size:10px;padding:2px 7px;">
                      ${window.AppUtils.escapeHtml(p.room_type || p.resident_type)}
                    </span>
                  </td>
                  <td class="fw-bold text-accent mono-num">${window.AppUtils.formatCurrency(p.monthly_rent)}</td>
                  <td class="text-end text-nowrap">
                    <button type="button" class="btn btn-glass-soft btn-sm fav-btn fav-toggle-btn px-2 py-1 ${p.is_favorite ? "is-saved" : ""}" data-id="${p.id}" title="${p.is_favorite ? "Remove from Saved" : "Save / Bookmark"}">
                      <i class="bi ${p.is_favorite ? "bi-bookmark-fill" : "bi-bookmark"}"></i>
                    </button>
                    <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" title="View Full Profile">
                      <i class="bi bi-eye-fill text-primary"></i>
                    </button>
                    ${
                      isAdmin
                        ? `
                        <button type="button" class="btn btn-glass-soft btn-sm edit-profile-btn px-2 py-1" data-id="${p.id}" title="Edit">
                          <i class="bi bi-pencil-square text-dark"></i>
                        </button>
                        <button type="button" class="btn btn-glass-soft btn-sm delete-profile-btn px-2 py-1" data-id="${p.id}" title="Delete">
                          <i class="bi bi-trash3-fill text-danger"></i>
                        </button>
                      `
                        : ""
                    }
                  </td>
                </tr>
              `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  renderProfileCard(p, isAdmin) {
    const docsAttached = [
      p.your_id_url,
      p.aadhaar_front_url,
      p.aadhaar_back_url,
      p.payment_receipt_url,
    ].filter(Boolean).length;

    const subLabel =
      p.resident_type === "Employee"
        ? p.company_name || "Employee"
        : `${p.college_name || "Student"}${p.course_program ? ` • ${p.course_program}` : ""}`;

    return `
      <div class="glass-card glass-card-hover p-3 d-flex flex-column justify-content-between" data-profile-card="${p.id}" style="cursor:pointer;">
        <div>
          <div class="d-flex align-items-start gap-2 mb-2">
            <div class="avatar-circle">${window.AppUtils.getInitials(p.full_name)}</div>
            <div class="flex-grow-1 min-w-0">
              <div class="d-flex align-items-center justify-content-between gap-1">
                <h6 class="fw-bold mb-0 text-truncate">${window.AppUtils.escapeHtml(p.full_name)}</h6>
                <span class="pill-badge ${p.resident_type === "Employee" ? "pill-indigo" : "pill-emerald"}" style="font-size:10px;">
                  ${window.AppUtils.escapeHtml(p.resident_type)}
                </span>
              </div>
              <div class="text-secondary text-truncate" style="font-size:12px;">${window.AppUtils.escapeHtml(subLabel)}</div>
              <div class="text-muted mono-num" style="font-size:11px;">
                <i class="bi bi-telephone-fill me-1"></i>${window.AppUtils.escapeHtml(p.mobile_number)}
              </div>
            </div>
          </div>

          <div class="glass-inset p-2 mb-2 d-flex align-items-center justify-content-between text-center" style="font-size:11px;">
            <div>
              <div class="text-muted">Room</div>
              <div class="fw-bold">${window.AppUtils.escapeHtml(p.room_number || "-")}</div>
            </div>
            <div>
              <div class="text-muted">Sharing</div>
              <div class="fw-bold">${window.AppUtils.escapeHtml(p.room_type || "-")}</div>
            </div>
            <div>
              <div class="text-muted">Rent</div>
              <div class="fw-bold text-accent mono-num">${window.AppUtils.formatCurrency(p.monthly_rent)}</div>
            </div>
            <div>
              <div class="text-muted">Docs</div>
              <div class="fw-bold ${docsAttached === 4 ? "text-accent" : "text-warning"}">${docsAttached}/4</div>
            </div>
          </div>
        </div>

        <div class="d-flex align-items-center justify-content-between gap-2 pt-1">
          <button type="button" class="btn btn-glass-soft btn-sm flex-grow-1 view-profile-btn" data-id="${p.id}" style="font-size:11px;">
            <i class="bi bi-person-vcard-fill me-1"></i>Open Full Profile
          </button>
          <button type="button" class="btn btn-glass-soft btn-sm fav-btn fav-toggle-btn px-2 ${p.is_favorite ? "is-saved" : ""}" data-id="${p.id}" title="${p.is_favorite ? "Remove from Saved" : "Save / Bookmark"}">
            <i class="bi ${p.is_favorite ? "bi-bookmark-fill" : "bi-bookmark"}"></i>
          </button>
          ${
            isAdmin
              ? `
              <button type="button" class="btn btn-glass-soft btn-sm edit-profile-btn px-2" data-id="${p.id}" title="Edit">
                <i class="bi bi-pencil-square text-primary"></i>
              </button>
              <button type="button" class="btn btn-glass-soft btn-sm delete-profile-btn px-2" data-id="${p.id}" title="Delete">
                <i class="bi bi-trash3-fill text-danger"></i>
              </button>
            `
              : ""
          }
        </div>
      </div>
    `;
  },

  getFilteredProfiles(list) {
    const f = window.AppState.filters;
    const q = f.search.trim().toLowerCase();

    const filtered = list.filter((p) => {
      if (f.favoritesOnly && !p.is_favorite) return false;
      if (f.residentType !== "all" && p.resident_type !== f.residentType) return false;
      if (f.roomType !== "all" && this.normalizeRoomType(p.room_type) !== f.roomType) return false;
      if (f.paymentMode !== "all" && p.payment_mode !== f.paymentMode) return false;

      const docCount = [
        p.your_id_url,
        p.aadhaar_front_url,
        p.aadhaar_back_url,
        p.payment_receipt_url,
      ].filter(Boolean).length;
      if (f.docStatus === "complete" && docCount < 4) return false;
      if (f.docStatus === "missing" && docCount === 4) return false;

      if (q) {
        const hay = [
          p.full_name,
          p.mobile_number,
          p.email,
          p.room_number,
          p.room_type,
          p.college_name,
          p.course_program,
          p.company_name,
          p.home_address,
          p.guardian_name,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (f.sortBy === "name") return String(a.full_name).localeCompare(String(b.full_name));
      if (f.sortBy === "room") {
        return String(a.room_number || "").localeCompare(String(b.room_number || ""), undefined, {
          numeric: true,
          sensitivity: "base",
        });
      }
      if (f.sortBy === "rent_desc") return Number(b.monthly_rent || 0) - Number(a.monthly_rent || 0);
      return Number(b.id || 0) - Number(a.id || 0);
    });

    return filtered;
  },

  bindEvents() {
    const f = window.AppState.filters;
    const rerenderListOnly = () => this.render();

    document.getElementById("profBackToMoreBtn")?.addEventListener("click", () => {
      window.AppMain.switchTab("more");
    });

    document.getElementById("profRefreshBtn")?.addEventListener("click", () => {
      this.refreshProfiles(false);
    });

    document.getElementById("toggleProfChartsBtn")?.addEventListener("click", () => {
      if (window.AppState.profileViewMode === "table") {
        window.AppState.profileViewMode = "cards";
        window.AppState.showProfileCharts = true;
      } else {
        window.AppState.showProfileCharts = !Boolean(window.AppState.showProfileCharts);
      }
      this.render();
    });

    document.getElementById("toggleProfExportsBtn")?.addEventListener("click", () => {
      window.AppState.showProfileExports = !Boolean(window.AppState.showProfileExports);
      this.render();
    });

    document.getElementById("toggleProfFiltersBtn")?.addEventListener("click", () => {
      window.AppState.showProfileFilters = !Boolean(window.AppState.showProfileFilters);
      this.render();
    });

    document.querySelectorAll(".prof-type-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        f.residentType = btn.dataset.resType || "all";
        rerenderListOnly();
      });
    });

    document.getElementById("openBackupCenterHeaderBtn")?.addEventListener("click", () => {
      window.AppBackupCenter?.openModal?.();
    });

    document.querySelectorAll("[data-view-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AppState.profileViewMode = btn.dataset.viewMode;
        this.render();
      });
    });

    document.getElementById("vaultShowMoreBtn")?.addEventListener("click", () => {
      window.AppState.vaultShowLimit = (window.AppState.vaultShowLimit || 5) + 5;
      this.render();
    });

    document.getElementById("vaultShowLessBtn")?.addEventListener("click", () => {
      window.AppState.vaultShowLimit = 5;
      this.render();
    });

    document.getElementById("filterSearch")?.addEventListener("input", (e) => {
      f.search = e.target.value;
      clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(() => {
        const el = document.getElementById("filterSearch");
        const pos = el ? el.selectionStart : 0;
        this.render();
        const nextEl = document.getElementById("filterSearch");
        if (nextEl) {
          nextEl.focus();
          nextEl.setSelectionRange(pos, pos);
        }
      }, 150);
    });

    document.getElementById("filterResidentType")?.addEventListener("change", (e) => {
      f.residentType = e.target.value;
      rerenderListOnly();
    });
    document.getElementById("filterRoomType")?.addEventListener("change", (e) => {
      f.roomType = e.target.value;
      rerenderListOnly();
    });
    document.getElementById("filterPaymentMode")?.addEventListener("change", (e) => {
      f.paymentMode = e.target.value;
      rerenderListOnly();
    });
    document.getElementById("filterDocStatus")?.addEventListener("change", (e) => {
      f.docStatus = e.target.value;
      rerenderListOnly();
    });
    document.getElementById("filterSortBy")?.addEventListener("change", (e) => {
      f.sortBy = e.target.value;
      rerenderListOnly();
    });

    document.getElementById("resetFiltersBtn")?.addEventListener("click", () => {
      window.AppState.filters = {
        search: "",
        residentType: "all",
        roomType: "all",
        paymentMode: "all",
        docStatus: "all",
        sortBy: "newest",
        favoritesOnly: false,
      };
      rerenderListOnly();
    });

    document.getElementById("toggleSavedFilterBtn")?.addEventListener("click", () => {
      window.AppState.filters.favoritesOnly = !window.AppState.filters.favoritesOnly;
      rerenderListOnly();
    });

    document.querySelectorAll(".fav-toggle-btn").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const id = Number(btn.getAttribute("data-id"));
        await this.toggleFavorite(id);
      });
    });

    document.getElementById("downloadMasterPdfBtn")?.addEventListener("click", () => {
      window.AppExport.downloadMonthlyMasterPdf(
        window.AppState.month,
        window.AppState.profiles,
        window.AppState.settings?.pg_name
      );
    });

    document.getElementById("saveBackupNowBtn")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Saving PDF...`;
      await window.AppExport.syncMonthlyPdfBackup(
        window.AppState.month,
        window.AppState.profiles,
        window.AppState.settings?.pg_name,
        "manual"
      );
      window.AppNotifications.showToast("Backup Saved!", "Monthly PDF Snapshot stored safely in Supabase.", "success");
      this.render();
    });

    document.getElementById("openBackupCenterBtn")?.addEventListener("click", () => {
      window.AppBackupCenter.openModal();
    });

    document.getElementById("addProfileBtn")?.addEventListener("click", () => this.openFormModal(null));
    document.getElementById("emptyAddBtn")?.addEventListener("click", () => this.openFormModal(null));
    document.getElementById("bulkPasteBtn")?.addEventListener("click", () => this.openBulkPasteModal());

    document.querySelectorAll("[data-profile-card]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (
          e.target.closest(".edit-profile-btn") ||
          e.target.closest(".delete-profile-btn") ||
          e.target.closest(".fav-toggle-btn")
        )
          return;
        const id = Number(card.getAttribute("data-profile-card"));
        const p = window.AppState.profiles.find((item) => item.id === id);
        if (p) this.openDetailModal(p);
      });
    });

    document.querySelectorAll(".edit-profile-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = Number(btn.getAttribute("data-id"));
        const p = window.AppState.profiles.find((item) => item.id === id);
        if (p) this.openFormModal(p);
      });
    });

    document.querySelectorAll(".delete-profile-btn").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const id = Number(btn.getAttribute("data-id"));
        const p = window.AppState.profiles.find((item) => item.id === id);
        if (!p) return;
        if (!window.confirm(`Delete profile of ${p.full_name}? (Monthly PDF Backup remains saved.)`)) return;
        try {
          await window.apiFetch(`/api/profiles?id=${id}`, { method: "DELETE" });
          await window.AppMain.loadDashboard();
          await window.AppExport.syncMonthlyPdfBackup(
            window.AppState.month,
            window.AppState.profiles,
            window.AppState.settings?.pg_name,
            "auto_delete"
          );
          this.render();
          window.AppNotifications.showToast("Profile Deleted", `${p.full_name} removed & PDF backup synced.`, "warning");
        } catch (err) {
          window.AppNotifications.showToast("Delete Failed", err.message, "danger");
        }
      });
    });
  },

  async toggleFavorite(id, reopenDetail = false) {
    const p = window.AppState.profiles.find((item) => item.id === id);
    if (!p) return;
    const nextVal = !Boolean(p.is_favorite);
    p.is_favorite = nextVal;
    this.render();
    if (reopenDetail) this.openDetailModal(p);

    try {
      await window.apiFetch("/api/favorites", {
        method: "POST",
        body: JSON.stringify({ id, is_favorite: nextVal }),
      });
      window.AppNotifications.showToast(
        nextVal ? "Saved to Favorites" : "Removed from Saved",
        `${p.full_name} ${nextVal ? "bookmarked" : "removed from saved cards"}.`,
        nextVal ? "success" : "dark"
      );
    } catch (err) {
      p.is_favorite = !nextVal;
      this.render();
      window.AppNotifications.showToast("Bookmark Error", err.message, "danger");
    }
  },

  renderDocCard(label, rawUrl, allowPdfDownload = true) {
    const previewUrl = window.AppUtils.getPreviewUrl(rawUrl);
    const isPdf = window.AppUtils.isPdfUrl(rawUrl);
    const hasDoc = Boolean(rawUrl);
    const showDownloadBtn = hasDoc && (!isPdf || allowPdfDownload);

    return `
      <div class="col-6">
        <div class="doc-thumb-card p-2 h-100 d-flex flex-column justify-content-between">
          <div>
            <div class="fw-bold mb-1" style="font-size:11px;">${window.AppUtils.escapeHtml(label)}</div>
            ${
              !hasDoc
                ? `<div class="glass-inset d-flex align-items-center justify-content-center text-muted" style="height:110px;font-size:11px;">Not Uploaded</div>`
                : isPdf
                ? `<div class="glass-inset d-flex flex-column align-items-center justify-content-center text-danger" style="height:110px;">
                    <i class="bi bi-file-earmark-pdf-fill fs-1"></i>
                    <span class="small fw-bold">PDF Document</span>
                  </div>`
                : `<img src="${window.AppUtils.escapeHtml(previewUrl)}" alt="${window.AppUtils.escapeHtml(label)}" class="doc-preview-frame rounded-3" style="height:110px;" onerror="this.src='/assets/logo.svg'" />`
            }
          </div>
          ${
            hasDoc && (!isPdf || allowPdfDownload)
              ? `<div class="d-flex gap-1 mt-2">
                  <a href="${window.AppUtils.escapeHtml(rawUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-glass-soft btn-sm flex-grow-1 py-1" style="font-size:10px;">View</a>
                  ${
                    showDownloadBtn
                      ? `<a href="${window.AppUtils.escapeHtml(rawUrl)}${rawUrl.includes("/api/file") ? "&download=1" : ""}" download class="btn btn-glass-emerald btn-sm py-1 px-2" style="font-size:10px;" title="Download"><i class="bi bi-download"></i></a>`
                      : ""
                  }
                </div>`
              : hasDoc && isPdf && !allowPdfDownload
              ? `<div class="text-center text-muted mt-2" style="font-size:10px;">PDF (Admin Only)</div>`
              : ""
          }
        </div>
      </div>
    `;
  },

  openDetailModal(p) {
    const isAdmin = window.AppState.role === "admin";
    const fieldRow = (lbl, val) => `
      <div class="d-flex justify-content-between gap-2 py-1 border-bottom border-secondary-subtle" style="font-size:12px;">
        <span class="text-secondary">${window.AppUtils.escapeHtml(lbl)}</span>
        <span class="fw-semibold text-end">${window.AppUtils.escapeHtml(val || "-")}</span>
      </div>
    `;

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-start justify-content-between gap-2 mb-3">
          <div class="d-flex align-items-center gap-2">
            <div class="avatar-circle">${window.AppUtils.getInitials(p.full_name)}</div>
            <div>
              <h5 class="fw-bold mb-0">${window.AppUtils.escapeHtml(p.full_name)}</h5>
              <div class="small text-secondary">
                ${window.AppUtils.escapeHtml(p.resident_type)} • Room ${window.AppUtils.escapeHtml(p.room_number || "-")} (${window.AppUtils.escapeHtml(p.room_type || "-")})
              </div>
            </div>
          </div>
          <div class="d-flex align-items-center gap-1">
            <button type="button" id="detailFavBtn" class="btn btn-glass-soft btn-sm fav-btn px-2 ${p.is_favorite ? "is-saved" : ""}" title="${p.is_favorite ? "Remove Bookmark" : "Save Card"}">
              <i class="bi ${p.is_favorite ? "bi-bookmark-fill" : "bi-bookmark"}"></i>
            </button>
            <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
          </div>
        </div>

        <!-- Download Actions: PDF is Admin-Only! Image Card has all fields + Aadhaar/ID photos -->
        <div class="d-flex flex-wrap gap-2 mb-3">
          ${
            isAdmin
              ? `<button type="button" id="dlProfilePdfBtn" class="btn btn-glass-dark btn-sm flex-grow-1 py-2">
                  <i class="bi bi-file-earmark-pdf-fill me-1"></i>Download Profile PDF
                </button>`
              : ""
          }
          <button type="button" id="dlProfilePngBtn" class="btn btn-glass-emerald btn-sm flex-grow-1 py-2">
            <i class="bi bi-image-fill me-1"></i>Download Profile Image
          </button>
          ${
            isAdmin
              ? `<button type="button" id="detailEditBtn" class="btn btn-glass-soft btn-sm px-3 py-2">
                  <i class="bi bi-pencil-square text-primary me-1"></i>Edit
                </button>`
              : ""
          }
        </div>

        <!-- Personal & Contact -->
        <div class="glass-card p-3 mb-2">
          <div class="fw-bold small text-accent mb-2"><i class="bi bi-person-badge-fill me-1"></i>Personal &amp; Guardian Details</div>
          ${fieldRow("Timestamp", window.AppUtils.formatDateTime(p.form_timestamp))}
          ${fieldRow("Email Address", p.email)}
          ${fieldRow("Mobile Number", p.mobile_number)}
          ${fieldRow("Father / Guardian Name", p.guardian_name)}
          ${fieldRow("Parent / Guardian Mobile", p.guardian_mobile)}
          ${fieldRow("Home Address", p.home_address)}
        </div>

        <!-- Academic / Company -->
        <div class="glass-card p-3 mb-2">
          <div class="fw-bold small text-primary mb-2"><i class="bi bi-mortarboard-fill me-1"></i>${p.resident_type === "Employee" ? "Company / Employment Details" : "College / Academic Details"}</div>
          ${
            p.resident_type === "Employee"
              ? `
              ${fieldRow("Employee / Ref Name", p.emp_contact_name)}
              ${fieldRow("Employee / Ref Mobile", p.emp_contact_mobile)}
              ${fieldRow("Company Name", p.company_name)}
              ${fieldRow("Company Address", p.company_address)}
            `
              : `
              ${fieldRow("College / University", p.college_name)}
              ${fieldRow("Course / Program", p.course_program)}
              ${fieldRow("Which Year", p.study_year)}
            `
          }
        </div>

        <!-- Room & Financial Breakdown -->
        <div class="glass-card p-3 mb-3">
          <div class="fw-bold small text-warning mb-2"><i class="bi bi-cash-coin me-1"></i>Room &amp; Financial Record</div>
          ${fieldRow("Booking Date", window.AppUtils.formatDate(p.booking_date))}
          ${fieldRow("Shifting Date", window.AppUtils.formatDate(p.shifting_date))}
          ${fieldRow("Room Number & Type", `${p.room_number || "-"} (${p.room_type || "-"})`)}
          ${fieldRow("Booking Amount", window.AppUtils.formatCurrency(p.booking_amount))}
          ${fieldRow("Registration Fee", window.AppUtils.formatCurrency(p.registration_fee))}
          ${fieldRow("Monthly Rent", window.AppUtils.formatCurrency(p.monthly_rent))}
          ${fieldRow("Security Deposit", window.AppUtils.formatCurrency(p.security_deposit))}
          ${fieldRow("Payment Mode", p.payment_mode)}
        </div>

        <!-- All 4 Document IDs / Receipts -->
        <div class="fw-bold small mb-2"><i class="bi bi-folder2-open me-1 text-accent"></i>Identity &amp; Payment Documents</div>
        <div class="row g-2">
          ${this.renderDocCard("Your ID (Photo / ID Card)", p.your_id_url, isAdmin)}
          ${this.renderDocCard("Aadhaar Card — Front", p.aadhaar_front_url, isAdmin)}
          ${this.renderDocCard("Aadhaar Card — Back", p.aadhaar_back_url, isAdmin)}
          ${this.renderDocCard("Payment Receipt", p.payment_receipt_url, isAdmin)}
        </div>
      </div>
    `);

    document.getElementById("detailFavBtn")?.addEventListener("click", () => {
      this.toggleFavorite(p.id, true);
    });
    document.getElementById("dlProfilePdfBtn")?.addEventListener("click", () => {
      window.AppExport.downloadProfilePdf(p, window.AppState.settings?.pg_name);
    });
    document.getElementById("dlProfilePngBtn")?.addEventListener("click", () => {
      window.AppExport.downloadProfileImage(p, window.AppState.settings?.pg_name);
    });
    document.getElementById("detailEditBtn")?.addEventListener("click", () => {
      this.openFormModal(p);
    });
  },

  openFormModal(existing = null) {
    const p = existing || {
      billing_month: window.AppState.month,
      resident_type: "Student",
      room_type: "Three sharing",
      payment_mode: "Online",
      booking_amount: 5000,
      registration_fee: 1000,
      monthly_rent: 11000,
      security_deposit: 11000,
    };

    const docInputBlock = (id, label, val, sampleKey) => `
      <div class="col-12 col-sm-6">
        <label class="form-label small fw-bold mb-1">${label}</label>
        <div class="input-group input-group-sm mb-1">
          <input type="text" id="${id}" class="form-control glass-input" value="${window.AppUtils.escapeHtml(val || "")}" placeholder="Paste Image/PDF URL or upload" />
          <label class="btn btn-glass-soft mb-0" title="Upload Image or PDF">
            <i class="bi bi-upload"></i>
            <input type="file" accept="image/*,.pdf" class="d-none upload-doc-input" data-target="${id}" />
          </label>
        </div>
        <button type="button" class="btn btn-link btn-sm p-0 text-accent text-decoration-none use-sample-btn" data-target="${id}" data-sample="${sampleKey}" style="font-size:10px;">
          Use sample preview link
        </button>
      </div>
    `;

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h5 class="fw-bold mb-0">${existing ? "Edit Resident Profile" : "Add New Resident Profile"}</h5>
            <div class="small text-secondary">All 28 Registration Fields • Auto-updates Monthly PDF Backup</div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>

        <form id="profileForm" class="row g-2">
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Report Month</label>
            <select id="pf_month" class="form-select form-select-sm glass-input">
              ${window.AppConfig.MONTH_OPTIONS.map(
                (m) => `<option value="${m.value}" ${(p.billing_month || window.AppState.month) === m.value ? "selected" : ""}>${m.label}</option>`
              ).join("")}
            </select>
          </div>
          <div class="col-6">
            <label class="form-label small fw-bold mb-1">Student or Employee</label>
            <select id="pf_type" class="form-select form-select-sm glass-input">
              <option value="Student" ${p.resident_type !== "Employee" ? "selected" : ""}>Student</option>
              <option value="Employee" ${p.resident_type === "Employee" ? "selected" : ""}>Employee</option>
            </select>
          </div>

          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold mb-1">Full Name *</label>
            <input type="text" id="pf_name" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.full_name || "")}" required />
          </div>
          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold mb-1">Mobile Number *</label>
            <input type="text" id="pf_mobile" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.mobile_number || "")}" required />
          </div>

          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold mb-1">Email Address</label>
            <input type="email" id="pf_email" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.email || "")}" />
          </div>
          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold mb-1">Father / Guardian Name</label>
            <input type="text" id="pf_guardian" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.guardian_name || "")}" />
          </div>

          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold mb-1">Parent / Guardian Mobile</label>
            <input type="text" id="pf_gmobile" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.guardian_mobile || "")}" />
          </div>
          <div class="col-12 col-sm-6">
            <label class="form-label small fw-bold mb-1">Home Address</label>
            <input type="text" id="pf_address" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.home_address || "")}" />
          </div>

          <div class="col-12 col-sm-4">
            <label class="form-label small fw-bold mb-1">College / University</label>
            <input type="text" id="pf_college" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.college_name || "")}" />
          </div>
          <div class="col-6 col-sm-4">
            <label class="form-label small fw-bold mb-1">Course / Program</label>
            <input type="text" id="pf_course" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.course_program || "")}" />
          </div>
          <div class="col-6 col-sm-4">
            <label class="form-label small fw-bold mb-1">Which Year</label>
            <input type="text" id="pf_year" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.study_year || "")}" placeholder="First Year" />
          </div>

          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Emp/Ref Name</label>
            <input type="text" id="pf_emp_name" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.emp_contact_name || "")}" />
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Emp/Ref Mobile</label>
            <input type="text" id="pf_emp_mobile" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.emp_contact_mobile || "")}" />
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Company Name</label>
            <input type="text" id="pf_company" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.company_name || "")}" />
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Company Address</label>
            <input type="text" id="pf_caddress" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.company_address || "")}" />
          </div>

          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Booking Date</label>
            <input type="date" id="pf_bdate" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.booking_date || "")}" />
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Shifting Date</label>
            <input type="date" id="pf_sdate" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.shifting_date || "")}" />
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Room Number</label>
            <input type="text" id="pf_room" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(p.room_number || "")}" placeholder="101" />
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Room Type</label>
            <select id="pf_rtype" class="form-select form-select-sm glass-input">
              ${["Single", "Two sharing", "Three sharing", "Four sharing"]
                .map((opt) => `<option value="${opt}" ${p.room_type === opt ? "selected" : ""}>${opt}</option>`)
                .join("")}
            </select>
          </div>

          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Booking Amt (₹)</label>
            <input type="number" id="pf_bamt" class="form-control form-control-sm glass-input" value="${Number(p.booking_amount || 0)}" />
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Reg. Fee (₹)</label>
            <input type="number" id="pf_regfee" class="form-control form-control-sm glass-input" value="${Number(p.registration_fee || 0)}" />
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Monthly Rent (₹)</label>
            <input type="number" id="pf_rent" class="form-control form-control-sm glass-input" value="${Number(p.monthly_rent || 0)}" />
          </div>
          <div class="col-6 col-sm-3">
            <label class="form-label small fw-bold mb-1">Security (₹)</label>
            <input type="number" id="pf_sec" class="form-control form-control-sm glass-input" value="${Number(p.security_deposit || 0)}" />
          </div>

          <div class="col-12">
            <label class="form-label small fw-bold mb-1">Payment Mode</label>
            <select id="pf_pmode" class="form-select form-select-sm glass-input">
              ${["Online", "Cash", "Online & Cash"]
                .map((opt) => `<option value="${opt}" ${p.payment_mode === opt ? "selected" : ""}>${opt}</option>`)
                .join("")}
            </select>
          </div>

          ${docInputBlock("pf_doc_id", "Your ID (Image / PDF)", p.your_id_url, "studentId")}
          ${docInputBlock("pf_doc_af", "Aadhaar Card – Front", p.aadhaar_front_url, "aadhaarFront")}
          ${docInputBlock("pf_doc_ab", "Aadhaar Card – Back", p.aadhaar_back_url, "aadhaarBack")}
          ${docInputBlock("pf_doc_rcpt", "Payment Receipt", p.payment_receipt_url, "paymentReceipt")}

          <div class="col-12 mt-3">
            <button type="submit" id="saveProfileSubmitBtn" class="btn btn-glass-emerald w-100 py-2">
              <i class="bi bi-check2-circle me-1"></i>${existing ? "Update Profile & Sync PDF Backup" : "Save Profile & Sync PDF Backup"}
            </button>
          </div>
        </form>
      </div>
    `);

    document.querySelectorAll(".use-sample-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = document.getElementById(btn.dataset.target);
        if (target) target.value = window.AppConfig.SAMPLE_URLS[btn.dataset.sample] || "";
      });
    });

    document.querySelectorAll(".upload-doc-input").forEach((input) => {
      input.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const targetEl = document.getElementById(input.dataset.target);
        if (file.size > 3.5 * 1024 * 1024) {
          window.AppNotifications.showToast("File Too Large", "Please choose an Image or PDF under 3.5 MB.", "warning");
          return;
        }
        try {
          window.AppNotifications.showToast("Uploading...", `Uploading ${file.name} securely...`, "dark");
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
              folder: "resident-docs",
              base64Data,
            }),
          });
          if (targetEl) targetEl.value = res.url;
          window.AppNotifications.showToast("Uploaded!", `${file.name} attached to profile.`, "success");
        } catch (err) {
          window.AppNotifications.showToast("Upload Failed", err.message, "danger");
        }
      });
    });

    document.getElementById("profileForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = document.getElementById("saveProfileSubmitBtn");
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Saving &amp; Updating Backup...`;

      const payload = {
        ...(existing ? { id: existing.id } : {}),
        billing_month: document.getElementById("pf_month").value,
        resident_type: document.getElementById("pf_type").value,
        full_name: document.getElementById("pf_name").value.trim(),
        mobile_number: document.getElementById("pf_mobile").value.trim(),
        email: document.getElementById("pf_email").value.trim(),
        guardian_name: document.getElementById("pf_guardian").value.trim(),
        guardian_mobile: document.getElementById("pf_gmobile").value.trim(),
        home_address: document.getElementById("pf_address").value.trim(),
        college_name: document.getElementById("pf_college").value.trim(),
        course_program: document.getElementById("pf_course").value.trim(),
        study_year: document.getElementById("pf_year").value.trim(),
        emp_contact_name: document.getElementById("pf_emp_name").value.trim(),
        emp_contact_mobile: document.getElementById("pf_emp_mobile").value.trim(),
        company_name: document.getElementById("pf_company").value.trim(),
        company_address: document.getElementById("pf_caddress").value.trim(),
        booking_date: document.getElementById("pf_bdate").value || null,
        shifting_date: document.getElementById("pf_sdate").value || null,
        room_number: document.getElementById("pf_room").value.trim(),
        room_type: document.getElementById("pf_rtype").value,
        booking_amount: Number(document.getElementById("pf_bamt").value || 0),
        registration_fee: Number(document.getElementById("pf_regfee").value || 0),
        monthly_rent: Number(document.getElementById("pf_rent").value || 0),
        security_deposit: Number(document.getElementById("pf_sec").value || 0),
        payment_mode: document.getElementById("pf_pmode").value,
        your_id_url: document.getElementById("pf_doc_id").value.trim(),
        aadhaar_front_url: document.getElementById("pf_doc_af").value.trim(),
        aadhaar_back_url: document.getElementById("pf_doc_ab").value.trim(),
        payment_receipt_url: document.getElementById("pf_doc_rcpt").value.trim(),
      };

      try {
        await window.apiFetch("/api/profiles", {
          method: existing ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        });
        window.AppState.month = payload.billing_month;
        document.getElementById("monthSelect").value = payload.billing_month;

        await window.AppMain.loadDashboard();
        await window.AppExport.syncMonthlyPdfBackup(
          window.AppState.month,
          window.AppState.profiles,
          window.AppState.settings?.pg_name,
          existing ? "auto_update" : "auto_add"
        );
        window.AppModal.close();
        this.render();
        window.AppNotifications.showToast(
          existing ? "Profile Updated!" : "Profile Added!",
          "Report refreshed and Monthly PDF Backup updated automatically.",
          "success"
        );
      } catch (err) {
        window.AppNotifications.showToast("Save Error", err.message, "danger");
        btn.disabled = false;
        btn.innerHTML = `<i class="bi bi-check2-circle me-1"></i>Try Again`;
      }
    });
  },

  openBulkPasteModal() {
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h5 class="fw-bold mb-0"><i class="bi bi-table text-accent me-2"></i>Paste Rows from Excel / Google Sheets</h5>
            <div class="small text-secondary">Paste rows directly (Tab-separated columns matching your Form_Responses sheet)</div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
        </div>

        <textarea id="bulkExcelText" rows="7" class="form-control glass-input mb-2 mono-num" style="font-size:11px;" placeholder="Copy rows from Google Sheets / Excel (starting from Timestamp or Name) and paste here..."></textarea>
        <div class="small text-muted mb-3">
          Tip: You can copy rows from your Excel sheet (Columns A to AB) and paste them directly, or quick-paste <code>Name, Mobile, Room, Monthly Rent</code> comma-separated per line.
        </div>
        <button type="button" id="importExcelRowsBtn" class="btn btn-glass-emerald w-100 py-2">
          <i class="bi bi-cloud-upload-fill me-1"></i>Import into ${window.AppUtils.escapeHtml(window.AppUtils.getMonthLabel(window.AppState.month))}
        </button>
      </div>
    `);

    document.getElementById("importExcelRowsBtn")?.addEventListener("click", async () => {
      const raw = document.getElementById("bulkExcelText").value.trim();
      if (!raw) return;

      const lines = raw.split(/\r?\n/).filter((l) => l.trim());
      const profiles = [];

    const parseNum = (v) => {
      const cleaned = String(v ?? "").replace(/[₹,\s]/g, "");
      const n = Number(cleaned);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    };

      for (const line of lines) {
        if (line.includes("\t")) {
          const cols = line.split("\t");
          if (cols[0]?.toLowerCase() === "timestamp" || cols[3]?.toLowerCase() === "full name") continue;
          profiles.push({
            billing_month: window.AppState.month,
            email: cols[1] || "",
            resident_type: cols[2]?.includes("Employee") ? "Employee" : "Student",
            full_name: cols[3] || "",
            mobile_number: cols[4] || "",
            college_name: cols[5] || "",
            course_program: cols[6] || "",
            study_year: cols[7] || "",
            guardian_name: cols[8] || "",
            guardian_mobile: cols[9] || "",
            home_address: cols[10] || "",
            booking_date: cols[11] || null,
            shifting_date: cols[12] || null,
            room_number: cols[13] || "",
            room_type: cols[14] || "Three sharing",
            booking_amount: parseNum(cols[15]),
            registration_fee: parseNum(cols[16]),
            monthly_rent: parseNum(cols[17]),
            security_deposit: parseNum(cols[18]),
            payment_mode: cols[19] || "Online",
            payment_receipt_url: cols[20] || "",
            aadhaar_front_url: cols[21] || "",
            aadhaar_back_url: cols[22] || "",
            your_id_url: cols[23] || "",
            emp_contact_name: cols[24] || "",
            emp_contact_mobile: cols[25] || "",
            company_name: cols[26] || "",
            company_address: cols[27] || "",
          });
        } else {
          const parts = line.split(",").map((s) => s.trim());
          if (parts.length >= 2) {
            profiles.push({
              billing_month: window.AppState.month,
              full_name: parts[0],
              mobile_number: parts[1],
              room_number: parts[2] || "",
              monthly_rent: parseNum(parts[3]),
            });
          }
        }
      }

      if (profiles.length === 0) {
        window.AppNotifications.showToast("Nothing to Import", "No valid resident rows detected.", "warning");
        return;
      }

      try {
        const res = await window.apiFetch("/api/profiles", {
          method: "POST",
          body: JSON.stringify({ billing_month: window.AppState.month, profiles }),
        });
        await window.AppMain.loadDashboard();
        await window.AppExport.syncMonthlyPdfBackup(
          window.AppState.month,
          window.AppState.profiles,
          window.AppState.settings?.pg_name,
          "auto_add"
        );
        window.AppModal.close();
        this.render();
        window.AppNotifications.showToast("Excel Imported!", `${res.inserted} profiles imported & PDF backup updated.`, "success");
      } catch (err) {
        window.AppNotifications.showToast("Import Failed", err.message, "danger");
      }
    });
  },
};
