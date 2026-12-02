/* ==========================================================================
   AUTHENTICATION, 15-MINUTE AUTO-LOCK & FORGOT PASSWORD (DOB + OTP)
   ========================================================================== */

window.AppAuth = {
  timerInterval: null,

  init() {
    const loginForm = document.getElementById("loginForm");
    const pwdInput = document.getElementById("loginPassword");
    const toggleBtn = document.getElementById("togglePasswordBtn");
    const forgotBtn = document.getElementById("openForgotBtn");
    const lockBtn = document.getElementById("lockAppBtn");

    if (toggleBtn && pwdInput) {
      toggleBtn.addEventListener("click", () => {
        const isPwd = pwdInput.type === "password";
        pwdInput.type = isPwd ? "text" : "password";
        toggleBtn.innerHTML = isPwd ? `<i class="bi bi-eye-slash"></i>` : `<i class="bi bi-eye"></i>`;
      });
    }

    if (loginForm) {
      loginForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        await this.submitLogin();
      });
    }

    if (forgotBtn) {
      forgotBtn.addEventListener("click", () => this.openForgotModal());
    }

    if (lockBtn) {
      lockBtn.addEventListener("click", () => this.logoutManual());
    }

    // Re-check 15-min expiry immediately if phone screen wakes up or tab returns to foreground
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && window.AppState.authenticated) {
        if (Date.now() >= window.AppState.expiresAt) {
          this.forceLock("15-minute security session expired. Please re-enter your password.");
        }
      }
    });
  },

  async checkSession() {
    try {
      const res = await window.apiFetch("/api/auth/session");
      if (res?.authenticated) {
        window.AppState.authenticated = true;
        window.AppState.role = res.role;
        window.AppState.expiresAt = res.expiresAt || Date.now() + (res.remainingSeconds || 900) * 1000;
        this.showAppScreen();
        this.startAutoLockTimer();
        return true;
      }
    } catch {
      // Ignore & show login screen
    }
    this.showLoginScreen();
    return false;
  },

  async submitLogin() {
    const pwdInput = document.getElementById("loginPassword");
    const errBox = document.getElementById("loginError");
    const btn = document.getElementById("loginSubmitBtn");
    const card = document.getElementById("loginCard");
    const password = pwdInput.value.trim();

    errBox.classList.add("d-none");
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm"></span><span>Verifying...</span>`;

    try {
      const res = await window.apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ password }),
      });

      pwdInput.value = "";
      window.AppState.authenticated = true;
      window.AppState.role = res.role;
      window.AppState.expiresAt = res.expiresAt || Date.now() + 15 * 60 * 1000;

      this.showAppScreen();
      this.startAutoLockTimer();
      await window.AppMain.loadDashboard();

      window.AppNotifications.showToast(
        "Portal Unlocked",
        res.role === "admin"
          ? "Logged in with full management access (15 min timer)."
          : "Logged in to Client Report View (15 min timer).",
        "success"
      );
    } catch (err) {
      errBox.textContent = err.message || "Incorrect password.";
      errBox.classList.remove("d-none");
      card.classList.remove("animate-shake");
      void card.offsetWidth;
      card.classList.add("animate-shake");
      pwdInput.value = "";
      pwdInput.focus();
    } finally {
      btn.disabled = false;
      btn.innerHTML = `<i class="bi bi-unlock-fill"></i><span>Unlock Portal</span>`;
    }
  },

  startAutoLockTimer() {
    this.stopAutoLockTimer();
    const updateLabel = () => {
      const remainingMs = Math.max(0, (window.AppState.expiresAt || 0) - Date.now());
      const totalSec = Math.ceil(remainingMs / 1000);
      const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
      const secs = String(totalSec % 60).padStart(2, "0");

      const el = document.getElementById("sessionTimerLabel");
      if (el) el.textContent = `${mins}:${secs}`;

      if (remainingMs <= 0) {
        this.forceLock("15-minute security session finished. Please re-enter your password.");
      }
    };

    updateLabel();
    this.timerInterval = setInterval(updateLabel, 1000);
  },

  stopAutoLockTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  },

  async logoutManual() {
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    } catch {
      // ignore
    }
    this.forceLock("Portal locked successfully.");
  },

  forceLock(message) {
    this.stopAutoLockTimer();
    window.AppState.authenticated = false;
    window.AppState.role = null;
    window.AppState.profiles = [];
    window.AppModal.close();
    this.showLoginScreen(message);
  },

  showLoginScreen(noticeMsg = "") {
    document.getElementById("mainAppScreen").classList.add("d-none");
    document.getElementById("loginScreen").classList.remove("d-none");
    const errBox = document.getElementById("loginError");
    if (noticeMsg) {
      errBox.textContent = noticeMsg;
      errBox.classList.remove("d-none");
    } else {
      errBox.classList.add("d-none");
    }
    setTimeout(() => document.getElementById("loginPassword")?.focus(), 100);
  },

  showAppScreen() {
    document.getElementById("loginScreen").classList.add("d-none");
    document.getElementById("mainAppScreen").classList.remove("d-none");

    const badge = document.getElementById("roleBadge");
    if (badge) {
      const isAdmin = window.AppState.role === "admin";
      badge.className = `pill-badge ${isAdmin ? "pill-emerald" : "pill-indigo"}`;
      badge.textContent = isAdmin ? "Admin" : "Client View";
    }
  },

  openForgotModal() {
    let resetToken = "";

    const renderModal = () => {
      window.AppModal.open(`
        <div class="p-3 p-sm-4">
          <div class="d-flex align-items-center justify-content-between mb-3">
            <div>
              <h5 class="fw-bold mb-0"><i class="bi bi-key-fill text-success me-2"></i>Recover Password</h5>
              <div class="small text-secondary">Verify via Owner Date of Birth or Mobile OTP</div>
            </div>
            <button type="button" class="btn btn-glass-soft btn-sm px-2" data-close-modal="1">
              <i class="bi bi-x-lg"></i>
            </button>
          </div>

          <div id="forgotAlertBox" class="alert d-none small py-2 px-3 rounded-4 mb-3"></div>

          <!-- Step 1: Verify Identity -->
          <div id="forgotStep1">
            <ul class="nav nav-pills nav-fill glass-inset p-1 mb-3" role="tablist">
              <li class="nav-item">
                <button class="nav-link active rounded-4 fw-bold small py-2" data-bs-toggle="pill" data-bs-target="#paneDob" type="button">
                  <i class="bi bi-calendar-heart me-1"></i>Date of Birth
                </button>
              </li>
              <li class="nav-item">
                <button class="nav-link rounded-4 fw-bold small py-2" data-bs-toggle="pill" data-bs-target="#paneOtp" type="button">
                  <i class="bi bi-phone-fill me-1"></i>Mobile OTP
                </button>
              </li>
            </ul>

            <div class="tab-content">
              <!-- Option 1: DOB -->
              <div class="tab-pane fade show active" id="paneDob">
                <form id="dobVerifyForm">
                  <label class="form-label small fw-bold text-secondary">Enter Owner Date of Birth (DD-MM-YYYY)</label>
                  <input type="text" id="dobInput" class="form-control glass-input mb-2" placeholder="DD-MM-YYYY (e.g. 05-06-2006)" required />
                  <button type="submit" class="btn btn-glass-dark w-100 py-2">
                    <i class="bi bi-shield-check me-1"></i>Verify Date of Birth
                  </button>
                </form>
              </div>

              <!-- Option 2: OTP on 8006234586 -->
              <div class="tab-pane fade" id="paneOtp">
                <form id="sendOtpForm" class="mb-3">
                  <label class="form-label small fw-bold text-secondary">Registered Owner Number</label>
                  <div class="input-group">
                    <input type="tel" id="otpPhoneInput" class="form-control glass-input" value="8006234586" readonly />
                    <button type="submit" id="sendOtpBtn" class="btn btn-glass-emerald px-3">Send OTP</button>
                  </div>
                </form>

                <form id="verifyOtpForm" class="d-none">
                  <label class="form-label small fw-bold text-secondary">Enter 6-Digit OTP</label>
                  <div class="input-group">
                    <input type="text" id="otpCodeInput" class="form-control glass-input mono-num" maxlength="6" placeholder="6-digit OTP" required />
                    <button type="submit" class="btn btn-glass-dark px-3">Verify OTP</button>
                  </div>
                </form>
              </div>
            </div>
          </div>

          <!-- Step 2: Set New Password (Shown after verification) -->
          <form id="forgotStep2" class="d-none">
            <div class="mb-2">
              <label class="form-label small fw-bold text-secondary">Select Account Password to Update</label>
              <select id="resetTargetRole" class="form-select glass-input">
                <option value="admin">Admin Password (Full Access)</option>
                <option value="client">Client Password (View-Only Report)</option>
              </select>
            </div>
            <div class="mb-3">
              <label class="form-label small fw-bold text-secondary">New Password (min 4 characters)</label>
              <input type="text" id="resetNewPassword" class="form-control glass-input" minlength="4" placeholder="Enter new password" required />
            </div>
            <button type="submit" class="btn btn-glass-emerald w-100 py-2">
              <i class="bi bi-check2-circle me-1"></i>Save New Password
            </button>
          </form>
        </div>
      `);

      const alertBox = document.getElementById("forgotAlertBox");
      const showMsg = (text, kind = "danger") => {
        alertBox.className = `alert alert-${kind} small py-2 px-3 rounded-4 mb-3`;
        alertBox.textContent = text;
        alertBox.classList.remove("d-none");
      };

      const moveToStep2 = (token, msg) => {
        resetToken = token;
        showMsg(msg, "success");
        document.getElementById("forgotStep1").classList.add("d-none");
        document.getElementById("forgotStep2").classList.remove("d-none");
      };

      document.getElementById("dobVerifyForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const dob = document.getElementById("dobInput").value.trim();
        try {
          const res = await window.apiFetch("/api/auth/forgot-password", {
            method: "POST",
            body: JSON.stringify({ action: "verify_dob", dob }),
          });
          moveToStep2(res.resetToken, res.message);
        } catch (err) {
          showMsg(err.message, "danger");
        }
      });

      document.getElementById("sendOtpForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = document.getElementById("sendOtpBtn");
        btn.disabled = true;
        try {
          const phone = document.getElementById("otpPhoneInput").value;
          const res = await window.apiFetch("/api/auth/forgot-password", {
            method: "POST",
            body: JSON.stringify({ action: "send_otp", phone }),
          });
          showMsg(res.message, "success");
          document.getElementById("verifyOtpForm").classList.remove("d-none");
        } catch (err) {
          showMsg(err.message, "warning");
        } finally {
          btn.disabled = false;
        }
      });

      document.getElementById("verifyOtpForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const otp = document.getElementById("otpCodeInput").value.trim();
        try {
          const res = await window.apiFetch("/api/auth/forgot-password", {
            method: "POST",
            body: JSON.stringify({ action: "verify_otp", otp }),
          });
          moveToStep2(res.resetToken, res.message);
        } catch (err) {
          showMsg(err.message, "danger");
        }
      });

      document.getElementById("forgotStep2").addEventListener("submit", async (e) => {
        e.preventDefault();
        const targetRole = document.getElementById("resetTargetRole").value;
        const newPassword = document.getElementById("resetNewPassword").value.trim();
        try {
          const res = await window.apiFetch("/api/auth/forgot-password", {
            method: "POST",
            body: JSON.stringify({
              action: "reset_password",
              resetToken,
              targetRole,
              newPassword,
            }),
          });
          showMsg(res.message, "success");
          setTimeout(() => window.AppModal.close(), 1400);
        } catch (err) {
          showMsg(err.message, "danger");
        }
      });
    };

    renderModal();
  },
};
