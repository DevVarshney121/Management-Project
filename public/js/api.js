/* ==========================================================================
   SHARED STATE & BACKEND API CALLER
   ========================================================================== */

window.AppState = {
  authenticated: false,
  role: null, // "admin" | "client"
  expiresAt: 0,
  remainingSeconds: 0,
  month: "2026-12",
  activeTab: "profiles",
  settings: {
    pg_name: "The Elite Stay PG",
    owner_phone: "918006234586",
    client_phone: "",
    whatsapp_mode: "web",
  },
  profiles: [],
  monthlyTrends: [],
  backups: [],
  notifications: [],
  filters: {
    search: "",
    residentType: "all",
    roomType: "all",
    paymentMode: "all",
    docStatus: "all",
    sortBy: "newest",
  },
};

/**
 * Simple helper to call backend /api/* endpoints.
 * Automatically locks the app if the 15-minute session expires (HTTP 401).
 */
window.apiFetch = async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  if (res.status === 401 && !url.includes("/api/auth/")) {
    if (window.AppAuth) {
      window.AppAuth.forceLock("15-minute security session expired. Please re-enter your password.");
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
