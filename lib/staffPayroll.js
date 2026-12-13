/**
 * Pure HR, Attendance, Leave, Payroll, Financial Ledger & Settlement Calculations
 * Shared by api/staff.js and unit tests.
 */

const VALID_EMP_STATUS = new Set(["Active", "On Leave", "Left"]);
const VALID_ATT_STATUS = new Set([
  "Present",
  "Absent",
  "Half Day",
  "Paid Leave",
  "Unpaid Leave",
  "Weekly Off",
  "Holiday",
]);
const VALID_LEAVE_TYPES = new Set([
  "Casual Leave",
  "Sick Leave",
  "Paid Leave",
  "Unpaid Leave",
  "Emergency Leave",
]);
const VALID_PAY_STATUS = new Set([
  "Pending Entry",
  "Not Paid",
  "Pending",
  "Partially Paid",
  "Paid",
]);

const BASE_MONTHS = [
  "2026-12",
  "2027-01",
  "2027-02",
  "2027-03",
  "2027-04",
  "2027-05",
  "2027-06",
  "2027-07",
  "2027-08",
  "2027-09",
  "2027-10",
  "2027-11",
  "2027-12",
];

function clampMonth(raw, fallback = "2026-12") {
  const m = String(raw || "").trim();
  if (/^\d{4}-\d{2}$/.test(m)) return m;
  return fallback;
}

function getMonthBounds(billingMonth) {
  const safe = clampMonth(billingMonth, "2026-12");
  const [yStr, mStr] = safe.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const start = `${yStr}-${mStr}-01`;
  const end = `${yStr}-${mStr}-${String(daysInMonth).padStart(2, "0")}`;
  return { year, month, daysInMonth, start, end };
}

