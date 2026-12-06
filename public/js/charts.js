/* ==========================================================================
   CHARTS & ANALYTICS (Chart.js — Matches Active App Theme!)
   ========================================================================== */

window.AppCharts = {
  instances: {},

  getThemeAccent() {
    const theme = window.AppPreferences?.theme || "emerald";
    if (theme === "blue") {
      return {
        dark: false,
        main: "rgba(37, 99, 235, 0.82)",
        line: "#1d4ed8",
        fill: "rgba(59, 130, 246, 0.16)",
        palette: ["#2563eb", "#0ea5e9", "#6366f1", "#38bdf8", "#1e40af"],
      };
    }
    if (theme === "bw") {
      return {
        dark: true,
        main: "rgba(59, 130, 246, 0.88)",
        line: "#fbbf24",
        fill: "rgba(59, 130, 246, 0.22)",
        palette: ["#3b82f6", "#38bdf8", "#f59e0b", "#6366f1", "#22d3ee"],
      };
    }
    return {
      dark: false,
      main: "rgba(15, 138, 95, 0.8)",
      line: "#4f46e5",
      fill: "rgba(79, 70, 229, 0.16)",
      palette: ["#0f8a5f", "#4f46e5", "#f59e0b", "#ec4899", "#06b6d4"],
    };
  },

  destroyAll() {
    for (const key of Object.keys(this.instances)) {
      if (this.instances[key]) {
        this.instances[key].destroy();
        delete this.instances[key];
      }
    }
  },

  renderProfileCharts(profiles, monthlyTrends) {
    if (typeof Chart === "undefined") return;
    this.destroyAll();

    const colors = this.getThemeAccent();
    const tickColor = colors.dark ? "#cbd5e1" : "#475569";
    const gridColor = colors.dark ? "rgba(148, 163, 184, 0.12)" : "rgba(15, 23, 42, 0.06)";

    // 1. Monthly Trend Chart (Dec 2026 -> Dec 2027)
    const trendCanvas = document.getElementById("chartMonthlyTrend");
    if (trendCanvas) {
      const labels = (monthlyTrends || []).map((t) => {
        const opt = window.AppConfig.MONTH_OPTIONS.find((m) => m.value === t.month);
        return opt ? opt.short : t.month;
      });
      const counts = (monthlyTrends || []).map((t) => t.count);
      const rents = (monthlyTrends || []).map((t) => Math.round((t.totalRent || 0) / 1000));

      this.instances.trend = new Chart(trendCanvas, {
        type: "bar",
        data: {
          labels,
          datasets: [
            {
              label: "Residents",
              data: counts,
              backgroundColor: colors.main,
              borderRadius: 8,
              yAxisID: "y",
            },
            {
              label: "Rent (₹ in K)",
              data: rents,
              type: "line",
              borderColor: colors.line,
              backgroundColor: colors.fill,
              fill: true,
              tension: 0.35,
              pointRadius: 3,
              yAxisID: "y1",
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 }, color: tickColor } },
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10 }, color: tickColor } },
            y: { beginAtZero: true, grid: { color: gridColor }, ticks: { precision: 0, font: { size: 10 }, color: tickColor } },
            y1: {
              position: "right",
              beginAtZero: true,
              grid: { drawOnChartArea: false },
              ticks: { font: { size: 10 }, color: tickColor, callback: (v) => `₹${v}k` },
            },
          },
        },
      });
    }

    // 2. Room Sharing Distribution (Doughnut)
    const roomCanvas = document.getElementById("chartRoomTypes");
    if (roomCanvas) {
      const roomMap = {};
      for (const p of profiles) {
        const rt = p.room_type || "Other";
        roomMap[rt] = (roomMap[rt] || 0) + 1;
      }
      const labels = Object.keys(roomMap);
      const values = Object.values(roomMap);

      this.instances.room = new Chart(roomCanvas, {
        type: "doughnut",
        data: {
          labels: labels.length ? labels : ["No Data"],
          datasets: [
            {
              data: values.length ? values : [1],
              backgroundColor: values.length ? colors.palette : ["#cbd5e1"],
              borderWidth: 2,
              borderColor: colors.dark ? "#0f172a" : "#ffffff",
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "62%",
          plugins: {
            legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 }, color: tickColor } },
          },
        },
      });
    }

    // 3. Payment Mode & Resident Type Breakdown (Bar)
    const payCanvas = document.getElementById("chartPaymentModes");
    if (payCanvas) {
      const payMap = { Online: 0, Cash: 0, "Online & Cash": 0 };
      let studentsCount = 0;
      let employeesCount = 0;

      for (const p of profiles) {
        const pm = p.payment_mode || "Online";
        payMap[pm] = (payMap[pm] || 0) + 1;
        if (p.resident_type === "Employee") employeesCount += 1;
        else studentsCount += 1;
      }

      this.instances.pay = new Chart(payCanvas, {
        type: "bar",
        data: {
          labels: ["Online", "Cash", "Online & Cash", "Students", "Employees"],
          datasets: [
            {
              label: "Count",
              data: [
                payMap.Online || 0,
                payMap.Cash || 0,
                payMap["Online & Cash"] || 0,
                studentsCount,
                employeesCount,
              ],
              backgroundColor: colors.palette,
              borderRadius: 10,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10 }, color: tickColor } },
            y: { beginAtZero: true, grid: { color: gridColor }, ticks: { precision: 0, font: { size: 10 }, color: tickColor } },
          },
        },
      });
    }
  },

  renderExpenseCharts(allMonthExpenses, expenseTrends) {
    if (typeof Chart === "undefined") return;
    this.destroyAll();

    const colors = this.getThemeAccent();
    const tickColor = colors.dark ? "#cbd5e1" : "#475569";
    const gridColor = colors.dark ? "rgba(148, 163, 184, 0.12)" : "rgba(15, 23, 42, 0.06)";

    // 1. Week 1 – Week 4 Comparison Chart
    const weekCanvas = document.getElementById("chartExpenseWeeks");
    if (weekCanvas) {
      const weekTotals = [0, 0, 0, 0];
      for (const e of allMonthExpenses || []) {
        const w = Math.min(4, Math.max(1, Number(e.week_number || 1)));
        weekTotals[w - 1] += Number(e.total_amount || 0);
      }
      this.instances.expWeeks = new Chart(weekCanvas, {
        type: "bar",
        data: {
          labels: ["Week 1 (1–7)", "Week 2 (8–14)", "Week 3 (15–21)", "Week 4 (22–End)"],
          datasets: [
            {
              label: "Expense (₹)",
              data: weekTotals,
              backgroundColor: colors.palette.slice(0, 4),
              borderRadius: 10,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10 }, color: tickColor } },
            y: {
              beginAtZero: true,
              grid: { color: gridColor },
              ticks: { font: { size: 10 }, color: tickColor, callback: (v) => `₹${v.toLocaleString("en-IN")}` },
            },
          },
        },
      });
    }

    // 2. Category Breakdown Doughnut
    const catCanvas = document.getElementById("chartExpenseCategories");
    if (catCanvas) {
      const catMap = {};
      for (const e of allMonthExpenses || []) {
        const cats = e.category_amounts || {};
        for (const [k, v] of Object.entries(cats)) {
          catMap[k] = (catMap[k] || 0) + Number(v || 0);
        }
      }
      const sorted = Object.entries(catMap).sort((a, b) => b[1] - a[1]);
      const top = sorted.slice(0, 6);
      const restSum = sorted.slice(6).reduce((s, [, v]) => s + v, 0);
      if (restSum > 0) top.push(["Other Categories", restSum]);

      this.instances.expCats = new Chart(catCanvas, {
        type: "doughnut",
        data: {
          labels: top.length ? top.map(([k]) => k) : ["No Expense"],
          datasets: [
            {
              data: top.length ? top.map(([, v]) => v) : [1],
              backgroundColor: top.length ? [...colors.palette, "#10b981", "#f43f5e"] : ["#cbd5e1"],
              borderWidth: 2,
              borderColor: colors.dark ? "#0f172a" : "#ffffff",
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "60%",
          plugins: {
            legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 10 }, color: tickColor } },
          },
        },
      });
    }

    // 3. Monthly Expense Trend (Dec 2026 - Dec 2027)
    const trendCanvas = document.getElementById("chartExpenseMonthlyTrend");
    if (trendCanvas) {
      const labels = (expenseTrends || []).map((t) => {
        const opt = window.AppConfig.MONTH_OPTIONS.find((m) => m.value === t.month);
        return opt ? opt.short : t.month;
      });
      const totals = (expenseTrends || []).map((t) => Math.round(Number(t.totalExpense || 0)));

      this.instances.expTrend = new Chart(trendCanvas, {
        type: "line",
        data: {
          labels,
          datasets: [
            {
              label: "Monthly Expense (₹)",
              data: totals,
              borderColor: colors.line,
              backgroundColor: colors.fill,
              fill: true,
              tension: 0.35,
              pointRadius: 3,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 }, color: tickColor } },
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10 }, color: tickColor } },
            y: {
              beginAtZero: true,
              grid: { color: gridColor },
              ticks: { font: { size: 10 }, color: tickColor, callback: (v) => `₹${v.toLocaleString("en-IN")}` },
            },
          },
        },
      });
    }
  },

  renderPaymentCharts(payments, paymentTrends) {
    if (typeof Chart === "undefined") return;
    this.destroyAll();

    const colors = this.getThemeAccent();
    const tickColor = colors.dark ? "#cbd5e1" : "#475569";
    const gridColor = colors.dark ? "rgba(148, 163, 184, 0.12)" : "rgba(15, 23, 42, 0.06)";

    // 1. Paid vs Partial vs Unpaid/Overdue Doughnut
    const statusCanvas = document.getElementById("chartPaymentStatus");
    if (statusCanvas) {
      let paid = 0;
      let partial = 0;
      let unpaid = 0;
      let overdue = 0;
      for (const p of payments || []) {
        if (p.payment_status === "Paid") paid += 1;
        else if (p.payment_status === "Partial") partial += 1;
        else if (p.payment_status === "Overdue") overdue += 1;
        else unpaid += 1;
      }
      this.instances.payStatus = new Chart(statusCanvas, {
        type: "doughnut",
        data: {
          labels: ["Paid", "Partial", "Unpaid", "Overdue"],
          datasets: [
            {
              data: [paid, partial, unpaid, overdue],
              backgroundColor: ["#10b981", "#f59e0b", "#64748b", "#ef4444"],
              borderWidth: 2,
              borderColor: colors.dark ? "#0f172a" : "#ffffff",
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "60%",
          plugins: {
            legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 10 }, color: tickColor } },
          },
        },
      });
    }

    // 2. Room Type Rent Collected Bar
    const roomCanvas = document.getElementById("chartPaymentRooms");
    if (roomCanvas) {
      const roomMap = {};
      for (const p of payments || []) {
        const rt = p.room_type || "Other";
        roomMap[rt] = (roomMap[rt] || 0) + Number(p.amount_paid || 0);
      }
      const labels = Object.keys(roomMap);
      const values = Object.values(roomMap);
      this.instances.payRooms = new Chart(roomCanvas, {
        type: "bar",
        data: {
          labels: labels.length ? labels : ["No Data"],
          datasets: [
            {
              label: "Rent Collected (₹)",
              data: values.length ? values : [0],
              backgroundColor: colors.palette.slice(0, Math.max(1, labels.length)),
              borderRadius: 10,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10 }, color: tickColor } },
            y: {
              beginAtZero: true,
              grid: { color: gridColor },
              ticks: { font: { size: 10 }, color: tickColor, callback: (v) => `₹${v.toLocaleString("en-IN")}` },
            },
          },
        },
      });
    }

    // 3. Monthly Rent Collection Trend (Dec 2026 - Dec 2027)
    const trendCanvas = document.getElementById("chartPaymentMonthlyTrend");
    if (trendCanvas) {
      const labels = (paymentTrends || []).map((t) => {
        const opt = window.AppConfig.MONTH_OPTIONS.find((m) => m.value === t.month);
        return opt ? opt.short : t.month;
      });
      const collected = (paymentTrends || []).map((t) => Math.round(Number(t.collected || 0)));
      const expected = (paymentTrends || []).map((t) => Math.round(Number(t.expectedRent || 0)));

      this.instances.payTrend = new Chart(trendCanvas, {
        type: "line",
        data: {
          labels,
          datasets: [
            {
              label: "Collected (₹)",
              data: collected,
              borderColor: "#10b981",
              backgroundColor: "rgba(16, 185, 129, 0.16)",
              fill: true,
              tension: 0.35,
              pointRadius: 3,
            },
            {
              label: "Expected Rent (₹)",
              data: expected,
              borderColor: colors.line,
              borderDash: [4, 4],
              fill: false,
              tension: 0.35,
              pointRadius: 2,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 10 }, color: tickColor } },
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10 }, color: tickColor } },
            y: {
              beginAtZero: true,
              grid: { color: gridColor },
              ticks: { font: { size: 10 }, color: tickColor, callback: (v) => `₹${v.toLocaleString("en-IN")}` },
            },
          },
        },
      });
    }
  },
};
