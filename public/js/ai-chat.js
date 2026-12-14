/* ==========================================================================
   ELITEMIND AI — CLEAN CHATGPT/GEMINI UI + ALL-MODULE PG ANALYST
   - History Sidebar starts CLOSED on desktop & mobile; opens/closes only on click
   - Top & Bottom Infinite Random-Shuffled PG Question Marquees (50 Business Qs)
   - Toggle button to Hide/Stop Top Questions while Bottom Questions stay visible
   - Output Mode: Text (default), PDF Report, or Visual Chart PNG per query/answer
   ========================================================================== */

window.AppAiChat = {
  snapshot: null,
  storageData: null,
  chats: [],
  activeChatId: null,
  messages: [],
  storageTab: "active",
  sidebarCollapsed: true,
  showTopQuestions: true,
  outputFormat: "text", // "text" | "pdf" | "png"
  showClearMenu: false,
  sending: false,
  _marqueeRafs: {},
  _marqueePaused: false,
  _shuffledOrder: null,

  SLIDER_QUESTIONS: [
    // Expense Management & Analysis (1–12)
    { adminOnly: true, label: "Dec 2026 se latest month expense compare", text: "December 2026 se lekar latest month tak sabhi months ka total expense comparison dikhao." },
    { adminOnly: true, label: "Highest & lowest expense month + reason", text: "Kis month mein sabse zyada aur sabse kam expense hua? Reason batao." },
    { adminOnly: true, label: "Prev vs current month expenses % change", text: "Pichhle month aur current month ke total expenses compare karo. Kitna increase ya decrease hua?" },
    { adminOnly: true, label: "Highest spending expense category?", text: "Sabhi months mein sabse zyada paisa kis expense category par spend hua hai?" },
    { adminOnly: true, label: "Vegetables, Grocery & Food monthly compare", text: "Vegetables, Grocery, Food aur Other Expenses ka month-wise comparison karo." },
    { adminOnly: true, label: "Electricity, Water, Internet & Property Rent", text: "Electricity, Water, Internet aur Property Rent ka monthly expense comparison dikhao." },
    { adminOnly: true, label: "Continuously increasing expenses kaun se?", text: "Kaun se expenses har month continuously badh rahe hain?" },
    { adminOnly: true, label: "Weekly expenses & peak spend week", text: "December se latest month tak weekly expenses ka comparison karo. Kis week mein sabse zyada kharcha hua?" },
    { adminOnly: true, label: "Unnecessary spending areas identify karo", text: "Kis expense category mein unnecessary spending hone ki possibility hai?" },
    { adminOnly: true, label: "Last 3 months top increased expenses", text: "Pichhle 3 months mein kaun se expenses sabse zyada increase hue hain?" },
    { adminOnly: true, label: "Weekly vs Monthly expenses percentage %", text: "Total expenses mein se kitna percentage weekly expenses aur kitna monthly expenses ka hai?" },
    { adminOnly: true, label: "Top 5 areas to control expenses next month", text: "Owner ko agle month expenses control karne ke liye top 5 areas kaun se hone chahiye?" },

    // Staff Salary & Employee Analysis (13–22)
    { adminOnly: true, label: "Total staff, salary & monthly expenditure", text: "Total employees kitne hain, unki individual salary aur total monthly salary expenditure batao." },
    { adminOnly: true, label: "Total salary generated vs actual paid", text: "December 2026 se latest month tak total kitni salary generate hui aur actual kitni pay ki gayi?" },
    { adminOnly: true, label: "Highest & lowest salary employee", text: "Kis employee ki salary sabse zyada hai aur kiski sabse kam?" },
    { adminOnly: true, label: "Employee-wise paid & remaining dues", text: "Har employee ki total salary paid aur remaining dues ki report dikhao." },
    { adminOnly: true, label: "Highest staff salary expenditure month", text: "Kis month mein staff salary expenditure sabse zyada raha?" },
    { adminOnly: true, label: "Employee salary revisions & increases", text: "Kya kisi employee ki salary increase hui hai? Previous salary aur new salary compare karo." },
    { adminOnly: true, label: "Extra payments, bonus & deductions", text: "Total extra payments, bonuses, overtime aur deductions ka month-wise comparison karo." },
    { adminOnly: true, label: "Employee advance given & recovered", text: "Kis employee ko kitna advance diya gaya aur kitna recover ho chuka hai?" },
    { adminOnly: true, label: "Staff joining & leaving month-wise", text: "Employees ki joining aur leaving ka month-wise comparison dikhao." },
    { adminOnly: true, label: "Complete staff financial history", text: "Sabhi employees ki complete financial history dikhao, joining se lekar latest month tak." },

    // Visitor Enquiry & Admission Analysis (23–32)
    { adminOnly: false, label: "Dec 2026 se total visitor enquiries", text: "December 2026 se latest month tak total kitni visitor enquiries receive hui hain?" },
    { adminOnly: false, label: "Highest & lowest visitor enquiry month", text: "Kis month mein sabse zyada aur sabse kam enquiries aayi hain?" },
    { adminOnly: false, label: "Visitors status: New, Follow-up, Joined", text: "Kitne visitors New, Follow-up, Visited aur Joined status mein hain?" },
    { adminOnly: false, label: "Total enquiries vs actual admissions", text: "Total enquiries mein se kitne visitors actual admission mein convert hue?" },
    { adminOnly: false, label: "Visitor conversion rate month-wise", text: "Visitor enquiry conversion rate month-wise calculate karo." },
    { adminOnly: false, label: "Google, Instagram, Maps & Friend enquiries", text: "Google, Instagram, Google Maps aur Friend Reference mein se sabse zyada enquiries kis source se aayi hain?" },
    { adminOnly: false, label: "Best converting marketing source?", text: "Kis marketing source se sabse achhe admission conversions mile hain?" },
    { adminOnly: true, label: "Pending follow-up visitors & contact list", text: "Abhi kitni enquiries pending follow-up hain? Unke names aur contact details dikhao." },
    { adminOnly: false, label: "Prev vs current month enquiries compare", text: "Pichhle month aur current month ki enquiries aur admissions compare karo." },
    { adminOnly: false, label: "Top 5 suggestions to grow admissions", text: "Agle month admissions badhane ke liye data ke basis par top 5 suggestions do." },

    // PG Gallery & Reports Analysis (33–38)
    { adminOnly: false, label: "PG Gallery total photos & PDFs", text: "PG Gallery mein total kitni photos aur reports upload hui hain?" },
    { adminOnly: false, label: "Daily, Weekly & Monthly uploads compare", text: "Daily, Weekly aur Monthly uploads ka comparison dikhao." },
    { adminOnly: false, label: "Highest PG Gallery upload month", text: "Kis month mein sabse zyada gallery reports upload hui hain?" },
    { adminOnly: false, label: "Latest month PG Gallery date-wise list", text: "Latest month mein kaun-kaun si reports upload hui hain? Date-wise list dikhao." },
    { adminOnly: false, label: "Any missing Daily/Weekly/Monthly report?", text: "Kya kisi month ki daily, weekly ya monthly report missing hai?" },
    { adminOnly: false, label: "Complete PG Gallery upload history", text: "December 2026 se latest month tak complete PG Gallery upload history dikhao." },

    // Complete Business Intelligence & Rent/Storage (39–50)
    { adminOnly: true, label: "Complete financial summary (Dec -> Latest)", text: "December 2026 se latest month tak PG ka complete financial summary dikhao." },
    { adminOnly: true, label: "Old month vs New month performance", text: "Old month vs new month comparison karke batao ki business performance improve hui hai ya decline." },
    { adminOnly: true, label: "Top 5 increased expenses with %", text: "Kaun se 5 expenses sabse zyada increase hue hain? Percentage ke saath batao." },
    { adminOnly: true, label: "Reduced expenses & total savings", text: "Kaun se expenses reduce hue hain aur kitni savings hui hai?" },
    { adminOnly: true, label: "Staff Salary + PG Expenses combined", text: "Staff salary aur PG expenses ko combine karke total monthly expenditure dikhao." },
    { adminOnly: true, label: "Monthly income vs expenses profit/loss", text: "Monthly income aur expenses compare karke batao ki PG ko kitna profit ya loss hua." },
    { adminOnly: true, label: "Enquiries, admissions & expenses growth", text: "Visitor enquiries, admissions aur expenses ko compare karke business growth analyse karo." },
    { adminOnly: true, label: "Owner monthly performance report", text: "Owner ke liye monthly performance report banao jisme positive aur negative changes dono hon." },
    { adminOnly: true, label: "Where can PG save money?", text: "PG ke financial records analyse karke batao ki paisa kahan save kiya ja sakta hai." },
    { adminOnly: true, label: "Next month expense & salary budget [Est]", text: "Agle month ke liye expected expenses aur salary budget suggest karo, historical data ke basis par." },
    { adminOnly: true, label: "Owner Top 5 Priorities & Action Plan", text: "Main PG owner hoon. Mere complete database ko analyse karo aur top 5 cheezon aur next month actions batao." },
    { adminOnly: false, label: "March 2027 data check (Exist or Not)", text: "March 2027 ka complete data aur status check karke batao." },
    { adminOnly: true, label: "Pending / Unpaid rent students list", text: "Kis kis student ka rent pending ya unpaid hai?" },
    { adminOnly: true, label: "Security Deposit vs Monthly Rent", text: "Security deposit aur booking amount ko ordinary monthly rent se alag dikhao." },
    { adminOnly: true, label: "Supabase free storage remaining MB", text: "Supabase me kitna free storage aur database space bacha hai?" },
  ],

  getShuffledQuestions(isAdmin, forceReshuffle = false) {
    const allowed = this.SLIDER_QUESTIONS.filter((q) => isAdmin || !q.adminOnly);
    if (!forceReshuffle && Array.isArray(this._shuffledOrder) && this._shuffledOrder.length === allowed.length) {
      return this._shuffledOrder;
    }
    const copy = [...allowed];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    this._shuffledOrder = copy;
    return copy;
  },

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

  groupChatsByDay(chats) {
    const now = new Date();
    const istOffsetMs = 330 * 60 * 1000;
    const toIstDayNum = (d) => Math.floor((new Date(d).getTime() + istOffsetMs) / 86400000);
    const todayNum = toIstDayNum(now);

    const groups = { Today: [], "Yesterday (Kal)": [], "Day Before (Parso)": [], Older: [] };
    for (const c of chats || []) {
      const diff = todayNum - toIstDayNum(c.updated_at || c.created_at || now);
      if (diff <= 0) groups.Today.push(c);
      else if (diff === 1) groups["Yesterday (Kal)"].push(c);
      else if (diff === 2) groups["Day Before (Parso)"].push(c);
      else groups.Older.push(c);
    }
    return groups;
  },

  async refreshLiveData(silent = true) {
    try {
      const month = window.AppState.month || "2026-12";
      const isAdmin = window.AppState.role === "admin";
      const [aiRes, chatsRes, stRes] = await Promise.all([
        window.apiFetch(`/api/ai?month=${encodeURIComponent(month)}`),
        window.apiFetch("/api/ai?action=chats").catch(() => ({ chats: [] })),
        isAdmin ? window.apiFetch("/api/storage").catch(() => null) : Promise.resolve(null),
      ]);
      this.snapshot = aiRes?.snapshot || null;
      if (Array.isArray(chatsRes?.chats)) {
        this.chats = chatsRes.chats;
      }
      if (stRes?.ok) {
        this.storageData = stRes;
      }
      this.getShuffledQuestions(isAdmin, true);
      if (!silent) {
        window.AppNotifications.showToast("Synced", "Latest PG database & chat history loaded.", "success");
      }
    } catch (err) {
      if (!silent) {
        window.AppNotifications.showToast("Sync Error", err.message, "danger");
      }
    } finally {
      if (window.AppState.activeTab === "ai") {
        this.renderDomOnly();
      }
    }
  },

  render() {
    this.renderDomOnly();
    const curMonth = window.AppState.month || "2026-12";
    if (!this.snapshot || this.snapshot.focusMonth !== curMonth || this.chats.length === 0) {
      this.refreshLiveData(true);
    }
  },

  renderDomOnly() {
    const container = document.getElementById("tab-ai");
    if (!container) return;

    this.stopMarquee();

    const isAdmin = window.AppState.role === "admin";
    const prov = this.snapshot?.providerStatus || window.AppState.settings?.ai_provider_status || {};
    const grouped = this.groupChatsByDay(this.chats);
    const questions = this.getShuffledQuestions(isAdmin, false);
    const bottomTrackItems = [...questions, ...questions];
    // Reverse half offset on top slider so top & bottom show different random questions simultaneously
    const mid = Math.floor(questions.length / 2);
    const topOrdered = [...questions.slice(mid), ...questions.slice(0, mid)];
    const topTrackItems = [...topOrdered, ...topOrdered];

    const sidebarHtml = Object.entries(grouped)
      .filter(([, list]) => list.length > 0)
      .map(
        ([lbl, list]) => `
        <div class="ai-chat-group-label">${window.AppUtils.escapeHtml(lbl)}</div>
        ${list
          .map(
            (c) => `
          <div class="ai-history-item ${Number(this.activeChatId) === Number(c.id) ? "active" : ""}" data-chat-id="${c.id}">
            <span class="text-truncate flex-grow-1"><i class="bi bi-chat-left-text me-1 opacity-75"></i>${window.AppUtils.escapeHtml(c.title || "New Chat")}</span>
            <button type="button" class="btn btn-link btn-sm p-0 text-muted ai-del-one-chat-btn" data-id="${c.id}" title="Delete chat" style="font-size:11px;">
              <i class="bi bi-x"></i>
            </button>
          </div>
        `
          )
          .join("")}
      `
      )
      .join("");

    container.innerHTML = `
      <div class="ai-chatgpt-shell ${this.sidebarCollapsed ? "sidebar-collapsed" : ""}">
        <!-- Left Sidebar (Starts closed; opens/closes only when toggled by user/admin) -->
        <aside class="ai-sidebar">
          <div class="p-2 border-bottom border-secondary-subtle d-flex align-items-center justify-content-between gap-1">
            <button type="button" id="aiSidebarNewChatBtn" class="btn btn-glass-soft btn-sm flex-grow-1 text-start py-1 px-2" style="font-size:11.5px;">
              <i class="bi bi-pencil-square me-1"></i>New Chat
            </button>
            <button type="button" id="aiSidebarCloseBtn" class="btn btn-glass-soft btn-sm py-1 px-2" title="Close History">
              <i class="bi bi-x-lg"></i>
            </button>
          </div>

          <div class="ai-sidebar-list">
            ${
              sidebarHtml ||
              `<div class="text-center text-muted small py-4 px-2" style="font-size:11px;">
                Aapke Today / Kal / Parso ke chats yahan save honge.
              </div>`
            }
          </div>

          <div class="p-2 border-top border-secondary-subtle d-flex flex-column gap-1">
            ${
              this.chats.length > 0
                ? `<button type="button" id="aiClearOld5ChatsBtn" class="btn btn-glass-soft btn-sm text-danger w-100 py-1" style="font-size:11px;">
                    <i class="bi bi-trash3 me-1"></i>Clear Last 5 Old Chats
                  </button>`
                : ""
            }
            ${
              isAdmin
                ? `<button type="button" id="aiSidebarFilesBtn" class="btn btn-glass-dark btn-sm w-100 py-1" style="font-size:11px;">
                    <i class="bi bi-folder2-open me-1"></i>AI Reports &amp; Storage
                  </button>`
                : ""
            }
          </div>
        </aside>

        <!-- Clean Right Conversation Canvas -->
        <section class="ai-main">
          <!-- Minimal Top Header -->
          <div class="ai-topbar">
            <div class="d-flex align-items-center gap-2 min-w-0">
              <button type="button" id="aiToggleSidebarBtn" class="btn btn-glass-soft btn-sm px-2 py-1" title="Open / Close Chat History">
                <i class="bi bi-layout-sidebar"></i>
              </button>
              <span class="fw-bold small text-truncate">EliteMind AI</span>
              <span class="pill-badge ${prov.configured ? "pill-emerald" : "pill-indigo"} d-none d-sm-inline-flex" style="font-size:9.5px;padding:2px 7px;">
                ${prov.configured ? window.AppUtils.escapeHtml(prov.provider?.toUpperCase()) : "All PG Modules"}
              </span>
            </div>

            <div class="d-flex align-items-center gap-1 position-relative">
              <button type="button" id="aiToggleTopQsBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;" title="Hide or Show Top Questions Bar">
                <i class="bi ${this.showTopQuestions ? "bi-eye-slash" : "bi-eye"} me-1"></i>${this.showTopQuestions ? "Hide Top Qs" : "Top Qs"}
              </button>
              ${
                isAdmin
                  ? `<button type="button" id="aiTopFilesBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;" title="Generate PDF / Chart PNG &amp; Check Free Storage">
                      <i class="bi bi-file-earmark-bar-graph text-accent me-1"></i>Files / PDF
                    </button>`
                  : ""
              }
              <button type="button" id="aiClearMenuBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;" title="Clear Messages or Chats">
                <i class="bi bi-eraser me-1"></i>Clear
              </button>
              <button type="button" id="aiTopNewChatBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;" title="Start New Chat">
                <i class="bi bi-plus-lg"></i>
              </button>

              ${
                this.showClearMenu
                  ? `<div class="glass-card p-2 position-absolute end-0 top-100 mt-1 shadow" style="min-width:195px;z-index:40;border-radius:14px;">
                      <button type="button" id="aiClearLast5MsgsBtn" class="btn btn-glass-soft btn-sm w-100 text-start mb-1" style="font-size:11px;" ${this.messages.length === 0 ? "disabled" : ""}>
                        <i class="bi bi-chat-dots me-1 text-primary"></i>Clear Last 5 Messages
                      </button>
                      <button type="button" id="aiMenuClear5ChatsBtn" class="btn btn-glass-soft btn-sm w-100 text-start mb-1 text-danger" style="font-size:11px;" ${this.chats.length === 0 ? "disabled" : ""}>
                        <i class="bi bi-clock-history me-1"></i>Clear Last 5 Old Chats
                      </button>
                      <button type="button" id="aiClearCurrentAllBtn" class="btn btn-glass-soft btn-sm w-100 text-start text-danger" style="font-size:11px;" ${this.messages.length === 0 ? "disabled" : ""}>
                        <i class="bi bi-trash3 me-1"></i>Clear Current Chat
                      </button>
                    </div>`
                  : ""
              }
            </div>
          </div>

          <!-- Top Running Questions Bar (Below Files/PDF & Clear; hides when stopped/toggled off) -->
          ${
            this.showTopQuestions
              ? `<div id="aiTopSliderBar" class="ai-top-slider-bar">
                  <div class="ai-slider-wrap mb-0">
                    <button type="button" id="aiTopSlideLeftBtn" class="ai-slider-arrow" title="Slide Left">
                      <i class="bi bi-chevron-left"></i>
                    </button>
                    <div id="aiTopQuestionMarquee" class="ai-marquee-scroller">
                      <div class="ai-marquee-track">
                        ${topTrackItems
                          .map(
                            (q) => `
                          <button type="button" class="ai-slider-chip" data-prompt="${window.AppUtils.escapeHtml(q.text)}">
                            ${window.AppUtils.escapeHtml(q.label)}
                          </button>
                        `
                          )
                          .join("")}
                      </div>
                    </div>
                    <button type="button" id="aiTopSlideRightBtn" class="ai-slider-arrow" title="Slide Right">
                      <i class="bi bi-chevron-right"></i>
                    </button>
                  </div>
                </div>`
              : ""
          }

          <!-- Scrollable Chat Feed -->
          <div id="aiChatFeed" class="ai-chat-feed">
            ${
              this.messages.length === 0 && !this.sending
                ? `<div class="ai-empty-hero">
                    <div class="glass-inset d-flex align-items-center justify-content-center mb-3" style="width:50px;height:50px;border-radius:16px;">
                      <i class="bi bi-stars fs-4 text-accent"></i>
                    </div>
                    <h5 class="fw-bold mb-1">Ask EliteMind AI</h5>
                    <p class="small text-secondary mb-0" style="max-width:360px;">
                      Expense, Staff Salary, Visitor Enquiry, PG Gallery, Rent &amp; Business Analytics — Text, PDF ya Chart Image me answer paayein.
                    </p>
                  </div>`
                : this.messages
                    .map(
                      (msg, idx) => `
                    <div class="ai-msg-row ${msg.role === "user" ? "user" : "assistant"}">
                      <div class="${msg.role === "user" ? "chat-bubble-user" : "chat-bubble-ai"}">
                        <div>${this.formatReplyHtml(msg.text)}</div>
                        ${
                          msg.providerError
                            ? `<div class="mt-2 pt-1 border-top border-secondary-subtle text-warning" style="font-size:10px;">
                                <i class="bi bi-exclamation-triangle me-1"></i>${window.AppUtils.escapeHtml(msg.providerError)}
                              </div>`
                            : ""
                        }
                        ${
                          msg.role === "assistant" &&
                          Array.isArray(msg.suggestedActions) &&
                          msg.suggestedActions.length > 0
                            ? `<div class="d-flex flex-wrap gap-1 mt-2 pt-1 border-top border-secondary-subtle">
                                ${msg.suggestedActions
                                  .map(
                                    (act) => `
                                  <button type="button" class="btn ${act.type === "generate_pdf" ? "btn-glass-dark" : "btn-glass-emerald"} btn-sm py-1 px-2 ai-action-btn" data-action="${act.type}" data-msg-idx="${idx}" style="font-size:10.5px;">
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
                    .join("")
            }
            ${
              this.sending
                ? `<div class="ai-msg-row assistant">
                    <div class="chat-bubble-ai">
                      <span class="spinner-border spinner-border-sm me-1 text-accent"></span>Analyzing live PG database...
                    </div>
                  </div>`
                : ""
            }
          </div>

          <!-- Bottom Sticky Area: ALWAYS-VISIBLE Infinite Question Slider + Format Switcher + Composer -->
          <div class="ai-composer-area">
            <div class="ai-slider-wrap">
              <button type="button" id="aiSlideLeftBtn" class="ai-slider-arrow" title="Slide Left">
                <i class="bi bi-chevron-left"></i>
              </button>
              <div id="aiQuestionMarquee" class="ai-marquee-scroller">
                <div class="ai-marquee-track">
                  ${bottomTrackItems
                    .map(
                      (q) => `
                    <button type="button" class="ai-slider-chip" data-prompt="${window.AppUtils.escapeHtml(q.text)}">
                      ${window.AppUtils.escapeHtml(q.label)}
                    </button>
                  `
                    )
                    .join("")}
                </div>
              </div>
              <button type="button" id="aiSlideRightBtn" class="ai-slider-arrow" title="Slide Right">
                <i class="bi bi-chevron-right"></i>
              </button>
              <button type="button" id="aiShuffleQsBtn" class="ai-slider-arrow" title="Shuffle Questions">
                <i class="bi bi-shuffle"></i>
              </button>
            </div>

            <form id="aiChatForm" class="ai-composer-pill">
              <div class="ai-format-pill-group" title="Output Format">
                <button type="button" class="ai-format-pill-btn ${this.outputFormat === "text" ? "active" : ""}" data-out-fmt="text">Text</button>
                <button type="button" class="ai-format-pill-btn ${this.outputFormat === "pdf" ? "active" : ""}" data-out-fmt="pdf">PDF</button>
                <button type="button" class="ai-format-pill-btn ${this.outputFormat === "png" ? "active" : ""}" data-out-fmt="png">Image</button>
              </div>
              <input
                type="text"
                id="aiPromptInput"
                class="ai-composer-input"
                maxlength="1500"
                placeholder="Ask Expense, Staff Salary, Visitors, Gallery or any month..."
                ${this.sending ? "disabled" : ""}
                required
              />
              <button type="submit" id="aiSendBtn" class="ai-send-circle" ${this.sending ? "disabled" : ""} title="Send">
                <i class="bi bi-arrow-up fw-bold"></i>
              </button>
            </form>
          </div>
        </section>
      </div>
    `;

    const feed = document.getElementById("aiChatFeed");
    if (feed && this.messages.length > 0) {
      feed.scrollTop = feed.scrollHeight;
    }

    this.bindEvents();
    this.initAllInfiniteSliders();
  },

  stopMarquee() {
    for (const id of Object.values(this._marqueeRafs || {})) {
      cancelAnimationFrame(id);
    }
    this._marqueeRafs = {};
  },

  attachMarqueeLoop(scrollerId, leftBtnId, rightBtnId, initialDir = 0.55, initialOffset = 24) {
    const scroller = document.getElementById(scrollerId);
    if (!scroller) return;

    const wrapLoop = () => {
      const half = scroller.scrollWidth / 2;
      if (half <= 10) return;
      if (scroller.scrollLeft >= half) scroller.scrollLeft -= half;
      else if (scroller.scrollLeft <= 1) scroller.scrollLeft += half;
    };

    setTimeout(() => {
      const half = scroller.scrollWidth / 2;
      if (half > 20 && scroller.scrollLeft < 10) scroller.scrollLeft = Math.min(half - 10, initialOffset);
    }, 50);

    let glideDir = initialDir;
    const step = () => {
      if (!document.body?.contains?.(scroller)) return;
      if (!this._marqueePaused) {
        scroller.scrollLeft += glideDir;
        wrapLoop();
      }
      this._marqueeRafs[scrollerId] = requestAnimationFrame(step);
    };
    this._marqueeRafs[scrollerId] = requestAnimationFrame(step);

    scroller.addEventListener("mouseenter", () => { this._marqueePaused = true; });
    scroller.addEventListener("mouseleave", () => { this._marqueePaused = false; });
    scroller.addEventListener("touchstart", () => { this._marqueePaused = true; }, { passive: true });
    scroller.addEventListener("touchend", () => { setTimeout(() => { this._marqueePaused = false; }, 1200); }, { passive: true });
    scroller.addEventListener("scroll", wrapLoop, { passive: true });

    let isDragging = false;
    let startX = 0;
    let startScroll = 0;
    let movedDist = 0;
    scroller.addEventListener("pointerdown", (e) => {
      isDragging = true;
      movedDist = 0;
      startX = e.clientX;
      startScroll = scroller.scrollLeft;
      this._marqueePaused = true;
    });
    scroller.addEventListener("pointermove", (e) => {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      movedDist = Math.abs(dx);
      if (movedDist > 4) {
        scroller.scrollLeft = startScroll - dx;
        wrapLoop();
      }
    });
    const endDrag = () => { isDragging = false; };
    scroller.addEventListener("pointerup", endDrag);
    scroller.addEventListener("pointercancel", endDrag);

    document.getElementById(leftBtnId)?.addEventListener("click", () => {
      glideDir = -Math.abs(initialDir);
      scroller.scrollLeft -= 210;
      wrapLoop();
    });
    document.getElementById(rightBtnId)?.addEventListener("click", () => {
      glideDir = Math.abs(initialDir);
      scroller.scrollLeft += 210;
      wrapLoop();
    });

    scroller.querySelectorAll(".ai-slider-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        if (movedDist > 8) return;
        const prompt = chip.getAttribute("data-prompt");
        if (prompt) this.sendMessage(prompt);
      });
    });
  },

  initAllInfiniteSliders() {
    this.attachMarqueeLoop("aiQuestionMarquee", "aiSlideLeftBtn", "aiSlideRightBtn", 0.55, 24);
    if (this.showTopQuestions) {
      this.attachMarqueeLoop("aiTopQuestionMarquee", "aiTopSlideLeftBtn", "aiTopSlideRightBtn", -0.45, 320);
    }
  },

  bindEvents() {
    const startNewChat = () => {
      this.activeChatId = null;
      this.messages = [];
      this.showClearMenu = false;
      this.renderDomOnly();
    };

    document.getElementById("aiToggleSidebarBtn")?.addEventListener("click", () => {
      this.sidebarCollapsed = !this.sidebarCollapsed;
      this.renderDomOnly();
    });
    document.getElementById("aiSidebarCloseBtn")?.addEventListener("click", () => {
      this.sidebarCollapsed = true;
      this.renderDomOnly();
    });
    document.getElementById("aiToggleTopQsBtn")?.addEventListener("click", () => {
      this.showTopQuestions = !this.showTopQuestions;
      this.renderDomOnly();
    });
    document.getElementById("aiShuffleQsBtn")?.addEventListener("click", () => {
      this.getShuffledQuestions(window.AppState.role === "admin", true);
      this.renderDomOnly();
    });
    document.querySelectorAll("[data-out-fmt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.outputFormat = btn.getAttribute("data-out-fmt") || "text";
        this.renderDomOnly();
      });
    });

    document.getElementById("aiSidebarNewChatBtn")?.addEventListener("click", startNewChat);
    document.getElementById("aiTopNewChatBtn")?.addEventListener("click", startNewChat);

    document.getElementById("aiClearMenuBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.showClearMenu = !this.showClearMenu;
      this.renderDomOnly();
    });

    document.getElementById("aiClearLast5MsgsBtn")?.addEventListener("click", async () => {
      this.showClearMenu = false;
      if (this.activeChatId) {
        try {
          const res = await window.apiFetch(`/api/ai?clear_last5_msgs=${this.activeChatId}`, { method: "DELETE" });
          this.messages = res.chat?.messages || [];
          const idx = this.chats.findIndex((c) => Number(c.id) === Number(this.activeChatId));
          if (idx !== -1 && res.chat) this.chats[idx] = res.chat;
          window.AppNotifications.showToast("Cleared", "Removed last 5 messages.", "dark");
        } catch (err) {
          window.AppNotifications.showToast("Clear Error", err.message, "danger");
        }
      } else {
        this.messages = this.messages.length > 5 ? this.messages.slice(0, this.messages.length - 5) : [];
      }
      this.renderDomOnly();
    });

    document.getElementById("aiClearCurrentAllBtn")?.addEventListener("click", async () => {
      this.showClearMenu = false;
      if (this.activeChatId) {
        await window.apiFetch(`/api/ai?chatId=${this.activeChatId}`, { method: "DELETE" }).catch(() => {});
        this.chats = this.chats.filter((c) => Number(c.id) !== Number(this.activeChatId));
      }
      startNewChat();
    });

    const handleClearLast5Chats = async () => {
      this.showClearMenu = false;
      try {
        const res = await window.apiFetch("/api/ai?clear_last5_chats=1", { method: "DELETE" });
        await this.refreshLiveData(true);
        if (this.activeChatId && !this.chats.some((c) => Number(c.id) === Number(this.activeChatId))) {
          this.activeChatId = null;
          this.messages = [];
        }
        window.AppNotifications.showToast("Cleared Old Chats", `Removed ${res.clearedChatsCount || 0} oldest chat(s).`, "warning");
        this.renderDomOnly();
      } catch (err) {
        window.AppNotifications.showToast("Clear Error", err.message, "danger");
      }
    };
    document.getElementById("aiClearOld5ChatsBtn")?.addEventListener("click", handleClearLast5Chats);
    document.getElementById("aiMenuClear5ChatsBtn")?.addEventListener("click", handleClearLast5Chats);

    document.querySelectorAll(".ai-history-item").forEach((row) => {
      row.addEventListener("click", (e) => {
        if (e.target.closest(".ai-del-one-chat-btn")) return;
        const id = Number(row.dataset.chatId);
        const found = this.chats.find((c) => Number(c.id) === id);
        if (found) {
          this.activeChatId = found.id;
          this.messages = Array.isArray(found.messages) ? [...found.messages] : [];
          this.showClearMenu = false;
          this.sidebarCollapsed = true;
          this.renderDomOnly();
        }
      });
    });

    document.querySelectorAll(".ai-del-one-chat-btn").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const id = Number(btn.dataset.id);
        await window.apiFetch(`/api/ai?chatId=${id}`, { method: "DELETE" }).catch(() => {});
        this.chats = this.chats.filter((c) => Number(c.id) !== id);
        if (Number(this.activeChatId) === id) {
          this.activeChatId = null;
          this.messages = [];
        }
        this.renderDomOnly();
      });
    });

    const openStorageModal = () => this.openStorageReportsModal();
    document.getElementById("aiTopFilesBtn")?.addEventListener("click", openStorageModal);
    document.getElementById("aiSidebarFilesBtn")?.addEventListener("click", openStorageModal);

    document.getElementById("aiChatForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = document.getElementById("aiPromptInput");
      const text = String(inp?.value || "").trim();
      if (!text) return;
      inp.value = "";
      this.sendMessage(text);
    });

    document.querySelectorAll(".ai-action-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const idx = Number(b.dataset.msgIdx);
        const msg = Number.isInteger(idx) ? this.messages[idx] : null;
        if (b.dataset.action === "generate_pdf") this.generateAnswerPdf(msg);
        else if (b.dataset.action === "generate_png") this.generateAnswerPng(msg);
      });
    });
  },

  openStorageReportsModal() {
    if (window.AppState.role !== "admin") return;

    const buildBody = () => {
      const fs = this.storageData?.storageStats?.fileStorage;
      const db = this.storageData?.storageStats?.databaseStorage;
      const aiFiles = this.storageData?.aiFiles || [];
      const retentionPolicy = this.storageData?.retentionPolicy || window.AppState.settings?.ai_storage_retention || "immediate";
      const activeFiles = aiFiles.filter((f) => f.status !== "trashed");
      const trashedFiles = aiFiles.filter((f) => f.status === "trashed");
      const visibleFiles = this.storageTab === "trash" ? trashedFiles : activeFiles;

      window.AppModal.open(`
        <div class="p-3 p-sm-4">
          <div class="d-flex justify-content-between align-items-center mb-3">
            <div>
              <h5 class="fw-bold mb-0"><i class="bi bi-cloud-check-fill text-accent me-1"></i>AI Reports &amp; Supabase Free Storage</h5>
              <div class="small text-secondary">Generate Data PDF / Chart PNG &amp; manage Supabase bucket files</div>
            </div>
            <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1"><i class="bi bi-x-lg"></i></button>
          </div>

          <div class="d-flex gap-2 flex-wrap mb-3">
            <button type="button" id="aiGenPdfBtn" class="btn btn-glass-dark btn-sm flex-grow-1 py-2">
              <i class="bi bi-file-earmark-pdf-fill text-danger me-1"></i>Generate Data PDF
            </button>
            <button type="button" id="aiGenPngBtn" class="btn btn-glass-emerald btn-sm flex-grow-1 py-2">
              <i class="bi bi-bar-chart-fill me-1"></i>Generate Chart PNG
            </button>
          </div>

          ${
            fs
              ? `<div class="glass-inset p-3 mb-3">
                  <div class="d-flex justify-content-between align-items-center mb-1" style="font-size:11.5px;">
                    <span><strong>File Storage (1,024 MB Free):</strong> ${fs.usedMb} MB (${fs.totalFiles} files)</span>
                    <span class="mono-num fw-bold text-accent">${fs.freeMb} MB Free Bacha Hai</span>
                  </div>
                  <div class="progress rounded-pill mb-2" style="height:8px;background:rgba(15,23,42,0.08);">
                    <div class="progress-bar ${fs.usedPercent > 80 ? "bg-danger" : "bg-success"}" style="width:${Math.max(2, fs.usedPercent)}%"></div>
                  </div>
                  ${
                    db
                      ? `<div class="text-muted d-flex justify-content-between flex-wrap gap-1" style="font-size:10.5px;">
                          <span><strong>Postgres DB (500 MB Free):</strong> ${db.usedMb} MB • <strong>${db.freeMb} MB free</strong></span>
                          <span>Policy: <strong>${retentionPolicy === "trash_7d" ? "Soft Trash" : "Immediate Delete"}</strong></span>
                        </div>`
                      : ""
                  }
                </div>`
              : ""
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

          <div style="max-height:260px;overflow-y:auto;">
            ${
              visibleFiles.length === 0
                ? `<div class="glass-inset p-3 text-center small text-muted">${this.storageTab === "trash" ? "Trash is empty." : "No AI-generated files yet."}</div>`
                : visibleFiles
                    .map(
                      (f) => `
                  <div class="glass-inset p-2 mb-1 d-flex align-items-center justify-content-between gap-2 flex-wrap">
                    <div class="min-w-0">
                      <div class="fw-bold small text-truncate">
                        <span class="badge ${f.file_type === "pdf" ? "bg-danger" : "bg-primary"} me-1" style="font-size:9px;">${f.file_type.toUpperCase()}</span>
                        ${window.AppUtils.escapeHtml(f.title)}
                      </div>
                      <div class="text-muted mono-num" style="font-size:10px;">
                        ${(Number(f.size_bytes || 0) / 1024).toFixed(1)} KB • ${window.AppUtils.escapeHtml(f.billing_month || "-")}
                      </div>
                    </div>
                    <div class="d-flex align-items-center gap-1 flex-shrink-0">
                      ${
                        f.status === "active"
                          ? `<a href="${window.AppUtils.escapeHtml(f.view_url)}" target="_blank" class="btn btn-glass-soft btn-sm py-0 px-2" style="font-size:11px;">View</a>
                             <a href="${window.AppUtils.escapeHtml(f.download_url)}" class="btn btn-glass-soft btn-sm py-0 px-2 text-accent fw-bold" style="font-size:11px;">Download</a>
                             <button type="button" class="btn btn-glass-soft btn-sm py-0 px-2 text-danger ai-file-del-btn" data-id="${f.id}" style="font-size:11px;"><i class="bi bi-trash3-fill"></i></button>`
                          : `<button type="button" class="btn btn-glass-emerald btn-sm py-0 px-2 ai-file-restore-btn" data-id="${f.id}" style="font-size:11px;">Restore</button>
                             <button type="button" class="btn btn-glass-soft text-danger btn-sm py-0 px-2 ai-file-purge-btn" data-id="${f.id}" style="font-size:11px;">Delete Forever</button>`
                      }
                    </div>
                  </div>
                `
                    )
                    .join("")
            }
          </div>
        </div>
      `);

      document.getElementById("aiGenPdfBtn")?.addEventListener("click", async () => { await this.generateAndSavePdf(); buildBody(); });
      document.getElementById("aiGenPngBtn")?.addEventListener("click", async () => { await this.generateAndSaveChartPng(); buildBody(); });
      document.querySelectorAll("[data-ai-st-tab]").forEach((b) => {
        b.addEventListener("click", () => { this.storageTab = b.dataset.aiStTab; buildBody(); });
      });
      document.querySelectorAll(".ai-file-del-btn").forEach((b) => {
        b.addEventListener("click", async () => { await this.deleteFile(Number(b.dataset.id), false); buildBody(); });
      });
      document.querySelectorAll(".ai-file-purge-btn").forEach((b) => {
        b.addEventListener("click", async () => { await this.deleteFile(Number(b.dataset.id), true); buildBody(); });
      });
      document.querySelectorAll(".ai-file-restore-btn").forEach((b) => {
        b.addEventListener("click", async () => {
          await window.apiFetch("/api/storage", { method: "PATCH", body: JSON.stringify({ id: Number(b.dataset.id), action: "restore" }) });
          await this.refreshLiveData(true);
          buildBody();
        });
      });
      document.getElementById("aiEmptyTrashBtn")?.addEventListener("click", async () => {
        await window.apiFetch("/api/storage?empty_trash=1", { method: "DELETE" });
        await this.refreshLiveData(true);
        buildBody();
      });
    };

    buildBody();
  },

  async sendMessage(text) {
    if (this.sending) return;
    this.showClearMenu = false;
    const requestedFormat = this.outputFormat || "text";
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
          chatId: this.activeChatId,
        }),
      });

      const assistantMsg = {
        role: "assistant",
        text: res.reply,
        providerError: res.mode === "fallback_after_error" ? `Fallback used (${res.providerError})` : "",
        suggestedActions: res.suggestedActions || [],
        reportSpec: res.reportSpec || null,
      };
      this.messages.push(assistantMsg);

      if (res.chat?.id) {
        this.activeChatId = res.chat.id;
        const idx = this.chats.findIndex((c) => Number(c.id) === Number(res.chat.id));
        if (idx !== -1) this.chats[idx] = res.chat;
        else this.chats.unshift(res.chat);
      }

      if (requestedFormat === "pdf" && assistantMsg.suggestedActions.length > 0) {
        await this.generateAnswerPdf(assistantMsg);
      } else if (requestedFormat === "png" && assistantMsg.suggestedActions.length > 0) {
        await this.generateAnswerPng(assistantMsg);
      }
    } catch (err) {
      this.messages.push({ role: "assistant", text: `⚠️ **Error:** ${err.message}` });
    } finally {
      this.sending = false;
      this.renderDomOnly();
    }
  },

  async generateAnswerPdf(msg) {
    if (!msg || !msg.reportSpec) {
      return this.generateAnswerTextPdfOrExecutive(msg);
    }
    try {
      const spec = msg.reportSpec;
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      doc.setFillColor(11, 44, 94);
      doc.roundedRect(12, 10, 186, 22, 4, 4, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text(String(spec.title || "EliteMind AI Report").slice(0, 72), 16, 19);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.text(`${spec.subtitle || "The Elite Stay PG"} | Live Database Verified`, 16, 27);

      let y = 38;
      if (Array.isArray(spec.kpis) && spec.kpis.length > 0) {
        const cardW = (186 - (spec.kpis.length - 1) * 4) / spec.kpis.length;
        spec.kpis.forEach((k, i) => {
          const x = 12 + i * (cardW + 4);
          doc.setFillColor(244, 247, 251);
          doc.roundedRect(x, y, cardW, 16, 2, 2, "F");
          doc.setTextColor(71, 85, 105);
          doc.setFontSize(7.5);
          doc.text(String(k.label || "").slice(0, 22), x + 3, y + 6);
          doc.setTextColor(11, 44, 94);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(10);
          doc.text(String(k.val || "-").replace(/₹/g, "Rs. ").slice(0, 20), x + 3, y + 13);
          doc.setFont("helvetica", "normal");
        });
        y += 22;
      }

      if (Array.isArray(spec.rows) && spec.rows.length > 0 && Array.isArray(spec.headers)) {
        doc.autoTable({
          startY: y,
          head: [spec.headers],
          body: spec.rows.map((r) => r.map((c) => String(c || "").replace(/₹/g, "Rs. "))),
          styles: { fontSize: 8.2, cellPadding: 2.3 },
          headStyles: { fillColor: [11, 44, 94], textColor: 255 },
          margin: { left: 12, right: 12 },
        });
        y = (doc.lastAutoTable?.finalY || y + 40) + 8;
      }

      const plainSummary = String(msg.text || "")
        .replace(/\*\*/g, "")
        .replace(/₹/g, "Rs. ")
        .split("\n")
        .slice(0, 28);
      doc.setTextColor(30, 41, 59);
      doc.setFontSize(8.5);
      const wrapped = doc.splitTextToSize(plainSummary.join("\n"), 184);
      doc.text(wrapped, 12, Math.min(265, y));

      const safeSlug = String(spec.title || "ai-report").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32);
      const fileName = `EliteStay-${safeSlug}.pdf`;
      doc.save(fileName);

      if (window.AppState.role === "admin") {
        await window.apiFetch("/api/storage", {
          method: "POST",
          body: JSON.stringify({
            billingMonth: window.AppState.month || "2026-12",
            title: String(spec.title || "EliteMind AI Report"),
            fileName,
            fileType: "pdf",
            base64Data: doc.output("datauristring"),
          }),
        }).catch(() => {});
        await this.refreshLiveData(true);
      }
      window.AppNotifications.showToast("PDF Ready!", `${fileName} downloaded.`, "success");
    } catch (err) {
      window.AppNotifications.showToast("PDF Error", err.message, "danger");
    }
  },

  async generateAnswerTextPdfOrExecutive(msg) {
    if (!msg?.text && window.AppState.role === "admin") {
      return this.generateAndSavePdf();
    }
    try {
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      doc.setFillColor(11, 44, 94);
      doc.roundedRect(12, 10, 186, 22, 4, 4, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text("The Elite Stay PG — EliteMind AI Response", 16, 19);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.text(`Month: ${window.AppState.month || "2026-12"} | Verified Live DB`, 16, 27);

      const cleanText = String(msg?.text || "").replace(/\*\*/g, "").replace(/₹/g, "Rs. ");
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(9.5);
      const lines = doc.splitTextToSize(cleanText, 182);
      doc.text(lines, 14, 42);

      const fileName = `EliteStay-AI-${window.AppState.month || "2026-12"}.pdf`;
      doc.save(fileName);
      window.AppNotifications.showToast("PDF Downloaded", fileName, "success");
    } catch (err) {
      window.AppNotifications.showToast("PDF Error", err.message, "danger");
    }
  },

  async generateAnswerPng(msg) {
    if (!msg?.reportSpec && window.AppState.role === "admin") {
      return this.generateAndSaveChartPng();
    }
    try {
      const spec = msg?.reportSpec || {
        title: "The Elite Stay PG — AI Answer Summary",
        subtitle: `Month: ${window.AppState.month || "2026-12"}`,
        kpis: [],
        headers: [],
        rows: [],
        bars: [],
      };
      const W = 1600;
      const H = 920;
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");

      ctx.fillStyle = "#f4f7fb";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#0b2c5e";
      ctx.fillRect(0, 0, W, 114);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 34px sans-serif";
      ctx.fillText(String(spec.title || "EliteMind AI Visual").slice(0, 62), 46, 54);
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "20px sans-serif";
      ctx.fillText(`${spec.subtitle || "The Elite Stay PG"} • Verified Live Data`, 46, 90);

      if (Array.isArray(spec.kpis) && spec.kpis.length > 0) {
        const kw = Math.floor((W - 92 - (spec.kpis.length - 1) * 20) / spec.kpis.length);
        spec.kpis.forEach((k, i) => {
          const kx = 46 + i * (kw + 20);
          ctx.fillStyle = "#ffffff";
          ctx.strokeStyle = "#cbd5e1";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(kx, 140, kw, 126, 16);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#475569";
          ctx.font = "bold 16px sans-serif";
          ctx.fillText(String(k.label || "").toUpperCase(), kx + 20, 174);
          ctx.fillStyle = "#0f8a5f";
          ctx.font = "bold 32px sans-serif";
          ctx.fillText(String(k.val || "-"), kx + 20, 228);
        });
      }

      const contentTop = spec.kpis?.length ? 294 : 146;
      const hasBars = Array.isArray(spec.bars) && spec.bars.length > 0;
      const leftWidth = hasBars ? 760 : 1508;

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.roundRect(46, contentTop, leftWidth, H - contentTop - 46, 18);
      ctx.fill();
      ctx.fillStyle = "#0b2c5e";
      ctx.font = "bold 22px sans-serif";
      ctx.fillText("Summary Insights", 74, contentTop + 42);

      const cleanLines = String(msg?.text || "")
        .replace(/\*\*/g, "")
        .split("\n")
        .filter((l) => l.trim())
        .slice(0, 15);
      ctx.fillStyle = "#1e293b";
      ctx.font = "19px sans-serif";
      cleanLines.forEach((line, idx) => {
        ctx.fillText(line.slice(0, hasBars ? 62 : 112), 74, contentTop + 82 + idx * 32);
      });

      if (hasBars) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.roundRect(834, contentTop, 720, H - contentTop - 46, 18);
        ctx.fill();
        ctx.fillStyle = "#0b2c5e";
        ctx.font = "bold 22px sans-serif";
        ctx.fillText("Visual Breakdown", 862, contentTop + 42);
        const bars = spec.bars.slice(0, 6);
        const maxVal = Math.max(1, ...bars.map((b) => Number(b.value || 0)));
        const barSlot = Math.floor(640 / bars.length);
        const baseBottom = H - 108;
        bars.forEach((b, i) => {
          const val = Number(b.value || 0);
          const bx = 874 + i * barSlot;
          const bw = Math.min(78, barSlot - 22);
          const bh = Math.max(8, Math.round((val / maxVal) * 320));
          const by = baseBottom - bh;
          ctx.fillStyle = b.color || "#0f8a5f";
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, bh, [8, 8, 0, 0]);
          ctx.fill();
          ctx.fillStyle = "#0f172a";
          ctx.font = "bold 15px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(String(val.toLocaleString("en-IN")), bx + bw / 2, by - 10);
          ctx.fillText(String(b.label || "").slice(0, 12), bx + bw / 2, baseBottom + 26);
        });
        ctx.textAlign = "left";
      }

      const safeSlug = String(spec.title || "ai-chart").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32);
      const fileName = `EliteStay-${safeSlug}.png`;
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

      if (window.AppState.role === "admin") {
        await window.apiFetch("/api/storage", {
          method: "POST",
          body: JSON.stringify({
            billingMonth: window.AppState.month || "2026-12",
            title: String(spec.title || "EliteMind AI Visual Chart"),
            fileName,
            fileType: "png",
            base64Data: dataUrl,
          }),
        }).catch(() => {});
        await this.refreshLiveData(true);
      }
      window.AppNotifications.showToast("Image Downloaded!", fileName, "success");
    } catch (err) {
      window.AppNotifications.showToast("Image Error", err.message, "danger");
    }
  },

  async deleteFile(id, forcePermanent = false) {
    const qs = forcePermanent ? `?id=${id}&permanent=1` : `?id=${id}`;
    const res = await window.apiFetch(`/api/storage${qs}`, { method: "DELETE" });
    await this.refreshLiveData(true);
    window.AppNotifications.showToast(
      "File Deleted",
      res.actionTaken === "moved_to_trash" ? "Moved to Trash." : "Removed from Supabase Storage.",
      "warning"
    );
  },

  async ensureLatestSnapshot() {
    const month = window.AppState.month || "2026-12";
    const res = await window.apiFetch(`/api/ai?month=${encodeURIComponent(month)}`);
    this.snapshot = res.snapshot;
    return res.snapshot;
  },

  async generateAndSavePdf() {
    if (window.AppState.role !== "admin") return;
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
      doc.setFillColor(11, 44, 94);
      doc.roundedRect(12, 10, 186, 24, 4, 4, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13.5);
      doc.text(`${snap.pgName} — EliteMind AI Executive Report`, 18, 19);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.text(`Month: ${am.monthLabel} | Verified Live Supabase Data`, 18, 28);

      doc.setTextColor(11, 44, 94);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10.5);
      doc.text("1. Ordinary Monthly Rent, Expenses & Surplus (Excludes Deposits)", 12, 42);
      doc.autoTable({
        startY: 45,
        head: [["Metric", "Amount", "Accounting Note"]],
        body: [
          ["Expected Monthly Rent Roll", window.AppUtils.formatRs(r.expectedMonthlyRent), `${am.residentCounts.paymentRecords} records`],
          ["Actual Rent Collected (Received)", window.AppUtils.formatRs(r.actualRentCollected), `${r.collectionRatePct}% (${r.paidCount} Paid)`],
          ["Pending Rent Due (Unreceived)", window.AppUtils.formatRs(r.pendingRentDue), "NOT counted as received rent"],
          ["Total PG Expenses", window.AppUtils.formatRs(e.totalExpenses), `${e.entriesCount} entries`],
          ["Net Operating Surplus (Rent - Expenses)", window.AppUtils.formatRs(am.netOperatingSurplus), "Before held deposits"],
        ],
        styles: { fontSize: 8.5, cellPadding: 2.5 },
        headStyles: { fillColor: [11, 44, 94], textColor: 255 },
        margin: { left: 12, right: 12 },
      });

      let y = (doc.lastAutoTable?.finalY || 95) + 8;
      doc.setTextColor(15, 138, 95);
      doc.text("2. Security Deposits, Booking & Registration (Strictly Separate)", 12, y);
      doc.autoTable({
        startY: y + 3,
        head: [["Item", "Amount", "Rule"]],
        body: [
          ["Security Deposits Held", window.AppUtils.formatRs(d.totalSecurityDeposits), "Held separately — NOT rent"],
          ["Booking Amounts", window.AppUtils.formatRs(d.profileBookingFeesTotal), "Resident profile records"],
          ["Registration Fees", window.AppUtils.formatRs(d.profileRegistrationFeesTotal), "Resident profile records"],
        ],
        styles: { fontSize: 8.5, cellPadding: 2.4 },
        headStyles: { fillColor: [15, 138, 95], textColor: 255 },
        margin: { left: 12, right: 12 },
      });

      y = (doc.lastAutoTable?.finalY || 140) + 8;
      doc.setFillColor(254, 243, 199);
      doc.roundedRect(12, y, 186, 26, 3, 3, "F");
      doc.setTextColor(146, 64, 14);
      doc.setFontSize(9.5);
      doc.text(`3. [ESTIMATE / PROJECTION ONLY] ${proj.targetMonthLabel} Outlook — NOT AN ACTUAL RECORD`, 16, y + 8);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.text(`Est. Rent Collection: ${window.AppUtils.formatRs(proj.estimatedRentCollectionConservative)} | Est. Expenses: ${window.AppUtils.formatRs(proj.estimatedExpenses)} | Est. Net Surplus: ${window.AppUtils.formatRs(proj.estimatedNetSurplusConservative)}`, 16, y + 17);

      const fileName = `EliteStay-AI-Report-${am.month}.pdf`;
      doc.save(fileName);

      await window.apiFetch("/api/storage", {
        method: "POST",
        body: JSON.stringify({
          billingMonth: am.month,
          title: `EliteMind AI Executive Report (${am.monthLabel})`,
          fileName,
          fileType: "pdf",
          base64Data: doc.output("datauristring"),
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
    if (window.AppState.role !== "admin") return;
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
      ctx.fillStyle = "#0b2c5e";
      ctx.fillRect(0, 0, W, 118);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 34px sans-serif";
      ctx.fillText(`${snap.pgName} — Financial & Room Sharing Chart (${am.monthLabel})`, 46, 56);
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "20px sans-serif";
      ctx.fillText("Verified Live Data • Deposits & Pending Separated • Projections Labeled [ESTIMATE]", 46, 92);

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

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.roundRect(46, 326, 735, 440, 20);
      ctx.fill();
      ctx.fillStyle = "#0b2c5e";
      ctx.font = "bold 24px sans-serif";
      ctx.fillText("Actual Income vs Pending Due vs Expenses", 74, 370);
      const bars = [
        { lbl: "Expected", val: r.expectedMonthlyRent, col: "#1e293b" },
        { lbl: "Collected", val: r.actualRentCollected, col: "#0f8a5f" },
        { lbl: "Pending", val: r.pendingRentDue, col: "#dc2626" },
        { lbl: "Expenses", val: e.totalExpenses, col: "#f59e0b" },
        { lbl: "Surplus", val: Math.max(0, am.netOperatingSurplus), col: "#2563eb" },
      ];
      const maxVal = Math.max(1, ...bars.map((b) => b.val));
      bars.forEach((b, i) => {
        const bx = 86 + i * 134;
        const bh = Math.max(6, Math.round((b.val / maxVal) * 260));
        const by = 685 - bh;
        ctx.fillStyle = b.col;
        ctx.beginPath();
        ctx.roundRect(bx, by, 84, bh, [10, 10, 0, 0]);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.font = "bold 16px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(window.AppUtils.formatRs(b.val), bx + 42, by - 10);
        ctx.fillText(b.lbl, bx + 42, 715);
      });
      ctx.textAlign = "left";

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.roundRect(819, 326, 735, 440, 20);
      ctx.fill();
      ctx.fillStyle = "#0b2c5e";
      ctx.font = "bold 24px sans-serif";
      ctx.fillText("Room Sharing Rent Collection", 845, 370);
      const roomEntries = Object.entries(am.roomSharingBreakdown);
      const maxRoom = Math.max(1, ...roomEntries.map(([, s]) => s.expected));
      roomEntries.forEach(([rt, st], i) => {
        const ry = 420 + i * 82;
        ctx.fillStyle = "#0f172a";
        ctx.font = "bold 18px sans-serif";
        ctx.fillText(`${rt} (${st.residents} Res): ${window.AppUtils.formatRs(st.collected)}`, 850, ry + 18);
        ctx.fillStyle = "#e2e8f0";
        ctx.beginPath();
        ctx.roundRect(850, ry + 32, 660, 24, 12);
        ctx.fill();
        const fw = Math.max(st.collected > 0 ? 12 : 0, Math.round((st.collected / maxRoom) * 660));
        if (fw > 0) {
          ctx.fillStyle = "#0f8a5f";
          ctx.beginPath();
          ctx.roundRect(850, ry + 32, fw, 24, 12);
          ctx.fill();
        }
      });

      ctx.fillStyle = "#fef3c7";
      ctx.beginPath();
      ctx.roundRect(46, 792, 1508, 92, 16);
      ctx.fill();
      ctx.fillStyle = "#92400e";
      ctx.font = "bold 22px sans-serif";
      ctx.fillText(`[ESTIMATE / PROJECTION ONLY] ${proj.targetMonthLabel} Outlook: Est. Collection ${window.AppUtils.formatRs(proj.estimatedRentCollectionConservative)} | Est. Surplus ${window.AppUtils.formatRs(proj.estimatedNetSurplusConservative)}`, 74, 845);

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
