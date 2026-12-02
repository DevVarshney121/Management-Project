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
    return found ? found.label : monthKey;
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
};
