/* ==========================================================================
   MAIN APPLICATION SHELL (NAVIGATION, COMING SOON MODULES, SETTINGS)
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
    this.initMonthDropdown();
    this.bindShellEvents();
    window.AppAuth.init();

    const ok = await window.AppAuth.checkSession();
    if (ok) {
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
      await this.loadDashboard();
    });
  },

  bindShellEvents() {
    // Bottom Dock Tab Switching
    document.querySelectorAll(".dock-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.tab;
        this.switchTab(tab);
      });
    });

    // Bell Notification Center
    document.getElementById("bellBtn")?.addEventListener("click", () => {
      window.AppNotifications.openCenter();
    });

    // Refresh
    document.getElementById("refreshBtn")?.addEventListener("click", async () => {
      await this.loadDashboard();
      window.AppNotifications.showToast("Synced", "Latest data loaded from Supabase.", "success");
    });

    // Expand Laptop / Phone Preview Toggle
    document.getElementById("expandLaptopBtn")?.addEventListener("click", () => {
      const shell = document.getElementById("appShell");
      const btn = document.getElementById("expandLaptopBtn");
      const expanded = shell.classList.toggle("laptop-expanded");
      btn.innerHTML = expanded
        ? `<i class="bi bi-phone"></i>`
        : `<i class="bi bi-arrows-angle-expand"></i>`;
      setTimeout(() => {
        if (window.AppState.activeTab === "profiles") {
          window.AppCharts.renderProfileCharts(
            window.AppState.profiles,
            window.AppState.monthlyTrends
          );
        }
      }, 340);
    });
  },

  switchTab(tabName) {
    window.AppState.activeTab = tabName;

    document.querySelectorAll(".dock-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tabName);
    });

    document.querySelectorAll(".tab-view").forEach((pane) => {
      pane.classList.toggle("d-none", pane.id !== `tab-${tabName}`);
    });

    this.renderActiveTab();
  },

  async loadDashboard() {
    const res = await window.apiFetch(
      `/api/dashboard?month=${encodeURIComponent(window.AppState.month)}`
    );
    window.AppState.settings = res.settings || window.AppState.settings;
    window.AppState.profiles = res.profiles || [];
    window.AppState.monthlyTrends = res.monthlyTrends || [];
    window.AppState.backups = res.backups || [];
    window.AppState.notifications = res.notifications || [];
    window.AppState.expiresAt = res.expiresAt || window.AppState.expiresAt;

    const headerPg = document.getElementById("headerPgName");
    if (headerPg && window.AppState.settings?.pg_name) {
      headerPg.textContent = window.AppState.settings.pg_name;
    }

    window.AppNotifications.updateUnreadBadge();
    this.renderActiveTab();
  },

  renderActiveTab() {
    const tab = window.AppState.activeTab;
    if (tab === "profiles") {
      window.AppProfiles.render();
    } else if (tab === "payments") {
      this.renderComingSoon(
        "tab-payments",
        "Monthly Payment Management",
        "Phase 2 (Coming Soon)",
        "bi-wallet2",
        [
          "Monthly Paid vs Pending rent tracker for every student",
          "One-tap WhatsApp Fee Reminder & Payment Thanks messages",
          "Client View shows clear Paid/Unpaid summary & charts",
          "Automatic Monthly Payment PDF Safety Backup",
        ]
      );
    } else if (tab === "expenses") {
      this.renderComingSoon(
        "tab-expenses",
        "Hostel Expense & Profit Analytics",
        "Phase 3 (Coming Soon)",
        "bi-receipt-cutoff",
        [
          "Track daily & monthly PG expenses (ration, electricity, salaries, repairs)",
          "Weekly & category-wise spending charts",
          "Net Rent Collection vs Total Expense mathematical reports",
        ]
      );
    } else if (tab === "beds") {
      this.renderComingSoon(
        "tab-beds",
        "Floor, Room & Bed Allocation",
        "Phase 4 (Coming Soon)",
        "bi-door-open-fill",
        [
          "Visual map of every floor, room, occupied bed, and empty bed",
          "Track student bed/room transfers with history logs",
          "Real-time occupancy percentage charts",
        ]
      );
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
          <i class="bi ${iconClass} fs-1 text-success"></i>
        </div>
        <span class="pill-badge pill-amber mb-2">${window.AppUtils.escapeHtml(badgeText)}</span>
        <h4 class="fw-bold mb-2">${window.AppUtils.escapeHtml(title)}</h4>
        <p class="small text-secondary mb-3">
          Right now Phase 1 (<strong>Login + Resident Profiles</strong>) is active. Once you confirm Profiles are perfect, we will unlock this module next!
        </p>
        <div class="glass-inset p-3 text-start mb-3">
          ${bullets
            .map(
              (b) => `<div class="d-flex align-items-start gap-2 mb-1 small"><i class="bi bi-check-circle-fill text-success mt-1"></i><span>${window.AppUtils.escapeHtml(b)}</span></div>`
            )
            .join("")}
        </div>
        <button type="button" class="btn btn-glass-dark btn-sm px-4 py-2 back-to-profiles-btn">
          <i class="bi bi-arrow-left me-1"></i>Back to Active Profiles
        </button>
      </div>
    `;

    el.querySelector(".back-to-profiles-btn")?.addEventListener("click", () => {
      this.switchTab("profiles");
    });
  },

  renderMoreTab() {
    const el = document.getElementById("tab-more");
    if (!el) return;
    const isAdmin = window.AppState.role === "admin";
    const s = window.AppState.settings || {};

    el.innerHTML = `
      <div class="glass-card p-3 mb-3">
        <h5 class="fw-bold mb-1"><i class="bi bi-stars text-success me-2"></i>Upcoming Modules Roadmap</h5>
        <p class="small text-secondary mb-2">New features will be unlocked one-by-one after Profiles:</p>
        <div class="d-flex flex-wrap gap-2">
          <span class="pill-badge pill-amber">Visitor Enquiry Form (Coming Soon)</span>
          <span class="pill-badge pill-indigo">Feedback Form Reports (Coming Soon)</span>
          <span class="pill-badge pill-emerald">Salary Sheet Tracker (Coming Soon)</span>
        </div>
      </div>

      ${
        isAdmin
          ? `
          <div class="glass-card p-3 mb-3">
            <h6 class="fw-bold mb-2"><i class="bi bi-gear-fill text-primary me-1"></i>Admin Settings &amp; Dual WhatsApp Setup</h6>
            <form id="settingsForm" class="row g-2">
              <div class="col-12">
                <label class="form-label small fw-bold mb-1">Hostel / PG Name</label>
                <input type="text" id="set_pg_name" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(s.pg_name || "The Elite Stay PG")}" />
              </div>
              <div class="col-12 col-sm-6">
                <label class="form-label small fw-bold mb-1">Admin WhatsApp &amp; OTP Number</label>
                <input type="text" id="set_owner_phone" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(s.owner_phone || "918006234586")}" />
              </div>
              <div class="col-12 col-sm-6">
                <label class="form-label small fw-bold mb-1">Client WhatsApp Number</label>
                <input type="text" id="set_client_phone" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(s.client_phone || "")}" placeholder="e.g. 9198XXXXXXXX" />
              </div>
              <div class="col-12">
                <label class="form-label small fw-bold mb-1">WhatsApp Launch Mode</label>
                <select id="set_wa_mode" class="form-select form-select-sm glass-input">
                  <option value="web" ${s.whatsapp_mode !== "desktop" ? "selected" : ""}>WhatsApp Web / Mobile App (wa.me)</option>
                  <option value="desktop" ${s.whatsapp_mode === "desktop" ? "selected" : ""}>WhatsApp Desktop App</option>
                </select>
              </div>
              <div class="col-12 col-sm-6">
                <label class="form-label small fw-bold mb-1">Change Admin Password (Optional)</label>
                <input type="password" id="set_admin_pw" class="form-control form-control-sm glass-input" placeholder="Leave blank to keep current" />
              </div>
              <div class="col-12 col-sm-6">
                <label class="form-label small fw-bold mb-1">Change Client Password (Optional)</label>
                <input type="password" id="set_client_pw" class="form-control form-control-sm glass-input" placeholder="Leave blank to keep current" />
              </div>
              <div class="col-12 mt-2">
                <button type="submit" class="btn btn-glass-emerald w-100 py-2">
                  <i class="bi bi-check2-circle me-1"></i>Save Settings
                </button>
              </div>
            </form>
          </div>
        `
          : `
          <div class="glass-card p-3 mb-3">
            <h6 class="fw-bold mb-1"><i class="bi bi-eye-fill text-primary me-1"></i>Client Report Access</h6>
            <p class="small text-secondary mb-0">
              You are signed in to the read-only Client Portal. You can browse all Resident Profiles, Charts, PDF/Image ID previews, and download Safety PDF Reports.
            </p>
          </div>
        `
      }

      <div class="glass-card p-3">
        <div class="d-flex align-items-center justify-content-between">
          <div>
            <div class="fw-bold small">Security Session Lock</div>
            <div class="text-muted" style="font-size:11px;">Automatically re-locks every 15 minutes</div>
          </div>
          <button type="button" id="moreLockBtn" class="btn btn-glass-dark btn-sm px-3 py-2">
            <i class="bi bi-lock-fill me-1"></i>Lock Portal Now
          </button>
        </div>
      </div>
    `;

    document.getElementById("moreLockBtn")?.addEventListener("click", () => {
      window.AppAuth.logoutManual();
    });

    document.getElementById("settingsForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await window.apiFetch("/api/settings", {
          method: "PATCH",
          body: JSON.stringify({
            pg_name: document.getElementById("set_pg_name").value.trim(),
            owner_phone: document.getElementById("set_owner_phone").value.trim(),
            client_phone: document.getElementById("set_client_phone").value.trim(),
            whatsapp_mode: document.getElementById("set_wa_mode").value,
            new_admin_password: document.getElementById("set_admin_pw").value.trim() || undefined,
            new_client_password: document.getElementById("set_client_pw").value.trim() || undefined,
          }),
        });
        window.AppState.settings = res.settings;
        document.getElementById("headerPgName").textContent = res.settings.pg_name;
        window.AppNotifications.showToast("Settings Saved!", "Configuration updated in Supabase.", "success");
        this.renderMoreTab();
      } catch (err) {
        window.AppNotifications.showToast("Settings Error", err.message, "danger");
      }
    });
  },
};

document.addEventListener("DOMContentLoaded", () => {
  window.AppMain.init();
});
