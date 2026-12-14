/**
 * ELITEMIND AI — THE ELITE STAY PG BUSINESS ANALYST & LIVE DATABASE ENGINE
 * Security & Accounting Guarantees:
 * - Never leaks API keys or raw credentials to browser responses.
 * - Never generates fake figures or assumes missing records ("Data does not exist").
 * - Strictly separates Security Deposits / Booking / Registration from Ordinary Monthly Rent.
 * - Strictly separates Pending Dues / Pending Salary from Actual Paid amounts.
 * - Always labels future projections clearly as [ESTIMATE / PROJECTION].
 * - Enforces Admin vs Client RBAC and per-session rate limiting.
 */

const { computeEmployeeFinancials, computeMonthStats } = require("./staffPayroll");

const FILE_STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024; // 1 GB Supabase Free Tier File Storage
const DB_STORAGE_LIMIT_BYTES = 500 * 1024 * 1024; // 500 MB Supabase Free Tier Postgres DB

const ALLOWED_MONTHS = [
  "2026-12",
  "2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06",
  "2027-07", "2027-08", "2027-09", "2027-10", "2027-11", "2027-12",
];

const ROOM_CAPACITY_MAP = {
  Single: 1,
  "Two sharing": 2,
  "Three sharing": 3,
  "Four sharing": 4,
};

const rateBuckets = new Map();

