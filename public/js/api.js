/* ==========================================================================
   SHARED STATE, THEME & SOUND PREFERENCES, AND BACKEND API CALLER
   ========================================================================== */

window.AppState = {
  authenticated: false,
  role: null, // "admin" | "client"
  expiresAt: 0,
  remainingSeconds: 0,
  month: "2026-12",
  activeTab: "expenses",
  profileViewMode: "cards", // "cards" | "table"
  showProfileCharts: false,
  showProfileFilters: false,
  showProfileExports: false,
  expenseViewMode: "cards", // "cards" | "table"
  showExpenseCharts: false, // Hidden by default; toggled by clicking Charts button in Expenses
  showExpenseFilters: false,
  showExpenseExports: false,
  showExpenseInsights: false,
  paymentViewMode: "cards", // "cards" | "table"
  showPaymentCharts: false, // Hidden by default; toggled by clicking the Charts button
  showPaymentFilters: false,
  showPaymentExports: false,
  showPaymentInsights: false,
  showVisitorCharts: false,
  showVisitorFilters: false,
  showShowcaseFilters: false,
  showStaffCharts: false,
  showStaffFilters: false,
  showBedFilters: false,
  bedFilters: {
    search: "",
    status: "all", // "all" | "available" | "full"
    roomType: "all",
  },
  vaultShowLimit: 5, // Show 5 PDF backups at a time with "Show More"
  expenseVaultLimit: 5,
  paymentVaultLimit: 5,
  expenseCardLimit: 6, // Show 6 expense cards at a time with "Show More" (Quick View shows all)
  paymentCardLimit: 6,
  billGalleryLimit: 4, // Show 4 bill photos at a time with "Show More"
  paymentGalleryLimit: 4,
  compareMonthA: "2026-12",
  compareMonthB: "2027-01",
  compareCatLimit: 8,
  payCompareMonthA: "2026-12",
  payCompareMonthB: "2027-01",
  payCompareLimit: 8,
  settings: {
    pg_name: "The Elite Stay PG",
    owner_phone: "918006234586",
    client_phone: "",
    whatsapp_mode: "web",
    payment_due_day: 5,
    payment_penalty_per_day: 100,
  },
  profiles: [],
  monthlyTrends: [],
  expenses: [],
  expenseTrends: [],
  payments: [],
  paymentTrends: [],
  backups: [],
  notifications: [],
  visitorSummary: { totalAll: 0, monthCount: 0, newCount: 0, convertedCount: 0 },
  staffSummary: { totalEmployees: 0, activeEmployees: 0, leftEmployees: 0, paidTotal: 0, payrollTotal: 0, rosterSalaryTotal: 0, hasPayrollEntries: false },
  filters: {
    search: "",
    residentType: "all",
    roomType: "all",
    paymentMode: "all",
    docStatus: "all",
    sortBy: "newest",
    favoritesOnly: false,
  },
  expenseFilters: {
    period: "all", // "all" | "week1" | "week2" | "week3" | "week4" | "custom"
    dateFrom: "",
    dateTo: "",
    frequency: "all",
    submittedBy: "all",
    search: "",
    sortBy: "date_asc",
    favoritesOnly: false,
  },
  paymentFilters: {
    status: "all", // "all" | "Paid" | "Partial" | "Unpaid" | "Overdue" | "pending_any"
    residentType: "all",
    roomType: "all",
    paymentMode: "all",
    amountType: "all",
    search: "",
    sortBy: "newest",
    favoritesOnly: false,
  },
  showcaseFilters: {
    month: "2026-12", // "all" | "2026-12" .. "2027-12"
    periodType: "all", // "daily" | "weekly" | "monthly" | "all"
    weekNumber: "all", // "all" | "1" | "2" | "3" | "4"
    entryDate: "",
    mediaType: "all", // "all" | "image" | "pdf"
    category: "all",
    search: "",
  },
  visitorFilters: {
    scope: "month", // "month" (Header Month wise) | "all"
    search: "",
    status: "all",
    roomRequired: "all",
    referralSource: "all",
    sortBy: "newest",
    favoritesOnly: false,
  },
  staffFilters: {
    subTab: "payroll", // "overview" | "payroll" | "employees" | "joinleave" | "attendance" | "leaves" | "changes" | "financials" | "settlement" | "reports" | "policy"
    payrollViewMode: "cards", // "cards" | "table"
    search: "",
    paymentStatus: "all",
    role: "all",
    empStatus: "all",
    changeFilter: "all",
    attEmpId: "all",
    leaveStatus: "all",
    reportType: "monthly_salary",
  },
};

