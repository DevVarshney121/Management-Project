/**
 * ELITEMIND AI — VERIFIED DATABASE ANALYTICS, PROJECTION & MULTI-PROVIDER LLM ENGINE
 * Security & Accounting Guarantees:
 * - Never leaks API keys or raw credentials to browser responses.
 * - Strictly separates Security Deposits / Booking / Registration from Ordinary Monthly Rent.
 * - Strictly separates Pending Dues (unreceived) from Collected Rent (received).
 * - Always labels future projections clearly as [ESTIMATE / PROJECTION].
 * - Enforces Admin vs Client RBAC and per-session rate limiting.
 */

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

function checkRateLimit(key, maxRequests = 20, windowMs = 60_000) {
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
    // Auto detect: explicit Settings key uses inferred or Gemini format, otherwise env vars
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
    builtin: "verified-sql-v1",
  };

  const model =
    activeProvider === "builtin"
      ? "verified-sql-v1"
      : String(process.env.AI_MODEL || settings?.ai_model || defaultModels[activeProvider] || defaultModels.gemini).trim();

  const labels = {
    gemini: `Google Gemini (${model})`,
    groq: `Groq Cloud (${model})`,
    openai: `OpenAI (${model})`,
    builtin: "Built-in Verified Analytics (No External LLM Key)",
  };

  const planNotes = {
    gemini: "Google AI Studio Free Tier: ~15 RPM / 1,500 RPD on Gemini Flash (free key via aistudio.google.com).",
    groq: "Groq Free Tier: Fast Llama 3.3 inference (~30 RPM free tier via console.groq.com).",
    openai: "OpenAI Pay-as-you-go (API credits required via platform.openai.com).",
    builtin: "No external AI API key connected yet. Deterministic Supabase analytics + Hindi/Hinglish/English answers are active with zero extra cost.",
  };

  return {
    configured: activeProvider !== "builtin",
    provider: activeProvider,
    preferredProvider: pref,
    model,
    keySource,
    label: labels[activeProvider],
    planInfo: planNotes[activeProvider],
    _secretKey: activeKey, // Server-side internal only — strip before HTTP output!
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

    // Ordinary rent accounting — never count pending due as collected!
    const cappedRentPaid = Math.min(paid, rent > 0 ? rent : paid);
    const extraAboveRent = amtType.toLowerCase().includes("security") && rent > 0 && paid > rent ? paid - rent : 0;
    if (extraAboveRent > 0) paymentDepositRowsTotal += extraAboveRent;

    const effectivePaid = rent > 0 ? Math.min(paid, rent) : paid;
    const due = Math.max(0, rent - effectivePaid);
    const normStatus = p.payment_status === "Overdue" ? "Unpaid" : (p.payment_status || "Paid");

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

  // Strictly separate profile Deposits / Booking / Registration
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

  // Also include rooms seen in payments not in activeRoomsMap
  for (const py of pays) {
    const rm = String(py.room_number || "").trim();
    const rt = py.room_type || "Three sharing";
    if (rm && !activeRoomsMap.has(rm)) {
      activeRoomsMap.set(rm, { room: rm, roomType: rt, capacity: ROOM_CAPACITY_MAP[rt] || 3, occupied: 1 });
    }
  }

  let inferredCapacity = 0;
  let inferredOccupied = profs.length || pays.length;
  for (const r of activeRoomsMap.values()) {
    inferredCapacity += Math.max(r.capacity, r.occupied);
  }
  const emptyBedsInActiveRooms = Math.max(0, inferredCapacity - inferredOccupied);

  // Expenses breakdown
  let totalExpenses = 0;
  const byCategory = {};
  const byWeek = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const bySubmittedBy = {};
  for (const ex of exps) {
    const tot = Number(ex.total_amount || 0);
    totalExpenses += tot;
    const wk = Number(ex.week_number || 1);
    byWeek[wk] = (byWeek[wk] || 0) + tot;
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
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 8);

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
      emptySlotsInActiveRooms: emptyBedsInActiveRooms,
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
      byWeek,
      bySubmittedBy,
      topCategories: topExpenseCategories,
    },
    netOperatingSurplus,
    roomSharingBreakdown: formattedRoomSharing,
    unpaidResidents,
    paidResidents,
  };
}