function checkRateLimit(key, maxRequests = 25, windowMs = 60_000) {
  const now = Date.now();
  const list = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
  if (list.length >= maxRequests) {
    const oldest = list[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    rateBuckets.set(key, list);
    return { allowed: false, retryAfterSeconds };
  }
  list.push(now);
  rateBuckets.set(key, list);
  return { allowed: true, retryAfterSeconds: 0 };
}

function fmtInr(n) {
  return `₹${Math.round(Number(n || 0)).toLocaleString("en-IN")}`;
}

function pctChange(prev, cur) {
  const p = Number(prev || 0);
  const c = Number(cur || 0);
  if (p === 0) return c === 0 ? 0 : null;
  return Math.round(((c - p) / p) * 1000) / 10;
}

function getMonthLabel(ym) {
  if (!/^\d{4}-\d{2}$/.test(String(ym || ""))) return String(ym || "");
  const [y, m] = ym.split("-");
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[Number(m) - 1] || m} ${y}`;
}

function getNextMonthKey(ym) {
  if (!/^\d{4}-\d{2}$/.test(String(ym || ""))) return "2027-01";
  const [y, m] = ym.split("-").map(Number);
  if (m === 12) return `${y + 1}-01`;
  return `${y}-${String(m + 1).padStart(2, "0")}`;
}

function getAiProviderStatus(settings) {
  const pref = String(settings?.ai_provider || "auto").toLowerCase();
  const dbKey = String(settings?.ai_api_key || "").trim();

  const envGemini = String(process.env.GEMINI_API_KEY || "").trim();
  const envGroq = String(process.env.GROQ_API_KEY || "").trim();
  const envOpenAi = String(process.env.OPENAI_API_KEY || "").trim();

  let activeProvider = "builtin";
  let activeKey = "";
  let keySource = "none";

  if (pref === "builtin") {
    activeProvider = "builtin";
  } else if (pref === "gemini") {
    activeKey = dbKey || envGemini;
    if (activeKey) {
      activeProvider = "gemini";
      keySource = dbKey ? "settings" : "env";
    }
  } else if (pref === "groq") {
    activeKey = dbKey || envGroq;
    if (activeKey) {
      activeProvider = "groq";
      keySource = dbKey ? "settings" : "env";
    }
  } else if (pref === "openai") {
    activeKey = dbKey || envOpenAi;
    if (activeKey) {
      activeProvider = "openai";
      keySource = dbKey ? "settings" : "env";
    }
  } else {
    if (dbKey) {
      if (dbKey.startsWith("gsk_")) activeProvider = "groq";
      else if (dbKey.startsWith("sk-")) activeProvider = "openai";
      else activeProvider = "gemini";
      activeKey = dbKey;
      keySource = "settings";
    } else if (envGemini) {
      activeProvider = "gemini";
      activeKey = envGemini;
      keySource = "env";
    } else if (envGroq) {
      activeProvider = "groq";
      activeKey = envGroq;
      keySource = "env";
    } else if (envOpenAi) {
      activeProvider = "openai";
      activeKey = envOpenAi;
      keySource = "env";
    }
  }

  const defaultModels = {
    gemini: "gemini-2.5-flash",
    groq: "llama-3.3-70b-versatile",
    openai: "gpt-4o-mini",
    builtin: "verified-sql-v2",
  };

  const model =
    activeProvider === "builtin"
      ? "verified-sql-v2"
      : String(process.env.AI_MODEL || settings?.ai_model || defaultModels[activeProvider] || defaultModels.gemini).trim();

  const labels = {
    gemini: `Google Gemini (${model})`,
    groq: `Groq Cloud (${model})`,
    openai: `OpenAI (${model})`,
    builtin: "Built-in Verified Analytics (All PG Modules)",
  };

  const planNotes = {
    gemini: "Google AI Studio Free Tier: ~15 RPM / 1,500 RPD on Gemini Flash.",
    groq: "Groq Free Tier: Fast Llama 3.3 inference (~30 RPM free tier).",
    openai: "OpenAI Pay-as-you-go (API credits required).",
    builtin: "Live Supabase analytics across Expense, Staff Salary, Visitor Enquiry, PG Gallery & Rent.",
  };

  return {
    configured: activeProvider !== "builtin",
    provider: activeProvider,
    preferredProvider: pref,
    model,
    keySource,
    label: labels[activeProvider],
    planInfo: planNotes[activeProvider],
    _secretKey: activeKey,
  };
}

function summarizeSingleMonth(month, allProfiles, allPayments, allExpenses) {
  const profs = (allProfiles || []).filter((p) => p.billing_month === month);
  const pays = (allPayments || []).filter((p) => p.billing_month === month);
  const exps = (allExpenses || []).filter((e) => e.billing_month === month);

  let expectedMonthlyRent = 0;
  let actualRentCollected = 0;
  let pendingRentDue = 0;
  let paidCount = 0;
  let partialCount = 0;
  let unpaidCount = 0;
  let paymentDepositRowsTotal = 0;

  const unpaidResidents = [];
  const paidResidents = [];
  const roomSharing = {
    Single: { count: 0, expected: 0, collected: 0, pending: 0, rooms: new Set() },
    "Two sharing": { count: 0, expected: 0, collected: 0, pending: 0, rooms: new Set() },
    "Three sharing": { count: 0, expected: 0, collected: 0, pending: 0, rooms: new Set() },
    "Four sharing": { count: 0, expected: 0, collected: 0, pending: 0, rooms: new Set() },
  };

  for (const p of pays) {
    const amtType = String(p.amount_type || "Monthly Rent");
    const isPureDepositRow = /security deposit|booking amount|registration/i.test(amtType) && !/monthly rent/i.test(amtType);
    const rent = Number(p.monthly_rent || 0);
    const paid = Number(p.amount_paid || 0);

    if (isPureDepositRow) {
      paymentDepositRowsTotal += paid;
      continue;
    }

    const extraAboveRent = amtType.toLowerCase().includes("security") && rent > 0 && paid > rent ? paid - rent : 0;
    if (extraAboveRent > 0) paymentDepositRowsTotal += extraAboveRent;

    const effectivePaid = rent > 0 ? Math.min(paid, rent) : paid;
    const due = Math.max(0, rent - effectivePaid);
    const normStatus = p.payment_status === "Overdue" ? "Unpaid" : p.payment_status || "Paid";

    expectedMonthlyRent += rent;
    actualRentCollected += effectivePaid;
    pendingRentDue += due;

    if (normStatus === "Paid" && due === 0) {
      paidCount += 1;
      paidResidents.push({
        id: p.id,
        name: p.full_name,
        room: p.room_number || "-",
        roomType: p.room_type || "-",
        paid: effectivePaid,
        mode: p.payment_mode || "UPI",
      });
    } else {
      if (normStatus === "Partial") partialCount += 1;
      else unpaidCount += 1;
      unpaidResidents.push({
        id: p.id,
        name: p.full_name,
        room: p.room_number || "-",
        roomType: p.room_type || "-",
        rent,
        paid: effectivePaid,
        due,
        status: normStatus,
        emailSent: Boolean(p.last_reminded_at),
      });
    }

    const rType = p.room_type || "Three sharing";
    if (!roomSharing[rType]) {
      roomSharing[rType] = { count: 0, expected: 0, collected: 0, pending: 0, rooms: new Set() };
    }
    roomSharing[rType].count += 1;
    roomSharing[rType].expected += rent;
    roomSharing[rType].collected += effectivePaid;
    roomSharing[rType].pending += due;
    if (p.room_number) roomSharing[rType].rooms.add(String(p.room_number).trim());
  }

  let profileSecurityDepositsTotal = 0;
  let profileBookingFeesTotal = 0;
  let profileRegistrationFeesTotal = 0;
  let studentsCount = 0;
  let employeesCount = 0;
  const activeRoomsMap = new Map();

  for (const pr of profs) {
    profileSecurityDepositsTotal += Number(pr.security_deposit || 0);
    profileBookingFeesTotal += Number(pr.booking_amount || 0);
    profileRegistrationFeesTotal += Number(pr.registration_fee || 0);
    if (pr.resident_type === "Employee") employeesCount += 1;
    else studentsCount += 1;

    const rm = String(pr.room_number || "").trim();
    const rt = pr.room_type || "Three sharing";
    if (rm) {
      if (!activeRoomsMap.has(rm)) {
        activeRoomsMap.set(rm, { room: rm, roomType: rt, capacity: ROOM_CAPACITY_MAP[rt] || 3, occupied: 0 });
      }
      activeRoomsMap.get(rm).occupied += 1;
    }
  }

  for (const py of pays) {
    const rm = String(py.room_number || "").trim();
    const rt = py.room_type || "Three sharing";
    if (rm && !activeRoomsMap.has(rm)) {
      activeRoomsMap.set(rm, { room: rm, roomType: rt, capacity: ROOM_CAPACITY_MAP[rt] || 3, occupied: 1 });
    }
  }

  let inferredCapacity = 0;
  const inferredOccupied = profs.length || pays.length;
  for (const r of activeRoomsMap.values()) {
    inferredCapacity += Math.max(r.capacity, r.occupied);
  }
  const emptySlotsInActiveRooms = Math.max(0, inferredCapacity - inferredOccupied);

  let totalExpenses = 0;
  let dailyWeeklyTotal = 0;
  let monthlyFixedTotal = 0;
  const byCategory = {};
  const byWeek = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const byFrequency = {};
  const bySubmittedBy = {};

  for (const ex of exps) {
    const tot = Number(ex.total_amount || 0);
    totalExpenses += tot;
    const wk = Number(ex.week_number || 1);
    byWeek[wk] = (byWeek[wk] || 0) + tot;
    const freq = String(ex.expense_frequency || "Daily Expense").trim();
    byFrequency[freq] = (byFrequency[freq] || 0) + tot;
    if (/daily|weekly/i.test(freq)) dailyWeeklyTotal += tot;
    else monthlyFixedTotal += tot;

    const owner = String(ex.submitted_by || "Unknown").trim() || "Unknown";
    bySubmittedBy[owner] = (bySubmittedBy[owner] || 0) + tot;
    const cats = ex.category_amounts && typeof ex.category_amounts === "object" ? ex.category_amounts : {};
    for (const [k, v] of Object.entries(cats)) {
      const val = Number(v || 0);
      if (val > 0) byCategory[k] = (byCategory[k] || 0) + val;
    }
  }

  const topExpenseCategories = Object.entries(byCategory)
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  const collectionRatePct = expectedMonthlyRent > 0 ? Math.round((actualRentCollected / expectedMonthlyRent) * 100) : 0;
  const netOperatingSurplus = actualRentCollected - totalExpenses;

  const formattedRoomSharing = {};
  for (const [rt, data] of Object.entries(roomSharing)) {
    formattedRoomSharing[rt] = {
      residents: data.count,
      rooms: Array.from(data.rooms),
      expected: data.expected,
      collected: data.collected,
      pending: data.pending,
    };
  }

  return {
    month,
    monthLabel: getMonthLabel(month),
    residentCounts: {
      profiles: profs.length,
      paymentRecords: pays.length,
      students: studentsCount,
      employees: employeesCount,
      activeRooms: activeRoomsMap.size,
      inferredBedCapacity: inferredCapacity,
      emptySlotsInActiveRooms,
    },
    rentStats: {
      expectedMonthlyRent,
      actualRentCollected,
      pendingRentDue,
      collectionRatePct,
      paidCount,
      partialCount,
      unpaidCount,
      accountingRule: "Ordinary Monthly Rent ONLY. Excludes Security Deposits, Booking/Registration fees, and uncollected Pending Dues.",
    },
    depositStats: {
      profileSecurityDepositsTotal,
      paymentDepositRowsTotal,
      totalSecurityDeposits: profileSecurityDepositsTotal + paymentDepositRowsTotal,
      profileBookingFeesTotal,
      profileRegistrationFeesTotal,
      accountingRule: "Deposits & Booking/Registration fees are held separately and NEVER mixed into monthly rent income.",
    },
    expenseStats: {
      entriesCount: exps.length,
      totalExpenses,
      dailyWeeklyTotal,
      monthlyFixedTotal,
      byWeek,
      byFrequency,
      bySubmittedBy,
      byCategory,
      topCategories: topExpenseCategories.slice(0, 12),
    },
    netOperatingSurplus,
    roomSharingBreakdown: formattedRoomSharing,
    unpaidResidents,
    paidResidents,
  };
}

function buildExpenseIntelligence(allExpenses, monthsByKey) {
  const observedExpenseMonths = Array.from(
    new Set((allExpenses || []).map((e) => e.billing_month).filter(Boolean))
  ).sort();

  const monthlySeries = observedExpenseMonths.map((m) => ({
    month: m,
    monthLabel: getMonthLabel(m),
    entriesCount: monthsByKey[m]?.expenseStats?.entriesCount || 0,
    total: monthsByKey[m]?.expenseStats?.totalExpenses || 0,
    dailyWeekly: monthsByKey[m]?.expenseStats?.dailyWeeklyTotal || 0,
    monthlyFixed: monthsByKey[m]?.expenseStats?.monthlyFixedTotal || 0,
    byWeek: monthsByKey[m]?.expenseStats?.byWeek || { 1: 0, 2: 0, 3: 0, 4: 0 },
    byCategory: monthsByKey[m]?.expenseStats?.byCategory || {},
    topCategories: monthsByKey[m]?.expenseStats?.topCategories || [],
  }));

  const overallTotal = monthlySeries.reduce((s, r) => s + r.total, 0);
  const dailyWeeklyTotal = monthlySeries.reduce((s, r) => s + r.dailyWeekly, 0);
  const monthlyFixedTotal = monthlySeries.reduce((s, r) => s + r.monthlyFixed, 0);

  const categoryTotals = {};
  for (const row of monthlySeries) {
    for (const [cat, amt] of Object.entries(row.byCategory)) {
      categoryTotals[cat] = (categoryTotals[cat] || 0) + Number(amt || 0);
    }
  }
  const rankedCategories = Object.entries(categoryTotals)
    .map(([category, amount]) => ({
      category,
      amount,
      sharePct: overallTotal > 0 ? Math.round((amount / overallTotal) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const sortedBySpend = [...monthlySeries].sort((a, b) => b.total - a.total);
  const highestMonth = sortedBySpend[0] || null;
  const lowestMonth = sortedBySpend[sortedBySpend.length - 1] || null;

  const latest = monthlySeries[monthlySeries.length - 1] || null;
  const prev = monthlySeries.length >= 2 ? monthlySeries[monthlySeries.length - 2] : null;
  const momDelta = latest && prev ? latest.total - prev.total : 0;
  const momPct = latest && prev ? pctChange(prev.total, latest.total) : null;

  // Weekly trend across all observed months
  const weeklyRecords = [];
  for (const mRow of monthlySeries) {
    for (const wk of [1, 2, 3, 4]) {
      const amt = Number(mRow.byWeek[wk] || 0);
      if (amt > 0) {
        weeklyRecords.push({ month: mRow.month, monthLabel: mRow.monthLabel, week: `Week ${wk}`, amount: amt });
      }
    }
  }
  const peakWeek = [...weeklyRecords].sort((a, b) => b.amount - a.amount)[0] || null;

  // Category changes (prev -> latest, and continuously increasing)
  const increasingCategories = [];
  const reducedCategories = [];
  const allCatKeys = Object.keys(categoryTotals);
  if (monthlySeries.length >= 2) {
    const firstOrPrev = monthlySeries[monthlySeries.length - 2];
    const last = monthlySeries[monthlySeries.length - 1];
    for (const cat of allCatKeys) {
      const a = Number(firstOrPrev.byCategory[cat] || 0);
      const b = Number(last.byCategory[cat] || 0);
      const seriesVals = monthlySeries.map((ms) => Number(ms.byCategory[cat] || 0));
      let strictlyRising = seriesVals.length >= 2 && seriesVals.every((v, idx) => idx === 0 || v > seriesVals[idx - 1]);
      const diff = b - a;
      const pct = pctChange(a, b);
      if (diff > 0) {
        increasingCategories.push({ category: cat, prev: a, latest: b, diff, pct, continuous: strictlyRising });
      } else if (diff < 0) {
        reducedCategories.push({ category: cat, prev: a, latest: b, saved: Math.abs(diff), pct });
      }
    }
    increasingCategories.sort((x, y) => y.diff - x.diff);
    reducedCategories.sort((x, y) => y.saved - x.saved);
  }

  return {
    observedExpenseMonths,
    monthlySeries,
    overallTotal,
    dailyWeeklyTotal,
    monthlyFixedTotal,
    dailyWeeklyPct: overallTotal > 0 ? Math.round((dailyWeeklyTotal / overallTotal) * 1000) / 10 : 0,
    monthlyFixedPct: overallTotal > 0 ? Math.round((monthlyFixedTotal / overallTotal) * 1000) / 10 : 0,
    rankedCategories,
    highestMonth,
    lowestMonth,
    latestMonth: latest,
    previousMonth: prev,
    momDelta,
    momPct,
    weeklyRecords,
    peakWeek,
    increasingCategories,
    reducedCategories,
  };
}

function buildStaffIntelligence({ employees = [], allPayroll = [], staffPayments = [], salaryChanges = [], settlements = [], allPortalMonths = [] }) {
  const financialsByEmp = computeEmployeeFinancials({
    employees,
    allPayroll,
    payments: staffPayments,
    settlements,
    salaryChanges,
  });

  const observedStaffMonths = Array.from(
    new Set((allPayroll || []).map((p) => p.billing_month).filter(Boolean))
  ).sort();

  const monthlyStats = {};
  for (const m of Array.from(new Set([...allPortalMonths, ...observedStaffMonths])).sort()) {
    const pRows = allPayroll.filter((p) => p.billing_month === m);
    monthlyStats[m] = {
      ...computeMonthStats(employees, pRows, allPayroll, staffPayments, m),
      month: m,
      monthLabel: getMonthLabel(m),
      hasPayrollEntries: pRows.length > 0,
    };
  }

  const totalRosterSalary = employees
    .filter((e) => e.employment_status !== "Left")
    .reduce((s, e) => s + Number(e.current_salary || 0), 0);

  const empSummaries = employees.map((e) => {
    const fin = financialsByEmp[e.id] || {};
    return {
      id: e.id,
      empCode: e.emp_code,
      fullName: e.full_name,
      role: e.role,
      status: e.employment_status || "Active",
      currentSalary: Number(e.current_salary || 0),
      previousSalary: fin.previousSalary ?? null,
      joiningDate: e.joining_date || null,
      leavingDate: e.leaving_date || null,
      leavingReason: e.leaving_reason || "",
      totalGenerated: fin.totalGenerated || 0,
      totalPaid: fin.totalSalaryPaid || 0,
      totalExtra: fin.totalExtraPayments || 0,
      totalDeductions: fin.totalDeductions || 0,
      totalAdvanceGiven: fin.totalAdvanceGiven || 0,
      totalAdvanceRecovered: fin.totalAdvanceRecovered || 0,
      outstandingAdvance: fin.outstandingAdvance || 0,
      remainingDues: fin.remainingDues || 0,
      settlementStatus: fin.settlementStatus || "N/A",
    };
  });

  const bySalaryDesc = [...empSummaries].sort((a, b) => b.currentSalary - a.currentSalary);
  const revisions = (salaryChanges || [])
    .filter((c) => c.previous_salary !== null && c.previous_salary !== undefined)
    .map((c) => ({
      empCode: c.emp_code,
      fullName: c.full_name,
      role: c.role,
      effectiveFrom: c.effective_from,
      billingMonth: c.billing_month,
      previousSalary: Number(c.previous_salary || 0),
      newSalary: Number(c.new_salary || 0),
      changeAmount: Number(c.change_amount || Number(c.new_salary || 0) - Number(c.previous_salary || 0)),
      changePercent: Number(c.change_percent || 0),
      reason: c.reason || "Salary revision",
    }));

  const monthSeries = observedStaffMonths.map((m) => monthlyStats[m]);
  const highestSpendMonth = [...monthSeries].sort((a, b) => b.totalMonthlySalary - a.totalMonthlySalary)[0] || null;

  const totalGeneratedAll = empSummaries.reduce((s, e) => s + e.totalGenerated, 0);
  const totalPaidAll = empSummaries.reduce((s, e) => s + e.totalPaid, 0);
  const totalPendingAll = empSummaries.reduce((s, e) => s + e.remainingDues, 0);

  return {
    observedStaffMonths,
    totalEmployees: employees.length,
    activeEmployees: employees.filter((e) => e.employment_status === "Active").length,
    onLeaveEmployees: employees.filter((e) => e.employment_status === "On Leave").length,
    leftEmployees: employees.filter((e) => e.employment_status === "Left").length,
    totalRosterSalary,
    totalGeneratedAll,
    totalPaidAll,
    totalPendingAll,
    highestPaidEmployee: bySalaryDesc[0] || null,
    lowestPaidEmployee: bySalaryDesc[bySalaryDesc.length - 1] || null,
    highestSpendMonth,
    revisions,
    employees: empSummaries,
    monthlyStats,
    monthSeries,
  };
}

function buildVisitorIntelligence(rawVisitors = [], allPortalMonths = []) {
  const visitors = (rawVisitors || []).filter((v) => !v.is_deleted);
  const observedVisitorMonths = Array.from(
    new Set(visitors.map((v) => v.billing_month).filter(Boolean))
  ).sort();

  const allMonths = Array.from(new Set([...allPortalMonths, ...observedVisitorMonths])).sort();
  const byMonth = {};

  for (const m of allMonths) {
    const list = visitors.filter((v) => v.billing_month === m);
    const statusCounts = { New: 0, Contacted: 0, Visited: 0, Converted: 0, Closed: 0 };
    const sourceCounts = {};
    for (const v of list) {
      const st = v.visit_status || "New";
      statusCounts[st] = (statusCounts[st] || 0) + 1;
      const src = v.referral_source || "Google";
      if (!sourceCounts[src]) sourceCounts[src] = { source: src, total: 0, converted: 0 };
      sourceCounts[src].total += 1;
      if (st === "Converted") sourceCounts[src].converted += 1;
    }
    const convRate = list.length > 0 ? Math.round((statusCounts.Converted / list.length) * 1000) / 10 : 0;
    byMonth[m] = {
      month: m,
      monthLabel: getMonthLabel(m),
      total: list.length,
      statusCounts,
      converted: statusCounts.Converted,
      conversionRatePct: convRate,
      sourceCounts,
    };
  }

  const totalEnquiries = visitors.length;
  const totalStatus = { New: 0, Contacted: 0, Visited: 0, Converted: 0, Closed: 0 };
  const sourceStatsMap = {};
  const pendingFollowUps = [];

  for (const v of visitors) {
    const st = v.visit_status || "New";
    totalStatus[st] = (totalStatus[st] || 0) + 1;
    const src = v.referral_source || "Google";
    if (!sourceStatsMap[src]) sourceStatsMap[src] = { source: src, total: 0, converted: 0, visited: 0, conversionRatePct: 0 };
    sourceStatsMap[src].total += 1;
    if (st === "Converted") sourceStatsMap[src].converted += 1;
    if (st === "Visited") sourceStatsMap[src].visited += 1;

    if (st === "New" || st === "Contacted" || st === "Visited") {
      pendingFollowUps.push({
        id: v.id,
        name: v.full_name,
        mobile: v.mobile_number,
        roomRequired: v.room_required || "-",
        source: src,
        status: st,
        month: v.billing_month,
        monthLabel: getMonthLabel(v.billing_month),
        visitDate: v.visit_timestamp ? String(v.visit_timestamp).slice(0, 10) : "",
        notes: v.notes || "",
      });
    }
  }

  const sourceList = Object.values(sourceStatsMap)
    .map((s) => ({
      ...s,
      conversionRatePct: s.total > 0 ? Math.round((s.converted / s.total) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.total - a.total);

  const monthSeries = observedVisitorMonths.map((m) => byMonth[m]);
  const sortedMonths = [...monthSeries].sort((a, b) => b.total - a.total);

  return {
    observedVisitorMonths,
    totalEnquiries,
    totalStatus,
    overallConversionRatePct: totalEnquiries > 0 ? Math.round((totalStatus.Converted / totalEnquiries) * 1000) / 10 : 0,
    highestMonth: sortedMonths[0] || null,
    lowestMonth: sortedMonths[sortedMonths.length - 1] || null,
    latestMonth: monthSeries[monthSeries.length - 1] || null,
    previousMonth: monthSeries.length >= 2 ? monthSeries[monthSeries.length - 2] : null,
    sourceList,
    byMonth,
    monthSeries,
    pendingFollowUps,
  };
}

function buildGalleryIntelligence(showcaseItems = [], allPortalMonths = []) {
  const items = Array.isArray(showcaseItems) ? showcaseItems : [];
  const observedGalleryMonths = Array.from(
    new Set(items.map((i) => i.billing_month).filter(Boolean))
  ).sort();

  const byMonth = {};
  for (const m of Array.from(new Set([...allPortalMonths, ...observedGalleryMonths])).sort()) {
    const list = items.filter((i) => i.billing_month === m);
    const periodCounts = { daily: 0, weekly: 0, monthly: 0 };
    const mediaCounts = { image: 0, pdf: 0 };
    for (const it of list) {
      const pt = String(it.period_type || "daily").toLowerCase();
      if (periodCounts[pt] !== undefined) periodCounts[pt] += 1;
      const mt = String(it.media_type || "image").toLowerCase();
      if (mt === "pdf") mediaCounts.pdf += 1;
      else mediaCounts.image += 1;
    }
    const missingPeriods = [];
    if (periodCounts.daily === 0) missingPeriods.push("Daily");
    if (periodCounts.weekly === 0) missingPeriods.push("Weekly");
    if (periodCounts.monthly === 0) missingPeriods.push("Monthly");

    byMonth[m] = {
      month: m,
      monthLabel: getMonthLabel(m),
      total: list.length,
      periodCounts,
      mediaCounts,
      missingPeriods,
      items: list.map((it) => ({
        date: it.entry_date,
        periodType: it.period_type,
        mediaType: it.media_type,
        category: it.category,
        title: it.title,
      })),
    };
  }

  const periodTotals = { daily: 0, weekly: 0, monthly: 0 };
  const mediaTotals = { image: 0, pdf: 0 };
  for (const it of items) {
    const pt = String(it.period_type || "daily").toLowerCase();
    if (periodTotals[pt] !== undefined) periodTotals[pt] += 1;
    const mt = String(it.media_type || "image").toLowerCase();
    if (mt === "pdf") mediaTotals.pdf += 1;
    else mediaTotals.image += 1;
  }

  const monthSeries = observedGalleryMonths.map((m) => byMonth[m]);
  const highestMonth = [...monthSeries].sort((a, b) => b.total - a.total)[0] || null;
  const latestMonth = monthSeries[monthSeries.length - 1] || null;

  return {
    observedGalleryMonths,
    totalItems: items.length,
    periodTotals,
    mediaTotals,
    highestMonth,
    latestMonth,
    monthSeries,
    byMonth,
  };
}

async function walkBucketFolder(supabase, prefix, acc, depth = 0) {
  if (depth > 4) return;
  try {
    const { data: items } = await supabase.storage.from("mgmt-files").list(prefix, { limit: 1000 });
    for (const item of items || []) {
      if (!item?.name) continue;
      if (!item.metadata || item.id === null) {
        await walkBucketFolder(supabase, `${prefix}/${item.name}`, acc, depth + 1);
        continue;
      }
      const sz = Number(item.metadata.size || 0);
      acc.bytes += sz;
      acc.files += 1;
      const mime = String(item.metadata.mimetype || "").toLowerCase();
      const nm = String(item.name || "").toLowerCase();
      if (mime.includes("pdf") || nm.endsWith(".pdf")) acc.pdfCount += 1;
      else if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(nm)) acc.imageCount += 1;
      else acc.otherFileCount += 1;
    }
  } catch {
    // ignore folder error
  }
}

async function countMediaBreakdownInBucket(supabase, userId) {
  const folderNames = ["pg-showcase", "expense-receipts", "resident-docs", "payment-receipts", "backups", "ai-generated", "docs"];
  let imageCount = 0;
  let pdfCount = 0;
  let otherFileCount = 0;
  let totalBytes = 0;
  let totalFiles = 0;
  const folders = [];

  for (const folder of folderNames) {
    const acc = { bytes: 0, files: 0, imageCount: 0, pdfCount: 0, otherFileCount: 0 };
    await walkBucketFolder(supabase, `${userId}/${folder}`, acc, 0);
    if (acc.files > 0) {
      totalBytes += acc.bytes;
      totalFiles += acc.files;
      imageCount += acc.imageCount;
      pdfCount += acc.pdfCount;
      otherFileCount += acc.otherFileCount;
      folders.push({ folder, files: acc.files, bytes: acc.bytes });
    }
  }
  return { imageCount, pdfCount, otherFileCount, totalBytes, totalFiles, folders };
}

async function fetchStorageStatsSafe(supabase, userId) {
  try {
    const [{ data, error }, mediaCounts] = await Promise.all([
      supabase.rpc("mgmt_get_storage_stats", { p_owner_id: userId }),
      countMediaBreakdownInBucket(supabase, userId),
    ]);
    if (!error && data) {
      const bucketBytes = Number(data.bucket_bytes || 0);
      const allBucketsBytes = Number(data.all_buckets_bytes || bucketBytes);
      const dbBytes = Number(data.db_bytes || 0);
      return {
        source: "supabase_rpc",
        fileStorage: {
          usedBytes: allBucketsBytes,
          mgmtBucketBytes: bucketBytes,
          limitBytes: FILE_STORAGE_LIMIT_BYTES,
          freeBytes: Math.max(0, FILE_STORAGE_LIMIT_BYTES - allBucketsBytes),
          usedMb: Number((allBucketsBytes / (1024 * 1024)).toFixed(2)),
          limitMb: 1024,
          freeMb: Number((Math.max(0, FILE_STORAGE_LIMIT_BYTES - allBucketsBytes) / (1024 * 1024)).toFixed(2)),
          usedPercent: Number(Math.min(100, (allBucketsBytes / FILE_STORAGE_LIMIT_BYTES) * 100).toFixed(2)),
          totalFiles: Number(data.all_files_count || data.bucket_files || mediaCounts.totalFiles || 0),
          imageCount: mediaCounts.imageCount,
          pdfCount: mediaCounts.pdfCount,
          otherFileCount: mediaCounts.otherFileCount,
          folders: Array.isArray(data.folders) && data.folders.length ? data.folders : mediaCounts.folders,
        },
        databaseStorage: {
          usedBytes: dbBytes,
          limitBytes: DB_STORAGE_LIMIT_BYTES,
          freeBytes: Math.max(0, DB_STORAGE_LIMIT_BYTES - dbBytes),
          usedMb: Number((dbBytes / (1024 * 1024)).toFixed(2)),
          limitMb: 500,
          freeMb: Number((Math.max(0, DB_STORAGE_LIMIT_BYTES - dbBytes) / (1024 * 1024)).toFixed(2)),
          usedPercent: Number(Math.min(100, (dbBytes / DB_STORAGE_LIMIT_BYTES) * 100).toFixed(2)),
        },
      };
    }
  } catch {
    // Fallback below
  }

  const mc = await countMediaBreakdownInBucket(supabase, userId);

  return {
    source: "storage_list_fallback",
    fileStorage: {
      usedBytes: mc.totalBytes,
      mgmtBucketBytes: mc.totalBytes,
      limitBytes: FILE_STORAGE_LIMIT_BYTES,
      freeBytes: Math.max(0, FILE_STORAGE_LIMIT_BYTES - mc.totalBytes),
      usedMb: Number((mc.totalBytes / (1024 * 1024)).toFixed(2)),
      limitMb: 1024,
      freeMb: Number((Math.max(0, FILE_STORAGE_LIMIT_BYTES - mc.totalBytes) / (1024 * 1024)).toFixed(2)),
      usedPercent: Number(Math.min(100, (mc.totalBytes / FILE_STORAGE_LIMIT_BYTES) * 100).toFixed(2)),
      totalFiles: mc.totalFiles,
      imageCount: mc.imageCount,
      pdfCount: mc.pdfCount,
      otherFileCount: mc.otherFileCount,
      folders: mc.folders,
    },
    databaseStorage: {
      usedBytes: 0,
      limitBytes: DB_STORAGE_LIMIT_BYTES,
      freeBytes: DB_STORAGE_LIMIT_BYTES,
      usedMb: 0,
      limitMb: 500,
      freeMb: 500,
      usedPercent: 0,
    },
  };
}

async function buildPgBusinessSnapshot(supabase, userId, requestedMonth = "2026-12", role = "client") {
  const focusMonth = /^\d{4}-\d{2}$/.test(String(requestedMonth || "")) ? requestedMonth : "2026-12";
  const isAdmin = role === "admin";

  const [
    settingsRes,
    profilesRes,
    paymentsRes,
    expensesRes,
    staffEmpRes,
    staffPayrollRes,
    staffPayTxRes,
    staffChangesRes,
    staffSettleRes,
    visitorsRes,
    showcaseRes,
    aiFilesRes,
    storageStats,
  ] = await Promise.all([
    supabase
      .from("mgmt_settings")
      .select("pg_name, ai_provider, ai_api_key, ai_model, ai_storage_retention")
      .eq("owner_id", userId)
      .maybeSingle(),
    supabase
      .from("mgmt_profiles")
      .select("id, billing_month, full_name, resident_type, room_number, room_type, monthly_rent, security_deposit, booking_amount, registration_fee, shifting_date, booking_date")
      .eq("owner_id", userId)
      .eq("is_active", true),
    supabase
      .from("mgmt_payments")
      .select("id, billing_month, full_name, resident_type, room_number, room_type, amount_type, monthly_rent, amount_paid, payment_status, payment_mode, payment_date, last_reminded_at")
      .eq("owner_id", userId),
    supabase
      .from("mgmt_expenses")
      .select("id, billing_month, expense_date, week_number, expense_frequency, submitted_by, total_amount, category_amounts")
      .eq("owner_id", userId),
    supabase
      .from("mgmt_staff_employees")
      .select("id, emp_code, full_name, role, mobile_number, joining_date, leaving_date, leaving_reason, employment_status, current_salary")
      .eq("owner_id", userId)
      .order("emp_code", { ascending: true }),
    supabase
      .from("mgmt_staff_payroll")
      .select("id, employee_id, billing_month, emp_code, full_name, role, base_salary, eligible_base_salary, extra_payment, deduction, final_salary, paid_amount, pending_amount, payment_status, payment_date, deduction_breakdown, extra_breakdown")
      .eq("owner_id", userId),
    supabase
      .from("mgmt_staff_payments")
      .select("id, employee_id, payroll_id, billing_month, payment_type, amount, payment_date, payment_mode")
      .eq("owner_id", userId),
    supabase
      .from("mgmt_staff_salary_changes")
      .select("id, employee_id, effective_from, billing_month, emp_code, full_name, role, previous_salary, new_salary, change_amount, change_percent, reason")
      .eq("owner_id", userId)
      .order("effective_from", { ascending: false }),
    supabase
      .from("mgmt_staff_settlements")
      .select("id, employee_id, final_payable, amount_paid, settlement_status, settlement_date")
      .eq("owner_id", userId),
    supabase
      .from("mgmt_visitors")
      .select("id, billing_month, visit_timestamp, full_name, mobile_number, room_required, referral_source, visit_status, notes, is_deleted")
      .eq("owner_id", userId)
      .order("visit_timestamp", { ascending: false })
      .limit(500),
    supabase
      .from("mgmt_showcase_items")
      .select("id, billing_month, entry_date, week_number, period_type, media_type, category, title")
      .eq("owner_id", userId)
      .order("entry_date", { ascending: false })
      .limit(500),
    isAdmin
      ? supabase
          .from("mgmt_ai_files")
          .select("id, billing_month, title, file_name, file_type, storage_path, size_bytes, status, deleted_at, created_at")
          .eq("owner_id", userId)
          .order("created_at", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [] }),
    isAdmin ? fetchStorageStatsSafe(supabase, userId) : Promise.resolve(null),
  ]);

  const settings = settingsRes.data || { pg_name: "The Elite Stay PG" };
  const allProfiles = profilesRes.data || [];
  const allPayments = paymentsRes.data || [];
  const allExpenses = expensesRes.data || [];
  const employees = staffEmpRes.data || [];
  const staffPayroll = staffPayrollRes.data || [];
  const staffPayments = staffPayTxRes.data || [];
  const staffChanges = staffChangesRes.data || [];
  const staffSettlements = staffSettleRes.data || [];
  const visitors = (visitorsRes.data || []).filter((v) => !v.is_deleted);
  const showcaseItems = showcaseRes.data || [];

  const activeStats = summarizeSingleMonth(focusMonth, allProfiles, allPayments, allExpenses);

  const observedMonths = Array.from(
    new Set([
      ...allProfiles.map((p) => p.billing_month),
      ...allPayments.map((p) => p.billing_month),
      ...allExpenses.map((e) => e.billing_month),
      ...staffPayroll.map((p) => p.billing_month),
      ...visitors.map((v) => v.billing_month),
      ...showcaseItems.map((s) => s.billing_month),
    ])
  )
    .filter(Boolean)
    .sort();

  const allPortalMonths = Array.from(new Set([...ALLOWED_MONTHS, ...observedMonths])).sort();
  const monthsByKey = {};
  for (const mKey of allPortalMonths) {
    const ms = summarizeSingleMonth(mKey, allProfiles, allPayments, allExpenses);
    if (!isAdmin) {
      ms.unpaidResidents = [];
      ms.paidResidents = [];
    }
    monthsByKey[mKey] = ms;
  }

  const expenseIntel = isAdmin ? buildExpenseIntelligence(allExpenses, monthsByKey) : null;
  const staffIntelRaw = buildStaffIntelligence({
    employees,
    allPayroll: staffPayroll,
    staffPayments,
    salaryChanges: staffChanges,
    settlements: staffSettlements,
    allPortalMonths,
  });
  const visitorIntelRaw = buildVisitorIntelligence(visitors, allPortalMonths);
  const galleryIntel = buildGalleryIntelligence(showcaseItems, allPortalMonths);

  // Redact sensitive individual PII/salary/visitor contact details when role !== "admin"
  const staffIntel = isAdmin
    ? staffIntelRaw
    : {
        totalEmployees: staffIntelRaw.totalEmployees,
        activeEmployees: staffIntelRaw.activeEmployees,
        onLeaveEmployees: staffIntelRaw.onLeaveEmployees,
        leftEmployees: staffIntelRaw.leftEmployees,
        observedStaffMonths: staffIntelRaw.observedStaffMonths,
        employees: [],
        revisions: [],
        monthSeries: [],
        monthlyStats: {},
      };

  const visitorIntel = isAdmin
    ? visitorIntelRaw
    : {
        totalEnquiries: visitorIntelRaw.totalEnquiries,
        totalStatus: visitorIntelRaw.totalStatus,
        overallConversionRatePct: visitorIntelRaw.overallConversionRatePct,
        observedVisitorMonths: visitorIntelRaw.observedVisitorMonths,
        sourceList: visitorIntelRaw.sourceList,
        monthSeries: visitorIntelRaw.monthSeries,
        pendingFollowUps: [],
      };

  const historySummary = observedMonths.map((m) => {
    const ms = monthsByKey[m];
    const st = staffIntelRaw.monthlyStats[m];
    const vs = visitorIntelRaw.byMonth[m];
    const gl = galleryIntel.byMonth[m];
    return {
      month: m,
      monthLabel: ms.monthLabel,
      residents: ms.residentCounts.paymentRecords || ms.residentCounts.profiles,
      expectedRent: ms.rentStats.expectedMonthlyRent,
      collectedRent: ms.rentStats.actualRentCollected,
      pendingRentDue: ms.rentStats.pendingRentDue,
      depositsHeld: ms.depositStats.totalSecurityDeposits,
      expenses: ms.expenseStats.totalExpenses,
      netSurplus: ms.netOperatingSurplus,
      staffPayable: st?.hasPayrollEntries ? st.totalMonthlySalary : 0,
      staffPaid: st?.totalSalaryPaid || 0,
      visitorsTotal: vs?.total || 0,
      visitorsConverted: vs?.converted || 0,
      galleryUploads: gl?.total || 0,
    };
  });

  const decToMayKeys = ["2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05"];
  const decToMaySummary = decToMayKeys.map((m) => {
    const ms = monthsByKey[m];
    return {
      month: m,
      monthLabel: ms.monthLabel,
      residents: ms.residentCounts.paymentRecords || ms.residentCounts.profiles,
      expectedRent: ms.rentStats.expectedMonthlyRent,
      collectedRent: ms.rentStats.actualRentCollected,
      pendingRentDue: ms.rentStats.pendingRentDue,
      depositsHeld: ms.depositStats.totalSecurityDeposits,
      expenses: ms.expenseStats.totalExpenses,
      netSurplus: ms.netOperatingSurplus,
    };
  });

  const monthsWithRent = historySummary.filter((h) => h.expectedRent > 0);
  const avgCollectionRatePct = monthsWithRent.length
    ? Math.round(monthsWithRent.reduce((s, h) => s + (h.collectedRent / h.expectedRent) * 100, 0) / monthsWithRent.length)
    : activeStats.rentStats.collectionRatePct || 100;
  const monthsWithExp = historySummary.filter((h) => h.expenses > 0);
  const avgMonthlyExpense = monthsWithExp.length
    ? Math.round(monthsWithExp.reduce((s, h) => s + h.expenses, 0) / monthsWithExp.length)
    : 0;

  const baseRentRoll = activeStats.rentStats.expectedMonthlyRent || monthsWithRent[monthsWithRent.length - 1]?.expectedRent || 0;
  const nextMonth = getNextMonthKey(focusMonth);
  const projectedRentAtObservedRate = Math.round((baseRentRoll * avgCollectionRatePct) / 100);

  const projections = {
    isEstimate: true,
    label: "ESTIMATE / PROJECTION (Not an actual ledger record)",
    targetMonth: nextMonth,
    targetMonthLabel: getMonthLabel(nextMonth),
    basedOnObservedMonths: observedMonths,
    assumptions: {
      activeMonthlyRentRoll: baseRentRoll,
      historicalCollectionRatePct: avgCollectionRatePct,
      historicalAvgMonthlyExpense: avgMonthlyExpense,
      activeStaffMonthlyPayroll: staffIntelRaw.totalRosterSalary,
    },
    estimatedRentCollectionFull: baseRentRoll,
    estimatedRentCollectionConservative: projectedRentAtObservedRate,
    estimatedExpenses: avgMonthlyExpense,
    estimatedStaffSalaryBudget: staffIntelRaw.totalRosterSalary,
    estimatedCombinedOutflow: avgMonthlyExpense + staffIntelRaw.totalRosterSalary,
    estimatedNetSurplusConservative: projectedRentAtObservedRate - avgMonthlyExpense,
    estimatedNetSurplusOptimistic: baseRentRoll - avgMonthlyExpense,
    disclaimer:
      "Forecast values are ESTIMATE / PROJECTION only, derived from historical records. They are never counted as actual transactions.",
  };

  const safeActive = { ...activeStats };
  if (!isAdmin) {
    safeActive.unpaidResidents = [];
    safeActive.paidResidents = [];
    safeActive.clientNotice = "Client View: Financial figures, employee salaries, visitor phone numbers & storage details are restricted to Admin.";
  }

  const dynamicQuestions = [];
  for (const om of observedMonths.slice(-3)) {
    const ml = getMonthLabel(om);
    dynamicQuestions.push(
      { adminOnly: true, label: `${ml} expense & top spend category`, text: `${ml} mein total expense kitna hua aur sabse zyada kharcha kis category par hua?` },
      { adminOnly: false, label: `${ml} PG Gallery uploads & missing check`, text: `${ml} PG Gallery mein kaun si reports upload hui aur kya koi missing hai?` }
    );
  }
  if (staffIntelRaw.highestPaidEmployee) {
    dynamicQuestions.push({
      adminOnly: true,
      label: `Sabse zyada salary kiski hai (${staffIntelRaw.highestPaidEmployee.fullName})?`,
      text: `Sabse zyada salary kis employee ko milti hai aur unka total paid vs pending kitna hai?`,
    });
  }
  if (visitorIntelRaw.totalEnquiries > 0) {
    dynamicQuestions.push({
      adminOnly: false,
      label: `${visitorIntelRaw.totalEnquiries} visitor enquiries ka conversion %`,
      text: `Total visitor enquiries mein se kitne admission convert hue aur kis source se sabse zyada leads aayi?`,
    });
  }
  if (expenseIntel?.rankedCategories?.[0]) {
    dynamicQuestions.push({
      adminOnly: true,
      label: `Top spend category: ${expenseIntel.rankedCategories[0].category}`,
      text: `${expenseIntel.rankedCategories[0].category} aur baaki top expense categories par kitna spend hua aur saving kaise karein?`,
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    role,
    pgName: settings.pg_name || "The Elite Stay PG",
    focusMonth,
    focusMonthLabel: getMonthLabel(focusMonth),
    observedMonths,
    dynamicQuestions,
    activeMonth: safeActive,
    monthsByKey,
    decToMaySummary: isAdmin
      ? decToMaySummary
      : decToMaySummary.map((h) => ({ month: h.month, monthLabel: h.monthLabel, residents: h.residents })),
    historySummary: isAdmin
      ? historySummary
      : historySummary.map((h) => ({
          month: h.month,
          monthLabel: h.monthLabel,
          residents: h.residents,
          galleryUploads: h.galleryUploads,
          visitorsTotal: h.visitorsTotal,
        })),
    expenseIntel,
    staffIntel,
    visitorIntel,
    galleryIntel,
    projections,
    storageStats: isAdmin ? storageStats : null,
    aiFilesCount: isAdmin ? (aiFilesRes.data || []).filter((f) => f.status === "active").length : 0,
    providerStatus: getAiProviderStatus(settings),
  };
}

function detectRequestedMonthKey(q) {
  const monthMatchers = [
    ["2026-11", /\b(nov|november)\s*(2026)?\b/i],
    ["2026-12", /\b(dec|december)\b/i],
    ["2027-01", /\b(jan|january)\b/i],
    ["2027-02", /\b(feb|february|febuary)\b/i],
    ["2027-03", /\b(mar|march)\b/i],
    ["2027-04", /\b(apr|april)\b/i],
    ["2027-05", /\bmay\b/i],
    ["2027-06", /\b(jun|june)\b/i],
    ["2027-07", /\b(jul|july)\b/i],
    ["2027-08", /\b(aug|august)\b/i],
    ["2027-09", /\b(sep|sept|september)\b/i],
    ["2027-10", /\b(oct|october)\b/i],
    ["2027-11", /\b(nov|november)\s*2027\b/i],
  ];
  const matched = [];
  for (const [key, rx] of monthMatchers) {
    if (rx.test(q) && !matched.includes(key)) matched.push(key);
  }
  return matched;
}

function monthHasDataForScope(monthKey, snap, scope = "all") {
  const m = snap.monthsByKey?.[monthKey];
  const expCount = m?.expenseStats?.entriesCount || 0;
  const payCount = m?.residentCounts?.paymentRecords || 0;
  const profCount = m?.residentCounts?.profiles || 0;
  const staffHas = Boolean(snap.staffIntel?.monthlyStats?.[monthKey]?.hasPayrollEntries);
  const visCount = snap.visitorIntel?.byMonth?.[monthKey]?.total || 0;
  const galCount = snap.galleryIntel?.byMonth?.[monthKey]?.total || 0;

  if (scope === "expense") return expCount > 0;
  if (scope === "staff") return staffHas;
  if (scope === "visitor") return visCount > 0;
  if (scope === "gallery") return galCount > 0;
  if (scope === "rent") return payCount > 0 || profCount > 0;
  return expCount + payCount + profCount + visCount + galCount > 0 || staffHas;
}

function buildReportSpec(title, subtitle, kpis = [], headers = [], rows = [], bars = []) {
  return { title, subtitle, kpis, headers, rows, bars };
}

function resolveFollowUpQuery(rawQ, history = []) {
  const qLow = String(rawQ || "").trim().toLowerCase();
  const recentUsers = (history || []).filter((h) => h && h.role === "user" && h.text).slice(-3).map((h) => String(h.text).toLowerCase());
  if (!recentUsers.length) return rawQ;

  const isFollowUp =
    /\b(compare|category|iski|uska|uski|usme|pdf|image|same|previous|pichhle|batao|breakdown|detail|kitna)\b/i.test(qLow) &&
    !/\b(expense|staff|salary|visitor|gallery|rent|deposit|profit|storage)\b/i.test(qLow);

  if (!isFollowUp) return rawQ;
  const lastCtx = recentUsers[recentUsers.length - 1];
  let topic = "";
  if (/expense|kharch|bill|veg|grocery|electricity/.test(lastCtx)) topic = "expenses";
  else if (/staff|salary|payroll|employee/.test(lastCtx)) topic = "staff salary";
  else if (/visitor|enquir|admission|lead/.test(lastCtx)) topic = "visitor enquiry";
  else if (/gallery|photo|showcase|upload/.test(lastCtx)) topic = "pg gallery";
  else if (/rent|deposit|pending/.test(lastCtx)) topic = "rent";

  const prevMonths = detectRequestedMonthKey(lastCtx);
  const curMonths = detectRequestedMonthKey(qLow);
  const extraMonth = prevMonths.length && !curMonths.length ? ` ${getMonthLabel(prevMonths[0])}` : "";
  return topic ? `${rawQ} ${topic}${extraMonth}` : rawQ;
}

function answerFromVerifiedData(question, snap, role, history = []) {
  const rawQ = String(question || "").trim();
  const effectiveQ = resolveFollowUpQuery(rawQ, history);
  const q = effectiveQ.toLowerCase();
  const isAdmin = role === "admin";
  const proj = snap.projections;

  // 0. Casual Greetings, Thanks & Assistant Capabilities
  if (
    /^\s*(hi+|hy+|hey+|hlo+|hello+|namaste|namaskar|salam|good\s*(morning|afternoon|evening|night)|kaise\s*(ho|hai)|kya\s*haal|how\s*are\s*you|what'?s\s*up|sup|bro|bhai|sir|boss)\b[\s!?.]*$/i.test(q)
  ) {
    return {
      reply: `Hello! Main **EliteMind AI** hoon (${snap.pgName} — Official AI Business Analyst).\n\nAap mujhse live database ke baare me kuch bhi pooch sakte hain:\n• **Expenses** (Dec 2026 – Latest month-wise, categories, weekly, savings)\n• **Staff Salary** (Paid vs Pending, advances, revisions, joining/leaving)\n• **Visitor Enquiry** (Leads, status, conversion rate, Google/Insta sources)\n• **PG Gallery** (Daily / Weekly / Monthly photos & PDFs)\n• **Rent, Deposits & Complete Business Analysis**`,
      suggestedActions: [],
      containsEstimate: false,
      reportSpec: null,
    };
  }
  if (/^\s*(thanks|thank\s*you|shukriya|dhanyawad|thx|ty|ok+|okay+|done|great|nice|cool|good|bye|tata)\b[\s!?.]*$/i.test(q)) {
    return {
      reply: `Welcome! Jab bhi **Expenses, Staff Salary, Visitors, PG Gallery, ya Complete Financial Summary** ka text, PDF ya Image chart chahiye ho, pooch lijiye.`,
      suggestedActions: [],
      containsEstimate: false,
      reportSpec: null,
    };
  }
  if (/^\s*(who\s*are\s*you|what\s*can\s*you\s*do|tu\s*kaun|kya\s*kar\s*sakte|help)\b/i.test(q)) {
    return {
      reply: `Main **EliteMind AI** hoon — **${snap.pgName}** ka Official Business Analyst.\n\n**Connected Live Modules:**\n• **Expenses:** Daily, Weekly & Monthly categories, trends, top spending & savings\n• **Staff Salary:** Employee roster, Paid vs Pending, revisions, advances, joining/leaving\n• **Visitor Enquiries:** Sources, conversions, follow-ups & growth ideas\n• **PG Gallery:** Daily, Weekly & Monthly photos/PDFs & missing report detection\n• **Rent & Deposits:** Collected vs Pending dues, Deposits alag se, PDF & Chart PNG`,
      suggestedActions: [],
      containsEstimate: false,
      reportSpec: null,
    };
  }

  const matchedMonths = detectRequestedMonthKey(q);
  const wantsMultiMonth =
    matchedMonths.length >= 2 ||
    /\b(dec\s*(to|se|-)\s*(may|latest|current|now)|december\s*2026\s*(se|to)|jan\s*(to|se|-)\s*may|all\s*month|sabhi\s*month|har\s*mahine|sab\s*mahine|saare\s*month|month-?wise|monthly\s*trend|latest\s*month\s*tak|history)\b/i.test(q);

  const isForecastQ = /forecast|projection|estimate|future|next\s*month|agla|agle\s*month|suggest.*budget|expected\s*expenses/i.test(q);

  const targetKey = matchedMonths.length === 1 && snap.monthsByKey?.[matchedMonths[0]]
    ? matchedMonths[0]
    : snap.focusMonth;
  const m = snap.monthsByKey?.[targetKey] || snap.activeMonth;
  const r = m.rentStats;
  const d = m.depositStats;
  const e = m.expenseStats;

  const defaultActions = isAdmin
    ? [
        { type: "generate_pdf", label: "Download PDF" },
        { type: "generate_png", label: "Download Image" },
      ]
    : [
        { type: "generate_pdf", label: "Download Summary PDF" },
        { type: "generate_png", label: "Download Summary Image" },
      ];

  // Strict RBAC guard for unauthorized ("client") users (Rule 9)
  if (
    !isAdmin &&
    /unpaid|pending|kisne|deposit|security|expense|kharch|kharcha|storage|salary|staff|payroll|employee|advance|profit|loss|surplus|combine|budget|contact|mobile|phone|follow-?up|owner|business/i.test(q)
  ) {
    const safeReply = `🔒 **Restricted to Admin:** Individual resident dues, visitor contact details, employee salaries, expenses, profit/loss aur storage metrics sirf **Admin** dekh sakte hain.\n\n**Safe Summary (${m.monthLabel}):**\n• Active Residents: **${m.residentCounts.paymentRecords || m.residentCounts.profiles}** | Active Rooms: **${m.residentCounts.activeRooms}**\n• Staff Count: **${snap.staffIntel.totalEmployees}** (${snap.staffIntel.activeEmployees} Active)\n• Total Visitors Recorded: **${snap.visitorIntel.totalEnquiries}** | Gallery Items: **${snap.galleryIntel.totalItems}**`;
    return {
      reply: safeReply,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: buildReportSpec(
        `${snap.pgName} — Safe Portal Summary`,
        `Month: ${m.monthLabel} | Client View`,
        [
          { label: "Active Residents", val: String(m.residentCounts.paymentRecords || m.residentCounts.profiles) },
          { label: "Active Rooms", val: String(m.residentCounts.activeRooms) },
          { label: "Total Staff", val: String(snap.staffIntel.totalEmployees) },
          { label: "PG Gallery Items", val: String(snap.galleryIntel.totalItems) },
        ],
        ["Metric", "Value"],
        [
          ["Month", m.monthLabel],
          ["Active Residents", String(m.residentCounts.paymentRecords || m.residentCounts.profiles)],
          ["Active Rooms", String(m.residentCounts.activeRooms)],
          ["Gallery Uploads", String(snap.galleryIntel.totalItems)],
        ],
        []
      ),
    };
  }

  // Strict "Data Does Not Exist" Guard for single empty month (Rule 1, 2 & User Prompt)
  if (matchedMonths.length === 1 && !wantsMultiMonth && !isForecastQ) {
    const reqMonth = matchedMonths[0];
    const reqLabel = getMonthLabel(reqMonth);
    const modScope = /expense|kharch|bill|veg|grocery|electricity|rent/.test(q) && !/room rent|monthly rent|pending rent|rent collected/.test(q)
      ? "expense"
      : /salary|staff|payroll|employee|joining|leaving|advance/.test(q)
        ? "staff"
        : /visitor|enquiry|enquiries|admission|lead|source|follow/.test(q)
          ? "visitor"
          : /gallery|photo|showcase|upload/.test(q)
            ? "gallery"
            : "all";

    if (!monthHasDataForScope(reqMonth, snap, modScope)) {
      const modName =
        modScope === "all"
          ? "All Modules"
          : modScope.charAt(0).toUpperCase() + modScope.slice(1);
      const observedStr = (snap.observedMonths || []).map((om) => getMonthLabel(om)).join(", ") || "None";
      return {
        reply: `❌ **Data does not exist — ${reqLabel} (${modName})**\n\n**${reqLabel}** ka data database mein available nahi hai (0 records found).\n\n• **Available Months with Live Data:** ${observedStr}\n• *Strict Data Rule:* Missing months ke liye fake ya assumed figures generate nahi kiye jaate.`,
        suggestedActions: [],
        containsEstimate: false,
        reportSpec: null,
      };
    }
  }

  const expI = snap.expenseIntel;
  const stI = snap.staffIntel;
  const visI = snap.visitorIntel;
  const galI = snap.galleryIntel;

  // ===========================================================================
  // 1. SUPABASE STORAGE QUERY
  // ===========================================================================
  if (/storage|space|free|supabase|\bmb\b|\bgb\b|quota|bacha/.test(q) && snap.storageStats) {
    const fs = snap.storageStats.fileStorage;
    const db = snap.storageStats.databaseStorage;
    return {
      reply: `📦 **Supabase Free Storage Report (${snap.pgName})**\n\n• **File Storage (Limit: 1,024 MB):** Used **${fs.usedMb} MB** (${fs.totalFiles} files) → **Free Remaining: ${fs.freeMb} MB (${(100 - fs.usedPercent).toFixed(2)}%)**\n• **Postgres Database (Limit: 500 MB):** Used **${db.usedMb} MB** → **Free Remaining: ${db.freeMb} MB**`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: buildReportSpec(
        "Supabase Free Storage Report",
        snap.pgName,
        [
          { label: "File Storage Free", val: `${fs.freeMb} MB` },
          { label: "File Storage Used", val: `${fs.usedMb} MB` },
          { label: "Postgres DB Free", val: `${db.freeMb} MB` },
          { label: "Total Files", val: String(fs.totalFiles) },
        ],
        ["Bucket / DB", "Used", "Free Remaining", "Free Limit"],
        [
          ["Supabase Storage", `${fs.usedMb} MB`, `${fs.freeMb} MB`, "1,024 MB"],
          ["Postgres DB", `${db.usedMb} MB`, `${db.freeMb} MB`, "500 MB"],
        ],
        [
          { label: "File Used MB", value: fs.usedMb, color: "#0f8a5f" },
          { label: "File Free MB", value: fs.freeMb, color: "#2563eb" },
        ]
      ),
    };
  }

  // ===========================================================================
  // 2. COMPLETE BUSINESS INTELLIGENCE QUESTIONS (39–50)
  // ===========================================================================

  // Q50: Owner Complete Action Plan (Top 5 focus areas, unnecessary spend, improvements, next month actions)
  if (/owner.*analyse|5\s*(cheez|thing|area|priority|priorities)|sabse\s*pehle|business\s*ko\s*better|performance\s*report|positive\s*aur\s*negative/i.test(q)) {
    const curExp = expI?.latestMonth;
    const prevExp = expI?.previousMonth;
    const expTrendText =
      curExp && prevExp
        ? `${prevExp.monthLabel} (${fmtInr(prevExp.total)}) → ${curExp.monthLabel} (${fmtInr(curExp.total)}, ${expI.momDelta >= 0 ? "+" : ""}${expI.momPct ?? 0}%)`
        : curExp
          ? `${curExp.monthLabel}: ${fmtInr(curExp.total)}`
          : "Insufficient months";

    const topCats = (expI?.rankedCategories || []).slice(0, 3).map((c) => `${c.category} (${fmtInr(c.amount)})`).join(", ");
    const topInc = (expI?.increasingCategories || []).slice(0, 3).map((c) => `${c.category} (+${fmtInr(c.diff)})`).join(", ") || "None";
    const topRed = (expI?.reducedCategories || []).slice(0, 3).map((c) => `${c.category} (saved ${fmtInr(c.saved)})`).join(", ") || "None";
    const activeRentRoll = m.rentStats.expectedMonthlyRent;

    return {
      reply: `🧠 **Owner Complete Business Intelligence Report (${snap.pgName})**\n\n**Positive & Negative Highlights:**\n• **Expenses Trend:** ${expTrendText}\n• **Top Spending Categories:** ${topCats || "N/A"}\n• **Highest Increases:** ${topInc}\n• **Savings / Reductions:** ${topRed}\n• **Staff Payroll Dues:** Total Paid **${fmtInr(stI.totalPaidAll)}** | Pending **${fmtInr(stI.totalPendingAll)}** across ${stI.totalEmployees} staff\n• **Visitor Funnel:** **${visI.totalEnquiries}** Enquiries → **${visI.totalStatus.Converted}** Admissions (**${visI.overallConversionRatePct}%** conversion; **${visI.pendingFollowUps.length}** pending follow-ups)\n• **Rent Status (${m.monthLabel}):** Collected **${fmtInr(m.rentStats.actualRentCollected)}** / ${fmtInr(activeRentRoll)} (Pending: **${fmtInr(m.rentStats.pendingRentDue)}**)\n\n**Top 5 Priorities & Next-Month Actions:**\n1. **Collect Pending Rent & Clear Staff Dues Balance:** Recover ${fmtInr(m.rentStats.pendingRentDue)} pending student rent and clear tracked staff pending dues (${fmtInr(stI.totalPendingAll)}).\n2. **Control Rising Categories (${topInc}):** Audit monthly ration, electricity & gas consumption before peak billing.\n3. **Follow Up ${visI.pendingFollowUps.length} Active Leads:** Convert pending New/Contacted/Visited leads immediately instead of spending extra on ads.\n4. **Double Down on Best Source (${visI.sourceList[0]?.source || "Google/Friend"}):** Focus marketing where inquiries actually arrive.\n5. **Maintain Gallery Accountability:** Upload missing monthly/weekly/daily reports so every month stays 100% documented.`,
      suggestedActions: defaultActions,
      containsEstimate: true,
      reportSpec: buildReportSpec(
        "Owner Executive Business Intelligence",
        snap.pgName,
        [
          { label: "Total Expenses", val: fmtInr(expI?.overallTotal || 0) },
          { label: "Staff Pending", val: fmtInr(stI.totalPendingAll) },
          { label: "Pending Follow-ups", val: String(visI.pendingFollowUps.length) },
          { label: "Rent Pending", val: fmtInr(m.rentStats.pendingRentDue) },
        ],
        ["Module", "Key Live Metric", "Value / Status"],
        [
          ["Expenses", expTrendText, `Top: ${(expI?.rankedCategories || [])[0]?.category || "-"}`],
          ["Staff Payroll", `${stI.totalEmployees} Employees`, `Paid ${fmtInr(stI.totalPaidAll)} / Pending ${fmtInr(stI.totalPendingAll)}`],
          ["Visitors", `${visI.totalEnquiries} Enquiries`, `${visI.totalStatus.Converted} Converted (${visI.overallConversionRatePct}%)`],
          ["Rent Collection", m.monthLabel, `Collected ${fmtInr(m.rentStats.actualRentCollected)} / Due ${fmtInr(m.rentStats.pendingRentDue)}`],
          ["PG Gallery", `${galI.totalItems} Uploads`, `${galI.mediaTotals.image} Photos, ${galI.mediaTotals.pdf} PDFs`],
        ],
        (expI?.monthlySeries || []).map((ms) => ({ label: ms.monthLabel, value: ms.total, color: "#0b2c5e" }))
      ),
    };
  }

  // Q44: Combined Staff Salary + PG Expenses
  if (/(staff|salary).*(expense|kharch)|combine.*(salary|expense)|total\s*monthly\s*expenditure/i.test(q)) {
    const months = Array.from(new Set([...(expI?.observedExpenseMonths || []), ...(stI.observedStaffMonths || [])])).sort();
    const lines = months.map((mk) => {
      const exAmt = monthsByKeySafe(snap, mk).exp;
      const stPayable = stI.monthlyStats?.[mk]?.hasPayrollEntries ? stI.monthlyStats[mk].totalMonthlySalary : 0;
      const stPaid = stI.monthlyStats?.[mk]?.totalSalaryPaid || 0;
      return `• **${getMonthLabel(mk)}**: PG Expenses **${fmtInr(exAmt)}** + Staff Payroll **${fmtInr(stPayable)}** (Paid: ${fmtInr(stPaid)}) = **Combined ${fmtInr(exAmt + stPayable)}**`;
    });
    return {
      reply: `💼 **Combined Staff Salary + PG Expenses (Month-wise)**\n\n${lines.join("\n")}\n\n*Note:* Expense module ke andar bhi agar \`Worker Salary\` head me koi entry hui hai toh usko separate PG Operational Expense head me show kiya gaya hai.`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: buildReportSpec(
        "Combined Monthly Expenditure (PG Expenses + Staff Salary)",
        snap.pgName,
        [
          { label: "Total Expenses", val: fmtInr(expI?.overallTotal || 0) },
          { label: "Staff Payable", val: fmtInr(stI.totalGeneratedAll) },
          { label: "Staff Paid", val: fmtInr(stI.totalPaidAll) },
          { label: "Staff Pending", val: fmtInr(stI.totalPendingAll) },
        ],
        ["Month", "PG Expenses", "Staff Payroll", "Staff Paid", "Combined Outflow"],
        months.map((mk) => {
          const exAmt = monthsByKeySafe(snap, mk).exp;
          const stPayable = stI.monthlyStats?.[mk]?.hasPayrollEntries ? stI.monthlyStats[mk].totalMonthlySalary : 0;
          const stPaid = stI.monthlyStats?.[mk]?.totalSalaryPaid || 0;
          return [getMonthLabel(mk), fmtInr(exAmt), fmtInr(stPayable), fmtInr(stPaid), fmtInr(exAmt + stPayable)];
        }),
        months.map((mk) => ({
          label: getMonthLabel(mk),
          value: monthsByKeySafe(snap, mk).exp + (stI.monthlyStats?.[mk]?.hasPayrollEntries ? stI.monthlyStats[mk].totalMonthlySalary : 0),
          color: "#2563eb",
        }))
      ),
    };
  }

  // Q45: Profit / Loss Comparison (Only when actual Income & Expense records exist!)
  if (/\b(profit|loss|income.*expense|expense.*income|kitna\s*profit)\b/i.test(q)) {
    const allM = snap.historySummary || [];
    const lines = allM.map((row) => {
      if (row.collectedRent === 0 && row.expenses === 0) {
        return `• **${row.monthLabel}**: Income/Expense records incomplete (₹0 collected, ₹0 expenses).`;
      }
      const hasIncome = row.collectedRent > 0;
      const pl = row.collectedRent - row.expenses;
      const plAfterStaff = pl - row.staffPaid;
      return hasIncome
        ? `• **${row.monthLabel}**: Collected Rent **${fmtInr(row.collectedRent)}** − PG Expenses **${fmtInr(row.expenses)}** = **${pl >= 0 ? "Surplus" : "Deficit"} ${fmtInr(pl)}** *(Staff Paid ${fmtInr(row.staffPaid)} → Net after Staff Paid: ${fmtInr(plAfterStaff)})*`
        : `• **${row.monthLabel}**: Expenses **${fmtInr(row.expenses)}**, lekin **Actual Rent Income ₹0 recorded hai** — bina actual income records ke profit claim nahi kiya ja sakta.`;
    });
    return {
      reply: `📈 **Monthly Income vs Expenses Profit / Loss Analysis**\n*(Deposits excluded; Pending dues NOT counted as income)*\n\n${lines.join("\n")}`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: buildReportSpec(
        "Income vs Expenses Profit / Loss",
        `${snap.pgName} (Deposits Excluded)`,
        [
          { label: `${m.monthLabel} Rent In`, val: fmtInr(r.actualRentCollected) },
          { label: `${m.monthLabel} Expenses`, val: fmtInr(e.totalExpenses) },
          { label: "Net Operating Surplus", val: fmtInr(m.netOperatingSurplus) },
          { label: "Pending Rent (Not In)", val: fmtInr(r.pendingRentDue) },
        ],
        ["Month", "Actual Rent Collected", "PG Expenses", "Staff Paid", "Operating Surplus"],
        allM.map((row) => [row.monthLabel, fmtInr(row.collectedRent), fmtInr(row.expenses), fmtInr(row.staffPaid), fmtInr(row.collectedRent - row.expenses)]),
        allM.map((row) => ({ label: row.monthLabel, value: Math.max(0, row.collectedRent - row.expenses), color: "#0f8a5f" }))
      ),
    };
  }

  // Q46: Visitor enquiries, admissions & expenses combined business growth
  if (/visitor.*expense|admission.*expense|business\s*growth/i.test(q)) {
    const lines = (snap.historySummary || []).map(
      (h) => `• **${h.monthLabel}**: Enquiries **${h.visitorsTotal}** | Admissions **${h.visitorsConverted}** | Rent **${fmtInr(h.collectedRent)}** | Expenses **${fmtInr(h.expenses)}**`
    );
    return {
      reply: `🚀 **Business Growth Analysis (Enquiries, Admissions & Expenses)**\n\n${lines.join("\n")}\n\n• **Overall Visitor Conversion:** **${visI.overallConversionRatePct}%** (${visI.totalStatus.Converted}/${visI.totalEnquiries})\n• **Pending High-Intent Leads:** **${visI.pendingFollowUps.length}** visitors follow-up ke liye ready hain.`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: null,
    };
  }

  // Q48 / Q49: Cost-saving & Next month Budget Suggestion [ESTIMATE]
  if (/kahan\s*save|saving|budget\s*suggest|expected\s*expenses.*salary|control.*top\s*5/i.test(q)) {
    const top5 = (expI?.rankedCategories || []).slice(0, 5);
    const estNext = proj.estimatedExpenses + proj.estimatedStaffSalaryBudget;
    return {
      reply: `💡 **Cost Saving Areas & Next Month Budget [ESTIMATE / PROJECTION]**\n\n**Top 5 Focus Areas to Save Money:**\n${top5.map((c, idx) => `${idx + 1}. **${c.category}** — Total **${fmtInr(c.amount)}** (${c.sharePct}% of expenses)`).join("\n")}\n\n**🔮 [ESTIMATE] Suggested Next-Month Budget (${proj.targetMonthLabel}):**\n• Expected PG Operational Expenses *(Avg of observed months)*: **${fmtInr(proj.estimatedExpenses)}**\n• Active Staff Payroll Roster *(5 active roles)*: **${fmtInr(proj.estimatedStaffSalaryBudget)}**\n• **Estimated Combined Outflow:** **${fmtInr(estNext)}**\n• Expected Rent Collection *(conservative ${proj.assumptions.historicalCollectionRatePct}%)*: **${fmtInr(proj.estimatedRentCollectionConservative)}**`,
      suggestedActions: defaultActions,
      containsEstimate: true,
      reportSpec: buildReportSpec(
        "Top 5 Cost Control Areas & Budget Estimate",
        `[ESTIMATE] Target: ${proj.targetMonthLabel}`,
        [
          { label: "Est. PG Expenses", val: fmtInr(proj.estimatedExpenses) },
          { label: "Active Staff Budget", val: fmtInr(proj.estimatedStaffSalaryBudget) },
          { label: "Combined Est. Outflow", val: fmtInr(estNext) },
          { label: "Top Spend Share", val: top5[0] ? `${top5[0].category} (${top5[0].sharePct}%)` : "-" },
        ],
        ["Top Category", "Observed Spend", "Share %"],
        top5.map((c) => [c.category, fmtInr(c.amount), `${c.sharePct}%`]),
        top5.map((c) => ({ label: c.category.slice(0, 14), value: c.amount, color: "#f59e0b" }))
      ),
    };
  }

  // Q39 & Q40: Complete Financial Summary Dec 2026 to latest + Old vs New performance
  if (/complete\s*financial\s*summary|old\s*month\s*vs\s*new\s*month|business\s*performance\s*improve/i.test(q)) {
    const rows = (snap.historySummary || []).map(
      (h) => `• **${h.monthLabel}**: Rent Collected **${fmtInr(h.collectedRent)}** (Due ${fmtInr(h.pendingRentDue)}) | PG Exp **${fmtInr(h.expenses)}** | Staff Paid **${fmtInr(h.staffPaid)}**/${fmtInr(h.staffPayable)} | Visitors **${h.visitorsTotal}** | Gallery **${h.galleryUploads}**`
    );
    return {
      reply: `🏛️ **${snap.pgName} — Complete Financial & Operations Summary (Dec 2026 → Latest)**\n\n${rows.join("\n")}\n\n**Expense MoM Change:** ${expI?.previousMonth && expI?.latestMonth ? `${expI.previousMonth.monthLabel} (${fmtInr(expI.previousMonth.total)}) → ${expI.latestMonth.monthLabel} (${fmtInr(expI.latestMonth.total)}) [${expI.momDelta >= 0 ? "+" : ""}${fmtInr(expI.momDelta)} / ${expI.momPct ?? 0}%]` : "1 month data"}\n**Security Deposits *(Separate)*:** **${fmtInr(d.totalSecurityDeposits)}**`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: buildReportSpec(
        "Complete Financial Summary (Dec 2026 -> Latest)",
        snap.pgName,
        [
          { label: "Observed Months", val: String(snap.observedMonths.length) },
          { label: "Total Expenses", val: fmtInr(expI?.overallTotal || 0) },
          { label: "Staff Paid", val: fmtInr(stI.totalPaidAll) },
          { label: "Staff Pending", val: fmtInr(stI.totalPendingAll) },
        ],
        ["Month", "Rent Collected", "Rent Due", "PG Expenses", "Staff Paid", "Visitors"],
        (snap.historySummary || []).map((h) => [
          h.monthLabel,
          fmtInr(h.collectedRent),
          fmtInr(h.pendingRentDue),
          fmtInr(h.expenses),
          fmtInr(h.staffPaid),
          String(h.visitorsTotal),
        ]),
        (snap.historySummary || []).filter((h) => h.expenses > 0 || h.collectedRent > 0).map((h) => ({
          label: h.monthLabel,
          value: h.collectedRent || h.expenses,
          color: "#0b2c5e",
        }))
      ),
    };
  }

  // ===========================================================================
  // 3. PG GALLERY & REPORTS QUESTIONS (33–38)
  // ===========================================================================
  if (/gallery|showcase|photo|report.*missing|missing.*report|daily.*weekly.*monthly.*upload|upload\s*history/i.test(q)) {
    const missingLines = (galI.monthSeries || []).map((gm) =>
      gm.missingPeriods.length === 0
        ? `• **${gm.monthLabel}**: All Present ✓ (Daily: ${gm.periodCounts.daily}, Weekly: ${gm.periodCounts.weekly}, Monthly: ${gm.periodCounts.monthly})`
        : `• **${gm.monthLabel}**: Missing **${gm.missingPeriods.join(", ")}** (Daily: ${gm.periodCounts.daily}, Weekly: ${gm.periodCounts.weekly}, Monthly: ${gm.periodCounts.monthly})`
    );
    const latestGal = galI.latestMonth;
    const latestList = (latestGal?.items || [])
      .map((it, idx) => `${idx + 1}. **${it.date}** [${String(it.periodType || "").toUpperCase()} • ${String(it.mediaType || "").toUpperCase()}] — ${it.title} *(${it.category})*`)
      .join("\n");

    if (/missing|kya\s*kisi\s*month/i.test(q)) {
      return {
        reply: `🔍 **PG Gallery Missing Report Audit (Daily / Weekly / Monthly)**\n\n${missingLines.join("\n") || "• Koi gallery upload abhi database me nahi hai."}\n\n*Total Uploaded:* **${galI.totalItems}** (${galI.mediaTotals.image} Photos, ${galI.mediaTotals.pdf} PDFs)`,
        suggestedActions: defaultActions,
        containsEstimate: false,
        reportSpec: buildReportSpec(
          "PG Gallery Report Coverage",
          snap.pgName,
          [
            { label: "Total Uploads", val: String(galI.totalItems) },
            { label: "Daily", val: String(galI.periodTotals.daily) },
            { label: "Weekly", val: String(galI.periodTotals.weekly) },
            { label: "Monthly", val: String(galI.periodTotals.monthly) },
          ],
          ["Month", "Total", "Daily", "Weekly", "Monthly", "Missing"],
          (galI.monthSeries || []).map((gm) => [
            gm.monthLabel,
            String(gm.total),
            String(gm.periodCounts.daily),
            String(gm.periodCounts.weekly),
            String(gm.periodCounts.monthly),
            gm.missingPeriods.join(", ") || "None",
          ]),
          (galI.monthSeries || []).map((gm) => ({ label: gm.monthLabel, value: gm.total, color: "#0f8a5f" }))
        ),
      };
    }

    if (/latest.*date|date-?wise|kaun-?kaun/i.test(q) && latestGal) {
      return {
        reply: `📸 **PG Gallery — ${latestGal.monthLabel} Date-wise Uploads (${latestGal.total} Items)**\n\n${latestList}`,
        suggestedActions: defaultActions,
        containsEstimate: false,
        reportSpec: null,
      };
    }

    return {
      reply: `🖼️ **PG Gallery & Reports Complete Analysis**\n\n• **Total Uploads:** **${galI.totalItems}** (**${galI.mediaTotals.image} Photos** | **${galI.mediaTotals.pdf} PDFs**)\n• **Period Split:** Daily **${galI.periodTotals.daily}** | Weekly **${galI.periodTotals.weekly}** | Monthly **${galI.periodTotals.monthly}**\n• **Highest Upload Month:** ${galI.highestMonth ? `**${galI.highestMonth.monthLabel}** (${galI.highestMonth.total} items)` : "N/A"}\n\n**Month-wise Upload History:**\n${missingLines.join("\n")}`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: buildReportSpec(
        "PG Gallery Upload Summary",
        snap.pgName,
        [
          { label: "Total Items", val: String(galI.totalItems) },
          { label: "Photos", val: String(galI.mediaTotals.image) },
          { label: "PDF Reports", val: String(galI.mediaTotals.pdf) },
          { label: "Top Month", val: galI.highestMonth?.monthLabel || "-" },
        ],
        ["Month", "Daily", "Weekly", "Monthly", "Photos", "PDFs", "Total"],
        (galI.monthSeries || []).map((gm) => [
          gm.monthLabel,
          String(gm.periodCounts.daily),
          String(gm.periodCounts.weekly),
          String(gm.periodCounts.monthly),
          String(gm.mediaCounts.image),
          String(gm.mediaCounts.pdf),
          String(gm.total),
        ]),
        [
          { label: "Daily", value: galI.periodTotals.daily, color: "#0f8a5f" },
          { label: "Weekly", value: galI.periodTotals.weekly, color: "#2563eb" },
          { label: "Monthly", value: galI.periodTotals.monthly, color: "#7c3aed" },
        ]
      ),
    };
  }

  // ===========================================================================
  // 4. VISITOR ENQUIRY & ADMISSION QUESTIONS (23–32)
  // ===========================================================================
  if (/visitor|enquir|admission|conversion|follow-?up|google|instagram|maps|friend|reference|lead/i.test(q)) {
    const srcLines = (visI.sourceList || []).map(
      (s) => `• **${s.source}**: **${s.total}** enquiries | **${s.converted}** admissions (**${s.conversionRatePct}%** conversion)`
    );
    const monthLines = (visI.monthSeries || []).map(
      (vm) => `• **${vm.monthLabel}**: **${vm.total}** enquiries | New ${vm.statusCounts.New} | Contacted ${vm.statusCounts.Contacted} | Visited ${vm.statusCounts.Visited} | **Joined ${vm.converted}** (${vm.conversionRatePct}%) | Closed ${vm.statusCounts.Closed}`
    );

    // Q30: Pending follow-ups with names & phone numbers (Admin only verified above)
    if (/pending\s*follow|contact\s*detail|follow-?up.*name/i.test(q)) {
      const fList = visI.pendingFollowUps
        .slice(0, 20)
        .map((f, i) => `${i + 1}. **${f.name}** — ${f.mobile} | ${f.roomRequired} | Source: ${f.source} | Status: **${f.status}** (${f.monthLabel})`)
        .join("\n");
      return {
        reply: `📞 **Pending Follow-up Enquiries (${visI.pendingFollowUps.length})**\n\n${fList || "✅ Abhi koi pending follow-up nahi hai."}`,
        suggestedActions: defaultActions,
        containsEstimate: false,
        reportSpec: buildReportSpec(
          "Pending Visitor Follow-ups",
          snap.pgName,
          [
            { label: "Pending Follow-ups", val: String(visI.pendingFollowUps.length) },
            { label: "New", val: String(visI.totalStatus.New) },
            { label: "Contacted", val: String(visI.totalStatus.Contacted) },
            { label: "Visited", val: String(visI.totalStatus.Visited) },
          ],
          ["Name", "Mobile", "Room", "Source", "Status", "Month"],
          visI.pendingFollowUps.slice(0, 20).map((f) => [f.name, f.mobile, f.roomRequired, f.source, f.status, f.monthLabel]),
          []
        ),
      };
    }

    // Q32: Top 5 suggestions to increase admissions
    if (/top\s*5\s*suggest|admissions?\s*badhane|improve\s*admission/i.test(q)) {
      const topSrc = visI.sourceList[0]?.source || "Google / Friend Reference";
      return {
        reply: `🎯 **Top 5 Data-Backed Suggestions to Increase PG Admissions**\n\n1. **Prioritize ${visI.pendingFollowUps.length} Unclosed Leads:** ${visI.totalStatus.New} New + ${visI.totalStatus.Contacted} Contacted + ${visI.totalStatus.Visited} Visited leads already exist — daily WhatsApp/Call follow-up converts these at ₹0 ad cost.\n2. **Scale Top Enquiry Channel (${topSrc}):** ${topSrc} brings the highest volume (${visI.sourceList[0]?.total || 0} leads) — ask current students for Google Map reviews & referral bonuses.\n3. **Address Closed Lead Objections:** Review notes on Closed leads (Price / Security Deposit / Sharing preference) and offer flexible sharing pitches.\n4. **Track Visits Immediately:** Mark every physical visit and schedule a same-day call within 4 hours.\n5. **Keep Gallery Updated:** Share fresh room & mess photos during WhatsApp follow-ups to boost trust.`,
        suggestedActions: defaultActions,
        containsEstimate: false,
        reportSpec: null,
      };
    }

    // General / Month-wise / Source / Status Visitor Enquiry Analytics (Q23–Q29, Q31)
    const bestSource = [...(visI.sourceList || [])].sort((a, b) => b.converted - a.converted || b.total - a.total)[0];
    return {
      reply: `📋 **Visitor Enquiry & Admission Report (${snap.pgName})**\n\n• **Total Enquiries:** **${visI.totalEnquiries}** | **Admissions (Joined):** **${visI.totalStatus.Converted}** (**${visI.overallConversionRatePct}%** conversion)\n• **Status Breakdown:** New **${visI.totalStatus.New}** | Contacted/Follow-up **${visI.totalStatus.Contacted}** | Visited **${visI.totalStatus.Visited}** | Joined **${visI.totalStatus.Converted}** | Closed **${visI.totalStatus.Closed}**\n• **Highest Month:** ${visI.highestMonth ? `**${visI.highestMonth.monthLabel}** (${visI.highestMonth.total})` : "N/A"} | **Lowest Month:** ${visI.lowestMonth ? `**${visI.lowestMonth.monthLabel}** (${visI.lowestMonth.total})` : "N/A"}\n• **Best Source:** ${bestSource ? `**${bestSource.source}** (${bestSource.total} leads, ${bestSource.converted} joined)` : "N/A"}\n\n**Month-wise Enquiries:**\n${monthLines.join("\n")}\n\n**Source Performance:**\n${srcLines.join("\n")}`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: buildReportSpec(
        "Visitor Enquiry & Source Analytics",
        snap.pgName,
        [
          { label: "Total Enquiries", val: String(visI.totalEnquiries) },
          { label: "Admissions (Joined)", val: String(visI.totalStatus.Converted) },
          { label: "Conversion Rate", val: `${visI.overallConversionRatePct}%` },
          { label: "Pending Follow-up", val: String(visI.pendingFollowUps.length) },
        ],
        ["Source", "Enquiries", "Admissions", "Conversion %"],
        (visI.sourceList || []).map((s) => [s.source, String(s.total), String(s.converted), `${s.conversionRatePct}%`]),
        (visI.sourceList || []).map((s) => ({ label: s.source, value: s.total, color: "#0f8a5f" }))
      ),
    };
  }

  // ===========================================================================
  // 5. STAFF SALARY & EMPLOYEE QUESTIONS (13–22)
  // ===========================================================================
  if (/staff|salary|employee|emp0|payroll|joining|leaving|revision|increment|advance|extra\s*payment|deduction|bonus|overtime|dues/i.test(q)) {
    // Q18: Salary revisions / increases
    if (/increase|revision|previous\s*salary|increment/i.test(q)) {
      const revLines = stI.revisions.length
        ? stI.revisions.map((rv) => `• **${rv.empCode} ${rv.fullName}** (${rv.role}): **${fmtInr(rv.previousSalary)} → ${fmtInr(rv.newSalary)}** (+${fmtInr(rv.changeAmount)}, ${rv.changePercent}%) w.e.f. ${rv.effectiveFrom}`)
        : ["• Abhi tak koi salary revision record nahi hui hai (initial salaries active hain)."];
      return {
        reply: `📈 **Employee Salary Revisions & Growth History**\n\n${revLines.join("\n")}`,
        suggestedActions: defaultActions,
        containsEstimate: false,
        reportSpec: null,
      };
    }

    // Q21: Joining & Leaving month-wise
    if (/joining|leaving|left\s*hue|kitne\s*join/i.test(q)) {
      const jLines = stI.monthSeries.map(
        (ms) => `• **${ms.monthLabel}**: Joined **${ms.newJoining}** | Left **${ms.leavingCount}** | Active at End **${ms.activeEmployees}**`
      );
      return {
        reply: `👥 **Employee Joining & Leaving Report**\n\n• Total Roster: **${stI.totalEmployees}** (Active: **${stI.activeEmployees}**, On Leave: **${stI.onLeaveEmployees}**, Left: **${stI.leftEmployees}**)\n\n${jLines.join("\n")}`,
        suggestedActions: defaultActions,
        containsEstimate: false,
        reportSpec: null,
      };
    }

    // Q20: Advance given & recovered
    if (/advance|recover/i.test(q)) {
      const advLines = stI.employees.map(
        (em) => `• **${em.empCode} ${em.fullName}**: Advance Given **${fmtInr(em.totalAdvanceGiven)}** | Recovered **${fmtInr(em.totalAdvanceRecovered)}** | Outstanding **${fmtInr(em.outstandingAdvance)}**`
      );
      return {
        reply: `💳 **Employee Advance & Recovery Report**\n\n${advLines.join("\n")}`,
        suggestedActions: defaultActions,
        containsEstimate: false,
        reportSpec: null,
      };
    }

    // Q13–Q17, Q19, Q22: Complete Staff Payroll & Employee-wise Financial Summary
    const empLines = stI.employees.map(
      (em) => `• **${em.empCode} ${em.fullName}** (${em.role} • ${em.status}): Monthly **${fmtInr(em.currentSalary)}** | Generated **${fmtInr(em.totalGenerated)}** | **Actual Paid ${fmtInr(em.totalPaid)}** | **Pending Dues ${fmtInr(em.remainingDues)}**`
    );
    const mLines = stI.monthSeries.map(
      (ms) => `• **${ms.monthLabel}**: Payable **${fmtInr(ms.totalMonthlySalary)}** | Actual Paid **${fmtInr(ms.totalSalaryPaid)}** | Pending **${fmtInr(ms.totalSalaryPending)}** | Extra ${fmtInr(ms.totalExtraPayments)} | Ded ${fmtInr(ms.totalDeductions)}`
    );

    return {
      reply: `👨‍🍳 **Staff Salary & Financial Report (${snap.pgName})**\n\n• **Total Staff:** **${stI.totalEmployees}** (Active: ${stI.activeEmployees}, Left: ${stI.leftEmployees}) | **Current Monthly Roster:** **${fmtInr(stI.totalRosterSalary)}**\n• **Generated (All Payroll Months):** **${fmtInr(stI.totalGeneratedAll)}** | **Actual Paid:** **${fmtInr(stI.totalPaidAll)}** | **Remaining Dues:** **${fmtInr(stI.totalPendingAll)}** *(Pending kabhi Paid me count nahi)*\n• **Highest Salary:** ${stI.highestPaidEmployee ? `**${stI.highestPaidEmployee.fullName}** (${fmtInr(stI.highestPaidEmployee.currentSalary)})` : "-"} | **Lowest:** ${stI.lowestPaidEmployee ? `**${stI.lowestPaidEmployee.fullName}** (${fmtInr(stI.lowestPaidEmployee.currentSalary)})` : "-"}\n• **Highest Salary Month:** ${stI.highestSpendMonth ? `**${stI.highestSpendMonth.monthLabel}** (${fmtInr(stI.highestSpendMonth.totalMonthlySalary)})` : "-"}\n\n**Employee-wise Breakdown:**\n${empLines.join("\n")}\n\n**Month-wise Payroll:**\n${mLines.join("\n")}`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: buildReportSpec(
        "Staff Salary & Financial History",
        snap.pgName,
        [
          { label: "Total Staff", val: String(stI.totalEmployees) },
          { label: "Monthly Roster", val: fmtInr(stI.totalRosterSalary) },
          { label: "Total Paid", val: fmtInr(stI.totalPaidAll) },
          { label: "Total Pending", val: fmtInr(stI.totalPendingAll) },
        ],
        ["Emp ID", "Name", "Role", "Monthly", "Generated", "Paid", "Dues"],
        stI.employees.map((em) => [em.empCode, em.fullName, em.role, fmtInr(em.currentSalary), fmtInr(em.totalGenerated), fmtInr(em.totalPaid), fmtInr(em.remainingDues)]),
        stI.employees.map((em) => ({ label: em.fullName, value: em.currentSalary, color: "#2563eb" }))
      ),
    };
  }

  // ===========================================================================
  // 6. EXPENSE MANAGEMENT & ANALYSIS QUESTIONS (1–12, 41–43)
  // ===========================================================================
  if (
    expI &&
    (/expense|kharch|kharcha|veg|vegetable|grocery|food|ration|milk|electricity|water|internet|wi-?fi|property\s*rent|weekly.*expense|sabse\s*zyada.*expense|reduce|increase.*expense|unnecessary|compare.*expense/i.test(q) ||
      (/month.*compare|compare.*month/.test(q) && /spend|kharch|expense/i.test(q)))
  ) {
    // Q5: Vegetables, Grocery, Food & Other comparison
    if (/veg|vegetable|grocery|food|ration|milk/i.test(q)) {
      const targetCats = ["Grocery", "Vegetables", "Fresh Vegetables", "Monthly Ration", "Milk", "Gas / LPG Bill", "Other Expense", "Miscellaneous / Other"];
      const mLines = expI.monthlySeries.map((ms) => {
        const items = targetCats
          .filter((c) => Number(ms.byCategory[c] || 0) > 0)
          .map((c) => `${c}: ${fmtInr(ms.byCategory[c])}`)
          .join(" | ");
        return `• **${ms.monthLabel}**: ${items || "₹0"}`;
      });
      return {
        reply: `🥬 **Vegetables, Grocery, Food/Ration & Other Expenses Comparison**\n\n${mLines.join("\n")}`,
        suggestedActions: defaultActions,
        containsEstimate: false,
        reportSpec: buildReportSpec(
          "Kitchen, Grocery & Food Expense Comparison",
          snap.pgName,
          expI.monthlySeries.slice(0, 4).map((ms) => ({ label: ms.monthLabel, val: fmtInr(ms.total) })),
          ["Month", "Grocery", "Vegetables + Fresh Veg", "Monthly Ration", "Milk"],
          expI.monthlySeries.map((ms) => [
            ms.monthLabel,
            fmtInr(ms.byCategory.Grocery || 0),
            fmtInr(Number(ms.byCategory.Vegetables || 0) + Number(ms.byCategory["Fresh Vegetables"] || 0)),
            fmtInr(ms.byCategory["Monthly Ration"] || 0),
            fmtInr(ms.byCategory.Milk || 0),
          ]),
          []
        ),
      };
    }

    // Q6: Electricity, Water, Internet & Property Rent comparison
    if (/electricity|water|internet|wi-?fi|property\s*rent|utility|bill/i.test(q)) {
      const mLines = expI.monthlySeries.map((ms) => {
        const el = Number(ms.byCategory["Electricity Bill"] || 0);
        const wa = Number(ms.byCategory["Water Bill"] || 0);
        const wi = Number(ms.byCategory["Internet / Wi-Fi Bill"] || 0);
        const pr = Number(ms.byCategory["Property Rent"] || 0);
        return `• **${ms.monthLabel}**: Property Rent **${fmtInr(pr)}** | Electricity **${fmtInr(el)}** | Water **${fmtInr(wa)}** | Internet **${fmtInr(wi)}**`;
      });
      return {
        reply: `⚡ **Electricity, Water, Internet & Property Rent Monthly Comparison**\n\n${mLines.join("\n")}`,
        suggestedActions: defaultActions,
        containsEstimate: false,
        reportSpec: buildReportSpec(
          "Utilities & Property Rent Comparison",
          snap.pgName,
          [],
          ["Month", "Property Rent", "Electricity", "Water", "Internet/Wi-Fi"],
          expI.monthlySeries.map((ms) => [
            ms.monthLabel,
            fmtInr(ms.byCategory["Property Rent"] || 0),
            fmtInr(ms.byCategory["Electricity Bill"] || 0),
            fmtInr(ms.byCategory["Water Bill"] || 0),
            fmtInr(ms.byCategory["Internet / Wi-Fi Bill"] || 0),
          ]),
          []
        ),
      };
    }

    // Q8: Weekly comparison & peak week
    if (/week|weekly\s*expense|kis\s*week|percentage\s*weekly/i.test(q)) {
      const wLines = expI.weeklyRecords.map((w) => `• **${w.monthLabel} — ${w.week}**: **${fmtInr(w.amount)}**`);
      return {
        reply: `📆 **Weekly vs Monthly Expense Breakdown & Peak Week**\n\n• **Daily/Weekly Operational Share:** **${fmtInr(expI.dailyWeeklyTotal)}** (**${expI.dailyWeeklyPct}%**)\n• **Monthly Fixed & Utility Bills Share:** **${fmtInr(expI.monthlyFixedTotal)}** (**${expI.monthlyFixedPct}%**)\n• **Peak Spend Week:** ${expI.peakWeek ? `**${expI.peakWeek.monthLabel} ${expI.peakWeek.week}** (${fmtInr(expI.peakWeek.amount)})` : "N/A"}\n\n**Week-wise Totals:**\n${wLines.join("\n")}`,
        suggestedActions: defaultActions,
        containsEstimate: false,
        reportSpec: buildReportSpec(
          "Weekly Expense Breakdown",
          snap.pgName,
          [
            { label: "Total Expenses", val: fmtInr(expI.overallTotal) },
            { label: "Daily/Weekly %", val: `${expI.dailyWeeklyPct}%` },
            { label: "Monthly/Bills %", val: `${expI.monthlyFixedPct}%` },
            { label: "Peak Week", val: expI.peakWeek ? `${expI.peakWeek.monthLabel} ${expI.peakWeek.week}` : "-" },
          ],
          ["Month & Week", "Expense Amount"],
          expI.weeklyRecords.map((w) => [`${w.monthLabel} — ${w.week}`, fmtInr(w.amount)]),
          expI.weeklyRecords.slice(0, 8).map((w) => ({ label: `${w.monthLabel.slice(0, 3)} W${w.week.slice(-1)}`, value: w.amount, color: "#0b2c5e" }))
        ),
      };
    }

    // Q7, Q9, Q10, Q42, Q43: Continuously increasing / Top 5 increases / Reduced & Savings / Unnecessary spend
    if (/badh\s*rahe|continuously|increase|unnecessary|reduce|savings|ghat/i.test(q)) {
      const incLines = expI.increasingCategories
        .slice(0, 6)
        .map((c, idx) => `${idx + 1}. **${c.category}**: ${fmtInr(c.prev)} → **${fmtInr(c.latest)}** (+${fmtInr(c.diff)}${c.pct !== null ? `, +${c.pct}%` : ""})${c.continuous ? " [Rising Trend]" : ""}`);
      const redLines = expI.reducedCategories
        .slice(0, 6)
        .map((c, idx) => `${idx + 1}. **${c.category}**: ${fmtInr(c.prev)} → **${fmtInr(c.latest)}** (**Saved ${fmtInr(c.saved)}**, ${c.pct ?? 0}%)`);
      const totalSaved = expI.reducedCategories.reduce((s, c) => s + c.saved, 0);
      return {
        reply: `📊 **Expense Increases, Reductions & Savings Analysis**\n\n**Top Increased Expenses (${expI.previousMonth?.monthLabel || "-"} → ${expI.latestMonth?.monthLabel || "-"}):**\n${incLines.join("\n") || "• Koi major increase nahi hua."}\n\n**Reduced Expenses & Savings (Total Saved: ${fmtInr(totalSaved)}):**\n${redLines.join("\n") || "• Koi category reduce nahi hui."}\n\n**Potential Unnecessary / Controllable Spends:** Other Expense, Petrol, Small Repair/Hardware & rising ration items par tight daily tracking rakhein.`,
        suggestedActions: defaultActions,
        containsEstimate: false,
        reportSpec: buildReportSpec(
          "Expense Increases & Savings",
          snap.pgName,
          [
            { label: "Total Saved", val: fmtInr(totalSaved) },
            { label: "Rising Categories", val: String(expI.increasingCategories.length) },
            { label: "Reduced Categories", val: String(expI.reducedCategories.length) },
          ],
          ["Category", "Prev Month", "Latest Month", "Change"],
          [
            ...expI.increasingCategories.slice(0, 5).map((c) => [c.category, fmtInr(c.prev), fmtInr(c.latest), `+${fmtInr(c.diff)} (${c.pct ?? 0}%)`]),
            ...expI.reducedCategories.slice(0, 5).map((c) => [c.category, fmtInr(c.prev), fmtInr(c.latest), `-${fmtInr(c.saved)} (${c.pct ?? 0}%)`]),
          ],
          expI.increasingCategories.slice(0, 5).map((c) => ({ label: c.category.slice(0, 14), value: c.diff, color: "#dc2626" }))
        ),
      };
    }

    // Q1, Q2, Q3, Q4, Q41: Overall Month-wise Expense Comparison, Highest/Lowest, MoM Delta, Top Category
    const mLines = expI.monthlySeries.map(
      (ms) => `• **${ms.monthLabel}** (${ms.entriesCount} entries): **${fmtInr(ms.total)}** | Top: ${ms.topCategories[0] ? `${ms.topCategories[0].category} (${fmtInr(ms.topCategories[0].amount)})` : "-"}`
    );
    const catLines = expI.rankedCategories.slice(0, 8).map((c, idx) => `${idx + 1}. **${c.category}**: **${fmtInr(c.amount)}** (${c.sharePct}%)`);
    const momTxt =
      expI.previousMonth && expI.latestMonth
        ? `${expI.previousMonth.monthLabel} (${fmtInr(expI.previousMonth.total)}) → ${expI.latestMonth.monthLabel} (${fmtInr(expI.latestMonth.total)}): **${expI.momDelta >= 0 ? "+" : ""}${fmtInr(expI.momDelta)} (${expI.momPct ?? 0}%)**`
        : "Comparison ke liye minimum 2 months chahiye";

    return {
      reply: `💸 **PG Expense Analysis (All Observed Months)**\n\n• **All-Time PG Expenses:** **${fmtInr(expI.overallTotal)}**\n• **Highest Spend Month:** ${expI.highestMonth ? `**${expI.highestMonth.monthLabel}** (${fmtInr(expI.highestMonth.total)})` : "-"}\n• **Lowest Spend Month:** ${expI.lowestMonth ? `**${expI.lowestMonth.monthLabel}** (${fmtInr(expI.lowestMonth.total)})` : "-"}\n• **Prev vs Current Month:** ${momTxt}\n\n**Month-wise Comparison:**\n${mLines.join("\n")}\n\n**Highest Spending Categories (All Months):**\n${catLines.join("\n")}`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: buildReportSpec(
        "PG Expense Analysis & Category Breakdown",
        snap.pgName,
        [
          { label: "Total Spend", val: fmtInr(expI.overallTotal) },
          { label: "Top Category", val: expI.rankedCategories[0] ? `${expI.rankedCategories[0].category}` : "-" },
          { label: "Highest Month", val: expI.highestMonth ? `${expI.highestMonth.monthLabel}` : "-" },
          { label: "MoM Change", val: expI.momPct !== null ? `${expI.momPct}%` : "-" },
        ],
        ["Category", "Total Spent", "Share %"],
        expI.rankedCategories.slice(0, 10).map((c) => [c.category, fmtInr(c.amount), `${c.sharePct}%`]),
        expI.rankedCategories.slice(0, 6).map((c) => ({ label: c.category.slice(0, 14), value: c.amount, color: "#0b2c5e" }))
      ),
    };
  }

  // ===========================================================================
  // 7. EXISTING RENT / DEPOSIT / ROOM SHARING / FORECAST / REPORT HANDLERS
  // ===========================================================================
  if (wantsMultiMonth && isAdmin) {
    const rows = (snap.decToMaySummary || []).map((row) => {
      const hasData = row.expectedRent > 0 || row.collectedRent > 0 || row.expenses > 0 || row.residents > 0;
      return hasData
        ? `• **${row.monthLabel}** (${row.residents} res): Rent Collected **${fmtInr(row.collectedRent)}** / ${fmtInr(row.expectedRent)} | Due: ${fmtInr(row.pendingRentDue)} | Exp: ${fmtInr(row.expenses)} | Surplus: **${fmtInr(row.netSurplus)}**`
        : `• **${row.monthLabel}**: Data does not exist (0 entries)`;
    });
    const totCol = (snap.decToMaySummary || []).reduce((s, x) => s + Number(x.collectedRent || 0), 0);
    const totDue = (snap.decToMaySummary || []).reduce((s, x) => s + Number(x.pendingRentDue || 0), 0);
    const totExp = (snap.decToMaySummary || []).reduce((s, x) => s + Number(x.expenses || 0), 0);
    const totDep = (snap.decToMaySummary || []).reduce((s, x) => s + Number(x.depositsHeld || 0), 0);
    return {
      reply: `📅 **Dec 2026 se May 2027 Rent & Operations Data**\n\n${rows.join("\n")}\n\n**Combined Totals:** Rent Collected **${fmtInr(totCol)}** | Pending Due **${fmtInr(totDue)}** | Expenses **${fmtInr(totExp)}** | Deposits *(Separate)* **${fmtInr(totDep)}**`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: buildReportSpec(
        "Dec 2026 – May 2027 Ledger",
        snap.pgName,
        [
          { label: "Rent Collected", val: fmtInr(totCol) },
          { label: "Pending Due", val: fmtInr(totDue) },
          { label: "Expenses", val: fmtInr(totExp) },
          { label: "Deposits (Separate)", val: fmtInr(totDep) },
        ],
        ["Month", "Collected Rent", "Pending Due", "Expenses", "Surplus"],
        (snap.decToMaySummary || []).map((row) => [row.monthLabel, fmtInr(row.collectedRent), fmtInr(row.pendingRentDue), fmtInr(row.expenses), fmtInr(row.netSurplus)]),
        (snap.decToMaySummary || []).filter((x) => x.collectedRent > 0 || x.expenses > 0).map((x) => ({ label: x.monthLabel, value: x.collectedRent, color: "#0f8a5f" }))
      ),
    };
  }

  if (/\bpdf\b|\bpng\b|\bimage\b|\bchart\b|report banao|download/.test(q)) {
    return {
      reply: `📄 **${m.monthLabel} Data-Verified Report Ready**\n\nNeeche **Download PDF** ya **Download Image** par click karein:\n• Actual Rent Collected: **${fmtInr(r.actualRentCollected)}** (Pending: ${fmtInr(r.pendingRentDue)})\n• Expenses: **${fmtInr(e.totalExpenses)}** → Net Surplus: **${fmtInr(m.netOperatingSurplus)}**\n• Security Deposits *(Separate)*: **${fmtInr(d.totalSecurityDeposits)}**`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: null,
    };
  }

  // Resident individual lookup
  if (isAdmin && q.length >= 3) {
    const allRes = [...(m.unpaidResidents || []), ...(m.paidResidents || [])];
    const hit = allRes.find((res) => {
      const nameLower = String(res.name || "").toLowerCase();
      return nameLower && (q.includes(nameLower) || nameLower.split(/\s+/).some((part) => part.length >= 4 && q.includes(part)));
    });
    if (hit) {
      return {
        reply: `👤 **${hit.name}** (${m.monthLabel} — Room ${hit.room}, ${hit.roomType})\n• Paid Amount: **${fmtInr(hit.paid || 0)}**\n• Pending Due: **${fmtInr(hit.due || 0)}** (${hit.status || "Paid"})`,
        suggestedActions: defaultActions,
        containsEstimate: false,
        reportSpec: null,
      };
    }
  }

  if (/unpaid|pending|baki|baaki|due|kisne nahi|nahi diya|not paid/.test(q)) {
    const listText =
      m.unpaidResidents.length === 0
        ? `✅ **${m.monthLabel}** me koi pending rent due nahi hai!`
        : m.unpaidResidents
            .slice(0, 15)
            .map(
              (u, i) =>
                `${i + 1}. **${u.name}** (Room ${u.room}, ${u.roomType}) — Due: **${fmtInr(u.due)}** [${u.status}]${u.emailSent ? " • Email Sent ✓" : ""}`
            )
            .join("\n");

    return {
      reply: `⏳ **Pending / Unpaid Rent (${m.monthLabel})**\n\n• Pending Residents: **${m.unpaidResidents.length}** • Total Pending Due: **${fmtInr(r.pendingRentDue)}** *(Received rent me count nahi)*\n\n${listText}`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: buildReportSpec(
        `Pending Rent List (${m.monthLabel})`,
        snap.pgName,
        [
          { label: "Pending Residents", val: String(m.unpaidResidents.length) },
          { label: "Total Pending Due", val: fmtInr(r.pendingRentDue) },
          { label: "Actual Collected", val: fmtInr(r.actualRentCollected) },
        ],
        ["Resident", "Room", "Sharing", "Due Amount", "Status"],
        m.unpaidResidents.slice(0, 20).map((u) => [u.name, String(u.room), u.roomType, fmtInr(u.due), u.status]),
        []
      ),
    };
  }

  if (/deposit|security|booking|registration|alag/.test(q)) {
    return {
      reply: `🏦 **Deposits vs Ordinary Monthly Rent (${m.monthLabel})**\n\n• **Ordinary Monthly Rent Collected:** **${fmtInr(r.actualRentCollected)}** (Expected: ${fmtInr(r.expectedMonthlyRent)} | Pending: ${fmtInr(r.pendingRentDue)})\n• **Security Deposits (Separate — Not Rent):** **${fmtInr(d.totalSecurityDeposits)}**\n• **Booking + Registration Fees:** **${fmtInr(d.profileBookingFeesTotal + d.profileRegistrationFeesTotal)}**`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: null,
    };
  }

  if (/single|double|triple|four|two sharing|three sharing|room|bed|khali|occupancy/.test(q)) {
    const rbLines = Object.entries(m.roomSharingBreakdown)
      .map(
        ([rt, st]) =>
          `• **${rt}** (${st.residents} res) — Collected: **${fmtInr(st.collected)}** / Expected: ${fmtInr(st.expected)} | Due: **${fmtInr(st.pending)}**`
      )
      .join("\n");

    return {
      reply: `🛏️ **Room Sharing & Occupancy (${m.monthLabel})**\n\n${rbLines}\n\n• Active Rooms: **${m.residentCounts.activeRooms}** • Capacity Slots: **${m.residentCounts.inferredBedCapacity}** (Empty: **${m.residentCounts.emptySlotsInActiveRooms}**)`,
      suggestedActions: defaultActions,
      containsEstimate: false,
      reportSpec: null,
    };
  }

  if (isForecastQ) {
    return {
      reply: `🔮 **[ESTIMATE / PROJECTION — Not an Actual Record] ${proj.targetMonthLabel}**\n\n• Est. Rent Collection (${proj.assumptions.historicalCollectionRatePct}% rate): **${fmtInr(proj.estimatedRentCollectionConservative)}** (Full Roll: ${fmtInr(proj.estimatedRentCollectionFull)})\n• Est. PG Expenses: **${fmtInr(proj.estimatedExpenses)}**\n• Active Staff Payroll Roster: **${fmtInr(proj.estimatedStaffSalaryBudget)}**\n• **Est. Net Operating Surplus (Rent − Expenses):** **${fmtInr(proj.estimatedNetSurplusConservative)}** to **${fmtInr(proj.estimatedNetSurplusOptimistic)}**`,
      suggestedActions: defaultActions,
      containsEstimate: true,
      reportSpec: null,
    };
  }

  // Fallback Executive Summary of selected month
  return {
    reply: `🏢 **${snap.pgName} — Executive Summary (${m.monthLabel})**\n• **Rent Collected:** **${fmtInr(r.actualRentCollected)}** / ${fmtInr(r.expectedMonthlyRent)} (${r.collectionRatePct}% • ${r.paidCount} Paid)\n• **Pending Rent Due** *(Not received)*: **${fmtInr(r.pendingRentDue)}** (${m.unpaidResidents.length} Pending)\n• **Security Deposits** *(Separate)*: **${fmtInr(d.totalSecurityDeposits)}**\n• **PG Expenses:** **${fmtInr(e.totalExpenses)}** → **Surplus: ${fmtInr(m.netOperatingSurplus)}**\n• **Staff Payroll:** **${stI.totalEmployees}** employees (Paid: ${fmtInr(stI.totalPaidAll)} | Pending: ${fmtInr(stI.totalPendingAll)})\n• **Visitors:** ${visI.totalEnquiries} leads (${visI.totalStatus.Converted} joined) • **Gallery:** ${galI.totalItems} items`,
    suggestedActions: defaultActions,
    containsEstimate: false,
    reportSpec: null,
  };
}