/**
 * Appearance Themes ("emerald" | "blue" | "bw") + Click Sound Toggle (Web Audio API)
 */
window.AppPreferences = {
  audioCtx: null,
  theme: "emerald",
  soundEnabled: false,

  init() {
    try {
      const savedTheme = localStorage.getItem("elite_mgmt_theme") || "emerald";
      const savedSound = localStorage.getItem("elite_mgmt_sound") === "true";
      this.setTheme(savedTheme, false);
      this.soundEnabled = savedSound;
    } catch {
      this.setTheme("emerald", false);
    }

    // Play a soft tactile click sound whenever user taps interactive controls (when ON)
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (!this.soundEnabled) return;
        const interactive = e.target.closest(
          "button, a, select, .dock-btn, .view-mode-btn, [data-profile-card], .theme-option-btn"
        );
        if (interactive) this.playClickSound();
      },
      { passive: true }
    );
  },

  setTheme(themeName, persist = true) {
    const valid = ["emerald", "blue", "bw"].includes(themeName) ? themeName : "emerald";
    this.theme = valid;
    document.documentElement.setAttribute("data-theme", valid);
    if (persist) {
      try {
        localStorage.setItem("elite_mgmt_theme", valid);
      } catch {
        // ignore storage restrictions
      }
    }
    if (window.AppState.authenticated && window.AppState.activeTab === "profiles" && window.AppCharts) {
      window.AppCharts.renderProfileCharts(
        window.AppState.profiles,
        window.AppState.monthlyTrends
      );
    } else if (
      window.AppState.authenticated &&
      window.AppState.activeTab === "payments" &&
      window.AppState.paymentViewMode === "cards" &&
      window.AppState.showPaymentCharts &&
      window.AppCharts
    ) {
      window.AppCharts.renderPaymentCharts(
        window.AppState.payments,
        window.AppState.paymentTrends
      );
    } else if (
      window.AppState.authenticated &&
      window.AppState.activeTab === "expenses" &&
      window.AppState.expenseViewMode === "cards" &&
      window.AppState.showExpenseCharts &&
      window.AppCharts
    ) {
      window.AppCharts.renderExpenseCharts(
        window.AppState.expenses,
        window.AppState.expenseTrends
      );
    }
  },

  setSoundEnabled(enabled) {
    this.soundEnabled = Boolean(enabled);
    try {
      localStorage.setItem("elite_mgmt_sound", String(this.soundEnabled));
    } catch {
      // ignore
    }
    if (this.soundEnabled) {
      this.playClickSound();
    }
  },

  playClickSound() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      if (!this.audioCtx) {
        this.audioCtx = new AudioContextClass();
      }
      if (this.audioCtx.state === "suspended") {
        this.audioCtx.resume();
      }
      const now = this.audioCtx.currentTime;
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.045);

      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    } catch {
      // ignore audio context errors
    }
  },
};

/**
 * Simple helper to call backend /api/* endpoints.
 * Automatically locks the app if the 15-minute session expires (HTTP 401).
 */
window.apiFetch = async function apiFetch(url, options = {}) {
  const fetchOpts = {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  };
  if (
    fetchOpts.body &&
    typeof fetchOpts.body === "object" &&
    (fetchOpts.body.constructor === Object || Array.isArray(fetchOpts.body))
  ) {
    fetchOpts.body = JSON.stringify(fetchOpts.body);
  }
  const res = await fetch(url, fetchOpts);

  if (res.status === 401 && !url.includes("/api/auth/")) {
    if (window.AppAuth) {
      window.AppAuth.forceLock("15-minute security session expired. Please enter your password.");
    }
    throw new Error("Session locked. Please log in again.");
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.data = data;
    err.status = res.status;
    throw err;
  }
  return data;
};