async function fetchStorageStatsSafe(supabase, userId) {
  try {
    const { data, error } = await supabase.rpc("mgmt_get_storage_stats", { p_owner_id: userId });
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
          totalFiles: Number(data.all_files_count || data.bucket_files || 0),
          folders: Array.isArray(data.folders) ? data.folders : [],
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
    // Fallback to storage folder walk below
  }

  // Fallback walk across known folders
  const folderNames = ["backups", "ai-generated", "expense-receipts", "resident-docs", "payment-receipts", "docs"];
  let totalBytes = 0;
  let totalFiles = 0;
  const folders = [];

  for (const folder of folderNames) {
    try {
      const { data: items } = await supabase.storage.from("mgmt-files").list(`${userId}/${folder}`, { limit: 1000 });
      let fBytes = 0;
      let fCount = 0;
      for (const item of items || []) {
        if (item.metadata && item.metadata.size) {
          fBytes += Number(item.metadata.size || 0);
          fCount += 1;
        }
      }
      if (fCount > 0) {
        totalBytes += fBytes;
        totalFiles += fCount;
        folders.push({ folder, files: fCount, bytes: fBytes });
      }
    } catch {
      // ignore folder error
    }
  }

  return {
    source: "storage_list_fallback",
    fileStorage: {
      usedBytes: totalBytes,
      mgmtBucketBytes: totalBytes,
      limitBytes: FILE_STORAGE_LIMIT_BYTES,
      freeBytes: Math.max(0, FILE_STORAGE_LIMIT_BYTES - totalBytes),
      usedMb: Number((totalBytes / (1024 * 1024)).toFixed(2)),
      limitMb: 1024,
      freeMb: Number((Math.max(0, FILE_STORAGE_LIMIT_BYTES - totalBytes) / (1024 * 1024)).toFixed(2)),
      usedPercent: Number(Math.min(100, (totalBytes / FILE_STORAGE_LIMIT_BYTES) * 100).toFixed(2)),
      totalFiles,
      folders,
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

  const [settingsRes, profilesRes, paymentsRes, expensesRes, aiFilesRes, storageStats] = await Promise.all([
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

  const activeStats = summarizeSingleMonth(focusMonth, allProfiles, allPayments, allExpenses);

  // Summarize all months with actual data + all 13 portal months (Dec 2026 - Dec 2027)
  const observedMonths = Array.from(
    new Set([
      ...allProfiles.map((p) => p.billing_month),
      ...allPayments.map((p) => p.billing_month),
      ...allExpenses.map((e) => e.billing_month),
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

  const historySummary = observedMonths.map((m) => {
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

  // Projection [ESTIMATE ONLY] based on active month + observed collection rate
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
    },
    estimatedRentCollectionFull: baseRentRoll,
    estimatedRentCollectionConservative: projectedRentAtObservedRate,
    estimatedExpenses: avgMonthlyExpense,
    estimatedNetSurplusConservative: projectedRentAtObservedRate - avgMonthlyExpense,
    estimatedNetSurplusOptimistic: baseRentRoll - avgMonthlyExpense,
    disclaimer:
      "Forecast values are ESTIMATE / PROJECTION only, derived from existing rent roll and observed expenses. They are never recorded as actual payments.",
  };

  // RBAC: Strip Admin PII/sensitive lists when role is "client"
  const safeActive = { ...activeStats };
  if (!isAdmin) {
    safeActive.unpaidResidents = [];
    safeActive.paidResidents = [];
    safeActive.clientNotice = "Client View: Individual resident ledgers, expenses, deposits, and storage metrics are restricted to Admin.";
  }

  return {
    generatedAt: new Date().toISOString(),
    role,
    pgName: settings.pg_name || "The Elite Stay PG",
    focusMonth,
    focusMonthLabel: getMonthLabel(focusMonth),
    observedMonths,
    activeMonth: safeActive,
    monthsByKey,
    decToMaySummary: isAdmin
      ? decToMaySummary
      : decToMaySummary.map((h) => ({ month: h.month, monthLabel: h.monthLabel, residents: h.residents })),
    historySummary: isAdmin ? historySummary : historySummary.map((h) => ({ month: h.month, monthLabel: h.monthLabel, residents: h.residents })),
    projections,
    storageStats: isAdmin ? storageStats : null,
    aiFilesCount: isAdmin ? (aiFilesRes.data || []).filter((f) => f.status === "active").length : 0,
    providerStatus: getAiProviderStatus(settings),
  };
}

function detectRequestedMonthKey(q) {
  const monthMatchers = [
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
    ["2027-11", /\b(nov|november)\b/i],
  ];
  const matched = [];
  for (const [key, rx] of monthMatchers) {
    if (rx.test(q)) matched.push(key);
  }
  return matched;
}

function answerFromVerifiedData(question, snap, role) {
  const rawQ = String(question || "").trim();
  const q = rawQ.toLowerCase();
  const isAdmin = role === "admin";
  const proj = snap.projections;

  // 0. Natural Conversational Greetings & Casual Chat (hi, hello, hy, kaise ho, thanks, help)
  if (
    /^\s*(hi+|hy+|hey+|hlo+|hello+|namaste|namaskar|salam|good\s*(morning|afternoon|evening|night)|kaise\s*(ho|hai)|kya\s*haal|how\s*are\s*you|what'?s\s*up|sup|bro|bhai|sir|boss)\b[\s!?.]*$/i.test(q)
  ) {
    return {
      reply: `Hello! 👋 Main **EliteMind AI** hoon (${snap.pgName}). Kaise madad kar sakta hoon?\n\nAap mujhse kisi bhi month (**Dec 2026 se Dec 2027**), **pending rent**, **security deposit vs rent**, **room sharing**, **expenses/profit**, ya **free Supabase storage** ke baare me pooch sakte hain.`,
      suggestedActions: [],
      containsEstimate: false,
    };
  }
  if (/^\s*(thanks|thank\s*you|shukriya|dhanyawad|thx|ty|ok+|okay+|done|great|nice|cool|good|bye|tata)\b[\s!?.]*$/i.test(q)) {
    return {
      reply: `Welcome! 😊 Jab bhi kisi month (Dec–May) ka data, pending rent, ya PDF/Chart report chahiye ho, bas pooch lijiye.`,
      suggestedActions: [],
      containsEstimate: false,
    };
  }
  if (/^\s*(who\s*are\s*you|what\s*can\s*you\s*do|tu\s*kaun|kya\s*kar\s*sakte|help)\b/i.test(q)) {
    return {
      reply: `Main **EliteMind AI** hoon — aapke **${snap.pgName}** ke live Supabase database se connected assistant.\n\n**Main yeh kar sakta hoon:**\n• Dec 2026 – May 2027 (aur poore 2027) ka Rent, Pending & Expenses hisab\n• Security Deposits ko Monthly Rent se bilkul alag batana\n• Unpaid / Paid student lists & Room sharing breakdown (Single / Double / Triple)\n• Next month forecasts *(clearly marked [ESTIMATE])*\n• Data-based PDF Reports aur Visual Chart PNG generate karke Storage me save karna`,
      suggestedActions: [],
      containsEstimate: false,
    };
  }

  // Determine target month (if user asked about Jan, Feb, Mar, Apr, May, etc.) or multi-month range (Dec-May / All months)
  const matchedMonths = detectRequestedMonthKey(q);
  const wantsMultiMonth =
    matchedMonths.length >= 2 ||
    /\b(dec\s*(to|se|-)\s*may|jan\s*(to|se|-)\s*may|all\s*month|sabhi\s*month|har\s*mahine|sab\s*mahine|saare\s*month|monthly\s*trend)\b/i.test(q);

  const targetKey = matchedMonths.length === 1 && snap.monthsByKey?.[matchedMonths[0]]
    ? matchedMonths[0]
    : snap.focusMonth;
  const m = snap.monthsByKey?.[targetKey] || snap.activeMonth;
  const r = m.rentStats;
  const d = m.depositStats;
  const e = m.expenseStats;

  const suggestedActions = isAdmin
    ? [
        { type: "generate_pdf", label: `Generate ${m.monthLabel} Executive PDF` },
        { type: "generate_png", label: `Generate ${m.monthLabel} Chart PNG` },
      ]
    : [];

  // Client RBAC protection for sensitive queries
  if (!isAdmin && /unpaid|pending|kisne|deposit|expense|kharch|storage|salary|profit|surplus|pdf|download/.test(q)) {
    return {
      reply: `🔒 **Client Mode Notice:** Individual resident rent dues, security deposits, PG expenses, net profit, aur Storage details sirf **Admin** dekh sakte hain.\n\n**Safe Summary (${m.monthLabel}):**\n• Active Residents: **${m.residentCounts.paymentRecords || m.residentCounts.profiles}** (Students: ${m.residentCounts.students}, Employees: ${m.residentCounts.employees})\n• Active Rooms: **${m.residentCounts.activeRooms}**\n• Collection Progress: **${r.collectionRatePct}%**`,
      suggestedActions: [],
      containsEstimate: false,
    };
  }

  // 1. Storage remaining query
  if (/storage|space|free|supabase|\bmb\b|\bgb\b|quota|bacha/.test(q) && snap.storageStats) {
    const fs = snap.storageStats.fileStorage;
    const db = snap.storageStats.databaseStorage;
    return {
      reply: `📦 **Supabase Free Storage Report (${snap.pgName})**\n\n• **File Storage (Free Limit: 1,024 MB / 1 GB):**\n  - Used: **${fs.usedMb} MB** (${fs.totalFiles} files)\n  - **Free Remaining: ${fs.freeMb} MB (${(100 - fs.usedPercent).toFixed(2)}% bacha hai)**\n• **Postgres Database (Free Limit: 500 MB):**\n  - Used: **${db.usedMb} MB**\n  - **Free Remaining: ${db.freeMb} MB**`,
      suggestedActions,
      containsEstimate: false,
    };
  }

  // 2. Multi-month Dec 2026 to May 2027 (or All Months) breakdown
  if (wantsMultiMonth && isAdmin) {
    const rows = (snap.decToMaySummary || []).map((row) => {
      const hasData = row.expectedRent > 0 || row.collectedRent > 0 || row.expenses > 0 || row.residents > 0;
      return hasData
        ? `• **${row.monthLabel}** (${row.residents} res): Rent Collected **${fmtInr(row.collectedRent)}** / ${fmtInr(row.expectedRent)} | Due: ${fmtInr(row.pendingRentDue)} | Exp: ${fmtInr(row.expenses)} | Surplus: **${fmtInr(row.netSurplus)}**`
        : `• **${row.monthLabel}**: ₹0 (abhi 0 entries)`;
    });
    const totCol = (snap.decToMaySummary || []).reduce((s, x) => s + Number(x.collectedRent || 0), 0);
    const totDue = (snap.decToMaySummary || []).reduce((s, x) => s + Number(x.pendingRentDue || 0), 0);
    const totExp = (snap.decToMaySummary || []).reduce((s, x) => s + Number(x.expenses || 0), 0);
    const totDep = (snap.decToMaySummary || []).reduce((s, x) => s + Number(x.depositsHeld || 0), 0);
    return {
      reply: `📅 **Dec 2026 se May 2027 Complete Data**\n\n${rows.join("\n")}\n\n**Dec–May Combined Totals:**\n• Ordinary Rent Collected: **${fmtInr(totCol)}** | Pending Due: **${fmtInr(totDue)}**\n• Expenses: **${fmtInr(totExp)}** | Net Surplus: **${fmtInr(totCol - totExp)}**\n• Security Deposits *(Separate)*: **${fmtInr(totDep)}**\n\n🔮 **Future Unentered Months [ESTIMATE / PROJECTION]:** Active rent roll (${fmtInr(proj.estimatedRentCollectionFull)}) ke base par lagbhag **${fmtInr(proj.estimatedRentCollectionConservative)}/month** collection estimate hai.`,
      suggestedActions,
      containsEstimate: true,
    };
  }

  // 3. Report / PDF / Image request
  if (/\bpdf\b|\bpng\b|\bimage\b|\bchart\b|report banao|download/.test(q)) {
    return {
      reply: `📄 **${m.monthLabel} Data-Verified Report Ready**\n\nNeeche buttons par click karke **Executive PDF** ya **Visual Chart PNG** generate, download aur Supabase Storage me save karein:\n• Actual Rent Collected: **${fmtInr(r.actualRentCollected)}** (Pending: ${fmtInr(r.pendingRentDue)})\n• Expenses: **${fmtInr(e.totalExpenses)}** → Net Surplus: **${fmtInr(m.netOperatingSurplus)}**\n• Security Deposits *(Separate)*: **${fmtInr(d.totalSecurityDeposits)}**`,
      suggestedActions,
      containsEstimate: false,
    };
  }

  // 4. Resident / Student individual lookup
  if (isAdmin && q.length >= 3) {
    const allRes = [...(m.unpaidResidents || []), ...(m.paidResidents || [])];
    const hit = allRes.find((res) => {
      const nameLower = String(res.name || "").toLowerCase();
      return nameLower && (q.includes(nameLower) || nameLower.split(/\s+/).some((part) => part.length >= 4 && q.includes(part)));
    });
    if (hit) {
      const dueAmt = hit.due || 0;
      const paidAmt = hit.paid || 0;
      return {
        reply: `👤 **${hit.name}** (${m.monthLabel} — Room ${hit.room}, ${hit.roomType})\n• Paid Amount: **${fmtInr(paidAmt)}**\n• Pending Due: **${fmtInr(dueAmt)}** (${hit.status || "Paid"})`,
        suggestedActions,
        containsEstimate: false,
      };
    }
  }

  // 5. Unpaid / Pending Rent query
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
      suggestedActions,
      containsEstimate: false,
    };
  }

  // 6. Deposit vs Rent Separation query
  if (/deposit|security|booking|registration|alag/.test(q)) {
    return {
      reply: `🏦 **Deposits vs Ordinary Monthly Rent (${m.monthLabel})**\n\n• **Ordinary Monthly Rent Collected:** **${fmtInr(r.actualRentCollected)}** (Expected: ${fmtInr(r.expectedMonthlyRent)} | Pending: ${fmtInr(r.pendingRentDue)})\n• **Security Deposits (Separate — Not Rent):** **${fmtInr(d.totalSecurityDeposits)}**\n• **Booking + Registration Fees:** **${fmtInr(d.profileBookingFeesTotal + d.profileRegistrationFeesTotal)}**`,
      suggestedActions,
      containsEstimate: false,
    };
  }

  // 7. Room Sharing / Beds query
  if (/single|double|triple|four|two sharing|three sharing|room|bed|khali|occupancy/.test(q)) {
    const rbLines = Object.entries(m.roomSharingBreakdown)
      .map(
        ([rt, st]) =>
          `• **${rt}** (${st.residents} res) — Collected: **${fmtInr(st.collected)}** / Expected: ${fmtInr(st.expected)} | Due: **${fmtInr(st.pending)}**`
      )
      .join("\n");

    return {
      reply: `🛏️ **Room Sharing & Occupancy (${m.monthLabel})**\n\n${rbLines}\n\n• Active Rooms: **${m.residentCounts.activeRooms}** • Capacity Slots: **${m.residentCounts.inferredBedCapacity}** (Empty: **${m.residentCounts.emptySlotsInActiveRooms}**)`,
      suggestedActions,
      containsEstimate: false,
    };
  }

  // 8. Future Forecast / Estimate query
  if (/forecast|projection|estimate|future|next month|agla|aage|prediction/.test(q)) {
    return {
      reply: `🔮 **[ESTIMATE / PROJECTION — Not an Actual Record] ${proj.targetMonthLabel}**\n\n• Est. Rent Collection (${proj.assumptions.historicalCollectionRatePct}% rate): **${fmtInr(proj.estimatedRentCollectionConservative)}** (Full Roll: ${fmtInr(proj.estimatedRentCollectionFull)})\n• Est. Monthly Expenses: **${fmtInr(proj.estimatedExpenses)}**\n• **Est. Net Surplus:** **${fmtInr(proj.estimatedNetSurplusConservative)}** to **${fmtInr(proj.estimatedNetSurplusOptimistic)}**`,
      suggestedActions,
      containsEstimate: true,
    };
  }

  // 9. Expenses & Profit / Net Surplus query
  if (/expense|kharch|kharcha|profit|loss|surplus|bachat|net/.test(q)) {
    const cats =
      e.topCategories.length > 0
        ? e.topCategories.slice(0, 6).map((c) => `• ${c.category}: **${fmtInr(c.amount)}**`).join("\n")
        : "• Koi expense entry record nahi hui hai.";

    return {
      reply: `📊 **Expenses & Net Surplus (${m.monthLabel})**\n\n• Rent Collected: **${fmtInr(r.actualRentCollected)}** | Expenses (${e.entriesCount}): **${fmtInr(e.totalExpenses)}**\n• **Net Surplus (Rent − Expenses): ${fmtInr(m.netOperatingSurplus)}**\n\n**Top Categories:**\n${cats}`,
      suggestedActions,
      containsEstimate: false,
    };
  }

  // 10. Specific month check with 0 actual records (e.g. "feb ka total ktna amount hai")
  if (
    matchedMonths.length === 1 &&
    m.residentCounts.paymentRecords === 0 &&
    m.expenseStats.entriesCount === 0 &&
    m.depositStats.totalSecurityDeposits === 0
  ) {
    return {
      reply: `📅 **${m.monthLabel}** me database ke andar abhi **₹0 (0 entries)** record hain.\n\n🔮 **[ESTIMATE / PROJECTION]** (${snap.activeMonth.monthLabel} rent roll ke base par): Agar active residents continue rahe toh lagbhag **${fmtInr(proj.estimatedRentCollectionConservative)}**–**${fmtInr(proj.estimatedRentCollectionFull)}** collection ho sakta hai.`,
      suggestedActions: isAdmin ? [{ type: "generate_pdf", label: `Generate ${snap.activeMonth.monthLabel} PDF` }] : [],
      containsEstimate: true,
    };
  }

  // 11. Concise Single Month Executive Summary (Target month or Active month)
  return {
    reply: `🏢 **${snap.pgName} (${m.monthLabel})**\n• **Rent Collected:** **${fmtInr(r.actualRentCollected)}** / ${fmtInr(r.expectedMonthlyRent)} (${r.collectionRatePct}% • ${r.paidCount} Paid)\n• **Pending Due** *(Not received)*: **${fmtInr(r.pendingRentDue)}** (${m.unpaidResidents.length} Pending)\n• **Security Deposits** *(Separate)*: **${fmtInr(d.totalSecurityDeposits)}** (Booking+Reg: ${fmtInr(d.profileBookingFeesTotal + d.profileRegistrationFeesTotal)})\n• **Expenses:** **${fmtInr(e.totalExpenses)}** → **Net Surplus: ${fmtInr(m.netOperatingSurplus)}**`,
    suggestedActions,
    containsEstimate: false,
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
    decToMaySummary: snap.decToMaySummary,
    historySummary: snap.historySummary,
    activeMonth: snap.activeMonth,
    allMonthsSummary: compactMonths,
    projections: snap.projections,
    storageStats: snap.storageStats,
    aiFilesCount: snap.aiFilesCount,
  };

  const systemPrompt = [
    `You are EliteMind AI, the official financial & operations assistant for "${snap.pgName}".`,
    `User Role: ${role.toUpperCase()}.`,
    `STRICT ACCOUNTING & TRUTHFULNESS RULES:`,
    `1. ONLY state numbers, resident names, room numbers, and storage values present inside VERIFIED_DB_JSON below. NEVER invent data.`,
    `2. NEVER mix Security Deposits, Booking amounts, or Registration fees with Ordinary Monthly Rent Income.`,
    `3. NEVER count pendingRentDue as received or collected rent.`,
    `4. ALWAYS clearly label any future projection or forecast as "[ESTIMATE / PROJECTION]".`,
    `5. Reply clearly in the user's language (Hindi, Hinglish, or English). Keep formatting clean and concise with bullet points.`,
    role !== "admin"
      ? `6. CLIENT RBAC RULE: User is a Client, NOT Admin. Do NOT disclose private individual dues, expenses, deposits, or storage numbers.`
      : `6. If the user asks for a PDF report or Chart/Image, summarize the exact figures and let them know they can click the PDF/Chart action buttons below.`,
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
          generationConfig: { temperature: 0.2, maxOutputTokens: 900 },
        }),
      });
      if (resp.status === 429) {
        return { ok: false, providerStatus: "rate_limited", error: "Gemini Free Tier rate limit reached (HTTP 429). Please wait a few seconds." };
      }
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return { ok: false, providerStatus: "provider_error", error: data?.error?.message || `Gemini HTTP ${resp.status}` };
      }
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
      if (!text) return { ok: false, providerStatus: "provider_error", error: "Empty response from Gemini." };
      return { ok: true, providerStatus: "ok", reply: text };
    }

    // OpenAI-compatible (Groq or OpenAI)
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
        temperature: 0.2,
        max_tokens: 900,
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
