const { getQuery, readJsonBody, sendJson } = require("../lib/http");
const { cleanPhoneNumber, requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");

const VALID_EMP_STATUS = new Set(["Active", "Left"]);
const VALID_PAY_STATUS = new Set(["Pending Entry", "Not Paid", "Paid"]);

function clampMonth(raw, fallback = "2026-12") {
  const m = String(raw || "").trim();
  if (/^\d{4}-\d{2}$/.test(m)) return m;
  return fallback;
}

function getMonthBounds(billingMonth) {
  const [yStr, mStr] = clampMonth(billingMonth, "2026-12").split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const start = `${yStr}-${mStr}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const end = `${yStr}-${mStr}-${String(lastDay).padStart(2, "0")}`;
  return { start, end };
}

function isEmployeeInMonth(emp, billingMonth) {
  const { start, end } = getMonthBounds(billingMonth);
  const join = String(emp.joining_date || "2026-12-01").slice(0, 10);
  if (join > end) return false;
  if (emp.employment_status === "Left" && emp.leaving_date) {
    const leave = String(emp.leaving_date).slice(0, 10);
    if (leave < start) return false;
  }
  return true;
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
  return `E-${String(maxNum + 1).padStart(3, "0")}`;
}

function computeMonthStats(employees, payrollRows, salaryChanges, billingMonth) {
  const { start, end } = getMonthBounds(billingMonth);

  const employeesUpToMonth = employees.filter((e) => String(e.joining_date || "2026-12-01").slice(0, 10) <= end);
  const leftEmployeesList = employeesUpToMonth.filter(
    (e) => e.employment_status === "Left" && (!e.leaving_date || String(e.leaving_date).slice(0, 10) <= end)
  );
  const activeInMonthList = employeesUpToMonth.filter((e) => {
    if (e.employment_status === "Left") {
      if (!e.leaving_date) return false;
      // Left BEFORE this month starts -> not active this month; Left DURING this month -> worked part of this month
      return String(e.leaving_date).slice(0, 10) >= start;
    }
    return true;
  });

  const activeRosterSalary = activeInMonthList.reduce((acc, e) => acc + Number(e.current_salary || 0), 0);

  let enteredCount = 0;
  let pendingEntryCount = 0;
  let paidCount = 0;
  let notPaidCount = 0;
  let paidTotal = 0;
  let notPaidTotal = 0;
  let payrollFinalTotal = 0;

  for (const p of payrollRows) {
    const hasBase = p.base_salary !== null && p.base_salary !== undefined;
    if (!hasBase && p.payment_status === "Pending Entry") {
      pendingEntryCount += 1;
      continue;
    }
    enteredCount += 1;
    const fin = Number(p.final_salary || 0);
    payrollFinalTotal += fin;
    if (p.payment_status === "Paid") {
      paidCount += 1;
      paidTotal += fin;
    } else {
      notPaidCount += 1;
      notPaidTotal += fin;
    }
  }

  let incrementSum = 0;
  let decrementSum = 0;
  for (const ch of salaryChanges) {
    if (ch.billing_month !== billingMonth) continue;
    const amt = ch.change_amount !== null && ch.change_amount !== undefined ? Number(ch.change_amount) : 0;
    if (amt > 0) incrementSum += amt;
    else if (amt < 0) decrementSum += Math.abs(amt);
  }

  return {
    billingMonth,
    totalEmployees: employeesUpToMonth.length,
    activeEmployees: activeInMonthList.length,
    leftEmployees: leftEmployeesList.length,
    activeRosterSalary,
    payrollFinalTotal,
    monthlySalaryDisplay: enteredCount > 0 ? payrollFinalTotal : activeRosterSalary,
    hasPayrollEntries: enteredCount > 0,
    isIntentionallyBlank: payrollRows.length > 0 && enteredCount === 0,
    enteredCount,
    pendingEntryCount,
    paidCount,
    notPaidCount,
    paidTotal,
    notPaidTotal,
    incrementSum,
    decrementSum,
  };
}

/**
 * /api/staff
 * GET    -> Month-wise Staff Payroll, Employees Master (Active/Left), Salary Change History & Cross-month Summary
 * POST   -> Admin adds Employee, OR Prepares/Initializes Monthly Payroll (blank or copy current salary)
 * PATCH  -> Admin updates Payroll row, adjusts Salary (+/- Increment/Decrement), edits Employee, or Marks Left/Active
 * DELETE -> Admin removes Employee, Salary Change entry, or Payroll row
 */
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

      const [empRes, payRes, allPayRes, changesRes] = await Promise.all([
        supabase
          .from("mgmt_staff_employees")
          .select("*")
          .eq("owner_id", userId)
          .order("emp_code", { ascending: true }),
        supabase
          .from("mgmt_staff_payroll")
          .select("*")
          .eq("owner_id", userId)
          .eq("billing_month", billingMonth)
          .order("emp_code", { ascending: true }),
        supabase
          .from("mgmt_staff_payroll")
          .select("billing_month, final_salary, base_salary, payment_status")
          .eq("owner_id", userId),
        supabase
          .from("mgmt_staff_salary_changes")
          .select("*")
          .eq("owner_id", userId)
          .order("effective_from", { ascending: false })
          .order("id", { ascending: false }),
      ]);

      const err = empRes.error || payRes.error || allPayRes.error || changesRes.error;
      if (err) return sendJson(res, 500, { error: err.message });

      const employees = empRes.data || [];
      const payroll = payRes.data || [];
      const salaryChanges = changesRes.data || [];

      const stats = computeMonthStats(employees, payroll, salaryChanges, billingMonth);

      // Build quick month-by-month comparison map (Dec 2026 -> Dec 2027)
      const monthCompareMap = {};
      for (const row of allPayRes.data || []) {
        const m = row.billing_month;
        if (!monthCompareMap[m]) {
          monthCompareMap[m] = {
            month: m,
            rows: 0,
            entered: 0,
            blank: 0,
            totalSalary: 0,
            paidTotal: 0,
            notPaidTotal: 0,
          };
        }
        const bucket = monthCompareMap[m];
        bucket.rows += 1;
        if (row.base_salary === null || row.base_salary === undefined) {
          bucket.blank += 1;
        } else {
          bucket.entered += 1;
          const fin = Number(row.final_salary || 0);
          bucket.totalSalary += fin;
          if (row.payment_status === "Paid") bucket.paidTotal += fin;
          else bucket.notPaidTotal += fin;
        }
      }

      // Attach latest salary change per employee (matches Excel 'SALARY CHANGE TRACKING' panel)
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
        salaryChanges,
        latestChangeByEmp,
        stats,
        monthComparison: Object.values(monthCompareMap).sort((a, b) => a.month.localeCompare(b.month)),
      });
    }

    // All write endpoints require Admin role
    if (session.role !== "admin") {
      return sendJson(res, 403, { error: "Admin access required." });
    }

    // -------------------------------------------------------------------------
    // POST /api/staff
    // -------------------------------------------------------------------------
    if (req.method === "POST") {
      const body = await readJsonBody(req);

      // Action 1: Add New Employee (+ Starting Salary Log + Monthly Payroll Row if requested)
      if (body.action === "add_employee") {
        const fullName = String(body.full_name || "").trim();
        const role = String(body.role || "Staff").trim() || "Staff";
        const salary = Math.max(0, Number(body.current_salary || 0));
        const joiningDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.joining_date || ""))
          ? String(body.joining_date)
          : `${clampMonth(body.billing_month, "2026-12")}-01`;
        const billingMonth = clampMonth(body.billing_month || joiningDate.slice(0, 7), "2026-12");

        if (!fullName) return sendJson(res, 400, { error: "Employee Name is required." });

        const { data: existingList } = await supabase
          .from("mgmt_staff_employees")
          .select("emp_code")
          .eq("owner_id", userId);

        const empCode = String(body.emp_code || "").trim() || computeNextEmpCode(existingList || []);

        const { data: emp, error: empErr } = await supabase
          .from("mgmt_staff_employees")
          .insert({
            owner_id: userId,
            emp_code: empCode,
            full_name: fullName,
            role,
            mobile_number: cleanPhoneNumber(body.mobile_number || "") || String(body.mobile_number || "").trim().slice(0, 20),
            joining_date: joiningDate,
            employment_status: "Active",
            current_salary: salary,
            notes: String(body.notes || "").trim().slice(0, 300),
          })
          .select("*")
          .single();

        if (empErr) return sendJson(res, 500, { error: empErr.message });

        await supabase.from("mgmt_staff_salary_changes").insert({
          owner_id: userId,
          employee_id: emp.id,
          effective_from: joiningDate,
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

        // Add to selected month payroll row (respecting blank vs populated choice)
        const createBlankCell = Boolean(body.blank_payroll_cell);
        const { data: payrollRow } = await supabase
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
              extra_payment: createBlankCell ? null : 0,
              deduction: createBlankCell ? null : 0,
              final_salary: createBlankCell ? null : salary,
              payment_status: createBlankCell ? "Pending Entry" : "Not Paid",
              payment_date: null,
              notes: "",
            },
            { onConflict: "owner_id,billing_month,employee_id" }
          )
          .select("*")
          .single();

        await supabase.from("mgmt_notifications").insert({
          owner_id: userId,
          billing_month: billingMonth,
          title: `New Staff Added: ${emp.full_name} (${emp.emp_code})`,
          message: `Role: ${emp.role} • Salary: ₹${salary.toLocaleString("en-IN")} • Joined ${joiningDate}`,
          category: "system",
          is_read: false,
        });

        return sendJson(res, 201, { ok: true, employee: emp, payrollRow });
      }

      // Action 2: Prepare / Initialize Month Payroll (Blank OR Copy Current Salaries)
      if (body.action === "prepare_month") {
        const billingMonth = clampMonth(body.billing_month, "2027-01");
        const mode = body.mode === "copy_current" ? "copy_current" : "blank";

        const [empRes, existingPayRes] = await Promise.all([
          supabase
            .from("mgmt_staff_employees")
            .select("*")
            .eq("owner_id", userId)
            .order("emp_code", { ascending: true }),
          supabase
            .from("mgmt_staff_payroll")
            .select("*")
            .eq("owner_id", userId)
            .eq("billing_month", billingMonth),
        ]);

        if (empRes.error || existingPayRes.error) {
          return sendJson(res, 500, { error: (empRes.error || existingPayRes.error).message });
        }

        const existingByEmp = new Map((existingPayRes.data || []).map((r) => [r.employee_id, r]));
        const eligibleEmployees = (empRes.data || []).filter((e) => isEmployeeInMonth(e, billingMonth));

        const upserts = [];
        for (const emp of eligibleEmployees) {
          const ex = existingByEmp.get(emp.id);
          if (ex && mode === "blank") continue; // already has row
          if (ex && ex.base_salary !== null) continue; // never overwrite already entered/paid row!

          if (mode === "copy_current") {
            const base = Math.max(0, Number(emp.current_salary || 0));
            upserts.push({
              owner_id: userId,
              employee_id: emp.id,
              billing_month: billingMonth,
              payroll_month_date: `${billingMonth}-01`,
              emp_code: emp.emp_code,
              full_name: emp.full_name,
              role: emp.role,
              base_salary: base,
              extra_payment: 0,
              deduction: 0,
              final_salary: base,
              payment_status: "Not Paid",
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
              extra_payment: null,
              deduction: null,
              final_salary: null,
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

      return sendJson(res, 400, { error: "Unsupported POST action for staff." });
    }

    // -------------------------------------------------------------------------
    // PATCH /api/staff
    // -------------------------------------------------------------------------
    if (req.method === "PATCH") {
      const body = await readJsonBody(req);

      // Action 1: Adjust Salary (Increment +₹ OR Decrement -₹)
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
        const billingMonth = clampMonth(body.billing_month || effectiveFrom.slice(0, 7), "2026-12");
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

        // Sync to Not Paid (or optionally entered) payroll rows for >= billingMonth without touching Paid rows!
        if (body.apply_to_unpaid !== false) {
          const { data: openPayRows } = await supabase
            .from("mgmt_staff_payroll")
            .select("*")
            .eq("owner_id", userId)
            .eq("employee_id", emp.id)
            .gte("billing_month", billingMonth)
            .neq("payment_status", "Paid");

          for (const pr of openPayRows || []) {
            if (pr.base_salary === null && pr.payment_status === "Pending Entry" && pr.billing_month !== billingMonth) {
              continue; // leave intentionally blank future months alone
            }
            if (pr.base_salary === null && pr.payment_status === "Pending Entry" && body.fill_blank_selected_month !== true) {
              continue;
            }
            const extra = Number(pr.extra_payment || 0);
            const ded = Number(pr.deduction || 0);
            const fin = Math.max(0, newSalary + extra - ded);
            await supabase
              .from("mgmt_staff_payroll")
              .update({
                base_salary: newSalary,
                final_salary: fin,
                updated_at: new Date().toISOString(),
              })
              .eq("owner_id", userId)
              .eq("id", pr.id);
          }
        }

        const dirWord = changeAmount >= 0 ? `Increased +₹${changeAmount.toLocaleString("en-IN")}` : `Decreased -₹${Math.abs(changeAmount).toLocaleString("en-IN")}`;
        await supabase.from("mgmt_notifications").insert({
          owner_id: userId,
          billing_month: billingMonth,
          title: `Salary Updated: ${emp.full_name}`,
          message: `${dirWord} (₹${prevSalary.toLocaleString("en-IN")} -> ₹${newSalary.toLocaleString("en-IN")}) • ${reason}`,
          category: "system",
          is_read: false,
        });

        return sendJson(res, 200, { ok: true, employee: updEmpRes.data, changeLog: logRes.data });
      }

      // Action 2: Mark Left / Reactivate Employee
      if (body.action === "set_employment_status") {
        const employeeId = Number(body.employee_id);
        const status = VALID_EMP_STATUS.has(body.employment_status) ? body.employment_status : "Left";
        const leavingDate = status === "Left"
          ? (/^\d{4}-\d{2}-\d{2}$/.test(String(body.leaving_date || ""))
              ? String(body.leaving_date)
              : new Date().toISOString().slice(0, 10))
          : null;

        const updates = {
          employment_status: status,
          leaving_date: leavingDate,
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

        // If Left, clean up empty Pending Entry rows STRICTLY AFTER leaving month so future blank months stay accurate
        if (status === "Left" && leavingDate) {
          const leaveMonth = leavingDate.slice(0, 7);
          await supabase
            .from("mgmt_staff_payroll")
            .delete()
            .eq("owner_id", userId)
            .eq("employee_id", employeeId)
            .gt("billing_month", leaveMonth)
            .eq("payment_status", "Pending Entry")
            .is("base_salary", null);
        }

        return sendJson(res, 200, { ok: true, employee: updated });
      }

      // Action 3: Edit Employee Profile Metadata
      if (body.action === "edit_employee") {
        const employeeId = Number(body.employee_id);
        if (!employeeId) return sendJson(res, 400, { error: "Valid employee_id is required." });

        const updates = { updated_at: new Date().toISOString() };
        if (body.full_name !== undefined && String(body.full_name).trim()) updates.full_name = String(body.full_name).trim();
        if (body.role !== undefined && String(body.role).trim()) updates.role = String(body.role).trim();
        if (body.mobile_number !== undefined) {
          updates.mobile_number = cleanPhoneNumber(body.mobile_number) || String(body.mobile_number || "").trim().slice(0, 20);
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(body.joining_date || ""))) updates.joining_date = String(body.joining_date);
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

      // Action 4: Update / Enter Monthly Payroll Row (including 1-Click Mark Paid / Not Paid / Clear to Blank)
      if (body.action === "update_payroll") {
        const payrollId = Number(body.payroll_id || body.id);
        const employeeId = Number(body.employee_id);
        const billingMonth = clampMonth(body.billing_month, "2026-12");

        let existing = null;
        if (payrollId) {
          const { data } = await supabase
            .from("mgmt_staff_payroll")
            .select("*")
            .eq("owner_id", userId)
            .eq("id", payrollId)
            .maybeSingle();
          existing = data;
        } else if (employeeId) {
          const { data } = await supabase
            .from("mgmt_staff_payroll")
            .select("*")
            .eq("owner_id", userId)
            .eq("employee_id", employeeId)
            .eq("billing_month", billingMonth)
            .maybeSingle();
          existing = data;
        }

        if (!existing) {
          if (!employeeId) return sendJson(res, 404, { error: "Payroll row not found." });
          const { data: emp } = await supabase
            .from("mgmt_staff_employees")
            .select("*")
            .eq("owner_id", userId)
            .eq("id", employeeId)
            .maybeSingle();
          if (!emp) return sendJson(res, 404, { error: "Employee not found." });

          const base = parseNullableAmount(body.base_salary !== undefined ? body.base_salary : emp.current_salary);
          const extra = base === null ? null : (parseNullableAmount(body.extra_payment) ?? 0);
          const ded = base === null ? null : (parseNullableAmount(body.deduction) ?? 0);
          const fin = base === null ? null : Math.max(0, Math.round((base + extra - ded) * 100) / 100);
          const status = base === null
            ? "Pending Entry"
            : VALID_PAY_STATUS.has(body.payment_status) && body.payment_status !== "Pending Entry"
            ? body.payment_status
            : "Not Paid";
          const payDate = status === "Paid"
            ? (/^\d{4}-\d{2}-\d{2}$/.test(String(body.payment_date || "")) ? String(body.payment_date) : new Date().toISOString().slice(0, 10))
            : null;

          const { data: inserted, error: insErr } = await supabase
            .from("mgmt_staff_payroll")
            .insert({
              owner_id: userId,
              employee_id: emp.id,
              billing_month: billingMonth,
              payroll_month_date: base === null ? null : `${billingMonth}-01`,
              emp_code: emp.emp_code,
              full_name: emp.full_name,
              role: emp.role,
              base_salary: base,
              extra_payment: extra,
              deduction: ded,
              final_salary: fin,
              payment_status: status,
              payment_date: payDate,
              notes: String(body.notes || "").trim().slice(0, 300),
            })
            .select("*")
            .single();

          if (insErr) return sendJson(res, 500, { error: insErr.message });
          return sendJson(res, 200, { ok: true, payrollRow: inserted });
        }

        const isClear = body.payment_status === "Pending Entry" && body.base_salary === null;
        let base = existing.base_salary;
        if (body.base_salary !== undefined) {
          base = parseNullableAmount(body.base_salary);
        }

        // If 1-click "Paid" or "Not Paid" is clicked on an intentionally blank Jan row, hydrate from employee's current_salary!
        if (base === null && !isClear && (body.payment_status === "Paid" || body.payment_status === "Not Paid")) {
          const { data: empRow } = await supabase
            .from("mgmt_staff_employees")
            .select("current_salary")
            .eq("owner_id", userId)
            .eq("id", existing.employee_id)
            .maybeSingle();
          base = Math.max(0, Number(empRow?.current_salary || 0));
        }

        let extra = base === null ? null : (parseNullableAmount(body.extra_payment !== undefined ? body.extra_payment : existing.extra_payment) ?? 0);
        let ded = base === null ? null : (parseNullableAmount(body.deduction !== undefined ? body.deduction : existing.deduction) ?? 0);
        let fin = base === null ? null : Math.max(0, Math.round((base + extra - ded) * 100) / 100);

        let nextStatus = existing.payment_status;
        if (base === null) {
          nextStatus = "Pending Entry";
        } else if (VALID_PAY_STATUS.has(body.payment_status) && body.payment_status !== "Pending Entry") {
          nextStatus = body.payment_status;
        } else if (existing.payment_status === "Pending Entry") {
          nextStatus = "Not Paid";
        }

        let payDate = existing.payment_date;
        if (nextStatus === "Paid") {
          payDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.payment_date || ""))
            ? String(body.payment_date)
            : existing.payment_date || new Date().toISOString().slice(0, 10);
        } else {
          payDate = null;
        }

        const { data: updated, error: updErr } = await supabase
          .from("mgmt_staff_payroll")
          .update({
            payroll_month_date: base === null ? null : `${existing.billing_month}-01`,
            base_salary: base,
            extra_payment: extra,
            deduction: ded,
            final_salary: fin,
            payment_status: nextStatus,
            payment_date: payDate,
            notes: body.notes !== undefined ? String(body.notes || "").trim().slice(0, 300) : existing.notes,
            updated_at: new Date().toISOString(),
          })
          .eq("owner_id", userId)
          .eq("id", existing.id)
          .select("*")
          .single();

        if (updErr) return sendJson(res, 500, { error: updErr.message });

        if (nextStatus === "Paid" && existing.payment_status !== "Paid") {
          await supabase.from("mgmt_notifications").insert({
            owner_id: userId,
            billing_month: existing.billing_month,
            title: `Staff Salary Paid: ${existing.full_name}`,
            message: `Paid ₹${Number(fin || 0).toLocaleString("en-IN")} (${existing.role}) for ${existing.billing_month}`,
            category: "payment",
            is_read: false,
          });
        }

        return sendJson(res, 200, { ok: true, payrollRow: updated });
      }

      return sendJson(res, 400, { error: "Unsupported PATCH action for staff." });
    }

    // -------------------------------------------------------------------------
    // DELETE /api/staff?type=employee|change|payroll&id=...
    // -------------------------------------------------------------------------
    if (req.method === "DELETE") {
      const id = Number(query.get("id"));
      const type = String(query.get("type") || "employee");
      if (!id) return sendJson(res, 400, { error: "Valid id is required." });

      const tableMap = {
        employee: "mgmt_staff_employees",
        change: "mgmt_staff_salary_changes",
        payroll: "mgmt_staff_payroll",
      };
      const table = tableMap[type];
      if (!table) return sendJson(res, 400, { error: "Invalid delete type." });

      const { error: delErr } = await supabase
        .from(table)
        .delete()
        .eq("owner_id", userId)
        .eq("id", id);

      if (delErr) return sendJson(res, 500, { error: delErr.message });
      return sendJson(res, 200, { ok: true, deletedId: id, type });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Staff API failure." });
  }
};