function monthsByKeySafe(snap, monthKey) {
  return {
    exp: Number(snap.monthsByKey?.[monthKey]?.expenseStats?.totalExpenses || 0),
    rent: Number(snap.monthsByKey?.[monthKey]?.rentStats?.actualRentCollected || 0),
  };
}

async function callExternalLlm(question, history, snap, role) {
  const ps = snap.providerStatus;
  if (!ps.configured || !ps._secretKey) {
    return {
      ok: false,
      providerStatus: "not_configured",
      error: "No external AI API key configured.",
    };
  }

  const compactMonths = {};
  for (const [k, v] of Object.entries(snap.monthsByKey || {})) {
    const hasAny =
      v.residentCounts.paymentRecords > 0 ||
      v.expenseStats.entriesCount > 0 ||
      snap.staffIntel?.monthlyStats?.[k]?.hasPayrollEntries ||
      (snap.visitorIntel?.byMonth?.[k]?.total || 0) > 0 ||
      (snap.galleryIntel?.byMonth?.[k]?.total || 0) > 0;
    if (!hasAny) continue;
    compactMonths[k] = {
      month: v.month,
      monthLabel: v.monthLabel,
      residentCounts: v.residentCounts,
      rentStats: v.rentStats,
      depositStats: v.depositStats,
      expenseStats: v.expenseStats,
      netOperatingSurplus: v.netOperatingSurplus,
      roomSharingBreakdown: v.roomSharingBreakdown,
    };
  }

  const safeSnapForLlm = {
    pgName: snap.pgName,
    role: snap.role,
    focusMonth: snap.focusMonth,
    focusMonthLabel: snap.focusMonthLabel,
    observedMonths: snap.observedMonths,
    activeMonth: snap.activeMonth,
    monthsWithData: compactMonths,
    expenseIntel: snap.expenseIntel,
    staffIntel: snap.staffIntel,
    visitorIntel: snap.visitorIntel,
    galleryIntel: snap.galleryIntel,
    projections: snap.projections,
    storageStats: snap.storageStats,
  };

  const systemPrompt = [
    `The Elite Stay PG – AI Business Analyst`,
    `You are the official AI Business Analyst of "${snap.pgName}".`,
    `User Role: ${role.toUpperCase()}.`,
    `Your job is to analyse the actual database records in VERIFIED_DB_JSON below and provide accurate business insights to the owner.`,
    ``,
    `Month-wise Analysis:`,
    `- Analyse all available months starting December 2026 (plus Nov 2026 visitor leads where present).`,
    `- Always compare previous month with current month and calculate percentage increases/decreases.`,
    `- Identify highest and lowest spending/enquiry/upload months.`,
    `Expense Intelligence:`,
    `- Identify highest spending categories, continuously increasing expenses, unusual spend, and cost-saving opportunities.`,
    `Staff Intelligence:`,
    `- Analyse employee-wise salaries and payments, actual paid vs pending separately, salary revisions, extra payments, advances and deductions. Never count pending salary as paid.`,
    `Visitor Intelligence:`,
    `- Analyse enquiries, follow-ups, visits and admissions, conversion rates, and compare marketing sources.`,
    `PG Gallery Intelligence:`,
    `- Track Daily, Weekly & Monthly uploads, dates, and flag missing reports per active month.`,
    `Business Recommendations:`,
    `- Give up to 5 actionable data-backed recommendations when asked.`,
    ``,
    `STRICT DATA RULES:`,
    `1. Never generate fake figures.`,
    `2. Never assume missing records. If a requested month (e.g. March 2027) or module has 0 entries in VERIFIED_DB_JSON, clearly state "Data does not exist / Record available nahi hai".`,
    `3. Always mention the selected month and year.`,
    `4. Show actual amounts in INR (₹).`,
    `5. Mention when data is incomplete.`,
    `6. Do not confuse expenses, security deposits, booking/registration fees, or pending dues with ordinary received income.`,
    `7. Never claim profit without actual income and expense records.`,
    `8. Use live database records in VERIFIED_DB_JSON for every answer.`,
    role !== "admin"
      ? `9. PRIVACY RULE: User role is CLIENT (not Admin). Do NOT expose sensitive employee salaries/payments, visitor contact phone numbers, student dues, expenses, deposits, or storage numbers.`
      : `9. Format answers cleanly in bullets with bold headings. Note that PDF and Image downloads are available via the buttons.`,
    `10. Provide simple Hindi, Hinglish, or English answers matching the user's language.`,
    `\nVERIFIED_DB_JSON:\n${JSON.stringify(safeSnapForLlm)}`,
  ].join("\n");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18_000);

  try {
    if (ps.provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(ps.model)}:generateContent?key=${encodeURIComponent(ps._secretKey)}`;
      const contents = [];
      for (const h of (history || []).slice(-6)) {
        if (!h?.text) continue;
        contents.push({
          role: h.role === "assistant" ? "model" : "user",
          parts: [{ text: String(h.text).slice(0, 800) }],
        });
      }
      contents.push({ role: "user", parts: [{ text: String(question).slice(0, 1500) }] });

      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: { temperature: 0.15, maxOutputTokens: 1100 },
        }),
      });
      if (resp.status === 429) {
        return { ok: false, providerStatus: "rate_limited", error: "Gemini Free Tier rate limit reached (HTTP 429)." };
      }
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return { ok: false, providerStatus: "provider_error", error: data?.error?.message || `Gemini HTTP ${resp.status}` };
      }
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
      if (!text) return { ok: false, providerStatus: "provider_error", error: "Empty response from Gemini." };
      return { ok: true, providerStatus: "ok", reply: text };
    }

    const endpoint =
      ps.provider === "groq"
        ? "https://api.groq.com/openai/v1/chat/completions"
        : "https://api.openai.com/v1/chat/completions";

    const messages = [{ role: "system", content: systemPrompt }];
    for (const h of (history || []).slice(-6)) {
      if (!h?.text) continue;
      messages.push({ role: h.role === "assistant" ? "assistant" : "user", content: String(h.text).slice(0, 800) });
    }
    messages.push({ role: "user", content: String(question).slice(0, 1500) });

    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ps._secretKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: ps.model,
        messages,
        temperature: 0.15,
        max_tokens: 1100,
      }),
    });
    if (resp.status === 429) {
      return { ok: false, providerStatus: "rate_limited", error: `${ps.provider.toUpperCase()} rate limit reached (HTTP 429).` };
    }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, providerStatus: "provider_error", error: data?.error?.message || `Provider HTTP ${resp.status}` };
    }
    const text = String(data?.choices?.[0]?.message?.content || "").trim();
    if (!text) return { ok: false, providerStatus: "provider_error", error: "Empty response from AI provider." };
    return { ok: true, providerStatus: "ok", reply: text };
  } catch (err) {
    return {
      ok: false,
      providerStatus: "provider_error",
      error: err?.name === "AbortError" ? "AI provider request timed out (18s)." : err?.message || "AI provider network error.",
    };
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = {
  FILE_STORAGE_LIMIT_BYTES,
  DB_STORAGE_LIMIT_BYTES,
  checkRateLimit,
  getAiProviderStatus,
  fetchStorageStatsSafe,
  buildPgBusinessSnapshot,
  answerFromVerifiedData,
  callExternalLlm,
};
