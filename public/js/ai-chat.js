/* ==========================================================================
   ELITEMIND AI CHAT, DATA-VERIFIED PDF/CHART GENERATOR & STORAGE MANAGER
   - Positioned in the Bottom Dock right beside Beds
   - Strictly separates Deposits vs Monthly Rent & Pending Due vs Collected Rent
   - Clearly tags all future numbers as [ESTIMATE / PROJECTION]
   - Generates & stores PDFs/PNGs in Supabase Storage (never bloating main DB)
   ========================================================================== */

window.AppAiChat = {
  snapshot: null,
  storageData: null,
  messages: [],
  storageTab: "active", // "active" | "trash"
  loadingSnap: false,
  sending: false,

  QUICK_PROMPTS: [
    { label: "Complete Profit & Rent Hisab", text: "Is month ka poora hisab batao — rent collected, pending due, security deposit alag, expenses aur net surplus" },
    { label: "Pending / Unpaid List", text: "Kis kis student ka rent pending ya unpaid hai?" },
    { label: "Deposit vs Rent Alag", text: "Security deposit aur booking amount ko ordinary monthly rent se alag dikhao" },
    { label: "Single / Double / Triple Rent", text: "Single, Two sharing aur Three sharing se kitna rent aa raha hai aur kitni seats occupied hain?" },
    { label: "Next Month Forecast [Estimate]", text: "Next month ka estimated rent aur net surplus forecast batao" },
    { label: "Supabase Free Storage", text: "Supabase me kitna free storage bacha hai?" },
  ],

  formatReplyHtml(text) {
    let safe = window.AppUtils.escapeHtml(String(text || ""));
    safe = safe.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    safe = safe.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    safe = safe.replace(
      /(\[ESTIMATE[^\]]*\])/gi,
      `<span class="pill-badge pill-amber" style="font-size:10px;padding:1px 7px;">$1</span>`
    );
    safe = safe.replace(/\n/g, "<br/>");
    return safe;
  },

  async refreshLiveData(silent = true) {
    this.loadingSnap = true;
    try {
      const month = window.AppState.month || "2026-12";
      const isAdmin = window.AppState.role === "admin";
      const [aiRes, stRes] = await Promise.all([
        window.apiFetch(`/api/ai?month=${encodeURIComponent(month)}`),
        isAdmin ? window.apiFetch("/api/storage").catch(() => null) : Promise.resolve(null),
      ]);
      this.snapshot = aiRes?.snapshot || null;
      if (stRes?.ok) {
        this.storageData = stRes;
      }
      if (!silent) {
        window.AppNotifications.showToast("EliteMind Synced", "Live database & storage figures refreshed.", "success");
      }
    } catch (err) {
      if (!silent) {
        window.AppNotifications.showToast("Sync Error", err.message, "danger");
      }
    } finally {
      this.loadingSnap = false;
      if (window.AppState.activeTab === "ai") {
        this.renderDomOnly();
      }
    }
  },

  render() {
    this.renderDomOnly();
    const curMonth = window.AppState.month || "2026-12";
    if (!this.snapshot || this.snapshot.focusMonth !== curMonth) {
      this.refreshLiveData(true);
    }
  },

  renderDomOnly() {
    const container = document.getElementById("tab-ai");
    if (!container) return;

    const isAdmin = window.AppState.role === "admin";
    const month = window.AppState.month || "2026-12";
    const monthLabel = window.AppUtils.getMonthLabel(month);
    const snap = this.snapshot;
    const am = snap?.activeMonth;
    const prov = snap?.providerStatus || window.AppState.settings?.ai_provider_status || {};
    const fs = this.storageData?.storageStats?.fileStorage || snap?.storageStats?.fileStorage;
    const db = this.storageData?.storageStats?.databaseStorage || snap?.storageStats?.databaseStorage;
    const aiFiles = this.storageData?.aiFiles || [];
    const retentionPolicy = this.storageData?.retentionPolicy || window.AppState.settings?.ai_storage_retention || "immediate";

    const activeFiles = aiFiles.filter((f) => f.status !== "trashed");
    const trashedFiles = aiFiles.filter((f) => f.status === "trashed");
    const visibleFiles = this.storageTab === "trash" ? trashedFiles : activeFiles;

    if (this.messages.length === 0) {
      this.messages = [
        {
          role: "assistant",
          text: isAdmin
            ? `Namaste! Main **EliteMind AI** hoon (${window.AppState.settings?.pg_name || "The Elite Stay PG"}).\nMain seedha aapke live Supabase database se data fetch karta hoon.\n• Security deposits aur booking fees hamesha monthly rent se **alag** rakhta hoon.\n• Pending due ko kabhi received payment me count nahi karta.\n• Future forecasts par hamesha **[ESTIMATE / PROJECTION]** tag deta hoon.\n\nNeeche Hindi, Hinglish ya English me kuch bhi poochein ya PDF/Chart PNG banayein!`
            : `Namaste! Main **EliteMind AI** hoon. Aap PG occupancy, room sharing, aur general stats ke baare me Hindi/Hinglish/English me pooch sakte hain.`,
          providerNote: prov.configured ? "" : "Built-in Verified Analytics Active (Add free Gemini key in Settings for conversational LLM).",
          suggestedActions: isAdmin
            ? [
                { type: "generate_pdf", label: `Generate ${monthLabel} Executive PDF` },
                { type: "generate_png", label: `Generate ${monthLabel} Chart PNG` },
              ]
            : [],
        },
      ];
    }

    container.innerHTML = `
      <!-- Header Card -->
      <div class="glass-card p-3 mb-3">
        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
          <div>
            <div class="d-flex align-items-center gap-2 flex-wrap">
              <h2 class="h6 fw-bold mb-0"><i class="bi bi-stars text-accent me-1"></i>EliteMind AI</h2>
              <span class="pill-badge pill-emerald" style="font-size:10px;">${window.AppUtils.escapeHtml(monthLabel)}</span>
              <span class="pill-badge ${prov.configured ? "pill-indigo" : "pill-amber"}" style="font-size:10px;">
                <i class="bi ${prov.configured ? "bi-cpu-fill" : "bi-database-check"} me-1"></i>
                ${window.AppUtils.escapeHtml(prov.label || "Built-in Verified DB Engine")}
              </span>
            </div>
            <div class="text-secondary mt-1" style="font-size:11px;">
              Live Supabase Data • Deposits &amp; Pending Separated • Projections Marked as [ESTIMATE]
            </div>
          </div>

          <div class="d-flex align-items-center gap-1 flex-wrap">
            <button type="button" id="aiRefreshBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;" ${this.loadingSnap ? "disabled" : ""}>
              <i class="bi bi-arrow-clockwise me-1"></i>${this.loadingSnap ? "Syncing..." : "Refresh Data"}
            </button>
            <button type="button" id="aiClearChatBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
              <i class="bi bi-eraser me-1"></i>Clear
            </button>
            ${
              isAdmin
                ? `<button type="button" id="aiOpenSettingsBtn" class="btn btn-glass-dark btn-sm px-2 py-1" style="font-size:11px;" title="Configure AI Key &amp; Retention">
                    <i class="bi bi-gear-fill"></i>
                  </button>`
                : ""
            }
          </div>
        </div>
      </div>

      ${
        isAdmin && am
          ? `
          <!-- Strict Accounting Separation KPI Strip -->
          <div class="kpi-grid mb-3">
            <div class="glass-card p-3">
              <div class="text-muted fw-bold" style="font-size:10px;">ORDINARY RENT RECEIVED</div>
              <div class="fs-5 fw-bold mono-num text-accent mt-1">${window.AppUtils.formatCurrency(am.rentStats.actualRentCollected)}</div>
              <div class="text-secondary" style="font-size:10px;">${am.rentStats.collectionRatePct}% of ${window.AppUtils.formatCurrency(am.rentStats.expectedMonthlyRent)} • Excl. Deposits</div>
            </div>
            <div class="glass-card p-3">
              <div class="text-muted fw-bold" style="font-size:10px;">PENDING DUE (UNRECEIVED)</div>
              <div class="fs-5 fw-bold mono-num ${am.rentStats.pendingRentDue > 0 ? "text-danger" : "text-success"} mt-1">${window.AppUtils.formatCurrency(am.rentStats.pendingRentDue)}</div>
              <div class="text-secondary" style="font-size:10px;">${am.unpaidResidents.length} Pending • Not counted in rent</div>
            </div>
            <div class="glass-card p-3">
              <div class="text-muted fw-bold" style="font-size:10px;">SECURITY DEPOSITS (SEPARATE)</div>
              <div class="fs-5 fw-bold mono-num text-primary mt-1">${window.AppUtils.formatCurrency(am.depositStats.totalSecurityDeposits)}</div>
              <div class="text-secondary" style="font-size:10px;">Booking+Reg: ${window.AppUtils.formatCurrency(am.depositStats.profileBookingFeesTotal + am.depositStats.profileRegistrationFeesTotal)}</div>
            </div>
            <div class="glass-card p-3">
              <div class="text-muted fw-bold" style="font-size:10px;">NET SURPLUS (RENT − EXP)</div>
              <div class="fs-5 fw-bold mono-num ${am.netOperatingSurplus >= 0 ? "text-accent" : "text-danger"} mt-1">${window.AppUtils.formatCurrency(am.netOperatingSurplus)}</div>
              <div class="text-secondary" style="font-size:10px;">Expenses: ${window.AppUtils.formatCurrency(am.expenseStats.totalExpenses)}</div>
            </div>
          </div>
        `
          : ""
      }

      <!-- AI Chat Box + Quick Questions -->
      <div class="glass-card p-3 mb-3">
        <div class="d-flex flex-wrap gap-1 mb-2 pb-2 border-bottom border-secondary-subtle">
          ${this.QUICK_PROMPTS.filter((qp) => isAdmin || !/Pending|Deposit|Storage/i.test(qp.label))
            .map(
              (qp) => `
            <button type="button" class="btn btn-glass-soft btn-sm py-1 px-2 ai-quick-prompt" data-prompt="${window.AppUtils.escapeHtml(qp.text)}" style="font-size:10.5px;">
              ${window.AppUtils.escapeHtml(qp.label)}
            </button>
          `
            )
            .join("")}
        </div>

        <div id="aiChatFeed" class="ai-chat-feed mb-2">
          ${this.messages
            .map(
              (msg) => `
            <div class="ai-msg-row ${msg.role === "user" ? "user" : "assistant"}">
              <div class="${msg.role === "user" ? "chat-bubble-user" : "chat-bubble-ai"}">
                <div>${this.formatReplyHtml(msg.text)}</div>
                ${
                  msg.providerNote
                    ? `<div class="mt-2 pt-1 border-top border-secondary-subtle text-muted" style="font-size:10px;">
                        <i class="bi bi-info-circle me-1"></i>${window.AppUtils.escapeHtml(msg.providerNote)}
                      </div>`
                    : ""
                }
                ${
                  isAdmin && Array.isArray(msg.suggestedActions) && msg.suggestedActions.length > 0
                    ? `<div class="d-flex flex-wrap gap-1 mt-2 pt-1 border-top border-secondary-subtle">
                        ${msg.suggestedActions
                          .map(
                            (act) => `
                          <button type="button" class="btn ${act.type === "generate_pdf" ? "btn-glass-dark" : "btn-glass-emerald"} btn-sm py-1 px-2 ai-action-btn" data-action="${act.type}" style="font-size:10.5px;">
                            <i class="bi ${act.type === "generate_pdf" ? "bi-file-earmark-pdf-fill" : "bi-image-fill"} me-1"></i>${window.AppUtils.escapeHtml(act.label)}
                          </button>
                        `
                          )
                          .join("")}
                      </div>`
                    : ""
                }
              </div>
            </div>
          `
            )
            .join("")}
          ${
            this.sending
              ? `<div class="ai-msg-row assistant">
                  <div class="chat-bubble-ai">
                    <span class="spinner-border spinner-border-sm me-1 text-accent"></span>Analyzing live Supabase database...
                  </div>
                </div>`
              : ""
          }
        </div>

        <form id="aiChatForm" class="d-flex gap-2 align-items-center mt-2">
          <input
            type="text"
            id="aiPromptInput"
            class="form-control form-control-sm glass-input flex-grow-1"
            maxlength="1500"
            placeholder="Hindi, Hinglish ya English me poochein (e.g. Dec rent profit, pending list, storage)..."
            ${this.sending ? "disabled" : ""}
            required
          />
          <button type="submit" id="aiSendBtn" class="btn btn-glass-emerald btn-sm px-3 py-2" ${this.sending ? "disabled" : ""}>
            <i class="bi bi-send-fill"></i>
          </button>
        </form>
      </div>

      ${
        isAdmin
          ? `
          <!-- Data-Based PDF & Chart PNG Generator + Supabase Storage File Manager -->
          <div id="aiStorageDrawerCard" class="glass-card p-3 mb-3">
            <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-2 pb-2 border-bottom border-secondary-subtle">
              <div>
                <h5 class="h6 fw-bold mb-0"><i class="bi bi-cloud-check-fill text-accent me-1"></i>AI Reports &amp; Supabase Free Storage</h5>
                <div class="text-muted" style="font-size:11px;">Generated PDFs &amp; Chart PNGs save directly in Supabase Storage (NOT main DB)</div>
              </div>
              <div class="d-flex align-items-center gap-1 flex-wrap">
                <button type="button" id="aiGenPdfBtn" class="btn btn-glass-dark btn-sm py-1 px-2" style="font-size:11px;">
                  <i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>Generate Data PDF
                </button>
                <button type="button" id="aiGenPngBtn" class="btn btn-glass-emerald btn-sm py-1 px-2" style="font-size:11px;">
                  <i class="bi bi-bar-chart-fill me-1"></i>Generate Chart PNG
                </button>
              </div>
            </div>

            ${
              fs
                ? `<div class="glass-inset p-2 mb-3">
                    <div class="d-flex justify-content-between align-items-center mb-1" style="font-size:11px;">
                      <span><strong>Supabase File Storage (1,024 MB Free):</strong> ${fs.usedMb} MB used (${fs.totalFiles} files)</span>
                      <span class="mono-num fw-bold text-accent">${fs.freeMb} MB Free Bacha Hai</span>
                    </div>
                    <div class="progress rounded-pill mb-2" style="height:8px;background:rgba(15,23,42,0.08);">
                      <div class="progress-bar ${fs.usedPercent > 80 ? "bg-danger" : "bg-success"}" style="width:${Math.max(2, fs.usedPercent)}%"></div>
                    </div>
                    ${
                      db
                        ? `<div class="text-muted d-flex justify-content-between flex-wrap gap-1" style="font-size:10px;">
                            <span><strong>Postgres DB (500 MB Free):</strong> ${db.usedMb} MB used • <strong>${db.freeMb} MB free remaining</strong></span>
                            <span>Delete Policy: <strong>${retentionPolicy === "trash_7d" ? "Soft Trash (Recoverable)" : "Immediate Delete"}</strong></span>
                          </div>`
                        : ""
                    }
                  </div>`
                : `<div class="glass-inset p-2 mb-3 small text-muted">Loading Supabase storage meter...</div>`
            }

            <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-2">
              <div class="view-mode-switch">
                <button type="button" class="view-mode-btn ${this.storageTab === "active" ? "active" : ""}" data-ai-st-tab="active">
                  Active (${activeFiles.length})
                </button>
                <button type="button" class="view-mode-btn ${this.storageTab === "trash" ? "active" : ""}" data-ai-st-tab="trash">
                  Trash (${trashedFiles.length})
                </button>
              </div>
              ${
                this.storageTab === "trash" && trashedFiles.length > 0
                  ? `<button type="button" id="aiEmptyTrashBtn" class="btn btn-glass-soft text-danger btn-sm py-1 px-2" style="font-size:11px;">
                      <i class="bi bi-trash3-fill me-1"></i>Empty Trash Forever
                    </button>`
                  : ""
              }
            </div>

            ${
              visibleFiles.length === 0
                ? `<div class="glass-inset p-3 text-center small text-muted">
                    ${
                      this.storageTab === "trash"
                        ? "Trash is empty."
                        : `Abhi koi AI-generated file store nahi hai. Upar "Generate Data PDF" ya "Generate Chart PNG" click karein!`
                    }
                  </div>`
                : `<div style="max-height:240px;overflow-y:auto;">
                    ${visibleFiles
                      .map((f) => {
                        const kb = (Number(f.size_bytes || 0) / 1024).toFixed(1);
                        return `
                          <div class="glass-inset p-2 mb-1 d-flex align-items-center justify-content-between gap-2 flex-wrap">
                            <div class="min-w-0">
                              <div class="fw-bold small text-truncate">
                                <span class="badge ${f.file_type === "pdf" ? "bg-danger" : "bg-primary"} me-1" style="font-size:9px;">${f.file_type.toUpperCase()}</span>
                                ${window.AppUtils.escapeHtml(f.title)}
                              </div>
                              <div class="text-muted mono-num" style="font-size:10px;">
                                ${kb} KB • ${window.AppUtils.escapeHtml(f.billing_month || "-")} • ${window.AppUtils.formatDateTime(f.created_at)}
                              </div>
                            </div>
                            <div class="d-flex align-items-center gap-1 flex-shrink-0">
                              ${
                                f.status === "active"
                                  ? `<a href="${window.AppUtils.escapeHtml(f.view_url)}" target="_blank" class="btn btn-glass-soft btn-sm py-0 px-2" style="font-size:11px;">View</a>
                                     <a href="${window.AppUtils.escapeHtml(f.download_url)}" class="btn btn-glass-soft btn-sm py-0 px-2 text-accent fw-bold" style="font-size:11px;">Download</a>
                                     <button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 text-danger ai-file-del-btn" data-id="${f.id}" style="font-size:11px;" title="Delete according to retention policy">
                                       <i class="bi bi-trash3-fill"></i>
                                     </button>`
                                  : `<button type="button" class="btn btn-glass-emerald btn-sm py-0 px-2 ai-file-restore-btn" data-id="${f.id}" style="font-size:11px;">Restore</button>
                                     <button type="button" class="btn btn-glass-soft text-danger btn-sm py-0 px-2 ai-file-purge-btn" data-id="${f.id}" style="font-size:11px;">Delete Forever</button>`
                              }
                            </div>
                          </div>
                        `;
                      })
                      .join("")}
                  </div>`
            }
          </div>
        `
          : ""
      }
    `;

    const feed = document.getElementById("aiChatFeed");
    if (feed) feed.scrollTop = feed.scrollHeight;
    this.bindEvents();
  },

  bindEvents() {
    document.getElementById("aiRefreshBtn")?.addEventListener("click", () => this.refreshLiveData(false));
    document.getElementById("aiClearChatBtn")?.addEventListener("click", () => {
      this.messages = [];
      this.renderDomOnly();
    });
    document.getElementById("aiOpenSettingsBtn")?.addEventListener("click", () => {
      window.AppMain.openSettingsModal();
    });

    document.querySelectorAll(".ai-quick-prompt").forEach((b) => {
      b.addEventListener("click", () => {
        const text = b.getAttribute("data-prompt");
        if (text) this.sendMessage(text);
      });
    });

    document.getElementById("aiChatForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = document.getElementById("aiPromptInput");
      const text = String(inp?.value || "").trim();
      if (!text) return;
      inp.value = "";
      this.sendMessage(text);
    });

    document.getElementById("aiGenPdfBtn")?.addEventListener("click", () => this.generateAndSavePdf());
    document.getElementById("aiGenPngBtn")?.addEventListener("click", () => this.generateAndSaveChartPng());
    document.querySelectorAll(".ai-action-btn").forEach((b) => {
      b.addEventListener("click", () => {
        if (b.dataset.action === "generate_pdf") this.generateAndSavePdf();
        else if (b.dataset.action === "generate_png") this.generateAndSaveChartPng();
      });
    });

    document.querySelectorAll("[data-ai-st-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        this.storageTab = b.dataset.aiStTab;
        this.renderDomOnly();
      });
    });

    document.querySelectorAll(".ai-file-del-btn").forEach((b) => {
      b.addEventListener("click", async () => this.deleteFile(Number(b.dataset.id), false));
    });
    document.querySelectorAll(".ai-file-purge-btn").forEach((b) => {
      b.addEventListener("click", async () => this.deleteFile(Number(b.dataset.id), true));
    });
    document.querySelectorAll(".ai-file-restore-btn").forEach((b) => {
      b.addEventListener("click", async () => {
        try {
          await window.apiFetch("/api/storage", {
            method: "PATCH",
            body: JSON.stringify({ id: Number(b.dataset.id), action: "restore" }),
          });
          await this.refreshLiveData(true);
          window.AppNotifications.showToast("Restored", "File restored from Trash.", "success");
        } catch (err) {
          window.AppNotifications.showToast("Restore Error", err.message, "danger");
        }
      });
    });

    document.getElementById("aiEmptyTrashBtn")?.addEventListener("click", async () => {
      try {
        const res = await window.apiFetch("/api/storage?empty_trash=1", { method: "DELETE" });
        await this.refreshLiveData(true);
        window.AppNotifications.showToast("Trash Emptied", `Permanently removed ${res.purgedCount || 0} file(s) from Storage.`, "warning");
      } catch (err) {
        window.AppNotifications.showToast("Error", err.message, "danger");
      }
    });
  },

  async sendMessage(text) {
    if (this.sending) return;
    this.messages.push({ role: "user", text });
    this.sending = true;
    this.renderDomOnly();

    try {
      const res = await window.apiFetch("/api/ai", {
        method: "POST",
        body: JSON.stringify({
          message: text,
          month: window.AppState.month || "2026-12",
          history: this.messages.slice(-8),
        }),
      });

      let providerNote = "";
      if (res.mode === "builtin_verified") {
        providerNote = "Answered via Verified Database Analytics (External LLM API key not configured in Settings/Vercel).";
      } else if (res.mode === "fallback_after_error") {
        providerNote = `External AI fallback (${res.providerStatus}: ${res.providerError || "provider error"}) — Verified Database numbers shown.`;
      } else if (res.provider?.label) {
        providerNote = `${res.provider.label} • Backed by live Supabase figures`;
      }

      this.messages.push({
        role: "assistant",
        text: res.reply,
        providerNote,
        suggestedActions: res.suggestedActions || [],
      });
    } catch (err) {
      this.messages.push({
        role: "assistant",
        text: `⚠️ **Request Error:** ${err.message}`,
        providerNote: "Check rate limit or connection and try again.",
      });
    } finally {
      this.sending = false;
      this.renderDomOnly();
    }
  },

  async deleteFile(id, forcePermanent = false) {
    try {
      const qs = forcePermanent ? `?id=${id}&permanent=1` : `?id=${id}`;
      const res = await window.apiFetch(`/api/storage${qs}`, { method: "DELETE" });
      await this.refreshLiveData(true);
      const msg =
        res.actionTaken === "moved_to_trash"
          ? "Moved to Trash (click Trash tab to Restore or Delete Forever)."
          : "Removed permanently from Supabase Storage (original DB records untouched).";
      window.AppNotifications.showToast("File Deleted", msg, "warning");
    } catch (err) {
      window.AppNotifications.showToast("Delete Error", err.message, "danger");
    }
  },

  async ensureLatestSnapshot() {
    const month = window.AppState.month || "2026-12";
    const res = await window.apiFetch(`/api/ai?month=${encodeURIComponent(month)}`);
    this.snapshot = res.snapshot;
    return res.snapshot;
  },

  async generateAndSavePdf() {
    if (window.AppState.role !== "admin") {
      window.AppNotifications.showToast("Admin Only", "Only Admin can generate & save reports.", "warning");
      return;
    }
    const btn = document.getElementById("aiGenPdfBtn");
    if (btn) { btn.disabled = true; btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Generating...`; }
    try {
      const snap = await this.ensureLatestSnapshot();
      const am = snap.activeMonth;
      const r = am.rentStats;
      const d = am.depositStats;
      const e = am.expenseStats;
      const proj = snap.projections;

      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

      // Header
      doc.setFillColor(11, 44, 94);
      doc.roundedRect(12, 10, 186, 24, 4, 4, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13.5);
      doc.text(`${snap.pgName} — EliteMind AI Executive Report`, 18, 19);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.text(`Month: ${am.monthLabel} | Verified Live Supabase Data | Generated: ${new Date().toLocaleString("en-IN")}`, 18, 28);

      // Section 1: Ordinary Rent vs Pending vs Expenses vs Surplus (NO Deposits mixed!)
      doc.setTextColor(11, 44, 94);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10.5);
      doc.text("1. Ordinary Monthly Rent, Expenses & Surplus (Excludes Deposits)", 12, 42);

      doc.autoTable({
        startY: 45,
        head: [["Metric (Verified Accounting)", "Amount", "Accounting Note"]],
        body: [
          ["Expected Monthly Rent Roll", window.AppUtils.formatRs(r.expectedMonthlyRent), `${am.residentCounts.paymentRecords} billing records`],
          ["Actual Rent Collected (Received)", window.AppUtils.formatRs(r.actualRentCollected), `${r.collectionRatePct}% collected (${r.paidCount} Paid)`],
          ["Pending Rent Due (Unreceived)", window.AppUtils.formatRs(r.pendingRentDue), `${r.unpaidCount + r.partialCount} Pending — NOT counted as received`],
          ["Total PG Expenses", window.AppUtils.formatRs(e.totalExpenses), `${e.entriesCount} expense entries`],
          ["Net Operating Surplus (Rent - Expenses)", window.AppUtils.formatRs(am.netOperatingSurplus), "Operating profit/surplus before held deposits"],
        ],
        styles: { fontSize: 8.5, cellPadding: 2.5 },
        headStyles: { fillColor: [11, 44, 94], textColor: 255 },
        margin: { left: 12, right: 12 },
      });

      // Section 2: Deposits Strictly Separated
      let y = (doc.lastAutoTable?.finalY || 95) + 8;
      doc.setTextColor(15, 138, 95);
      doc.setFont("helvetica", "bold");
      doc.text("2. Security Deposits, Booking & Registration (Strictly Separate)", 12, y);
      doc.autoTable({
        startY: y + 3,
        head: [["Deposit / One-Time Item", "Amount", "Separation Rule"]],
        body: [
          ["Security Deposits Held", window.AppUtils.formatRs(d.totalSecurityDeposits), "Refundable/Held separately — NOT Rent Income"],
          ["Booking Amounts", window.AppUtils.formatRs(d.profileBookingFeesTotal), "Tracked separately in resident profiles"],
          ["Registration Fees", window.AppUtils.formatRs(d.profileRegistrationFeesTotal), "Tracked separately in resident profiles"],
        ],
        styles: { fontSize: 8.5, cellPadding: 2.4 },
        headStyles: { fillColor: [15, 138, 95], textColor: 255 },
        margin: { left: 12, right: 12 },
      });

      // Section 3: Room Sharing Rent Breakdown
      y = (doc.lastAutoTable?.finalY || 140) + 8;
      doc.setTextColor(11, 44, 94);
      doc.setFont("helvetica", "bold");
      doc.text("3. Room Sharing Rent Breakdown (Single / Double / Triple / Four)", 12, y);
      const roomRows = Object.entries(am.roomSharingBreakdown).map(([rt, st]) => [
        rt,
        st.residents,
        window.AppUtils.formatRs(st.expected),
        window.AppUtils.formatRs(st.collected),
        window.AppUtils.formatRs(st.pending),
      ]);
      doc.autoTable({
        startY: y + 3,
        head: [["Room Sharing", "Residents", "Expected Rent", "Collected", "Pending Due"]],
        body: roomRows,
        styles: { fontSize: 8.2, cellPadding: 2.2 },
        headStyles: { fillColor: [37, 99, 235], textColor: 255 },
        margin: { left: 12, right: 12 },
      });

      // Section 4: Future Forecast [CLEARLY LABELED ESTIMATE]
      y = (doc.lastAutoTable?.finalY || 195) + 8;
      doc.setFillColor(254, 243, 199);
      doc.roundedRect(12, y, 186, 30, 3, 3, "F");
      doc.setTextColor(146, 64, 14);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.text(`4. [ESTIMATE / PROJECTION ONLY] ${proj.targetMonthLabel} Outlook — NOT AN ACTUAL RECORD`, 16, y + 7);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.text(
        `Est. Rent Collection (${proj.assumptions.historicalCollectionRatePct}% rate): ${window.AppUtils.formatRs(proj.estimatedRentCollectionConservative)}  |  Full Roll: ${window.AppUtils.formatRs(proj.estimatedRentCollectionFull)}`,
        16,
        y + 14
      );
      doc.text(
        `Est. Expenses (Avg): ${window.AppUtils.formatRs(proj.estimatedExpenses)}  |  Est. Net Surplus Range: ${window.AppUtils.formatRs(proj.estimatedNetSurplusConservative)} to ${window.AppUtils.formatRs(proj.estimatedNetSurplusOptimistic)}`,
        16,
        y + 20
      );
      doc.setFontSize(7.5);
      doc.text("Disclaimer: Future figures are projections from past trends and active rent roll; not actual received payments.", 16, y + 26);

      const fileName = `EliteStay-AI-Report-${am.month}.pdf`;
      doc.save(fileName);

      const dataUri = doc.output("datauristring");
      await window.apiFetch("/api/storage", {
        method: "POST",
        body: JSON.stringify({
          billingMonth: am.month,
          title: `EliteMind AI Executive Report (${am.monthLabel})`,
          fileName,
          fileType: "pdf",
          base64Data: dataUri,
        }),
      });
      await this.refreshLiveData(true);
      window.AppNotifications.showToast("PDF Saved!", "Downloaded & stored in Supabase Storage.", "success");
    } catch (err) {
      window.AppNotifications.showToast("PDF Error", err.message, "danger");
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = `<i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>Generate Data PDF`; }
    }
  },

  async generateAndSaveChartPng() {
    if (window.AppState.role !== "admin") {
      window.AppNotifications.showToast("Admin Only", "Only Admin can generate & save chart images.", "warning");
      return;
    }
    const btn = document.getElementById("aiGenPngBtn");
    if (btn) { btn.disabled = true; btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Rendering...`; }
    try {
      const snap = await this.ensureLatestSnapshot();
      const am = snap.activeMonth;
      const r = am.rentStats;
      const d = am.depositStats;
      const e = am.expenseStats;
      const proj = snap.projections;

      const W = 1600;
      const H = 920;
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");

      ctx.fillStyle = "#f4f7fb";
      ctx.fillRect(0, 0, W, H);

      // Header
      ctx.fillStyle = "#0b2c5e";
      ctx.fillRect(0, 0, W, 118);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 34px sans-serif";
      ctx.fillText(`${snap.pgName} — Financial & Room Sharing Chart (${am.monthLabel})`, 46, 56);
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "20px sans-serif";
      ctx.fillText("Verified Live Data • Deposits & Pending Separated • Projections Labeled [ESTIMATE]", 46, 92);

      // 4 KPI Boxes
      const kpis = [
        { label: "RENT COLLECTED (ACTUAL)", val: window.AppUtils.formatRs(r.actualRentCollected), sub: `${r.collectionRatePct}% • ${r.paidCount} Paid`, col: "#0f8a5f" },
        { label: "PENDING DUE (UNRECEIVED)", val: window.AppUtils.formatRs(r.pendingRentDue), sub: `${am.unpaidResidents.length} Pending`, col: "#dc2626" },
        { label: "TOTAL PG EXPENSES", val: window.AppUtils.formatRs(e.totalExpenses), sub: `Net Surplus: ${window.AppUtils.formatRs(am.netOperatingSurplus)}`, col: "#2563eb" },
        { label: "SECURITY DEPOSITS (SEPARATE)", val: window.AppUtils.formatRs(d.totalSecurityDeposits), sub: `Booking+Reg: ${window.AppUtils.formatRs(d.profileBookingFeesTotal + d.profileRegistrationFeesTotal)}`, col: "#7c3aed" },
      ];
      kpis.forEach((k, i) => {
        const kx = 46 + i * 380;
        const ky = 148;
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(kx, ky, 360, 148, 18);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#475569";
        ctx.font = "bold 16px sans-serif";
        ctx.fillText(k.label, kx + 22, ky + 36);
        ctx.fillStyle = k.col;
        ctx.font = "bold 36px sans-serif";
        ctx.fillText(k.val, kx + 22, ky + 88);
        ctx.fillStyle = "#64748b";
        ctx.font = "17px sans-serif";
        ctx.fillText(k.sub, kx + 22, ky + 124);
      });

      // Bar Chart Left: Financial Overview
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#cbd5e1";
      ctx.beginPath();
      ctx.roundRect(46, 326, 735, 440, 20);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#0b2c5e";
      ctx.font = "bold 24px sans-serif";
      ctx.fillText("Actual Income vs Pending Due vs Expenses", 74, 370);

      const bars = [
        { lbl: "Expected Rent", val: r.expectedMonthlyRent, col: "#1e293b" },
        { lbl: "Rent Collected", val: r.actualRentCollected, col: "#0f8a5f" },
        { lbl: "Pending Due", val: r.pendingRentDue, col: "#dc2626" },
        { lbl: "Total Expenses", val: e.totalExpenses, col: "#f59e0b" },
        { lbl: "Net Surplus", val: Math.max(0, am.netOperatingSurplus), col: "#2563eb" },
      ];
      const maxVal = Math.max(1, ...bars.map((b) => b.val));
      bars.forEach((b, i) => {
        const bx = 86 + i * 134;
        const maxH = 260;
        const bh = Math.max(6, Math.round((b.val / maxVal) * maxH));
        const by = 685 - bh;
        ctx.fillStyle = b.col;
        ctx.beginPath();
        ctx.roundRect(bx, by, 84, bh, [10, 10, 0, 0]);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.font = "bold 16px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(window.AppUtils.formatRs(b.val), bx + 42, by - 10);
        ctx.fillStyle = "#475569";
        ctx.font = "bold 15px sans-serif";
        ctx.fillText(b.lbl, bx + 42, 715);
      });
      ctx.textAlign = "left";

      // Bar Chart Right: Room Sharing Rent Collection
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#cbd5e1";
      ctx.beginPath();
      ctx.roundRect(819, 326, 735, 440, 20);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#0b2c5e";
      ctx.font = "bold 24px sans-serif";
      ctx.fillText("Room Sharing Rent Collection (Single / Double / Triple / Four)", 845, 370);

      const roomEntries = Object.entries(am.roomSharingBreakdown);
      const maxRoom = Math.max(1, ...roomEntries.map(([, s]) => s.expected));
      roomEntries.forEach(([rt, st], i) => {
        const ry = 420 + i * 82;
        ctx.fillStyle = "#0f172a";
        ctx.font = "bold 18px sans-serif";
        ctx.fillText(`${rt} (${st.residents} Res)`, 850, ry + 18);
        ctx.fillStyle = "#0f8a5f";
        ctx.fillText(`Collected: ${window.AppUtils.formatRs(st.collected)}  |  Pending: ${window.AppUtils.formatRs(st.pending)}`, 1120, ry + 18);

        ctx.fillStyle = "#e2e8f0";
        ctx.beginPath();
        ctx.roundRect(850, ry + 32, 660, 24, 12);
        ctx.fill();

        const fillW = Math.max(st.collected > 0 ? 12 : 0, Math.round((st.collected / maxRoom) * 660));
        if (fillW > 0) {
          ctx.fillStyle = "#0f8a5f";
          ctx.beginPath();
          ctx.roundRect(850, ry + 32, fillW, 24, 12);
          ctx.fill();
        }
      });

      // Bottom Estimate Banner
      ctx.fillStyle = "#fef3c7";
      ctx.strokeStyle = "#f59e0b";
      ctx.beginPath();
      ctx.roundRect(46, 792, 1508, 92, 16);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#92400e";
      ctx.font = "bold 22px sans-serif";
      ctx.fillText(`[ESTIMATE / PROJECTION ONLY] ${proj.targetMonthLabel} Outlook — NOT AN ACTUAL LEDGER RECORD`, 74, 830);
      ctx.font = "19px sans-serif";
      ctx.fillText(
        `Est. Rent Collection (${proj.assumptions.historicalCollectionRatePct}% rate): ${window.AppUtils.formatRs(proj.estimatedRentCollectionConservative)}  |  Est. Expenses: ${window.AppUtils.formatRs(proj.estimatedExpenses)}  |  Est. Net Surplus: ${window.AppUtils.formatRs(proj.estimatedNetSurplusConservative)}`,
        74,
        864
      );

      const fileName = `EliteStay-AI-Chart-${am.month}.png`;
      const dataUrl = canvas.toDataURL("image/png");

      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }, "image/png");

      await window.apiFetch("/api/storage", {
        method: "POST",
        body: JSON.stringify({
          billingMonth: am.month,
          title: `EliteMind AI Visual Chart (${am.monthLabel})`,
          fileName,
          fileType: "png",
          base64Data: dataUrl,
        }),
      });
      await this.refreshLiveData(true);
      window.AppNotifications.showToast("Chart PNG Saved!", "Downloaded & stored in Supabase Storage.", "success");
    } catch (err) {
      window.AppNotifications.showToast("Chart Error", err.message, "danger");
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = `<i class="bi bi-bar-chart-fill me-1"></i>Generate Chart PNG`; }
    }
  },
};
