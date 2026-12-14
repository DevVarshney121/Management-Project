/* ==========================================================================
   NOTIFICATIONS (CLEAN GLASS TOAST + COMPACT DRAWER + WHATSAPP & BRANDED EMAIL)
   ========================================================================== */

window.AppNotifications = {
  showToast(title, message, type = "dark") {
    if (
      window.AppState?.role !== "admin" &&
      /supabase|synced/i.test(`${title || ""} ${message || ""}`)
    ) {
      return;
    }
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
    const monthLabel = window.AppUtils.getMonthLabel(window.AppState.month);
    const s = window.AppState.settings || {};
    const clientPhone = s.client_phone || "919319800234";
    const clientEmail = s.mail_from_email || "theelitestaypghostel@gmail.com";
    let showComposer = false;

    window.apiFetch("/api/notifications", { method: "PATCH" })
      .then(() => {
        for (const item of window.AppState.notifications) {
          if (isAdmin) item.is_read_admin = true;
          else item.is_read_client = true;
        }
        window.AppNotifications.updateUnreadBadge();
      })
      .catch(() => {});

    const renderModal = () => {
      const list = window.AppState.notifications || [];
      const itemsHtml =
        list.length === 0
          ? `<div class="text-center py-4 text-secondary small">No notifications.</div>`
          : list
              .map(
                (n) => `
            <div class="glass-card p-2 px-3 mb-2">
              <div class="d-flex align-items-center justify-content-between gap-2">
                <span class="fw-bold small text-truncate">${window.AppUtils.escapeHtml(n.title)}</span>
                <div class="d-flex align-items-center gap-1 flex-shrink-0">
                  ${
                    n.billing_month
                      ? `<span class="pill-badge ${String(n.category || "").includes("email") ? "pill-emerald" : "pill-indigo"}" style="font-size:9.5px;padding:1px 6px;">${window.AppUtils.escapeHtml(n.billing_month)}</span>`
                      : ""
                  }
                  ${
                    isAdmin
                      ? `<button type="button" class="btn btn-glass-soft btn-sm py-0 px-1 text-danger del-notif-btn" data-notif-id="${n.id}" title="Delete notification" style="font-size:11px;">
                          <i class="bi bi-trash3-fill"></i>
                        </button>`
                      : ""
                  }
                </div>
              </div>
              <p class="mb-1 text-secondary mt-1" style="font-size:11.5px;line-height:1.35;">${window.AppUtils.escapeHtml(n.message)}</p>
              <div class="d-flex align-items-center justify-content-between text-muted" style="font-size:10px;">
                <span>${window.AppUtils.formatDateTime(n.created_at)}</span>
                <span>${String(n.category || "").includes("email") ? "WhatsApp & Email" : "In-App / WhatsApp"}</span>
              </div>
            </div>
          `
              )
              .join("");

      const composerHtml =
        isAdmin && showComposer
          ? `
        <div class="glass-inset p-3 mb-3">
          <div class="fw-bold small mb-2"><i class="bi bi-megaphone-fill text-success me-1"></i>Send Update Alert (WhatsApp + Email)</div>
          <input type="text" id="notifTitleInput" class="form-control form-control-sm glass-input mb-2" value="Portal Update — ${window.AppUtils.escapeHtml(monthLabel)}" placeholder="Notification Title" />
          <textarea id="notifMsgInput" rows="2" class="form-control form-control-sm glass-input mb-2" placeholder="Write update message for client...">Hello! ${window.AppUtils.escapeHtml(monthLabel)} ka PG report &amp; portal data update kar diya gaya hai. Kripya portal check karein.</textarea>

          <div class="row g-2 align-items-center mb-2">
            <div class="col-12 col-sm-5">
              <div class="form-check form-switch mb-1">
                <input class="form-check-input" type="checkbox" id="notifSendWaCheck" checked />
                <label class="form-check-label small fw-bold" for="notifSendWaCheck">WhatsApp (+${window.AppUtils.escapeHtml(clientPhone)})</label>
              </div>
              <div class="form-check form-switch">
                <input class="form-check-input" type="checkbox" id="notifSendEmailCheck" checked />
                <label class="form-check-label small fw-bold" for="notifSendEmailCheck">Branded Email</label>
              </div>
            </div>
            <div class="col-12 col-sm-7">
              <label class="form-label mb-1 fw-bold" style="font-size:10.5px;">Client Notification Email</label>
              <input type="email" id="notifEmailToInput" class="form-control form-control-sm glass-input" value="${window.AppUtils.escapeHtml(clientEmail)}" placeholder="theelitestaypghostel@gmail.com" />
            </div>
          </div>

          <div class="d-flex flex-wrap gap-2 align-items-center">
            <button type="button" id="sendDualAlertBtn" class="btn btn-glass-emerald btn-sm px-3 py-1">
              <i class="bi bi-send-fill me-1"></i>Send Notification
            </button>
            <span class="text-muted" style="font-size:10.5px;">
              Client: +${window.AppUtils.escapeHtml(clientPhone)} • Admin: +${window.AppUtils.escapeHtml(s.owner_phone || "918006234586")}
            </span>
          </div>
          <div id="waQuickLinksBox" class="mt-2 d-none"></div>
        </div>
      `
          : "";

      window.AppModal.open(`
        <div class="p-3 p-sm-4">
          <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-3">
            <div>
              <h6 class="fw-bold mb-0"><i class="bi bi-bell-fill text-success me-1"></i>Notifications (${list.length})</h6>
            </div>
            <div class="d-flex align-items-center gap-1 flex-wrap">
              ${
                isAdmin
                  ? `<button type="button" id="toggleNotifComposerBtn" class="btn btn-glass-soft btn-sm px-2 py-1" style="font-size:11px;">
                      <i class="bi bi-plus-circle me-1 text-success"></i>${showComposer ? "Hide Alert" : "Send Alert"}
                    </button>`
                  : ""
              }
              ${
                isAdmin && list.length > 0
                  ? `<button type="button" id="clearLast5NotifsBtn" class="btn btn-glass-soft btn-sm px-2 py-1 text-danger" style="font-size:11px;" title="Delete 5 notifications to free database space">
                      <i class="bi bi-eraser me-1"></i>Clear 5
                    </button>`
                  : ""
              }
              <button type="button" class="btn btn-glass-soft btn-sm px-2 py-1" data-close-modal="1">
                <i class="bi bi-x-lg"></i>
              </button>
            </div>
          </div>

          ${composerHtml}

          <div style="max-height:58dvh;overflow-y:auto;">
            ${itemsHtml}
          </div>
        </div>
      `);

      document.getElementById("toggleNotifComposerBtn")?.addEventListener("click", () => {
        showComposer = !showComposer;
        renderModal();
      });

      document.getElementById("clearLast5NotifsBtn")?.addEventListener("click", async () => {
        try {
          const res = await window.apiFetch("/api/notifications?clear_last5=1", { method: "DELETE" });
          const removedSet = new Set(res.deletedIds || []);
          window.AppState.notifications = (window.AppState.notifications || []).filter((n) => !removedSet.has(n.id));
          window.AppNotifications.updateUnreadBadge();
          window.AppNotifications.showToast("Cleared", `Deleted ${(res.deletedIds || []).length} notification(s).`, "dark");
          renderModal();
        } catch (err) {
          window.AppNotifications.showToast("Delete Error", err.message, "danger");
        }
      });

      document.querySelectorAll(".del-notif-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const id = Number(btn.dataset.notifId);
          if (!id) return;
          try {
            await window.apiFetch(`/api/notifications?id=${id}`, { method: "DELETE" });
            window.AppState.notifications = (window.AppState.notifications || []).filter((n) => Number(n.id) !== id);
            window.AppNotifications.updateUnreadBadge();
            renderModal();
          } catch (err) {
            window.AppNotifications.showToast("Delete Error", err.message, "danger");
          }
        });
      });

      const sendBtn = document.getElementById("sendDualAlertBtn");
      if (sendBtn) {
        sendBtn.addEventListener("click", async () => {
          const title = document.getElementById("notifTitleInput").value.trim();
          const message = document.getElementById("notifMsgInput").value.trim();
          const sendWhatsapp = Boolean(document.getElementById("notifSendWaCheck")?.checked);
          const sendEmail = Boolean(document.getElementById("notifSendEmailCheck")?.checked);
          const emailTo = String(document.getElementById("notifEmailToInput")?.value || "").trim();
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
                send_whatsapp: sendWhatsapp,
                send_email: sendEmail,
                email_to: emailTo,
              }),
            });
            window.AppState.notifications.unshift(res.notification);
            const emailStatusMsg = res.emailResult?.requested
              ? res.emailResult.sent
                ? `Email sent to ${res.emailResult.to}!`
                : `Email queued (${res.emailResult.reason || "use link below"}).`
              : "App + WhatsApp alert saved.";
            window.AppNotifications.showToast(
              res.emailResult?.sent ? "Alert + Email Sent!" : "Alert Saved!",
              emailStatusMsg,
              "success"
            );

            const box = document.getElementById("waQuickLinksBox");
            if (box) {
              const links = [];
              if (res.whatsappLinks?.clientUrl) {
                links.push(
                  `<a href="${res.whatsappLinks.clientUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-success rounded-pill"><i class="bi bi-whatsapp me-1"></i>WhatsApp Client (+${window.AppUtils.escapeHtml(clientPhone)})</a>`
                );
              }
              if (res.whatsappLinks?.adminUrl) {
                links.push(
                  `<a href="${res.whatsappLinks.adminUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-success rounded-pill"><i class="bi bi-whatsapp me-1"></i>WhatsApp Admin</a>`
                );
              }
              if (res.emailResult?.requested) {
                if (res.emailResult.sent) {
                  links.push(
                    `<span class="pill-badge pill-emerald" style="font-size:11px;"><i class="bi bi-envelope-check-fill me-1"></i>Email Sent to ${window.AppUtils.escapeHtml(res.emailResult.to)} ✓</span>`
                  );
                } else if (res.emailResult.mailtoUrl) {
                  links.push(
                    `<a href="${res.emailResult.mailtoUrl}" class="btn btn-sm btn-primary rounded-pill"><i class="bi bi-envelope-fill me-1"></i>Send via Mail App</a>`
                  );
                }
              }
              if (links.length) {
                box.innerHTML = `<div class="d-flex flex-wrap gap-2 align-items-center">${links.join("")}</div>`;
                box.classList.remove("d-none");
              }
            }
          } catch (err) {
            window.AppNotifications.showToast("Alert Failed", err.message, "danger");
          } finally {
            sendBtn.disabled = false;
            sendBtn.innerHTML = `<i class="bi bi-send-fill me-1"></i>Send Notification`;
          }
        });
      }
    };

    renderModal();
  },
};
