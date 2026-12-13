const { getQuery, readJsonBody, sendJson } = require("../lib/http");
const { cleanPhoneNumber, requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");
const {
  VALID_EMP_STATUS,
  VALID_ATT_STATUS,
  VALID_LEAVE_TYPES,
  VALID_PAY_STATUS,
  clampMonth,
  getMonthBounds,
  parseNullableAmount,
  computeNextEmpCode,
  normalizePolicy,
  listAllMonths,
  isEmployeeInMonth,
  computeAttendanceSummary,
  sumBreakdown,
  derivePayrollPaymentState,
  computeEligibleBase,
  computeEmployeeFinancials,
  computeMonthStats,
} = require("../lib/staffPayroll");

async function recalculateEmployeeMonthPayroll(supabase, userId, employeeId, billingMonth) {
  const [{ data: emp }, { data: payRow }, { data: attRows }, { data: leaves }, { data: polRow }, { data: payTxs }] =
    await Promise.all([
      supabase.from("mgmt_staff_employees").select("*").eq("owner_id", userId).eq("id", employeeId).maybeSingle(),
      supabase
        .from("mgmt_staff_payroll")
        .select("*")
        .eq("owner_id", userId)
        .eq("employee_id", employeeId)
        .eq("billing_month", billingMonth)
        .maybeSingle(),
      supabase
        .from("mgmt_staff_attendance")
        .select("*")
        .eq("owner_id", userId)
        .eq("employee_id", employeeId)
        .eq("billing_month", billingMonth),
      supabase
        .from("mgmt_staff_leaves")
        .select("*")
        .eq("owner_id", userId)
        .eq("employee_id", employeeId)
        .eq("approval_status", "Approved"),
      supabase.from("mgmt_staff_policy").select("*").eq("owner_id", userId).maybeSingle(),
      supabase
        .from("mgmt_staff_payments")
        .select("*")
        .eq("owner_id", userId)
        .eq("employee_id", employeeId)
        .eq("billing_month", billingMonth),
    ]);

  if (!emp || !payRow || payRow.base_salary === null || payRow.base_salary === undefined) return null;

  const policy = normalizePolicy(polRow || {});
  const attSummary = computeAttendanceSummary(emp, billingMonth, attRows || [], leaves || [], policy);
  const eligibleBase = computeEligibleBase(payRow.base_salary, attSummary);
  const extra = Number(payRow.extra_payment || 0);
  const ded = Number(payRow.deduction || 0);
  const fin = Math.max(0, Math.round((eligibleBase + extra - ded) * 100) / 100);

  const txPaid = (payTxs || [])
    .filter((tx) => ["Salary", "Extra"].includes(tx.payment_type))
    .reduce((s, tx) => s + Number(tx.amount || 0), 0);
  const paidAmt = txPaid > 0 ? txPaid : Number(payRow.paid_amount || 0);
  const pState = derivePayrollPaymentState(fin, paidAmt, true);

  const { data: updated } = await supabase
    .from("mgmt_staff_payroll")
    .update({
      eligible_base_salary: eligibleBase,
      final_salary: fin,
      paid_amount: pState.paidAmount,
      pending_amount: pState.pendingAmount,
      payment_status: pState.paymentStatus,
      payable_days: attSummary.payableDays,
      calendar_days: attSummary.totalCalendarDays,
      updated_at: new Date().toISOString(),
    })
    .eq("owner_id", userId)
    .eq("id", payRow.id)
    .select("*")
    .single();

  return updated;
}

module.exports = async function handler(req, res) {
  try {
    const session = requireAuth(req, res);
    if (!session) return;

    const query = getQuery(req);
    const { supabase, userId } = await signInStatelessAdmin();

    // -------------------------------------------------------------------------
    // GET /api/staff?month=2026-12
    // -------------------------------------------------------------------------
    if (req.method === "GET") {
      const billingMonth = clampMonth(query.get("month"), "2026-12");

      const [empRes, payRes, allPayRes, changesRes, attRes, leavesRes, txRes, settleRes, polRes] =
        await Promise.all([
          supabase.from("mgmt_staff_employees").select("*").eq("owner_id", userId).order("emp_code", { ascending: true }),
          supabase
            .from("mgmt_staff_payroll")
            .select("*")
            .eq("owner_id", userId)
            .eq("billing_month", billingMonth)
            .order("emp_code", { ascending: true }),
          supabase.from("mgmt_staff_payroll").select("*").eq("owner_id", userId),
          supabase
            .from("mgmt_staff_salary_changes")
            .select("*")
            .eq("owner_id", userId)
            .order("effective_from", { ascending: false })
            .order("id", { ascending: false }),
          supabase
            .from("mgmt_staff_attendance")
            .select("*")
            .eq("owner_id", userId)
            .eq("billing_month", billingMonth)
            .order("attendance_date", { ascending: true }),
          supabase
            .from("mgmt_staff_leaves")
            .select("*")
            .eq("owner_id", userId)
            .order("from_date", { ascending: false })
            .order("id", { ascending: false }),
          supabase
            .from("mgmt_staff_payments")
            .select("*")
            .eq("owner_id", userId)
            .order("payment_date", { ascending: false })
            .order("id", { ascending: false }),
          supabase.from("mgmt_staff_settlements").select("*").eq("owner_id", userId),
          supabase.from("mgmt_staff_policy").select("*").eq("owner_id", userId).maybeSingle(),
        ]);

      const err =
        empRes.error ||
        payRes.error ||
        allPayRes.error ||
        changesRes.error ||
        attRes.error ||
        leavesRes.error ||
        txRes.error ||
        settleRes.error ||
        polRes.error;
      if (err) return sendJson(res, 500, { error: err.message });

      const employees = empRes.data || [];
      const payroll = payRes.data || [];
      const allPayroll = allPayRes.data || [];
      const salaryChanges = changesRes.data || [];
      const attendance = attRes.data || [];
      const leaves = leavesRes.data || [];
      const payments = txRes.data || [];
      const settlements = settleRes.data || [];
      const policy = normalizePolicy(polRes.data || {});

      const availableMonths = listAllMonths(policy.custom_months, [
        ...allPayroll.map((p) => p.billing_month),
        ...leaves.map((l) => l.billing_month),
      ]);

      const stats = computeMonthStats(employees, payroll, allPayroll, payments, billingMonth);
      const financialsByEmp = computeEmployeeFinancials({
        employees,
        allPayroll,
        payments,
        settlements,
        salaryChanges,
      });

      const attendanceSummaryByEmp = {};
      for (const e of employees) {
        if (isEmployeeInMonth(e, billingMonth) || attendance.some((a) => Number(a.employee_id) === Number(e.id))) {
          attendanceSummaryByEmp[e.id] = computeAttendanceSummary(e, billingMonth, attendance, leaves, policy);
        }
      }

      // Month-wise Joining, Leaving, Active-at-End & Payroll Activity across all months
      const monthComparison = availableMonths.map((m) => {
        const { start, end } = getMonthBounds(m);
        const rows = allPayroll.filter((r) => r.billing_month === m);
        const joinedEmps = employees.filter((e) => {
          const jd = e.joining_date ? String(e.joining_date).slice(0, 10) : "";
          return jd >= start && jd <= end;
        });
        const leftEmps = employees.filter((e) => {
          if (e.employment_status !== "Left" || !e.leaving_date) return false;
          const ld = String(e.leaving_date).slice(0, 10);
          return ld >= start && ld <= end;
        });
        const activeAtEnd = employees.filter((e) => isEmployeeInMonth(e, m)).length;

        let entered = 0;
        let blank = 0;
        let totalSalary = 0;
        let paidTotal = 0;
        let pendingTotal = 0;

        for (const r of rows) {
          if (r.base_salary === null || r.base_salary === undefined) {
            blank += 1;
            continue;
          }
          entered += 1;
          const fin = Number(r.final_salary || 0);
          const paidAmt = Number(r.paid_amount ?? (r.payment_status === "Paid" ? fin : 0));
          const pendAmt = Math.max(0, fin - paidAmt);
          totalSalary += fin;
          paidTotal += paidAmt;
          pendingTotal += pendAmt;
        }

        const settlementPayable = leftEmps.reduce((s, e) => {
          const st = settlements.find((x) => Number(x.employee_id) === Number(e.id));
          const fin = st ? Number(st.final_payable || 0) : Number(financialsByEmp[e.id]?.remainingDues || 0);
          return s + fin;
        }, 0);

        return {
          month: m,
          rows: rows.length,
          entered,
          blank,
          joinedCount: joinedEmps.length,
          joinedNames: joinedEmps.map((e) => e.full_name),
          leftCount: leftEmps.length,
          leftNames: leftEmps.map((e) => e.full_name),
          activeAtEnd,
          totalSalary: Math.round(totalSalary * 100) / 100,
          paidTotal: Math.round(paidTotal * 100) / 100,
          pendingTotal: Math.round(pendingTotal * 100) / 100,
          notPaidTotal: Math.round(pendingTotal * 100) / 100,
          settlementPayable: Math.round(settlementPayable * 100) / 100,
        };
      });

      const latestChangeByEmp = {};
      for (const ch of salaryChanges) {
        if (!latestChangeByEmp[ch.employee_id]) {
          latestChangeByEmp[ch.employee_id] = ch;
        }
      }

      return sendJson(res, 200, {
        ok: true,
        month: billingMonth,
        employees,
        payroll,
        allPayroll,
        salaryChanges,
        latestChangeByEmp,
        attendance,
        attendanceSummaryByEmp,
        leaves,
        payments,
        settlements,
        policy,
        availableMonths,
        financialsByEmp,
        stats,
        monthComparison,
      });
    }

    if (session.role !== "admin") {
      return sendJson(res, 403, { error: "Admin access required." });
    }

    // -------------------------------------------------------------------------
    // POST /api/staff
    // -------------------------------------------------------------------------
    if (req.method === "POST") {
      const body = await readJsonBody(req);

      // 1. Add Unlimited Future Employees
      if (body.action === "add_employee") {
        const fullName = String(body.full_name || "").trim();
        const role = String(body.role || "Staff").trim() || "Staff";
        const salary = Math.max(0, Number(body.current_salary || 0));
        const rawJoin = String(body.joining_date || "").trim();
        const joiningDate = /^\d{4}-\d{2}-\d{2}$/.test(rawJoin) ? rawJoin : null;
        const billingMonth = clampMonth(body.billing_month || (joiningDate ? joiningDate.slice(0, 7) : "2026-12"), "2026-12");

        if (!fullName) return sendJson(res, 400, { error: "Employee Name is required." });

        const { data: existingList } = await supabase.from("mgmt_staff_employees").select("emp_code").eq("owner_id", userId);
        const empCode = String(body.emp_code || "").trim() || computeNextEmpCode(existingList || []);

        const { data: emp, error: empErr } = await supabase
          .from("mgmt_staff_employees")
          .insert({
            owner_id: userId,
            emp_code: empCode,
            full_name: fullName,
            role,
            mobile_number: cleanPhoneNumber(body.mobile_number || "") || String(body.mobile_number || "").trim().slice(0, 20),
            email: String(body.email || "").trim().slice(0, 120),
            department: String(body.department || "").trim().slice(0, 80),
            joining_date: joiningDate,
            employment_status: VALID_EMP_STATUS.has(body.employment_status) ? body.employment_status : "Active",
            current_salary: salary,
            notes: String(body.notes || "").trim().slice(0, 300),
          })
          .select("*")
          .single();

        if (empErr) return sendJson(res, 500, { error: empErr.message });

        await supabase.from("mgmt_staff_salary_changes").insert({
          owner_id: userId,
          employee_id: emp.id,
          effective_from: joiningDate || `${billingMonth}-01`,
          billing_month: billingMonth,
          emp_code: emp.emp_code,
          full_name: emp.full_name,
          role: emp.role,
          previous_salary: null,
          new_salary: salary,
          change_amount: null,
          change_percent: null,
          reason: String(body.reason || "Starting salary").trim() || "Starting salary",
          approved_by: "Owner",
        });

        const createBlankCell = Boolean(body.blank_payroll_cell);
        const eligibleMonth = isEmployeeInMonth(emp, billingMonth);
        let payrollRow = null;
        if (eligibleMonth) {
          const { data: pRow } = await supabase
            .from("mgmt_staff_payroll")
            .upsert(
              {
                owner_id: userId,
                employee_id: emp.id,
                billing_month: billingMonth,
                payroll_month_date: createBlankCell ? null : `${billingMonth}-01`,
                emp_code: emp.emp_code,
                full_name: emp.full_name,
                role: emp.role,
                base_salary: createBlankCell ? null : salary,
                eligible_base_salary: createBlankCell ? null : salary,
                extra_payment: createBlankCell ? null : 0,
                deduction: createBlankCell ? null : 0,
                final_salary: createBlankCell ? null : salary,
                paid_amount: 0,
                pending_amount: createBlankCell ? 0 : salary,
                payment_status: createBlankCell ? "Pending Entry" : "Pending",
                payment_date: null,
                notes: "",
              },
              { onConflict: "owner_id,billing_month,employee_id" }
            )
            .select("*")
            .single();
          payrollRow = pRow;
        }

        await supabase.from("mgmt_notifications").insert({
          owner_id: userId,
          billing_month: billingMonth,
          title: `New Staff Added: ${emp.full_name} (${emp.emp_code})`,
          message: `Role: ${emp.role} • Salary: ₹${salary.toLocaleString("en-IN")}${joiningDate ? ` • Joined ${joiningDate}` : ""}`,
          category: "system",
          is_read: false,
        });

        return sendJson(res, 201, { ok: true, employee: emp, payrollRow });
      }

      // 2. Prepare / Initialize Month Payroll (Carries forward eligible active/on-leave employees ONLY; blank extra/deductions & Pending status)
      if (body.action === "prepare_month") {
        const billingMonth = clampMonth(body.billing_month, "2027-01");
        const mode = body.mode === "blank" ? "blank" : "copy_current";

        const [empRes, existingPayRes, attRes, leavesRes, polRes] = await Promise.all([
          supabase.from("mgmt_staff_employees").select("*").eq("owner_id", userId).order("emp_code", { ascending: true }),
          supabase.from("mgmt_staff_payroll").select("*").eq("owner_id", userId).eq("billing_month", billingMonth),
          supabase.from("mgmt_staff_attendance").select("*").eq("owner_id", userId).eq("billing_month", billingMonth),
          supabase.from("mgmt_staff_leaves").select("*").eq("owner_id", userId).eq("approval_status", "Approved"),
          supabase.from("mgmt_staff_policy").select("*").eq("owner_id", userId).maybeSingle(),
        ]);

        if (empRes.error || existingPayRes.error) {
          return sendJson(res, 500, { error: (empRes.error || existingPayRes.error).message });
        }

        const policy = normalizePolicy(polRes.data || {});
        const existingByEmp = new Map((existingPayRes.data || []).map((r) => [r.employee_id, r]));
        const eligibleEmployees = (empRes.data || []).filter((e) => isEmployeeInMonth(e, billingMonth));

        const upserts = [];
        for (const emp of eligibleEmployees) {
          const ex = existingByEmp.get(emp.id);
          if (ex && ex.base_salary !== null) continue; // never overwrite existing payroll or copy prior month payment status!

          const attSum = computeAttendanceSummary(emp, billingMonth, attRes.data || [], leavesRes.data || [], policy);

          if (mode === "copy_current") {
            const base = Math.max(0, Number(emp.current_salary || 0));
            const eligBase = computeEligibleBase(base, attSum);
            upserts.push({
              owner_id: userId,
              employee_id: emp.id,
              billing_month: billingMonth,
              payroll_month_date: `${billingMonth}-01`,
              emp_code: emp.emp_code,
              full_name: emp.full_name,
              role: emp.role,
              base_salary: base,
              eligible_base_salary: eligBase,
              extra_payment: null,
              deduction: null,
              final_salary: eligBase,
              paid_amount: 0,
              pending_amount: eligBase,
              payable_days: attSum.payableDays,
              calendar_days: attSum.totalCalendarDays,
              payment_status: "Pending",
              payment_date: null,
              notes: ex?.notes || "",
              updated_at: new Date().toISOString(),
            });
          } else {
            upserts.push({
              owner_id: userId,
              employee_id: emp.id,
              billing_month: billingMonth,
              payroll_month_date: null,
              emp_code: emp.emp_code,
              full_name: emp.full_name,
              role: emp.role,
              base_salary: null,
              eligible_base_salary: null,
              extra_payment: null,
              deduction: null,
              final_salary: null,
              paid_amount: 0,
              pending_amount: 0,
              payment_status: "Pending Entry",
              payment_date: null,
              notes: "",
              updated_at: new Date().toISOString(),
            });
          }
        }

        if (upserts.length > 0) {
          const { error: upErr } = await supabase
            .from("mgmt_staff_payroll")
            .upsert(upserts, { onConflict: "owner_id,billing_month,employee_id" });
          if (upErr) return sendJson(res, 500, { error: upErr.message });
        }

        return sendJson(res, 200, { ok: true, count: upserts.length, mode, billingMonth });
      }

      // 3. Mark Daily or Bulk Attendance
      if (body.action === "mark_attendance") {
        const entries = Array.isArray(body.entries) ? body.entries : [body];
        const rows = [];
        const touchedPairs = new Set();

        for (const item of entries) {
          const empId = Number(item.employee_id);
          const dateStr = String(item.attendance_date || "").slice(0, 10);
          const status = VALID_ATT_STATUS.has(item.status) ? item.status : "";
          if (!empId || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !status) continue;
          const bMonth = dateStr.slice(0, 7);
          rows.push({
            owner_id: userId,
            employee_id: empId,
            billing_month: bMonth,
            attendance_date: dateStr,
            status,
            notes: String(item.notes || "").trim().slice(0, 200),
            updated_at: new Date().toISOString(),
          });
          touchedPairs.add(`${empId}|${bMonth}`);
        }

        if (rows.length === 0) {
          return sendJson(res, 400, { error: "Valid employee_id, attendance_date, and status are required." });
        }

        const { error: attErr } = await supabase
          .from("mgmt_staff_attendance")
          .upsert(rows, { onConflict: "owner_id,employee_id,attendance_date" });
        if (attErr) return sendJson(res, 500, { error: attErr.message });

        for (const pair of touchedPairs) {
          const [empIdStr, mStr] = pair.split("|");
          await recalculateEmployeeMonthPayroll(supabase, userId, Number(empIdStr), mStr);
        }

        return sendJson(res, 200, { ok: true, saved: rows.length });
      }

      // 4. Apply Leave
      if (body.action === "apply_leave") {
        const empId = Number(body.employee_id);
        const leaveType = VALID_LEAVE_TYPES.has(body.leave_type) ? body.leave_type : "Casual Leave";
        const fromDate = String(body.from_date || "").slice(0, 10);
        const toDate = String(body.to_date || fromDate).slice(0, 10);
        if (!empId || !/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
          return sendJson(res, 400, { error: "Valid employee and dates are required." });
        }
        const d1 = new Date(`${fromDate}T00:00:00Z`);
        const d2 = new Date(`${toDate}T00:00:00Z`);
        if (d2 < d1) return sendJson(res, 400, { error: "To Date must be on or after From Date." });
        const calcDays = Math.round((d2 - d1) / 86400000) + 1;
        const totalDays = Number(body.total_days) > 0 ? Number(body.total_days) : calcDays;

        const { data: leaveRow, error: lErr } = await supabase
          .from("mgmt_staff_leaves")
          .insert({
            owner_id: userId,
            employee_id: empId,
            billing_month: fromDate.slice(0, 7),
            leave_type: leaveType,
            from_date: fromDate,
            to_date: toDate,
            total_days: totalDays,
            reason: String(body.reason || "").trim().slice(0, 300),
            approval_status: "Pending",
          })
          .select("*")
          .single();

        if (lErr) return sendJson(res, 500, { error: lErr.message });
        return sendJson(res, 201, { ok: true, leave: leaveRow });
      }

      // 5. Record Salary / Partial / Extra / Advance / Settlement Payment Transaction
      if (body.action === "record_payment") {
        const empId = Number(body.employee_id);
        const billingMonth = clampMonth(body.billing_month, "2026-12");
        const payType = ["Salary", "Extra", "Advance", "Advance Recovery", "Settlement"].includes(body.payment_type)
          ? body.payment_type
          : "Salary";
        const amount = Number(body.amount || 0);
        const payDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.payment_date || ""))
          ? String(body.payment_date)
          : new Date().toISOString().slice(0, 10);

        if (!empId || !Number.isFinite(amount) || amount <= 0) {
          return sendJson(res, 400, { error: "Valid employee and positive payment amount are required." });
        }

        let payrollId = body.payroll_id ? Number(body.payroll_id) : null;
        if (!payrollId && (payType === "Salary" || payType === "Extra")) {
          const { data: pRow } = await supabase
            .from("mgmt_staff_payroll")
            .select("id")
            .eq("owner_id", userId)
            .eq("employee_id", empId)
            .eq("billing_month", billingMonth)
            .maybeSingle();
          if (pRow) payrollId = pRow.id;
        }

        const { data: tx, error: txErr } = await supabase
          .from("mgmt_staff_payments")
          .insert({
            owner_id: userId,
            employee_id: empId,
            payroll_id: payrollId,
            billing_month: billingMonth,
            payment_type: payType,
            amount: Math.round(amount * 100) / 100,
            payment_date: payDate,
            payment_mode: String(body.payment_mode || "Bank/UPI").trim().slice(0, 40),
            reference_no: String(body.reference_no || "").trim().slice(0, 80),
            notes: String(body.notes || "").trim().slice(0, 300),
          })
          .select("*")
          .single();

        if (txErr) return sendJson(res, 500, { error: txErr.message });

        if (payrollId && (payType === "Salary" || payType === "Extra")) {
          const { data: pRow } = await supabase
            .from("mgmt_staff_payroll")
            .select("*")
            .eq("owner_id", userId)
            .eq("id", payrollId)
            .maybeSingle();

          if (pRow) {
            const { data: monthTxs } = await supabase
              .from("mgmt_staff_payments")
              .select("amount, payment_type, payment_date")
              .eq("owner_id", userId)
              .eq("employee_id", empId)
              .eq("billing_month", billingMonth);

            const totalPaid = (monthTxs || [])
              .filter((t) => ["Salary", "Extra"].includes(t.payment_type))
              .reduce((s, t) => s + Number(t.amount || 0), 0);

            const fin = Number(pRow.final_salary ?? pRow.base_salary ?? 0);
            const pState = derivePayrollPaymentState(fin, totalPaid, true);
            const audit = Array.isArray(pRow.audit_log) ? pRow.audit_log : [];
            audit.push({ at: new Date().toISOString(), action: `Payment ₹${amount} (${payType}) on ${payDate}` });

            await supabase
              .from("mgmt_staff_payroll")
              .update({
                paid_amount: pState.paidAmount,
                pending_amount: pState.pendingAmount,
                payment_status: pState.paymentStatus,
                payment_date: payDate,
                audit_log: audit.slice(-20),
                updated_at: new Date().toISOString(),
              })
              .eq("owner_id", userId)
              .eq("id", payrollId);
          }
        }

        if (payType === "Settlement") {
          const { data: stRow } = await supabase
            .from("mgmt_staff_settlements")
            .select("*")
            .eq("owner_id", userId)
            .eq("employee_id", empId)
            .maybeSingle();

          if (stRow) {
            const nextPaid = Math.round((Number(stRow.amount_paid || 0) + amount) * 100) / 100;
            const rem = Math.max(0, Math.round((Number(stRow.final_payable || 0) - nextPaid) * 100) / 100);
            const stStatus = stRow.confirmed_by_admin && rem === 0 ? "Settled" : nextPaid > 0 ? "Partially Paid" : "Pending";
            await supabase
              .from("mgmt_staff_settlements")
              .update({
                amount_paid: nextPaid,
                remaining_amount: rem,
                settlement_date: payDate,
                settlement_status: stStatus,
                updated_at: new Date().toISOString(),
              })
              .eq("owner_id", userId)
              .eq("id", stRow.id);
          }
        }

        return sendJson(res, 201, { ok: true, payment: tx });
      }

      // 6. Save / Confirm Final Settlement
      if (body.action === "upsert_settlement") {
        const empId = Number(body.employee_id);
        if (!empId) return sendJson(res, 400, { error: "Valid employee_id is required." });

        const pendingSalary = Math.max(0, Number(body.pending_salary || 0));
        const unpaidSalary = Math.max(0, Number(body.unpaid_salary || 0));
        const extraDue = Math.max(0, Number(body.extra_due || 0));
        const leaveAdj = Number(body.leave_adjustment || 0);
        const advRec = Math.max(0, Number(body.advance_recovery || 0));
        const otherDed = Math.max(0, Number(body.other_deductions || 0));
        const finalPayable = Math.max(
          0,
          Math.round((pendingSalary + unpaidSalary + extraDue + leaveAdj - advRec - otherDed) * 100) / 100
        );
        const amountPaid = Math.max(0, Number(body.amount_paid || 0));
        const remaining = Math.max(0, Math.round((finalPayable - amountPaid) * 100) / 100);
        const confirmed = Boolean(body.confirmed_by_admin);
        const status = confirmed && remaining === 0 ? "Settled" : amountPaid > 0 ? "Partially Paid" : "Pending";

        const { data: st, error: stErr } = await supabase
          .from("mgmt_staff_settlements")
          .upsert(
            {
              owner_id: userId,
              employee_id: empId,
              last_working_date: /^\d{4}-\d{2}-\d{2}$/.test(String(body.last_working_date || ""))
                ? String(body.last_working_date)
                : null,
              pending_salary: pendingSalary,
              unpaid_salary: unpaidSalary,
              extra_due: extraDue,
              leave_adjustment: leaveAdj,
              advance_recovery: advRec,
              other_deductions: otherDed,
              final_payable: finalPayable,
              amount_paid: amountPaid,
              remaining_amount: remaining,
              settlement_date: /^\d{4}-\d{2}-\d{2}$/.test(String(body.settlement_date || ""))
                ? String(body.settlement_date)
                : null,
              settlement_status: status,
              confirmed_by_admin: confirmed,
              notes: String(body.notes || "").trim().slice(0, 300),
              updated_at: new Date().toISOString(),
            },
            { onConflict: "owner_id,employee_id" }
          )
          .select("*")
          .single();

        if (stErr) return sendJson(res, 500, { error: stErr.message });
        return sendJson(res, 200, { ok: true, settlement: st });
      }

      // 7. Add Custom Future Month
      if (body.action === "add_custom_month") {
        const ym = clampMonth(body.month, "");
        if (!ym) return sendJson(res, 400, { error: "Valid YYYY-MM month is required." });
        const { data: polRow } = await supabase.from("mgmt_staff_policy").select("*").eq("owner_id", userId).maybeSingle();
        const pol = normalizePolicy(polRow || {});
        const months = [...new Set([...(pol.custom_months || []), ym])].sort();
        const { error: pErr } = await supabase
          .from("mgmt_staff_policy")
          .upsert({ owner_id: userId, ...pol, custom_months: months, updated_at: new Date().toISOString() }, { onConflict: "owner_id" });
        if (pErr) return sendJson(res, 500, { error: pErr.message });
        return sendJson(res, 200, { ok: true, months: listAllMonths(months) });
      }

      return sendJson(res, 400, { error: "Unsupported POST action for staff." });
    }

    // -------------------------------------------------------------------------
    // PATCH /api/staff
    // -------------------------------------------------------------------------
    if (req.method === "PATCH") {
      const body = await readJsonBody(req);

      // 1. Salary Revision (applies strictly >= effective month; never overwrites past months)
      if (body.action === "adjust_salary") {
        const employeeId = Number(body.employee_id);
        if (!employeeId) return sendJson(res, 400, { error: "Valid employee_id is required." });

        const { data: emp, error: empErr } = await supabase
          .from("mgmt_staff_employees")
          .select("*")
          .eq("owner_id", userId)
          .eq("id", employeeId)
          .maybeSingle();

        if (empErr || !emp) return sendJson(res, 404, { error: "Employee not found." });

        const prevSalary = Math.max(0, Number(emp.current_salary || 0));
        let newSalary = Number(body.new_salary);
        if (body.adjustment_type === "increment" && Number.isFinite(Number(body.delta))) {
          newSalary = prevSalary + Math.abs(Number(body.delta));
        } else if (body.adjustment_type === "decrement" && Number.isFinite(Number(body.delta))) {
          newSalary = Math.max(0, prevSalary - Math.abs(Number(body.delta)));
        }
        if (!Number.isFinite(newSalary) || newSalary < 0) {
          return sendJson(res, 400, { error: "New salary must be a valid non-negative number." });
        }
        newSalary = Math.round(newSalary * 100) / 100;

        const changeAmount = Math.round((newSalary - prevSalary) * 100) / 100;
        const changePercent = prevSalary > 0 ? Math.round((changeAmount / prevSalary) * 10000) / 10000 : null;
        const effectiveFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(body.effective_from || ""))
          ? String(body.effective_from)
          : `${clampMonth(body.billing_month, "2026-12")}-01`;
        const billingMonth = effectiveFrom.slice(0, 7);
        const reason = String(body.reason || (changeAmount >= 0 ? "Salary Increment" : "Salary Decrement")).trim();
        const approvedBy = String(body.approved_by || "Owner").trim() || "Owner";

        const [logRes, updEmpRes] = await Promise.all([
          supabase
            .from("mgmt_staff_salary_changes")
            .insert({
              owner_id: userId,
              employee_id: emp.id,
              effective_from: effectiveFrom,
              billing_month: billingMonth,
              emp_code: emp.emp_code,
              full_name: emp.full_name,
              role: emp.role,
              previous_salary: prevSalary,
              new_salary: newSalary,
              change_amount: changeAmount,
              change_percent: changePercent,
              reason,
              approved_by: approvedBy,
            })
            .select("*")
            .single(),
          supabase
            .from("mgmt_staff_employees")
            .update({ current_salary: newSalary, updated_at: new Date().toISOString() })
            .eq("owner_id", userId)
            .eq("id", emp.id)
            .select("*")
            .single(),
        ]);

        if (logRes.error || updEmpRes.error) {
          return sendJson(res, 500, { error: (logRes.error || updEmpRes.error).message });
        }

        if (body.apply_to_unpaid !== false) {
          const { data: openPayRows } = await supabase
            .from("mgmt_staff_payroll")
            .select("*")
            .eq("owner_id", userId)
            .eq("employee_id", emp.id)
            .gte("billing_month", billingMonth)
            .neq("payment_status", "Paid");

          for (const pr of openPayRows || []) {
            if (pr.base_salary === null && pr.payment_status === "Pending Entry") continue;
            const extra = Number(pr.extra_payment || 0);
            const ded = Number(pr.deduction || 0);
            const fin = Math.max(0, newSalary + extra - ded);
            const paidAmt = Number(pr.paid_amount || 0);
            const pState = derivePayrollPaymentState(fin, paidAmt, true);
            await supabase
              .from("mgmt_staff_payroll")
              .update({
                base_salary: newSalary,
                eligible_base_salary: newSalary,
                final_salary: fin,
                pending_amount: pState.pendingAmount,
                payment_status: pState.paymentStatus,
                updated_at: new Date().toISOString(),
              })
              .eq("owner_id", userId)
              .eq("id", pr.id);
          }
        }

        return sendJson(res, 200, { ok: true, employee: updEmpRes.data, changeLog: logRes.data });
      }

      // 2. Mark Active / On Leave / Left
      if (body.action === "set_employment_status") {
        const employeeId = Number(body.employee_id);
        const status = VALID_EMP_STATUS.has(body.employment_status) ? body.employment_status : "Left";
        const leavingDate =
          status === "Left"
            ? /^\d{4}-\d{2}-\d{2}$/.test(String(body.leaving_date || ""))
              ? String(body.leaving_date)
              : new Date().toISOString().slice(0, 10)
            : null;
        const leavingReason = status === "Left" ? String(body.leaving_reason || body.notes || "").trim().slice(0, 300) : "";

        const updates = {
          employment_status: status,
          leaving_date: leavingDate,
          leaving_reason: leavingReason,
          updated_at: new Date().toISOString(),
        };
        if (body.notes !== undefined) updates.notes = String(body.notes || "").trim().slice(0, 300);

        const { data: updated, error: updErr } = await supabase
          .from("mgmt_staff_employees")
          .update(updates)
          .eq("owner_id", userId)
          .eq("id", employeeId)
          .select("*")
          .single();

        if (updErr) return sendJson(res, 500, { error: updErr.message });

        if (status === "Left" && leavingDate) {
          const leaveMonth = leavingDate.slice(0, 7);
          // Stop generating future unpaid/pending payroll strictly AFTER leaving month (never delete paid or historical months!)
          await supabase
            .from("mgmt_staff_payroll")
            .delete()
            .eq("owner_id", userId)
            .eq("employee_id", employeeId)
            .gt("billing_month", leaveMonth)
            .in("payment_status", ["Pending Entry", "Pending", "Not Paid"])
            .eq("paid_amount", 0);

          // Recalculate leaving month pro-rata if payroll exists
          await recalculateEmployeeMonthPayroll(supabase, userId, employeeId, leaveMonth);

          // Ensure draft Final Settlement record exists for admin review
          const { data: existingSettle } = await supabase
            .from("mgmt_staff_settlements")
            .select("id")
            .eq("owner_id", userId)
            .eq("employee_id", employeeId)
            .maybeSingle();

          if (!existingSettle) {
            const { data: unpaidRows } = await supabase
              .from("mgmt_staff_payroll")
              .select("final_salary, paid_amount, payment_status, pending_amount")
              .eq("owner_id", userId)
              .eq("employee_id", employeeId)
              .neq("payment_status", "Paid");

            const pendingSum = (unpaidRows || [])
              .filter((r) => r.final_salary !== null)
              .reduce((s, r) => s + Math.max(0, Number(r.pending_amount ?? Number(r.final_salary || 0) - Number(r.paid_amount || 0))), 0);

            await supabase.from("mgmt_staff_settlements").insert({
              owner_id: userId,
              employee_id: employeeId,
              last_working_date: leavingDate,
              pending_salary: Math.round(pendingSum * 100) / 100,
              final_payable: Math.round(pendingSum * 100) / 100,
              remaining_amount: Math.round(pendingSum * 100) / 100,
              settlement_status: "Pending",
              confirmed_by_admin: false,
              notes: leavingReason,
            });
          }
        }

        return sendJson(res, 200, { ok: true, employee: updated });
      }

      // 3. Edit Employee Profile
      if (body.action === "edit_employee") {
        const employeeId = Number(body.employee_id);
        if (!employeeId) return sendJson(res, 400, { error: "Valid employee_id is required." });

        const updates = { updated_at: new Date().toISOString() };
        if (body.full_name !== undefined && String(body.full_name).trim()) updates.full_name = String(body.full_name).trim();
        if (body.role !== undefined && String(body.role).trim()) updates.role = String(body.role).trim();
        if (body.mobile_number !== undefined) {
          updates.mobile_number = cleanPhoneNumber(body.mobile_number) || String(body.mobile_number || "").trim().slice(0, 20);
        }
        if (body.email !== undefined) updates.email = String(body.email || "").trim().slice(0, 120);
        if (body.department !== undefined) updates.department = String(body.department || "").trim().slice(0, 80);
        if (body.joining_date !== undefined) {
          const jd = String(body.joining_date || "").trim();
          updates.joining_date = /^\d{4}-\d{2}-\d{2}$/.test(jd) ? jd : null;
        }
        if (body.notes !== undefined) updates.notes = String(body.notes || "").trim().slice(0, 300);

        const { data: updated, error: updErr } = await supabase
          .from("mgmt_staff_employees")
          .update(updates)
          .eq("owner_id", userId)
          .eq("id", employeeId)
          .select("*")
          .single();

        if (updErr) return sendJson(res, 500, { error: updErr.message });

        if (updates.full_name || updates.role) {
          const syncFields = {};
          if (updates.full_name) syncFields.full_name = updates.full_name;
          if (updates.role) syncFields.role = updates.role;
          await Promise.all([
            supabase.from("mgmt_staff_payroll").update(syncFields).eq("owner_id", userId).eq("employee_id", employeeId),
            supabase.from("mgmt_staff_salary_changes").update(syncFields).eq("owner_id", userId).eq("employee_id", employeeId),
          ]);
        }

        return sendJson(res, 200, { ok: true, employee: updated });
      }

      // 4. Approve / Reject Leave (Approved leaves sync into attendance + payroll automatically)
      if (body.action === "review_leave") {
        const leaveId = Number(body.leave_id || body.id);
        const approvalStatus = ["Approved", "Rejected", "Pending"].includes(body.approval_status)
          ? body.approval_status
          : "Approved";
        const approvedBy = String(body.approved_by || "Owner").trim() || "Owner";

        const { data: updatedLeave, error: lErr } = await supabase
          .from("mgmt_staff_leaves")
          .update({
            approval_status: approvalStatus,
            approved_by: approvedBy,
            approved_at: approvalStatus === "Pending" ? null : new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("owner_id", userId)
          .eq("id", leaveId)
          .select("*")
          .single();

        if (lErr || !updatedLeave) return sendJson(res, 500, { error: lErr?.message || "Leave not found." });

        const touchedMonths = new Set([updatedLeave.billing_month]);
        if (approvalStatus === "Approved") {
          const attStatus = updatedLeave.leave_type === "Unpaid Leave" ? "Unpaid Leave" : "Paid Leave";
          const start = new Date(`${updatedLeave.from_date}T00:00:00Z`);
          const end = new Date(`${updatedLeave.to_date}T00:00:00Z`);
          const attUpserts = [];
          for (let cur = new Date(start); cur <= end; cur.setUTCDate(cur.getUTCDate() + 1)) {
            const dStr = cur.toISOString().slice(0, 10);
            const bm = dStr.slice(0, 7);
            touchedMonths.add(bm);
            attUpserts.push({
              owner_id: userId,
              employee_id: updatedLeave.employee_id,
              billing_month: bm,
              attendance_date: dStr,
              status: attStatus,
              leave_request_id: updatedLeave.id,
              notes: `${updatedLeave.leave_type}: ${updatedLeave.reason || "Approved Leave"}`.slice(0, 200),
              updated_at: new Date().toISOString(),
            });
          }
          if (attUpserts.length > 0) {
            await supabase.from("mgmt_staff_attendance").upsert(attUpserts, { onConflict: "owner_id,employee_id,attendance_date" });
          }
        } else if (approvalStatus === "Rejected") {
          await supabase.from("mgmt_staff_attendance").delete().eq("owner_id", userId).eq("leave_request_id", updatedLeave.id);
        }

        for (const bm of touchedMonths) {
          await recalculateEmployeeMonthPayroll(supabase, userId, updatedLeave.employee_id, bm);
        }

        return sendJson(res, 200, { ok: true, leave: updatedLeave });
      }

      // 5. Update Payroll Breakdown (Extra Payments, Deductions, Audit Log, or Record Full Pay)
      if (body.action === "update_payroll") {
        const payrollId = Number(body.payroll_id || body.id);
        const { data: existing } = await supabase
          .from("mgmt_staff_payroll")
          .select("*")
          .eq("owner_id", userId)
          .eq("id", payrollId)
          .maybeSingle();

        if (!existing) return sendJson(res, 404, { error: "Payroll row not found." });

        const [{ data: emp }, { data: attRows }, { data: leaves }, { data: polRow }] = await Promise.all([
          supabase.from("mgmt_staff_employees").select("*").eq("owner_id", userId).eq("id", existing.employee_id).maybeSingle(),
          supabase
            .from("mgmt_staff_attendance")
            .select("*")
            .eq("owner_id", userId)
            .eq("employee_id", existing.employee_id)
            .eq("billing_month", existing.billing_month),
          supabase
            .from("mgmt_staff_leaves")
            .select("*")
            .eq("owner_id", userId)
            .eq("employee_id", existing.employee_id)
            .eq("approval_status", "Approved"),
          supabase.from("mgmt_staff_policy").select("*").eq("owner_id", userId).maybeSingle(),
        ]);

        const base =
          body.base_salary !== undefined
            ? parseNullableAmount(body.base_salary)
            : existing.base_salary;

        const extraBreakdown =
          body.extra_breakdown && typeof body.extra_breakdown === "object"
            ? body.extra_breakdown
            : existing.extra_breakdown || {};
        const dedBreakdown =
          body.deduction_breakdown && typeof body.deduction_breakdown === "object"
            ? body.deduction_breakdown
            : existing.deduction_breakdown || {};

        const extraFromBreak = sumBreakdown(extraBreakdown);
        const dedFromBreak = sumBreakdown(dedBreakdown);
        const extra =
          base === null
            ? null
            : body.extra_payment !== undefined
            ? parseNullableAmount(body.extra_payment)
            : extraFromBreak > 0
            ? extraFromBreak
            : existing.extra_payment;
        const ded =
          base === null
            ? null
            : body.deduction !== undefined
            ? parseNullableAmount(body.deduction)
            : dedFromBreak > 0
            ? dedFromBreak
            : existing.deduction;

        const attSum = emp ? computeAttendanceSummary(emp, existing.billing_month, attRows || [], leaves || [], normalizePolicy(polRow || {})) : null;
        const eligibleBase =
          base === null
            ? null
            : body.respect_attendance === false
            ? base
            : computeEligibleBase(base, attSum);

        const fin = base === null ? null : Math.max(0, Math.round((eligibleBase + Number(extra || 0) - Number(ded || 0)) * 100) / 100);

        let paidAmt = Number(existing.paid_amount || 0);
        let payDate = existing.payment_date;

        if (body.payment_status === "Paid" && paidAmt < Number(fin || 0)) {
          const deltaPay = Math.round((Number(fin || 0) - paidAmt) * 100) / 100;
          payDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.payment_date || ""))
            ? String(body.payment_date)
            : new Date().toISOString().slice(0, 10);
          if (deltaPay > 0) {
            await supabase.from("mgmt_staff_payments").insert({
              owner_id: userId,
              employee_id: existing.employee_id,
              payroll_id: existing.id,
              billing_month: existing.billing_month,
              payment_type: "Salary",
              amount: deltaPay,
              payment_date: payDate,
              payment_mode: String(body.payment_mode || "Bank/UPI"),
              notes: String(body.notes || "Full payroll settlement").trim().slice(0, 200),
            });
          }
          paidAmt = Number(fin || 0);
        } else if (body.payment_status === "Pending" || body.payment_status === "Not Paid") {
          // Explicit revert clears payment rows for this payroll entry
          await supabase.from("mgmt_staff_payments").delete().eq("owner_id", userId).eq("payroll_id", existing.id);
          paidAmt = 0;
          payDate = null;
        }

        const pState = derivePayrollPaymentState(fin, paidAmt, base !== null);
        const audit = Array.isArray(existing.audit_log) ? [...existing.audit_log] : [];
        audit.push({ at: new Date().toISOString(), action: `Updated payroll -> Final ₹${fin ?? 0} (${pState.paymentStatus})` });

        const { data: updated, error: updErr } = await supabase
          .from("mgmt_staff_payroll")
          .update({
            payroll_month_date: base === null ? null : `${existing.billing_month}-01`,
            base_salary: base,
            eligible_base_salary: eligibleBase,
            extra_payment: extra,
            deduction: ded,
            extra_breakdown: extraBreakdown,
            deduction_breakdown: dedBreakdown,
            final_salary: fin,
            paid_amount: pState.paidAmount,
            pending_amount: pState.pendingAmount,
            payable_days: attSum ? attSum.payableDays : existing.payable_days,
            calendar_days: attSum ? attSum.totalCalendarDays : existing.calendar_days,
            payment_status: pState.paymentStatus,
            payment_date: pState.paidAmount > 0 ? payDate : null,
            notes: body.notes !== undefined ? String(body.notes || "").trim().slice(0, 300) : existing.notes,
            audit_log: audit.slice(-20),
            updated_at: new Date().toISOString(),
          })
          .eq("owner_id", userId)
          .eq("id", existing.id)
          .select("*")
          .single();

        if (updErr) return sendJson(res, 500, { error: updErr.message });
        return sendJson(res, 200, { ok: true, payrollRow: updated });
      }

      // 6. Save Company Attendance & Leave Policy
      if (body.action === "save_policy") {
        const nextPol = normalizePolicy(body.policy || body);
        const { data: saved, error: pErr } = await supabase
          .from("mgmt_staff_policy")
          .upsert({ owner_id: userId, ...nextPol, updated_at: new Date().toISOString() }, { onConflict: "owner_id" })
          .select("*")
          .single();
        if (pErr) return sendJson(res, 500, { error: pErr.message });
        return sendJson(res, 200, { ok: true, policy: normalizePolicy(saved) });
      }

      return sendJson(res, 400, { error: "Unsupported PATCH action for staff." });
    }

    // -------------------------------------------------------------------------
    // DELETE /api/staff?type=employee|change|payroll|leave|payment|attendance&id=...
    // -------------------------------------------------------------------------
    if (req.method === "DELETE") {
      const id = Number(query.get("id"));
      const type = String(query.get("type") || "employee");
      if (!id) return sendJson(res, 400, { error: "Valid id is required." });

      const tableMap = {
        employee: "mgmt_staff_employees",
        change: "mgmt_staff_salary_changes",
        payroll: "mgmt_staff_payroll",
        leave: "mgmt_staff_leaves",
        payment: "mgmt_staff_payments",
        attendance: "mgmt_staff_attendance",
        settlement: "mgmt_staff_settlements",
      };
      const table = tableMap[type];
      if (!table) return sendJson(res, 400, { error: "Invalid delete type." });

      let linkedPaymentRow = null;
      if (type === "payment") {
        const { data: tx } = await supabase.from("mgmt_staff_payments").select("*").eq("owner_id", userId).eq("id", id).maybeSingle();
        linkedPaymentRow = tx;
      }

      const { error: delErr } = await supabase.from(table).delete().eq("owner_id", userId).eq("id", id);
      if (delErr) return sendJson(res, 500, { error: delErr.message });

      if (linkedPaymentRow) {
        await recalculateEmployeeMonthPayroll(supabase, userId, linkedPaymentRow.employee_id, linkedPaymentRow.billing_month);
      }

      return sendJson(res, 200, { ok: true, deletedId: id, type });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Staff API failure." });
  }
};
