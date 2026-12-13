/* ==========================================================================
   EASY CONFIGURATION FILE — EDIT MONTHS OR DEFAULT IMAGE URLS HERE!
   ========================================================================== */

window.AppConfig = {
  PG_DEFAULT_NAME: "The Elite Stay PG",

  // Dropdown Months: December 2026 + January 2027 to December 2027
  MONTH_OPTIONS: [
    { value: "2026-12", label: "December 2026", short: "Dec 2026" },
    { value: "2027-01", label: "January 2027", short: "Jan 2027" },
    { value: "2027-02", label: "February 2027", short: "Feb 2027" },
    { value: "2027-03", label: "March 2027", short: "Mar 2027" },
    { value: "2027-04", label: "April 2027", short: "Apr 2027" },
    { value: "2027-05", label: "May 2027", short: "May 2027" },
    { value: "2027-06", label: "June 2027", short: "Jun 2027" },
    { value: "2027-07", label: "July 2027", short: "Jul 2027" },
    { value: "2027-08", label: "August 2027", short: "Aug 2027" },
    { value: "2027-09", label: "September 2027", short: "Sep 2027" },
    { value: "2027-10", label: "October 2027", short: "Oct 2027" },
    { value: "2027-11", label: "November 2027", short: "Nov 2027" },
    { value: "2027-12", label: "December 2027", short: "Dec 2027" },
  ],

  // Simple Sample Document URLs (You can change these image paths anytime!)
  SAMPLE_URLS: {
    paymentReceipt: "/assets/samples/receipt-sample.svg",
    aadhaarFront: "/assets/samples/aadhaar-front.svg",
    aadhaarBack: "/assets/samples/aadhaar-back.svg",
    studentId: "/assets/samples/id-student.svg",
    employeeId: "/assets/samples/id-employee.svg",
  },
};

window.AppUtils = {
  escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  },

  formatCurrency(amount) {
    const num = Number(amount || 0);
    return "₹" + num.toLocaleString("en-IN");
  },

  formatRs(amount) {
    const num = Number(amount || 0);
    return "Rs. " + num.toLocaleString("en-IN");
  },

  formatDate(val) {
    if (!val) return "-";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  },

  formatDateTime(val) {
    if (!val) return "-";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  },

  getMonthLabel(monthKey) {
    const found = window.AppConfig.MONTH_OPTIONS.find((m) => m.value === monthKey);
    if (found) return found.label;
    const m = String(monthKey || "").match(/^(\d{4})-(\d{2})$/);
    if (m) {
      const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
      }
    }
    return monthKey;
  },

  ensureMonths(monthKeys = []) {
    const opts = window.AppConfig.MONTH_OPTIONS;
    let added = false;
    for (const k of monthKeys || []) {
      const s = String(k || "").trim();
      if (!/^\d{4}-\d{2}$/.test(s)) continue;
      if (!opts.some((m) => m.value === s)) {
        const d = new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, 1));
        const label = d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
        const short = d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
        opts.push({ value: s, label, short });
        added = true;
      }
    }
    if (added) {
      opts.sort((a, b) => a.value.localeCompare(b.value));
      const select = document.getElementById("monthSelect");
      if (select) {
        const cur = window.AppState?.month || select.value;
        select.innerHTML = opts
          .map((m) => `<option value="${m.value}" ${m.value === cur ? "selected" : ""}>${m.short}</option>`)
          .join("");
      }
    }
  },

  isPdfUrl(url) {
    const s = String(url || "").toLowerCase();
    return s.includes(".pdf") || s.includes("application/pdf");
  },

  /**
   * Turns Google Drive URLs (from Google Sheets Form_Responses) into clean image/preview URLs.
   */
  extractDriveId(url) {
    const s = String(url || "");
    const m1 = s.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (m1) return m1[1];
    const m2 = s.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (m2) return m2[1];
    return "";
  },

  getPreviewUrl(rawUrl) {
    const s = String(rawUrl || "").trim();
    if (!s) return "";
    if (s.includes("drive.google.com")) {
      const id = window.AppUtils.extractDriveId(s);
      if (id) return `https://drive.google.com/thumbnail?id=${id}&sz=w1000`;
    }
    return s;
  },

  getInitials(name) {
    const parts = String(name || "R").trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return parts[0].slice(0, 2).toUpperCase();
  },

  MAX_UPLOAD_BYTES: 200 * 1024, // 204,800 bytes (Exact 200 KB limit)

  IMAGE_LIMIT_ERROR:
    "Image size 200 KB se zyada nahi honi chahiye. Please 200 KB ya usse chhoti image upload karein.",

  PDF_LIMIT_ERROR:
    "PDF size 200 KB se zyada nahi honi chahiye. Please 200 KB ya usse chhoti PDF upload karein.",

  /**
   * Common frontend upload validator for all Image & PDF file inputs across the website.
   * Allows <= 204,800 bytes (200 KB); clears input & shows error immediately if larger.
   */
  validateUploadFile(file, inputEl = null, showNotice = true) {
    if (!file) return { ok: true };
    const name = String(file.name || "").toLowerCase();
    const mime = String(file.type || "").toLowerCase();
    const isPdf = mime === "application/pdf" || name.endsWith(".pdf");

    if (Number(file.size || 0) > window.AppUtils.MAX_UPLOAD_BYTES) {
      const error = isPdf ? window.AppUtils.PDF_LIMIT_ERROR : window.AppUtils.IMAGE_LIMIT_ERROR;
      if (inputEl && "value" in inputEl) {
        try {
          inputEl.value = "";
        } catch {
          // ignore
        }
      }
      if (showNotice) {
        if (window.AppNotifications?.showToast) {
          window.AppNotifications.showToast("Size Limit Exceeded (Max 200 KB)", error, "danger");
        } else {
          window.alert(error);
        }
        const modalPanel = document.querySelector("#modalContainer .glass-modal-panel");
        if (modalPanel) {
          let errBox = modalPanel.querySelector(".upload-limit-error-box");
          if (!errBox) {
            errBox = document.createElement("div");
            errBox.className = "upload-limit-error-box alert alert-danger py-2 px-3 small rounded-4 mx-3 mt-2 mb-0";
            modalPanel.insertBefore(errBox, modalPanel.firstChild);
          }
          errBox.innerHTML = `<i class="bi bi-exclamation-triangle-fill me-1"></i>${window.AppUtils.escapeHtml(error)}`;
        }
      }
      return { ok: false, error, isPdf };
    }

    document.querySelectorAll("#modalContainer .upload-limit-error-box").forEach((el) => el.remove());
    return { ok: true, isPdf };
  },
};
