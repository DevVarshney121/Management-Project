/* ==========================================================================
   CHARTS & ANALYTICS (Chart.js — Glass-styled Management Visuals)
   ========================================================================== */

window.AppCharts = {
  instances: {},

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
              backgroundColor: "rgba(15, 138, 95, 0.78)",
              borderRadius: 8,
              yAxisID: "y",
            },
            {
              label: "Rent (₹ in K)",
              data: rents,
              type: "line",
              borderColor: "#4f46e5",
              backgroundColor: "rgba(79, 70, 229, 0.16)",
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
            legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } },
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10 } } },
            y: { beginAtZero: true, ticks: { precision: 0, font: { size: 10 } } },
            y1: {
              position: "right",
              beginAtZero: true,
              grid: { drawOnChartArea: false },
              ticks: { font: { size: 10 }, callback: (v) => `₹${v}k` },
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
              backgroundColor: values.length
                ? ["#0f8a5f", "#4f46e5", "#f59e0b", "#ec4899", "#06b6d4"]
                : ["#cbd5e1"],
              borderWidth: 2,
              borderColor: "#ffffff",
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "62%",
          plugins: {
            legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } },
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
              backgroundColor: [
                "rgba(15, 138, 95, 0.8)",
                "rgba(245, 158, 11, 0.8)",
                "rgba(79, 70, 229, 0.8)",
                "rgba(14, 165, 233, 0.8)",
                "rgba(236, 72, 153, 0.8)",
              ],
              borderRadius: 10,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10 } } },
            y: { beginAtZero: true, ticks: { precision: 0, font: { size: 10 } } },
          },
        },
      });
    }
  },
};
