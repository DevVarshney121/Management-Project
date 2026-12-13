/* ==========================================================================
   MAIN APPLICATION SHELL (NAVIGATION, HEADER SETTINGS, COMING SOON MODULES)
   ========================================================================== */

window.AppModal = {
  open(htmlContent) {
    const container = document.getElementById("modalContainer");
    if (!container) return;
    container.innerHTML = `<div class="glass-modal-panel">${htmlContent}</div>`;
    container.classList.remove("d-none");

    container.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => this.close());
    });
    container.onclick = (e) => {
      if (e.target === container) this.close();
    };
  },
  close() {
    const container = document.getElementById("modalContainer");
    if (!container) return;
    container.classList.add("d-none");
    container.innerHTML = "";
  },
};

window.AppMain = {
  async init() {
    window.AppPreferences.init();
    this.initMonthDropdown();
    this.bindShellEvents();
    window.AppAuth.init();

    const ok = await window.AppAuth.checkSession();
    if (ok) {
      try {
        const savedTab = sessionStorage.getItem("elite_active_tab");
        if (savedTab && ["expenses", "showcase", "staff", "visitors", "ai", "more", "profiles", "payments", "beds"].includes(savedTab)) {
          this.switchTab(savedTab);
        }
      } catch {
        // ignore storage errors
      }
      this.hydrateCachedDashboard(window.AppState.month);
      await this.loadDashboard();
    }
  },

  initMonthDropdown() {
    const select = document.getElementById("monthSelect");
    if (!select) return;
    select.innerHTML = window.AppConfig.MONTH_OPTIONS.map(
      (m) => `<option value="${m.value}" ${m.value === window.AppState.month ? "selected" : ""}>${m.short}</option>`
    ).join("");

    select.addEventListener("change", async (e) => {
      window.AppState.month = e.target.value;
      window.AppState.vaultShowLimit = 5;
      await this.loadDashboard();
    });
  },

  bindShellEvents() {
    document.querySelectorAll(".dock-btn, .sidebar-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.switchTab(btn.dataset.tab);
      });
    });

    // Global 200 KB upload guard on all Image / PDF file inputs across every page & modal
    document.addEventListener(
      "change",
      (e) => {
        const input = e.target;
        if (!input || input.tagName !== "INPUT" || input.type !== "file") return;
        if (input.id === "restoreFileInput") return;
        const files = Array.from(input.files || []);
        for (const file of files) {
          const check = window.AppUtils.validateUploadFile(file, input, true);
          if (!check.ok) {
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
          }
        }
      },
      true
    );

    document.getElementById("bellBtn")?.addEventListener("click", () => {
      window.AppNotifications.openCenter();
    });

    document.getElementById("headerSettingsBtn")?.addEventListener("click", () => {
      this.openSettingsModal();
    });

    document.getElementById("refreshBtn")?.addEventListener("click", async () => {
      await this.loadDashboard();
      window.AppNotifications.showToast("Synced", "Latest data loaded from Supabase.", "success");
    });

    document.getElementById("expandLaptopBtn")?.addEventListener("click", () => {
      const shell = document.getElementById("appShell");
      const btn = document.getElementById("expandLaptopBtn");
      const isPhone = shell.classList.toggle("phone-preview");
      btn.innerHTML = isPhone
        ? `<i class="bi bi-arrows-angle-expand"></i>`
        : `<i class="bi bi-phone"></i>`;
      setTimeout(() => {
        if (
          window.AppState.activeTab === "profiles" &&
          window.AppState.profileViewMode === "cards" &&
          window.AppState.showProfileCharts
        ) {
          window.AppCharts.renderProfileCharts(
            window.AppState.profiles,
            window.AppState.monthlyTrends
          );
        } else if (
          window.AppState.activeTab === "payments" &&
          window.AppState.paymentViewMode === "cards" &&
          window.AppState.showPaymentCharts
        ) {
          window.AppCharts.renderPaymentCharts(
            window.AppState.payments,
            window.AppState.paymentTrends
          );
        } else if (
          window.AppState.activeTab === "expenses" &&
          window.AppState.expenseViewMode === "cards" &&
          window.AppState.showExpenseCharts
        ) {
          window.AppCharts.renderExpenseCharts(
            window.AppState.expenses,
            window.AppState.expenseTrends
          );
        }
      }, 340);
    });
  },

  switchTab(tabName) {
    window.AppState.activeTab = tabName;
    try {
      sessionStorage.setItem("elite_active_tab", tabName);
    } catch {
      // ignore
    }

    const navKey = ["profiles", "payments", "beds"].includes(tabName) ? "more" : tabName;
    document.querySelectorAll(".dock-btn, .sidebar-nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === navKey);
    });

    document.querySelectorAll(".tab-view").forEach((pane) => {
      pane.classList.toggle("d-none", pane.id !== `tab-${tabName}`);
    });

    this.renderActiveTab();
  },

  applyDashboardPayload(res) {
    if (!res) return;
    window.AppState.settings = res.settings || window.AppState.settings;
    window.AppState.profiles = res.profiles || [];
    window.AppState.monthlyTrends = res.monthlyTrends || [];
    window.AppState.expenses = res.expenses || [];
    window.AppState.expenseTrends = res.expenseTrends || [];
    window.AppState.payments = res.payments || [];
    window.AppState.paymentTrends = res.paymentTrends || [];
    window.AppState.backups = res.backups || [];
    window.AppState.notifications = res.notifications || [];
    window.AppState.visitorSummary = res.visitorSummary || window.AppState.visitorSummary;
    window.AppState.staffSummary = res.staffSummary || window.AppState.staffSummary;
    window.AppState.expiresAt = res.expiresAt || window.AppState.expiresAt;

    const headerPg = document.getElementById("headerPgName");
    if (headerPg && window.AppState.settings?.pg_name) {
      headerPg.textContent = window.AppState.settings.pg_name;
    }

    window.AppNotifications.updateUnreadBadge();
    this.renderActiveTab();
  },

  hydrateCachedDashboard(month) {
    try {
      const role = window.AppState.role || "client";
      const raw = sessionStorage.getItem(`elite_dash_v1_${month}_${role}`);
      if (!raw) {
        if (window.AppState.activeTab === "showcase" || window.AppState.activeTab === "visitors") {
          this.renderActiveTab();
        }
        return false;
      }
      const parsed = JSON.parse(raw);
      if (parsed && Date.now() - Number(parsed.ts || 0) < 30 * 60 * 1000 && parsed.data) {
        this.applyDashboardPayload(parsed.data);
        return true;
      }
    } catch {
      // ignore storage errors
    }
    return false;
  },

  async loadDashboard() {
    const month = window.AppState.month;
    const res = await window.apiFetch(
      `/api/dashboard?month=${encodeURIComponent(month)}`
    );
    this.applyDashboardPayload(res);
    try {
      const role = window.AppState.role || "client";
      sessionStorage.setItem(`elite_dash_v1_${month}_${role}`, JSON.stringify({ ts: Date.now(), data: res }));
    } catch {
      // ignore quota errors
    }
    if (window.AppShowcase?.prefetch) {
      window.AppShowcase.prefetch(month);
    }
    if (window.AppVisitors?.prefetch) {
      window.AppVisitors.prefetch(month);
    }
  },

  renderActiveTab() {
    const tab = window.AppState.activeTab;
    if (tab === "profiles") {
      window.AppProfiles.render();
    } else if (tab === "payments") {
      window.AppPayments.render();
    } else if (tab === "expenses") {
      window.AppExpenses.render();
    } else if (tab === "beds") {
      this.renderBedsTab();
    } else if (tab === "ai") {
      if (window.AppAiChat?.render) {
        window.AppAiChat.render();
      }
    } else if (tab === "showcase") {
      if (window.AppShowcase?.render) {
        window.AppShowcase.render();
      }
    } else if (tab === "visitors") {
      if (window.AppVisitors?.render) {
        window.AppVisitors.render();
      }
    } else if (tab === "staff") {
      if (window.AppStaff?.render) {
        window.AppStaff.render();
      }
    } else if (tab === "more") {
      this.renderMoreTab();
    }
  },

  renderComingSoon(elementId, title, badgeText, iconClass, bullets) {
    const el = document.getElementById(elementId);
    if (!el) return;

    el.innerHTML = `
      <div class="glass-card p-4 text-center mt-2">
        <div class="mx-auto mb-3 glass-inset d-flex align-items-center justify-content-center" style="width:72px;height:72px;border-radius:24px;">
          <i class="bi ${iconClass} fs-1 text-accent"></i>
        </div>
        <span class="pill-badge pill-amber mb-2">${window.AppUtils.escapeHtml(badgeText)}</span>
        <h4 class="fw-bold mb-2">${window.AppUtils.escapeHtml(title)}</h4>
        <p class="small text-secondary mb-3">
          Phase 1 (<strong>Login + Resident Profiles</strong>) is active now. Next modules will unlock step-by-step!
        </p>
        <div class="glass-inset p-3 text-start mb-3">
          ${bullets
            .map(
              (b) => `<div class="d-flex align-items-start gap-2 mb-1 small"><i class="bi bi-check-circle-fill text-accent mt-1"></i><span>${window.AppUtils.escapeHtml(b)}</span></div>`
            )
            .join("")}
        </div>
        <button type="button" class="btn btn-glass-dark btn-sm px-4 py-2 back-to-profiles-btn">
          <i class="bi bi-arrow-left me-1"></i>Back to Profiles
        </button>
      </div>
    `;

    el.querySelector(".back-to-profiles-btn")?.addEventListener("click", () => {
      this.switchTab("profiles");
    });
  },

  buildSettingsHtml(isInsideModal = false) {
    const isAdmin = window.AppState.role === "admin";
    const s = window.AppState.settings || {};
    const curTheme = window.AppPreferences.theme;
    const soundOn = window.AppPreferences.soundEnabled;

    return `
      <!-- Theme & Sound Settings (Available to Both) -->
      <div class="glass-card p-3 mb-3">
        <div class="fw-bold small mb-2"><i class="bi bi-palette-fill text-accent me-1"></i>App Theme (3 Styles)</div>
        <div class="row g-2 mb-3">
          <div class="col-4">
            <button type="button" class="theme-option-btn w-100 ${curTheme === "emerald" ? "active" : ""}" data-theme-pick="emerald">
              <div class="theme-swatch-dot" style="background:linear-gradient(135deg,#0f8a5f,#e9e5da);"></div>
              <div class="fw-bold" style="font-size:11px;">Emerald</div>
              <div class="text-muted" style="font-size:9px;">Glass Ivory</div>
            </button>
          </div>
          <div class="col-4">
            <button type="button" class="theme-option-btn w-100 ${curTheme === "blue" ? "active" : ""}" data-theme-pick="blue">
              <div class="theme-swatch-dot" style="background:linear-gradient(135deg,#2563eb,#dbeafe);"></div>
              <div class="fw-bold" style="font-size:11px;">Ocean Blue</div>
              <div class="text-muted" style="font-size:9px;">Ice Blue</div>
            </button>
          </div>
          <div class="col-4">
            <button type="button" class="theme-option-btn w-100 ${curTheme === "bw" ? "active" : ""}" data-theme-pick="bw">
              <div class="theme-swatch-dot" style="background:linear-gradient(135deg,#050914 50%,#2563eb 50%);"></div>
              <div class="fw-bold" style="font-size:11px;">Black &amp; Blue</div>
              <div class="text-muted" style="font-size:9px;">Midnight Glass</div>
            </button>
          </div>
        </div>

        <div class="glass-inset p-2 px-3 d-flex align-items-center justify-content-between">
          <div>
            <div class="fw-bold small"><i class="bi bi-volume-up-fill text-accent me-1"></i>Button Click Sound</div>
            <div class="text-muted" style="font-size:11px;">Play a gentle tap sound on button clicks</div>
          </div>
          <div class="form-check form-switch m-0">
            <input class="form-check-input click-sound-switch" type="checkbox" role="switch" style="width:44px;height:24px;cursor:pointer;" ${soundOn ? "checked" : ""} />
          </div>
        </div>
      </div>

      ${
        isAdmin
          ? `
          <!-- Dedicated Card: Supabase Free Storage & Database Usage -->
          <div id="settingsStorageCard" class="glass-card p-3 mb-3">
            <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-2">
              <div>
                <div class="fw-bold small"><i class="bi bi-hdd-stack-fill text-accent me-1"></i>Supabase Free Storage &amp; Database</div>
                <div class="text-muted" style="font-size:11px;">Live free-tier quota tracker (1 GB File Storage &amp; 500 MB Database)</div>
              </div>
              <div class="d-flex align-items-center gap-1">
                <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1 refresh-storage-settings-btn" style="font-size:11px;" title="Refresh live Supabase storage">
                  <i class="bi bi-arrow-clockwise me-1"></i>Refresh
                </button>
                <button type="button" class="btn btn-glass-dark btn-sm px-2 py-1 open-ai-files-from-settings-btn" style="font-size:11px;">
                  <i class="bi bi-folder2-open me-1"></i>AI Files
                </button>
              </div>
            </div>
            <div class="settings-storage-body glass-inset p-2 small text-secondary">
              <span class="spinner-border spinner-border-sm me-1"></span>Checking Supabase free storage quota...
            </div>
          </div>

          <div class="glass-card p-3 mb-3">
            <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
              <div>
                <div class="fw-bold small"><i class="bi bi-cloud-check-fill text-accent me-1"></i>Full Backup &amp; Recovery Center</div>
                <div class="text-muted" style="font-size:11px;">Download ZIP (JSON + Excel + Photos + PDFs), Restore, or Google Sheet Sync</div>
              </div>
              <button type="button" class="btn btn-glass-emerald btn-sm px-3 py-2 open-backup-center-settings-btn">
                <i class="bi bi-file-earmark-zip-fill me-1"></i>Open Backup Center
              </button>
            </div>
          </div>

          <div class="glass-card p-3 mb-3">
            <h6 class="fw-bold mb-2"><i class="bi bi-sliders text-accent me-1"></i>Important PG, AI &amp; Security Settings</h6>
            <form class="settings-admin-form row g-2">
              <div class="col-12">
                <label class="form-label small fw-bold mb-1">Hostel / PG Name</label>
                <input type="text" name="pg_name" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(s.pg_name || "The Elite Stay PG")}" />
              </div>
              <div class="col-12 col-sm-6">
                <label class="form-label small fw-bold mb-1">Admin WhatsApp &amp; OTP Number</label>
                <input type="text" name="owner_phone" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(s.owner_phone || "918006234586")}" />
              </div>
              <div class="col-12 col-sm-6">
                <label class="form-label small fw-bold mb-1">Client WhatsApp Number</label>
                <input type="text" name="client_phone" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(s.client_phone || "")}" placeholder="e.g. 9198XXXXXXXX" />
              </div>
              <div class="col-12 col-sm-6">
                <label class="form-label small fw-bold mb-1">WhatsApp Launch Mode</label>
                <select name="whatsapp_mode" class="form-select form-select-sm glass-input">
                  <option value="web" ${s.whatsapp_mode !== "desktop" ? "selected" : ""}>WhatsApp Web / Mobile App (wa.me)</option>
                  <option value="desktop" ${s.whatsapp_mode === "desktop" ? "selected" : ""}>WhatsApp Desktop App</option>
                </select>
              </div>
              <div class="col-12 col-sm-6">
                <label class="form-label small fw-bold mb-1">AI Storage Delete Policy</label>
                <select name="ai_storage_retention" class="form-select form-select-sm glass-input">
                  <option value="immediate" ${s.ai_storage_retention !== "trash_7d" ? "selected" : ""}>Immediate Delete (Frees Space Instantly)</option>
                  <option value="trash_7d" ${s.ai_storage_retention === "trash_7d" ? "selected" : ""}>Soft Trash (Keep in Trash until Purged)</option>
                </select>
              </div>
              <div class="col-12 col-sm-6">
                <label class="form-label small fw-bold mb-1">
                  EliteMind AI Provider
                  <span class="badge ${s.ai_configured ? "bg-success" : "bg-secondary"} ms-1" style="font-size:9px;">${s.ai_configured ? "Connected" : "Built-in DB"}</span>
                </label>
                <select name="ai_provider" class="form-select form-select-sm glass-input">
                  <option value="auto" ${!s.ai_provider || s.ai_provider === "auto" ? "selected" : ""}>Auto Detect (Gemini / Groq / OpenAI)</option>
                  <option value="gemini" ${s.ai_provider === "gemini" ? "selected" : ""}>Google Gemini (Free Tier)</option>
                  <option value="groq" ${s.ai_provider === "groq" ? "selected" : ""}>Groq Cloud (Free Tier)</option>
                  <option value="openai" ${s.ai_provider === "openai" ? "selected" : ""}>OpenAI</option>
                  <option value="builtin" ${s.ai_provider === "builtin" ? "selected" : ""}>Built-in Analytics Only</option>
                </select>
              </div>
              <div class="col-12 col-sm-6">
                <label class="form-label small fw-bold mb-1">AI API Key (Optional Free Key)</label>
                <input type="password" name="ai_api_key" class="form-control form-control-sm glass-input" placeholder="${s.ai_configured ? "Saved securely (leave blank to keep)" : "Paste Gemini AIza... or Groq gsk_... key"}" />
              </div>
              <div class="col-12 col-sm-6">
                <label class="form-label small fw-bold mb-1">New Admin Password</label>
                <input type="password" name="new_admin_password" class="form-control form-control-sm glass-input" placeholder="Leave blank to keep" />
              </div>
              <div class="col-12 col-sm-6">
                <label class="form-label small fw-bold mb-1">New Client Password</label>
                <input type="password" name="new_client_password" class="form-control form-control-sm glass-input" placeholder="Leave blank to keep" />
              </div>
              <div class="col-12 mt-2">
                <button type="submit" class="btn btn-glass-emerald w-100 py-2">
                  <i class="bi bi-check2-circle me-1"></i>Save Important Settings
                </button>
              </div>
            </form>
          </div>
        `
          : ""
      }

      <div class="glass-card p-3">
        <div class="d-flex align-items-center justify-content-between gap-2">
          <div>
            <div class="fw-bold small">Security Lock</div>
            <div class="text-muted" style="font-size:11px;">Lock the portal anytime or automatically after 15 mins</div>
          </div>
          <button type="button" class="btn btn-glass-dark btn-sm px-3 py-2 trigger-lock-btn">
            <i class="bi bi-lock-fill me-1"></i>Lock Now
          </button>
        </div>
      </div>
    `;
  },

  bindSettingsEvents(rootEl, isModal = false) {
    rootEl.querySelectorAll("[data-theme-pick]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AppPreferences.setTheme(btn.dataset.themePick, true);
        rootEl.querySelectorAll("[data-theme-pick]").forEach((b) => {
          b.classList.toggle("active", b.dataset.themePick === btn.dataset.themePick);
        });
        window.AppNotifications.showToast("Theme Updated", `Applied ${btn.querySelector(".fw-bold")?.textContent || "new"} theme.`, "success");
      });
    });

    rootEl.querySelectorAll(".click-sound-switch").forEach((sw) => {
      sw.addEventListener("change", () => {
        window.AppPreferences.setSoundEnabled(sw.checked);
        window.AppNotifications.showToast(
          sw.checked ? "Click Sound ON" : "Click Sound OFF",
          sw.checked ? "Button tap sound enabled." : "Button tap sound muted.",
          "dark"
        );
      });
    });

    rootEl.querySelectorAll(".open-backup-center-settings-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AppBackupCenter.openModal();
      });
    });

    rootEl.querySelectorAll(".trigger-lock-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AppAuth.logoutManual();
      });
    });

    const renderStorageBox = async () => {
      const box = rootEl.querySelector(".settings-storage-body");
      if (!box || window.AppState.role !== "admin") return;
      box.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Checking live Supabase free storage...`;
      try {
        const res = await window.apiFetch("/api/storage");
        const fs = res.storageStats?.fileStorage;
        const db = res.storageStats?.databaseStorage;
        if (!fs || !db) throw new Error("Storage metrics unavailable");
        const fileBarColor = fs.usedPercent > 80 ? "bg-danger" : fs.usedPercent > 50 ? "bg-warning" : "bg-success";
        const dbBarColor = db.usedPercent > 80 ? "bg-danger" : db.usedPercent > 50 ? "bg-warning" : "bg-primary";
        const folderHtml = (fs.folders || [])
          .map(
            (f) =>
              `<span class="pill-badge pill-indigo" style="font-size:10px;padding:2px 7px;">${window.AppUtils.escapeHtml(f.folder)}: ${f.files} (${(Number(f.bytes || 0) / (1024 * 1024)).toFixed(2)} MB)</span>`
          )
          .join("");
        box.innerHTML = `
          <div class="mb-2">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <span class="fw-bold text-dark" style="font-size:11px;">File Storage (Free Plan: 1,024 MB / 1 GB)</span>
              <span class="mono-num fw-bold text-accent" style="font-size:11px;">${fs.freeMb} MB Free Bacha Hai</span>
            </div>
            <div class="progress rounded-pill mb-1" style="height:8px;background:rgba(15,23,42,0.08);">
              <div class="progress-bar ${fileBarColor}" style="width:${Math.max(2, fs.usedPercent)}%"></div>
            </div>
            <div class="text-muted" style="font-size:10px;">
              Used: <strong>${fs.usedMb} MB</strong> (${fs.usedPercent}%) • Files: <strong>${fs.totalFiles}</strong> • Remaining: <strong>${fs.freeMb} MB</strong>
            </div>
            ${folderHtml ? `<div class="d-flex flex-wrap gap-1 mt-1">${folderHtml}</div>` : ""}
          </div>
          <div class="pt-2 border-top border-secondary-subtle">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <span class="fw-bold text-dark" style="font-size:11px;">Postgres Database (Free Plan: 500 MB)</span>
              <span class="mono-num fw-bold text-primary" style="font-size:11px;">${db.freeMb} MB Free Bacha Hai</span>
            </div>
            <div class="progress rounded-pill mb-1" style="height:8px;background:rgba(15,23,42,0.08);">
              <div class="progress-bar ${dbBarColor}" style="width:${Math.max(2, db.usedPercent)}%"></div>
            </div>
            <div class="text-muted" style="font-size:10px;">
              Used: <strong>${db.usedMb} MB</strong> (${db.usedPercent}%) • Remaining: <strong>${db.freeMb} MB</strong>
            </div>
          </div>
        `;
      } catch (err) {
        box.innerHTML = `<span class="text-danger">${window.AppUtils.escapeHtml(err.message)}</span>`;
      }
    };

    if (window.AppState.role === "admin") {
      renderStorageBox();
      rootEl.querySelectorAll(".refresh-storage-settings-btn").forEach((b) => {
        b.addEventListener("click", () => renderStorageBox());
      });
      rootEl.querySelectorAll(".open-ai-files-from-settings-btn").forEach((b) => {
        b.addEventListener("click", async () => {
          this.switchTab("ai");
          await window.AppAiChat?.refreshLiveData?.(true);
          window.AppAiChat?.openStorageReportsModal?.();
        });
      });
    }

    rootEl.querySelectorAll(".settings-admin-form").forEach((form) => {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        try {
          const res = await window.apiFetch("/api/settings", {
            method: "PATCH",
            body: JSON.stringify({
              pg_name: String(fd.get("pg_name") || "").trim(),
              owner_phone: String(fd.get("owner_phone") || "").trim(),
              client_phone: String(fd.get("client_phone") || "").trim(),
              whatsapp_mode: String(fd.get("whatsapp_mode") || "web"),
              ai_storage_retention: String(fd.get("ai_storage_retention") || "immediate"),
              ai_provider: String(fd.get("ai_provider") || "auto"),
              ai_api_key: String(fd.get("ai_api_key") || "").trim() || undefined,
              new_admin_password: String(fd.get("new_admin_password") || "").trim() || undefined,
              new_client_password: String(fd.get("new_client_password") || "").trim() || undefined,
            }),
          });
          window.AppState.settings = res.settings;
          document.getElementById("headerPgName").textContent = res.settings.pg_name;
          window.AppNotifications.showToast("Settings Saved!", "Configuration & AI settings updated in Supabase.", "success");
          if (isModal) window.AppModal.close();
          else this.renderMoreTab();
        } catch (err) {
          window.AppNotifications.showToast("Settings Error", err.message, "danger");
        }
      });
    });
  },

  openSettingsModal() {
    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h5 class="fw-bold mb-0"><i class="bi bi-gear-fill text-accent me-2"></i>Portal Settings</h5>
            <div class="small text-secondary">Themes, Sound Effects &amp; Configuration</div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1">
            <i class="bi bi-x-lg"></i>
          </button>
        </div>
        <div id="settingsModalBody">
          ${this.buildSettingsHtml(true)}
        </div>
      </div>
    `);
    this.bindSettingsEvents(document.getElementById("settingsModalBody"), true);
  },

  getRoomBedSummary() {
    const profiles = window.AppState.profiles || [];
    const capForType = (rt) => {
      const s = String(rt || "").toLowerCase();
      if (s.includes("single") || s.includes("one")) return 1;
      if (s.includes("two") || s.includes("double")) return 2;
      if (s.includes("four")) return 4;
      return 3;
    };

    const roomMap = new Map();
    for (const p of profiles) {
      const rNo = String(p.room_number || "").trim() || "Unassigned";
      const rt = String(p.room_type || "Three sharing").trim() || "Three sharing";
      if (!roomMap.has(rNo)) {
        roomMap.set(rNo, { roomNumber: rNo, roomType: rt, capacity: capForType(rt), occupants: [] });
      }
      const entry = roomMap.get(rNo);
      entry.occupants.push(p);
      entry.capacity = Math.max(entry.capacity, entry.occupants.length);
    }

    const rooms = Array.from(roomMap.values()).sort((a, b) =>
      String(a.roomNumber).localeCompare(String(b.roomNumber), undefined, { numeric: true, sensitivity: "base" })
    );
    const totalBeds = rooms.reduce((s, r) => s + r.capacity, 0);
    const occupiedBeds = rooms.reduce((s, r) => s + r.occupants.length, 0);
    const emptyBeds = Math.max(0, totalBeds - occupiedBeds);
    const occupancyPct = totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0;

    return { rooms, totalRooms: rooms.length, totalBeds, occupiedBeds, emptyBeds, occupancyPct };
  },

  renderBedsTab() {
    const el = document.getElementById("tab-beds");
    if (!el) return;

    const month = window.AppState.month || "2026-12";
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const shortMonth = window.AppConfig?.MONTH_OPTIONS?.find((m) => m.value === month)?.short || monthLabel;
    const bf = window.AppState.bedFilters || { search: "", status: "all", roomType: "all" };
    const summary = this.getRoomBedSummary();
    const q = String(bf.search || "").trim().toLowerCase();

    const filteredRooms = summary.rooms.filter((r) => {
      const isFull = r.occupants.length >= r.capacity;
      if (bf.status === "available" && isFull) return false;
      if (bf.status === "full" && !isFull) return false;
      if (bf.roomType !== "all" && r.roomType !== bf.roomType) return false;
      if (q) {
        const occNames = r.occupants.map((o) => `${o.full_name} ${o.mobile_number}`).join(" ");
        const hay = `${r.roomNumber} ${r.roomType} ${occNames}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const showFilters = Boolean(window.AppState.showBedFilters);
    const hasExtraFilter = bf.roomType !== "all";

    el.innerHTML = `
      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-2">
          <div class="d-flex align-items-center gap-2" style="min-width:0;">
            <button type="button" id="bedsBackToMoreBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
              <i class="bi bi-arrow-left"></i>
            </button>
            <h2 class="h6 fw-bold mb-0 text-truncate"><i class="bi bi-door-open-fill text-accent me-1"></i>Beds &amp; Rooms</h2>
            <span class="pill-badge pill-emerald" style="font-size:10px;padding:2px 7px;">${window.AppUtils.escapeHtml(shortMonth)}</span>
          </div>
          <button type="button" id="bedsOpenProfilesBtn" class="btn btn-glass-soft btn-sm px-2 py-1 flex-shrink-0" style="font-size:11px;">
            <i class="bi bi-people-fill text-accent me-1"></i>Profiles
          </button>
        </div>
      </div>

      <div class="glass-card p-2 px-3 mb-2 d-flex align-items-center justify-content-between gap-2 flex-wrap" style="font-size:11px;">
        <div>
          <span class="text-secondary">Rooms:</span> <strong>${summary.totalRooms}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Beds:</span> <strong>${summary.totalBeds}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Occupied:</span> <strong class="text-accent">${summary.occupiedBeds}</strong>
          <span class="text-muted mx-1">•</span>
          <span class="text-secondary">Empty:</span> <strong class="text-primary">${summary.emptyBeds}</strong>
        </div>
        <span class="text-secondary fw-bold" style="font-size:10.5px;">${summary.occupancyPct}% Occupied</span>
      </div>

      <div class="glass-card p-2 px-3 mb-2">
        <div class="d-flex align-items-center justify-content-between gap-1 flex-wrap">
          <div class="view-mode-switch flex-wrap">
            ${[
              ["all", `All (${summary.totalRooms})`],
              ["available", "Empty Slots"],
              ["full", "Full"],
            ]
              .map(
                ([val, lbl]) => `
              <button type="button" class="view-mode-btn bed-status-pill ${bf.status === val ? "active" : ""}" data-status="${val}" style="font-size:10.5px;padding:3px 8px;">${lbl}</button>
            `
              )
              .join("")}
          </div>
          <div class="d-flex align-items-center gap-1">
            <button type="button" id="bedsToggleFiltersBtn" class="btn ${showFilters || hasExtraFilter ? "btn-glass-dark" : "btn-glass-soft"} btn-sm px-2 py-0" style="font-size:10.5px;min-height:26px;">
              <i class="bi bi-funnel-fill me-1"></i>Filters${hasExtraFilter ? " •" : ""}
            </button>
            <button type="button" id="bedsResetFiltersBtn" class="btn btn-glass-soft btn-sm px-2 py-0" style="font-size:10.5px;min-height:26px;" title="Reset">
              <i class="bi bi-arrow-counterclockwise"></i>
            </button>
          </div>
        </div>

        <div class="input-group input-group-sm mt-2">
          <span class="input-group-text glass-input border-end-0"><i class="bi bi-search"></i></span>
          <input type="text" id="bedSearchInput" class="form-control glass-input border-start-0" style="min-height:30px;font-size:0.78rem;" value="${window.AppUtils.escapeHtml(bf.search || "")}" placeholder="Search room number, resident name..." />
        </div>

        ${
          showFilters
            ? `<div class="showcase-filter-grid mt-2 pt-2 border-top border-secondary-subtle">
                <div>
                  <label class="form-label mb-0 text-secondary fw-semibold" style="font-size:9.5px;" for="bedRoomTypeSelect">Sharing</label>
                  <select id="bedRoomTypeSelect" class="form-select form-select-sm glass-input">
                    <option value="all" ${bf.roomType === "all" ? "selected" : ""}>All Types</option>
                    <option value="Single" ${bf.roomType === "Single" ? "selected" : ""}>Single</option>
                    <option value="Two sharing" ${bf.roomType === "Two sharing" ? "selected" : ""}>Two sharing</option>
                    <option value="Three sharing" ${bf.roomType === "Three sharing" ? "selected" : ""}>Three sharing</option>
                    <option value="Four sharing" ${bf.roomType === "Four sharing" ? "selected" : ""}>Four sharing</option>
                  </select>
                </div>
              </div>`
            : ""
        }
      </div>

      ${
        filteredRooms.length === 0
          ? `<div class="glass-card p-4 text-center">
              <i class="bi bi-door-open fs-1 text-secondary opacity-50"></i>
              <h6 class="fw-bold mt-2 mb-1">No Rooms Found for ${window.AppUtils.escapeHtml(monthLabel)}</h6>
              <p class="small text-secondary mb-0">Try resetting filters or add resident room assignments in Profiles.</p>
            </div>`
          : `<div class="profiles-grid">
              ${filteredRooms
                .map((r) => {
                  const empty = Math.max(0, r.capacity - r.occupants.length);
                  const bedIcons =
                    Array.from({ length: r.occupants.length }, () => `<i class="bi bi-person-fill-check text-accent"></i>`).join("") +
                    Array.from({ length: empty }, () => `<i class="bi bi-door-open text-muted opacity-50"></i>`).join("");
                  return `
                    <div class="glass-card p-3">
                      <div class="d-flex align-items-center justify-content-between gap-2 mb-2">
                        <div>
                          <div class="fw-bold">Room ${window.AppUtils.escapeHtml(r.roomNumber)}</div>
                          <div class="text-muted" style="font-size:11px;">${window.AppUtils.escapeHtml(r.roomType)}</div>
                        </div>
                        <span class="pill-badge ${empty > 0 ? "pill-amber" : "pill-emerald"}" style="font-size:10px;">
                          ${r.occupants.length}/${r.capacity} Beds${empty > 0 ? ` • ${empty} Empty` : " • Full"}
                        </span>
                      </div>
                      <div class="d-flex align-items-center gap-2 mb-2 fs-6">${bedIcons}</div>
                      <div class="d-flex flex-wrap gap-1">
                        ${r.occupants
                          .map(
                            (o) => `<button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 bed-occ-btn" data-prof-id="${o.id}" style="font-size:11px;">${window.AppUtils.escapeHtml(o.full_name)}</button>`
                          )
                          .join("")}
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>`
      }
    `;

    document.getElementById("bedsBackToMoreBtn")?.addEventListener("click", () => this.switchTab("more"));
    document.getElementById("bedsOpenProfilesBtn")?.addEventListener("click", () => this.switchTab("profiles"));
    document.querySelectorAll(".bed-status-pill").forEach((b) => {
      b.addEventListener("click", () => {
        window.AppState.bedFilters.status = b.dataset.status || "all";
        this.renderBedsTab();
      });
    });
    document.getElementById("bedsToggleFiltersBtn")?.addEventListener("click", () => {
      window.AppState.showBedFilters = !window.AppState.showBedFilters;
      this.renderBedsTab();
    });
    document.getElementById("bedsResetFiltersBtn")?.addEventListener("click", () => {
      window.AppState.bedFilters = { search: "", status: "all", roomType: "all" };
      this.renderBedsTab();
    });
    document.getElementById("bedSearchInput")?.addEventListener("input", (e) => {
      window.AppState.bedFilters.search = e.target.value;
      const pos = e.target.selectionStart || 0;
      this.renderBedsTab();
      const next = document.getElementById("bedSearchInput");
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    });
    document.getElementById("bedRoomTypeSelect")?.addEventListener("change", (e) => {
      window.AppState.bedFilters.roomType = e.target.value || "all";
      this.renderBedsTab();
    });
    document.querySelectorAll(".bed-occ-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const p = (window.AppState.profiles || []).find((x) => x.id === Number(b.dataset.profId));
        if (p && window.AppProfiles?.openDetailModal) window.AppProfiles.openDetailModal(p);
      });
    });
  },

  renderMoreTab() {
    const el = document.getElementById("tab-more");
    if (!el) return;
    const monthLabel = window.AppUtils.getMonthLabel(window.AppState.month);
    const profiles = window.AppState.profiles || [];
    const payments = window.AppState.payments || [];
    const paySum = window.AppExport?.summarizePayments ? window.AppExport.summarizePayments(payments) : { totalCollected: 0, totalBalance: 0, paidCount: 0, partialCount: 0, unpaidCount: 0 };
    const totalProfileRent = profiles.reduce((s, p) => s + Number(p.monthly_rent || 0), 0);
    const bedSum = this.getRoomBedSummary();

    el.innerHTML = `
      <div class="glass-card p-2 px-3 mb-3">
        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
          <div class="d-flex align-items-center gap-2">
            <h5 class="h6 fw-bold mb-0"><i class="bi bi-grid-1x2-fill text-accent me-1"></i>More</h5>
            <span class="pill-badge pill-emerald" style="font-size:10px;padding:2px 8px;">${window.AppUtils.escapeHtml(monthLabel)}</span>
          </div>
          <span class="text-secondary small fw-semibold" style="font-size:11px;">Profile • Payment • Bed</span>
        </div>
      </div>

      <div class="more-cards-grid">
        <!-- 1. Resident Profiles -->
        <div class="glass-card glass-card-hover p-3 h-100 d-flex flex-column justify-content-between" style="cursor:pointer;" data-more-tab="profiles">
          <div>
            <div class="d-flex align-items-start justify-content-between mb-2">
              <div class="glass-inset d-flex align-items-center justify-content-center" style="width:44px;height:44px;border-radius:14px;">
                <i class="bi bi-people-fill fs-5 text-accent"></i>
              </div>
              <span class="pill-badge pill-emerald">${profiles.length} Active</span>
            </div>
            <h5 class="fw-bold mb-1">Profile</h5>
            <p class="small text-secondary mb-2">
              Resident profiles, ID/Aadhaar docs &amp; monthly rent details for ${window.AppUtils.escapeHtml(monthLabel)}.
            </p>
          </div>
          <div class="d-flex align-items-center gap-3 small fw-bold text-accent pt-2 border-top border-secondary-subtle">
            <span>Residents: ${profiles.length}</span>
            <span class="mono-num">Rent: ${window.AppUtils.formatRs(totalProfileRent)}</span>
          </div>
        </div>

        <!-- 2. Payments & Rent -->
        <div class="glass-card glass-card-hover p-3 h-100 d-flex flex-column justify-content-between" style="cursor:pointer;" data-more-tab="payments">
          <div>
            <div class="d-flex align-items-start justify-content-between mb-2">
              <div class="glass-inset d-flex align-items-center justify-content-center" style="width:44px;height:44px;border-radius:14px;">
                <i class="bi bi-wallet2 fs-5 text-accent"></i>
              </div>
              <span class="pill-badge ${(paySum.partialCount + paySum.unpaidCount) > 0 ? "pill-amber" : "pill-emerald"}">${paySum.paidCount} Paid • ${paySum.partialCount + paySum.unpaidCount} Due</span>
            </div>
            <h5 class="fw-bold mb-1">Payment</h5>
            <p class="small text-secondary mb-2">
              Rent records, 1-click Email &amp; WhatsApp reminders, bills &amp; receipts for ${window.AppUtils.escapeHtml(monthLabel)}.
            </p>
          </div>
          <div class="d-flex align-items-center gap-3 small fw-bold text-accent pt-2 border-top border-secondary-subtle">
            <span class="mono-num">Collected: ${window.AppUtils.formatRs(paySum.totalCollected)}</span>
            <span class="mono-num ${(paySum.totalBalance > 0 ? "text-danger" : "")}">Due: ${window.AppUtils.formatRs(paySum.totalBalance)}</span>
          </div>
        </div>

        <!-- 3. Beds & Rooms Occupancy -->
        <div class="glass-card glass-card-hover p-3 h-100 d-flex flex-column justify-content-between" style="cursor:pointer;" data-more-tab="beds">
          <div>
            <div class="d-flex align-items-start justify-content-between mb-2">
              <div class="glass-inset d-flex align-items-center justify-content-center" style="width:44px;height:44px;border-radius:14px;">
                <i class="bi bi-door-open-fill fs-5 text-primary"></i>
              </div>
              <span class="pill-badge pill-indigo">${bedSum.occupancyPct}% Occupied</span>
            </div>
            <h5 class="fw-bold mb-1">Bed</h5>
            <p class="small text-secondary mb-2">
              Room-wise &amp; sharing-wise occupied and empty beds for ${window.AppUtils.escapeHtml(monthLabel)}.
            </p>
          </div>
          <div class="d-flex align-items-center gap-3 small fw-bold text-primary pt-2 border-top border-secondary-subtle">
            <span>Rooms: ${bedSum.totalRooms}</span>
            <span>Occupied: ${bedSum.occupiedBeds}/${bedSum.totalBeds}</span>
            <span>Empty: ${bedSum.emptyBeds}</span>
          </div>
        </div>

        <!-- 4. EliteMind AI Assistant -->
        <div class="glass-card glass-card-hover p-3 h-100 d-flex flex-column justify-content-between" style="cursor:pointer;" data-more-tab="ai">
          <div>
            <div class="d-flex align-items-start justify-content-between mb-2">
              <div class="glass-inset d-flex align-items-center justify-content-center" style="width:44px;height:44px;border-radius:14px;">
                <i class="bi bi-stars fs-5 text-accent"></i>
              </div>
              <span class="pill-badge pill-emerald">AI Live</span>
            </div>
            <h5 class="fw-bold mb-1">EliteMind AI</h5>
            <p class="small text-secondary mb-2">
              Ask PG data questions, forecasts &amp; generate PDF or chart reports.
            </p>
          </div>
          <div class="d-flex align-items-center gap-3 small fw-bold text-accent pt-2 border-top border-secondary-subtle">
            <span>Open AI Chat</span>
          </div>
        </div>
      </div>
    `;

    el.querySelectorAll("[data-more-tab]").forEach((card) => {
      card.addEventListener("click", () => this.switchTab(card.dataset.moreTab));
    });
  },
};

document.addEventListener("DOMContentLoaded", () => {
  window.AppMain.init();
});
