/* ==========================================================================
   NOTIFICATIONS (GLASS TOAST + BELL DRAWER + DUAL ADMIN & CLIENT WHATSAPP)
   ========================================================================== */

window.AppNotifications = {
  showToast(title, message, type = "dark") {
    const stack = document.getElementById("toastStack");
    if (!stack) return;

    const iconMap = {
      success: "bi-check-circle-fill text-success",
      warning: "bi-exclamation-triangle-fill text-warning",
      danger: "bi-shield-exclamation text-danger",
      dark: "bi-bell-fill text-info",
    };

    const toast = document.createElement("div");
    toast.className = "glass-toast d-flex align-items-start gap-2";
    toast.innerHTML = `
      <i class="bi ${iconMap[type] || iconMap.dark} mt-1"></i>
      <div class="flex-grow-1 min-w-0">
        <div class="fw-bold small">${window.AppUtils.escapeHtml(title)}</div>
        <div class="text-white-50" style="font-size:12px;">${window.AppUtils.escapeHtml(message)}</div>
      </div>
      <button type="button" class="btn-close btn-close-white btn-sm ms-1" style="font-size:9px;"></button>
    `;

    toast.querySelector(".btn-close").addEventListener("click", () => toast.remove());
    stack.appendChild(toast);

    setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, 4500);
  },

  updateUnreadBadge() {
    const dot = document.getElementById("notifUnreadDot");
    if (!dot) return;

    const isAdmin = window.AppState.role === "admin";
    const unread = (window.AppState.notifications || []).filter((n) =>
      isAdmin ? !n.is_read_admin : !n.is_read_client
    ).length;

    if (unread > 0) {
      dot.textContent = unread > 9 ? "9+" : String(unread);
      dot.classList.remove("d-none");
    } else {
      dot.classList.add("d-none");
    }
  },

  async openCenter() {
    const isAdmin = window.AppState.role === "admin";
    const list = window.AppState.notifications || [];
    const monthLabel = window.AppUtils.getMonthLabel(window.AppState.month);
    const s = window.AppState.settings || {};

    // Mark notifications as read in background
    window.apiFetch("/api/notifications", { method: "PATCH" })
      .then(() => {
        for (const item of window.AppState.notifications) {
          if (isAdmin) item.is_read_admin = true;
          else item.is_read_client = true;
        }
        window.AppNotifications.updateUnreadBadge();
      })
      .catch(() => {});

    const itemsHtml =
      list.length === 0
        ? `<div class="text-center py-4 text-secondary small">No notifications yet.</div>`
        : list
            .map(
              (n) => `
          <div class="glass-card p-3 mb-2">
            <div class="d-flex align-items-center justify-content-between gap-2 mb-1">
              <span class="fw-bold small">${window.AppUtils.escapeHtml(n.title)}</span>
              <span class="pill-badge ${n.category === "whatsapp" ? "pill-emerald" : "pill-indigo"}" style="font-size:10px;">
                ${window.AppUtils.escapeHtml(n.billing_month || "Portal")}
              </span>
            </div>
            <p class="mb-1 text-secondary" style="font-size:12px;">${window.AppUtils.escapeHtml(n.message)}</p>
            <div class="d-flex align-items-center justify-content-between text-muted" style="font-size:10px;">
              <span>${window.AppUtils.formatDateTime(n.created_at)}</span>
              <span>${n.whatsapp_sent_admin || n.whatsapp_sent_client ? "WhatsApp Sent" : "In-App Alert"}</span>
            </div>
          </div>
        `
            )
            .join("");

    const adminComposerHtml = isAdmin
      ? `
      <div class="glass-inset p-3 mb-3">
        <div class="fw-bold small mb-2"><i class="bi bi-whatsapp text-success me-1"></i>Send Report Ready Alert (Admin + Client)</div>
        <div class="mb-2">
          <input type="text" id="notifTitleInput" class="form-control form-control-sm glass-input" value="Report Ready — ${window.AppUtils.escapeHtml(monthLabel)}" />
        </div>
        <div class="mb-2">
          <textarea id="notifMsgInput" rows="2" class="form-control form-control-sm glass-input">Your ${window.AppUtils.escapeHtml(monthLabel)} resident profile report (${window.AppState.profiles.length} profiles) is updated and ready to view on The Elite Stay PG Portal.</textarea>
        </div>
        <div class="d-flex flex-wrap gap-2 align-items-center">
          <button type="button" id="sendDualAlertBtn" class="btn btn-glass-emerald btn-sm px-3 py-2">
            <i class="bi bi-send-fill me-1"></i>Send App + WhatsApp Alert
          </button>
          <span class="text-muted" style="font-size:11px;">
            Admin: +${window.AppUtils.escapeHtml(s.owner_phone || "918006234586")}
            ${s.client_phone ? `• Client: +${window.AppUtils.escapeHtml(s.client_phone)}` : "• Add Client No. in More → Settings"}
          </span>
        </div>
        <div id="waQuickLinksBox" class="mt-2 d-none"></div>
      </div>
    `
      : "";

    window.AppModal.open(`
      <div class="p-3 p-sm-4">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h5 class="fw-bold mb-0"><i class="bi bi-bell-fill text-success me-2"></i>Notifications Center</h5>
            <div class="text-muted small">Live updates for Admin &amp; Client</div>
          </div>
          <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1">
            <i class="bi bi-x-lg"></i>
          </button>
        </div>

        ${adminComposerHtml}

        <div style="max-height:52dvh;overflow-y:auto;">
          ${itemsHtml}
        </div>
      </div>
    `);

    const sendBtn = document.getElementById("sendDualAlertBtn");
    if (sendBtn) {
      sendBtn.addEventListener("click", async () => {
        const title = document.getElementById("notifTitleInput").value.trim();
        const message = document.getElementById("notifMsgInput").value.trim();
        if (!message) return;

        sendBtn.disabled = true;
        sendBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Sending...`;
        try {
          const res = await window.apiFetch("/api/notifications", {
            method: "POST",
            body: JSON.stringify({
              title,
              message,
              billing_month: window.AppState.month,
            }),
          });
          window.AppState.notifications.unshift(res.notification);
          window.AppNotifications.showToast("Alert Sent!", "In-app notification saved for Admin & Client.", "success");

          const box = document.getElementById("waQuickLinksBox");
          if (box && res.whatsappLinks) {
            const links = [];
            if (res.whatsappLinks.adminUrl) {
              links.push(
                `<a href="${res.whatsappLinks.adminUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-success rounded-pill"><i class="bi bi-whatsapp me-1"></i>WhatsApp Admin</a>`
              );
            }
            if (res.whatsappLinks.clientUrl) {
              links.push(
                `<a href="${res.whatsappLinks.clientUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-success rounded-pill"><i class="bi bi-whatsapp me-1"></i>WhatsApp Client</a>`
              );
            }
            if (links.length) {
              box.innerHTML = `<div class="small text-secondary mb-1">Tap to open WhatsApp directly:</div><div class="d-flex flex-wrap gap-2">${links.join("")}</div>`;
              box.classList.remove("d-none");
            }
          }
        } catch (err) {
          window.AppNotifications.showToast("Alert Failed", err.message, "danger");
        } finally {
          sendBtn.disabled = false;
          sendBtn.innerHTML = `<i class="bi bi-send-fill me-1"></i>Send App + WhatsApp Alert`;
        }
      });
    }
  },
};