function parseNullableAmount(val) {
  if (val === null || val === undefined || String(val).trim() === "") return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

function computeNextEmpCode(existingEmployees = []) {
  let maxNum = 0;
  for (const e of existingEmployees) {
    const match = String(e.emp_code || "").match(/(\d+)/);
    if (match) {
      const n = Number(match[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `EMP${String(maxNum + 1).padStart(3, "0")}`;
}

function normalizePolicy(raw = {}) {
  const quotas =
    raw.annual_leave_quotas && typeof raw.annual_leave_quotas === "object"
      ? raw.annual_leave_quotas
      : {};
  return {
    weekly_off_days: Array.isArray(raw.weekly_off_days) ? raw.weekly_off_days.map(Number) : [0],
    holidays: Array.isArray(raw.holidays) ? raw.holidays : [],
    deduct_unpaid_leave: raw.deduct_unpaid_leave !== false,
    deduct_absent: raw.deduct_absent !== false,
    paid_weekly_off: raw.paid_weekly_off !== false,
    paid_holidays: raw.paid_holidays !== false,
    half_day_weight: Number.isFinite(Number(raw.half_day_weight)) ? Number(raw.half_day_weight) : 0.5,
    annual_leave_quotas: {
      "Casual Leave": Number(quotas["Casual Leave"] ?? 6),
      "Sick Leave": Number(quotas["Sick Leave"] ?? 6),
      "Paid Leave": Number(quotas["Paid Leave"] ?? 12),
      "Emergency Leave": Number(quotas["Emergency Leave"] ?? 3),
    },
    custom_months: Array.isArray(raw.custom_months)
      ? raw.custom_months.filter((m) => /^\d{4}-\d{2}$/.test(String(m)))
      : [],
  };
}

function listAllMonths(policyCustomMonths = [], extraDbMonths = []) {
  const set = new Set([...BASE_MONTHS, ...(policyCustomMonths || []), ...(extraDbMonths || [])]);
  return [...set].filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
}

function isEmployeeInMonth(emp, billingMonth) {
  const { start, end } = getMonthBounds(billingMonth);
  const join = emp.joining_date ? String(emp.joining_date).slice(0, 10) : "";
  if (join && join > end) return false;
  if (emp.employment_status === "Left") {
    if (!emp.leaving_date) return false;
    const leave = String(emp.leaving_date).slice(0, 10);
    if (leave < start) return false;
  }
  return true;
}

function getEmploymentSpanInMonth(emp, billingMonth) {
  const { start, end, daysInMonth } = getMonthBounds(billingMonth);
  if (!isEmployeeInMonth(emp, billingMonth)) {
    return { eligible: false, effStart: null, effEnd: null, daysInMonth };
  }
  const join = emp.joining_date ? String(emp.joining_date).slice(0, 10) : "";
  const leave = emp.employment_status === "Left" && emp.leaving_date ? String(emp.leaving_date).slice(0, 10) : "";
  const effStart = join && join > start ? join : start;
  const effEnd = leave && leave < end ? leave : end;
  return {
    eligible: effStart <= effEnd,
    effStart,
    effEnd,
    daysInMonth,
  };
}

function computeAttendanceSummary(emp, billingMonth, attRows = [], approvedLeaves = [], policy = normalizePolicy()) {
  const { year, month, daysInMonth } = getMonthBounds(billingMonth);
  const span = getEmploymentSpanInMonth(emp, billingMonth);
  const [yStr, mStr] = clampMonth(billingMonth).split("-");

  const attByDate = new Map();
  for (const r of attRows || []) {
    if (Number(r.employee_id) === Number(emp.id) && r.attendance_date) {
      attByDate.set(String(r.attendance_date).slice(0, 10), r);
    }
  }

  const holidayMap = new Map();
  for (const h of policy.holidays || []) {
    if (h?.date) holidayMap.set(String(h.date).slice(0, 10), String(h.name || "Holiday"));
  }

  const empLeaves = (approvedLeaves || []).filter(
    (l) => Number(l.employee_id) === Number(emp.id) && l.approval_status === "Approved"
  );

  const daysMap = {};
  let eligibleSpanDays = 0;
  let workingDays = 0;
  let presentDays = 0;
  let absentDays = 0;
  let halfDays = 0;
  let paidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  let weeklyOffDays = 0;
  let holidayDays = 0;
  let unmarkedDays = 0;
  let markedCount = 0;

  for (let d = 1; d <= daysInMonth; d += 1) {
    const dStr = `${yStr}-${mStr}-${String(d).padStart(2, "0")}`;
    if (!span.eligible || dStr < span.effStart || dStr > span.effEnd) {
      daysMap[dStr] = { status: "Outside", source: "employment" };
      continue;
    }

    eligibleSpanDays += 1;
    const explicit = attByDate.get(dStr);
    const matchingLeave = empLeaves.find(
      (l) => dStr >= String(l.from_date).slice(0, 10) && dStr <= String(l.to_date).slice(0, 10)
    );
    const weekday = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    const isHoliday = holidayMap.has(dStr);
    const isWeeklyOff = (policy.weekly_off_days || [0]).includes(weekday);

    let status = "";
    let source = "schedule";

    if (explicit) {
      status = explicit.status;
      source = "marked";
      markedCount += 1;
    } else if (matchingLeave) {
      status = matchingLeave.leave_type === "Unpaid Leave" ? "Unpaid Leave" : "Paid Leave";
      source = "leave";
    } else if (isHoliday) {
      status = "Holiday";
      source = "policy";
    } else if (isWeeklyOff) {
      status = "Weekly Off";
      source = "policy";
    } else {
      status = "Unmarked";
      source = "schedule";
    }

    daysMap[dStr] = {
      status,
      source,
      holidayName: isHoliday ? holidayMap.get(dStr) : "",
      notes: explicit?.notes || "",
    };

    if (status === "Holiday") {
      holidayDays += 1;
    } else if (status === "Weekly Off") {
      weeklyOffDays += 1;
    } else {
      workingDays += 1;
      if (status === "Present") presentDays += 1;
      else if (status === "Absent") absentDays += 1;
      else if (status === "Half Day") halfDays += 1;
      else if (status === "Paid Leave") paidLeaveDays += 1;
      else if (status === "Unpaid Leave") unpaidLeaveDays += 1;
      else unmarkedDays += 1;
    }
  }

  let payableDays = 0;
  if (!span.eligible) {
    payableDays = 0;
  } else {
    const halfWeight = Number.isFinite(policy.half_day_weight) ? policy.half_day_weight : 0.5;
    let deductible = 0;
    if (policy.deduct_absent) deductible += absentDays;
    if (policy.deduct_unpaid_leave) deductible += unpaidLeaveDays;
    deductible += halfDays * (1 - halfWeight);
    if (!policy.paid_weekly_off) deductible += weeklyOffDays;
    if (!policy.paid_holidays) deductible += holidayDays;
    payableDays = Math.max(0, Math.round((eligibleSpanDays - deductible) * 100) / 100);
  }

  return {
    employeeId: emp.id,
    empCode: emp.emp_code,
    fullName: emp.full_name,
    billingMonth,
    totalCalendarDays: daysInMonth,
    eligibleSpanDays,
    workingDays,
    presentDays,
    absentDays,
    halfDays,
    paidLeaveDays,
    unpaidLeaveDays,
    weeklyOffDays,
    holidayDays,
    unmarkedDays,
    markedCount,
    payableDays,
    daysMap,
  };
}

function sumBreakdown(obj) {
  if (!obj || typeof obj !== "object") return 0;
  let total = 0;
  for (const v of Object.values(obj)) {
    const n = Number(v || 0);
    if (Number.isFinite(n) && n > 0) total += n;
  }
  return Math.round(total * 100) / 100;
}

function derivePayrollPaymentState(finalSalary, paidAmount, hasBase = true) {
  if (!hasBase) return { paidAmount: 0, pendingAmount: 0, paymentStatus: "Pending Entry" };
  const fin = Math.max(0, Number(finalSalary || 0));
  const paid = Math.max(0, Math.round(Number(paidAmount || 0) * 100) / 100);
  const pending = Math.max(0, Math.round((fin - paid) * 100) / 100);
  let status = "Pending";
  if (fin === 0 && paid === 0) status = "Pending";
  else if (paid >= fin && fin > 0) status = "Paid";
  else if (paid > 0 && paid < fin) status = "Partially Paid";
  return { paidAmount: paid, pendingAmount: pending, paymentStatus: status };
}

function computeEligibleBase(baseSalary, attendanceSummary) {
  if (baseSalary === null || baseSalary === undefined) return null;
  const base = Math.max(0, Number(baseSalary));
  if (!attendanceSummary || !attendanceSummary.totalCalendarDays) return base;
  if (attendanceSummary.payableDays >= attendanceSummary.totalCalendarDays) return base;
  const ratio = attendanceSummary.payableDays / attendanceSummary.totalCalendarDays;
  return Math.round(base * ratio * 100) / 100;
}

function computeEmployeeFinancials({ employees = [], allPayroll = [], payments = [], settlements = [], salaryChanges = [] }) {
  const byEmp = {};
  for (const e of employees) {
    const empChanges = salaryChanges
      .filter((c) => Number(c.employee_id) === Number(e.id) && c.previous_salary !== null)
      .sort((a, b) => String(b.effective_from || "").localeCompare(String(a.effective_from || "")) || b.id - a.id);

    const empPayrolls = allPayroll.filter((p) => Number(p.employee_id) === Number(e.id));
    const empPays = payments.filter((tx) => Number(tx.employee_id) === Number(e.id));
    const settlement = settlements.find((s) => Number(s.employee_id) === Number(e.id)) || null;

    let totalGenerated = 0;
    let totalExtra = 0;
    let totalDeductions = 0;
    let totalOutstandingSalary = 0;
    let totalAdvanceRecoveredInPayroll = 0;

    for (const p of empPayrolls) {
      if (p.base_salary === null || p.base_salary === undefined) continue;
      const fin = Number(p.final_salary || 0);
      totalGenerated += fin;
      totalExtra += Number(p.extra_payment || 0);
      totalDeductions += Number(p.deduction || 0);
      if (p.deduction_breakdown?.advance_recovery) {
        totalAdvanceRecoveredInPayroll += Number(p.deduction_breakdown.advance_recovery || 0);
      }
      const paidForRow = Math.max(
        0,
        Number(p.paid_amount ?? (p.payment_status === "Paid" ? fin : 0))
      );
      totalOutstandingSalary += Math.max(0, fin - paidForRow);
    }

    // Actual money paid MUST come strictly from recorded payment transactions (not pending payroll)
    let totalSalaryPaid = 0;
    let totalAdvanceGiven = 0;
    let totalAdvanceRecoveredTx = 0;
    let totalSettlementPaidTx = 0;

    for (const tx of empPays) {
      const amt = Number(tx.amount || 0);
      if (tx.payment_type === "Salary" || tx.payment_type === "Extra") totalSalaryPaid += amt;
      else if (tx.payment_type === "Advance") totalAdvanceGiven += amt;
      else if (tx.payment_type === "Advance Recovery") totalAdvanceRecoveredTx += amt;
      else if (tx.payment_type === "Settlement") totalSettlementPaidTx += amt;
    }

    // Backward compat: if legacy payroll row was marked Paid without a payment row
    if (totalSalaryPaid === 0) {
      for (const p of empPayrolls) {
        if (p.base_salary !== null && (p.payment_status === "Paid" || p.payment_status === "Partially Paid")) {
          totalSalaryPaid += Number(p.paid_amount || (p.payment_status === "Paid" ? p.final_salary || 0 : 0));
        }
      }
    }

    const totalAdvanceRecovered = Math.round((totalAdvanceRecoveredInPayroll + totalAdvanceRecoveredTx) * 100) / 100;
    const outstandingAdvance = Math.max(0, Math.round((totalAdvanceGiven - totalAdvanceRecovered) * 100) / 100);
    const settlementPaid = Math.max(totalSettlementPaidTx, Number(settlement?.amount_paid || 0));
    const settlementRemaining = settlement ? Math.max(0, Number(settlement.final_payable || 0) - settlementPaid) : 0;
    const remainingDues = Math.max(0, Math.round((totalOutstandingSalary + settlementRemaining) * 100) / 100);

    byEmp[e.id] = {
      employeeId: e.id,
      previousSalary: empChanges[0] ? Number(empChanges[0].previous_salary) : null,
      totalGenerated: Math.round(totalGenerated * 100) / 100,
      totalSalaryPaid: Math.round((totalSalaryPaid + totalSettlementPaidTx) * 100) / 100,
      totalExtraPayments: Math.round(totalExtra * 100) / 100,
      totalDeductions: Math.round(totalDeductions * 100) / 100,
      totalOutstandingSalary: Math.round(totalOutstandingSalary * 100) / 100,
      totalAdvanceGiven: Math.round(totalAdvanceGiven * 100) / 100,
      totalAdvanceRecovered,
      outstandingAdvance,
      finalSettlementPaid: Math.round(settlementPaid * 100) / 100,
      remainingDues,
      settlementStatus: settlement?.settlement_status || (e.employment_status === "Left" ? "Pending" : "N/A"),
    };
  }
  return byEmp;
}

function computeMonthStats(employees = [], payrollRows = [], allPayroll = [], payments = [], billingMonth = "2026-12") {
  const { start, end } = getMonthBounds(billingMonth);

  const employeesUpToMonth = employees.filter((e) => {
    const join = e.joining_date ? String(e.joining_date).slice(0, 10) : "";
    return !join || join <= end;
  });

  const newJoiningThisMonth = employees.filter((e) => {
    const join = e.joining_date ? String(e.joining_date).slice(0, 10) : "";
    return join >= start && join <= end;
  }).length;

  const leavingThisMonthList = employees.filter((e) => {
    if (e.employment_status !== "Left" || !e.leaving_date) return false;
    const lv = String(e.leaving_date).slice(0, 10);
    return lv >= start && lv <= end;
  });

  const leftEmployeesList = employeesUpToMonth.filter(
    (e) => e.employment_status === "Left" && (!e.leaving_date || String(e.leaving_date).slice(0, 10) <= end)
  );

  const activeInMonthList = employeesUpToMonth.filter((e) => isEmployeeInMonth(e, billingMonth));
  const onLeaveList = activeInMonthList.filter((e) => e.employment_status === "On Leave");
  const activeWorkingList = activeInMonthList.filter((e) => e.employment_status === "Active");

  const activeRosterSalary = activeInMonthList.reduce((acc, e) => acc + Number(e.current_salary || 0), 0);

  let enteredCount = 0;
  let pendingEntryCount = 0;
  let paidCount = 0;
  let partialCount = 0;
  let pendingCount = 0;
  let paidTotal = 0;
  let pendingTotal = 0;
  let payrollFinalTotal = 0;
  let totalExtraPayments = 0;
  let totalDeductions = 0;

  for (const p of payrollRows) {
    const hasBase = p.base_salary !== null && p.base_salary !== undefined;
    if (!hasBase && p.payment_status === "Pending Entry") {
      pendingEntryCount += 1;
      continue;
    }
    enteredCount += 1;
    const fin = Number(p.final_salary || 0);
    const paidRow = Number(p.paid_amount ?? (p.payment_status === "Paid" ? fin : 0));
    const pendRow = Math.max(0, fin - paidRow);
    payrollFinalTotal += fin;
    totalExtraPayments += Number(p.extra_payment || 0);
    totalDeductions += Number(p.deduction || 0);
    paidTotal += paidRow;
    pendingTotal += pendRow;

    if (p.payment_status === "Paid" || (fin > 0 && pendRow === 0)) paidCount += 1;
    else if (p.payment_status === "Partially Paid" || (paidRow > 0 && pendRow > 0)) partialCount += 1;
    else pendingCount += 1;
  }

  // Lifetime actual payments across all months from payment ledger (plus legacy Paid rows with no tx)
  let totalPaidTillDate = payments
    .filter((tx) => ["Salary", "Extra", "Settlement"].includes(tx.payment_type))
    .reduce((s, tx) => s + Number(tx.amount || 0), 0);

  if (totalPaidTillDate === 0) {
    totalPaidTillDate = allPayroll
      .filter((p) => p.base_salary !== null && p.base_salary !== undefined)
      .reduce((s, p) => s + Number(p.paid_amount ?? (p.payment_status === "Paid" ? p.final_salary || 0 : 0)), 0);
  }

  return {
    billingMonth,
    totalEmployees: employeesUpToMonth.length,
    activeEmployees: activeWorkingList.length,
    onLeaveEmployees: onLeaveList.length,
    activePlusOnLeave: activeInMonthList.length,
    leftEmployees: leftEmployeesList.length,
    newJoiningThisMonth,
    leavingThisMonth: leavingThisMonthList.length,
    activeRosterSalary: Math.round(activeRosterSalary * 100) / 100,
    payrollFinalTotal: Math.round(payrollFinalTotal * 100) / 100,
    monthlySalaryDisplay: enteredCount > 0 ? Math.round(payrollFinalTotal * 100) / 100 : Math.round(activeRosterSalary * 100) / 100,
    hasPayrollEntries: enteredCount > 0,
    isIntentionallyBlank: payrollRows.length > 0 && enteredCount === 0,
    enteredCount,
    pendingEntryCount,
    paidCount,
    partialCount,
    pendingCount,
    notPaidCount: pendingCount + partialCount,
    paidTotal: Math.round(paidTotal * 100) / 100,
    pendingTotal: Math.round(pendingTotal * 100) / 100,
    notPaidTotal: Math.round(pendingTotal * 100) / 100,
    totalExtraPayments: Math.round(totalExtraPayments * 100) / 100,
    totalDeductions: Math.round(totalDeductions * 100) / 100,
    totalPaidTillDate: Math.round(totalPaidTillDate * 100) / 100,
  };
}

module.exports = {
  VALID_EMP_STATUS,
  VALID_ATT_STATUS,
  VALID_LEAVE_TYPES,
  VALID_PAY_STATUS,
  BASE_MONTHS,
  clampMonth,
  getMonthBounds,
  parseNullableAmount,
  computeNextEmpCode,
  normalizePolicy,
  listAllMonths,
  isEmployeeInMonth,
  getEmploymentSpanInMonth,
  computeAttendanceSummary,
  sumBreakdown,
  derivePayrollPaymentState,
  computeEligibleBase,
  computeEmployeeFinancials,
  computeMonthStats,
};
