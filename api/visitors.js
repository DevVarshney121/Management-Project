const crypto = require("node:crypto");
const { getQuery, readJsonBody, sendJson } = require("../lib/http");
const { cleanPhoneNumber, requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");

const DEFAULT_FORM_URL = "https://forms.gle/sQusQkz8KfgMtGpJ9";
const ALLOWED_STATUS = new Set(["New", "Contacted", "Visited", "Converted", "Closed"]);
const ROOM_OPTIONS = ["One sharing", "Two sharing", "Three sharing", "Four sharing"];
const REFERRAL_OPTIONS = ["Friend/Reference", "Google Map", "Instagram", "Google"];

function clampBillingMonth(rawMonth, fallback = "2026-12") {
  const m = String(rawMonth || "").trim();
  if (/^\d{4}-\d{2}$/.test(m)) return m;
  return fallback;
}

function monthFromTimestamp(tsRaw) {
  const d = tsRaw ? new Date(tsRaw) : new Date();
  if (Number.isNaN(d.getTime())) return "2026-12";
  const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  if (ym < "2026-12") return "2026-12";
  if (ym > "2027-12") return "2027-12";
  return ym;
}

function timingSafeMatch(expected, provided) {
  const a = Buffer.from(String(expected || ""), "utf8");
  const b = Buffer.from(String(provided || ""), "utf8");
  if (!a.length || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function normalizeRoomChoice(raw) {
  const s = String(raw || "").trim();
  if (!s) return "Two sharing";
  const low = s.toLowerCase();
  if (low.includes("one") || low === "1" || low.includes("single")) return "One sharing";
  if (low.includes("two") || low === "2" || low.includes("double")) return "Two sharing";
  if (low.includes("three") || low === "3" || low.includes("triple")) return "Three sharing";
  if (low.includes("four") || low === "4") return "Four sharing";
  return s.slice(0, 60);
}

function normalizeReferralSource(raw) {
  const s = String(raw || "").trim();
  if (!s) return "Google";
  const low = s.toLowerCase();
  if (low.includes("friend") || low.includes("ref")) return "Friend/Reference";
  if (low.includes("map")) return "Google Map";
  if (low.includes("insta")) return "Instagram";
  if (low.includes("google")) return "Google";
  return s.slice(0, 60);
}

function extractFieldFromNamedValues(namedValues, candidates) {
  if (!namedValues || typeof namedValues !== "object") return "";
  for (const [k, v] of Object.entries(namedValues)) {
    const kl = String(k || "").trim().toLowerCase();
    if (candidates.some((c) => kl === c || kl.includes(c))) {
      if (Array.isArray(v)) return String(v[0] || "").trim();
      return String(v || "").trim();
    }
  }
  return "";
}

function parseFormSubmissionPayload(body) {
  const nv = body?.namedValues && typeof body.namedValues === "object" ? body.namedValues : null;
  const fullName = String(
    body.full_name ||
      body.fullName ||
      body["Full Name"] ||
      extractFieldFromNamedValues(nv, ["full name", "name", "visitor name"]) ||
      ""
  ).trim();

  const rawMobile = String(
    body.mobile_number ||
      body.mobileNumber ||
      body["Mobile Number"] ||
      body["Mobile Number "] ||
      extractFieldFromNamedValues(nv, ["mobile", "phone", "whatsapp", "contact"]) ||
      ""
  ).trim();

  const roomRequired = normalizeRoomChoice(
    body.room_required ||
      body.roomRequired ||
      body["Room Required"] ||
      extractFieldFromNamedValues(nv, ["room required", "room", "sharing"]) ||
      "Two sharing"
  );

  const referralSource = normalizeReferralSource(
    body.referral_source ||
      body.referralSource ||
      body["How did you hear about us"] ||
      extractFieldFromNamedValues(nv, ["how did you hear", "referral", "source", "hear about"]) ||
      "Google"
  );

  const visitTsRaw =
    body.visit_timestamp ||
    body.timestamp ||
    body.Timestamp ||
    extractFieldFromNamedValues(nv, ["timestamp"]) ||
    new Date().toISOString();
  const parsedTs = new Date(visitTsRaw);
  const visitTimestamp = Number.isNaN(parsedTs.getTime()) ? new Date().toISOString() : parsedTs.toISOString();

  const billingMonth = clampBillingMonth(
    body.billing_month || monthFromTimestamp(visitTimestamp),
    "2026-12"
  );

  const mobile = cleanPhoneNumber(rawMobile) || rawMobile.slice(0, 20);
  const responseId = String(body.response_id || body.responseId || "").trim();
  const externalKey = responseId
    ? `gform_${responseId}`
    : `gf_${crypto
        .createHash("sha256")
        .update(`${fullName.toLowerCase()}|${mobile}|${visitTimestamp.slice(0, 16)}`)
        .digest("hex")
        .slice(0, 24)}`;

  return {
    full_name: fullName,
    mobile_number: mobile,
    room_required: roomRequired,
    referral_source: referralSource,
    visit_timestamp: visitTimestamp,
    billing_month: billingMonth,
    external_key: externalKey,
    notes: String(body.notes || "").trim().slice(0, 500),
  };
}

function parseCsvRows(csvText) {
  const rows = [];
  let row = [];
  let cur = "";
  let inQuotes = false;
  const s = String(csvText || "");
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    const next = s[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && next === "\n") i += 1;
      row.push(cur);
      if (row.some((c) => String(c || "").trim() !== "")) {
        rows.push(row);
      }
      row = [];
      cur = "";
    } else {
      cur += ch;
    }
  }
  row.push(cur);
  if (row.some((c) => String(c || "").trim() !== "")) {
    rows.push(row);
  }
  return rows;
}

function buildAppsScriptTemplate(webhookUrl) {
  return `/**
 * Google Form Live Sync for "The Elight Stay - Visitor Form"
 * Paste into Google Form -> 3 dots -> Script editor (OR linked Response Sheet -> Extensions -> Apps Script)
 * Trigger: From form/spreadsheet -> On form submit -> Run "onVisitorFormSubmit"
 */
function onVisitorFormSubmit(e) {
  var webhookUrl = "${webhookUrl}";
  var named = (e && e.namedValues) ? e.namedValues : {};
  var formResp = (e && e.response && e.response.getItemResponses) ? e.response : null;

  var payload = {
    source: "google_form",
    response_id: formResp ? String(formResp.getId()) : "",
    timestamp: new Date().toISOString(),
    namedValues: named
  };

  if (formResp) {
    var items = formResp.getItemResponses();
    for (var i = 0; i < items.length; i++) {
      var title = String(items[i].getItem().getTitle() || "").trim();
      var ans = items[i].getResponse();
      payload.namedValues[title] = Array.isArray(ans) ? ans : [String(ans || "")];
    }
  }

  UrlFetchApp.fetch(webhookUrl, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
}`;
}

function getBaseOrigin(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host || "management-project-gold.vercel.app";
  const proto = req.headers["x-forwarded-proto"] || (String(host).includes("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * /api/visitors
 * GET    -> Visitors list & breakdowns + (Admin only) webhook/sheet sync setup
 * POST   -> External Google Form webhook (token-authenticated) OR Admin manual add / CSV sync
 * PATCH  -> Admin updates status/notes/favorite or converts visitor into active PG profile
 * DELETE -> Admin removes visitor record
 */
module.exports = async function handler(req, res) {
  try {
    const query = getQuery(req);

    // -------------------------------------------------------------------------
    // POST /api/visitors (Check Webhook Token first so Google Form triggers work
    // seamlessly without browser cookies, else require Admin cookie session)
    // -------------------------------------------------------------------------
    if (req.method === "POST") {
      const body = await readJsonBody(req);
      const tokenCandidate =
        req.headers["x-visitor-token"] ||
        query.get("token") ||
        body.webhookToken ||
        "";

      const isWebhookAttempt = Boolean(tokenCandidate) || body.source === "google_form";

      if (isWebhookAttempt && tokenCandidate) {
        const { supabase, userId } = await signInStatelessAdmin();
        const { data: settings, error: setErr } = await supabase
          .from("mgmt_settings")
          .select("visitor_webhook_secret, pg_name")
          .eq("owner_id", userId)
          .maybeSingle();

        if (setErr) return sendJson(res, 500, { error: setErr.message });
        if (!settings?.visitor_webhook_secret || !timingSafeMatch(settings.visitor_webhook_secret, tokenCandidate)) {
          return sendJson(res, 401, { error: "Invalid Visitor Form webhook token." });
        }

        const parsed = parseFormSubmissionPayload(body);
        if (!parsed.full_name) {
          return sendJson(res, 400, { error: "Visitor Full Name is required in Google Form payload." });
        }

        const { data: existing } = await supabase
          .from("mgmt_visitors")
          .select("*")
          .eq("owner_id", userId)
          .eq("external_key", parsed.external_key)
          .maybeSingle();

        if (existing) {
          return sendJson(res, 200, { ok: true, duplicate: true, visitor: existing });
        }

        const { data: inserted, error: insErr } = await supabase
          .from("mgmt_visitors")
          .insert({
            owner_id: userId,
            billing_month: parsed.billing_month,
            visit_timestamp: parsed.visit_timestamp,
            full_name: parsed.full_name,
            mobile_number: parsed.mobile_number,
            room_required: parsed.room_required,
            referral_source: parsed.referral_source,
            visit_status: "New",
            source: "google_form",
            external_key: parsed.external_key,
            notes: parsed.notes,
            raw_payload: body.namedValues || body || {},
          })
          .select("*")
          .single();

        if (insErr) return sendJson(res, 500, { error: insErr.message });

        await supabase.from("mgmt_notifications").insert({
          owner_id: userId,
          billing_month: parsed.billing_month,
          title: `New Google Form Visitor: ${parsed.full_name}`,
          message: `Room: ${parsed.room_required} • Source: ${parsed.referral_source} • Mobile: ${parsed.mobile_number || "N/A"}`,
          category: "system",
          is_read: false,
        });

        return sendJson(res, 201, { ok: true, visitor: inserted });
      }

      // Otherwise require Admin session
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const { supabase, userId } = await signInStatelessAdmin();

      // Action 1: Regenerate Webhook Secret
      if (body.action === "regenerate_token") {
        const newSecret = crypto.randomBytes(24).toString("hex");
        const { error: updErr } = await supabase
          .from("mgmt_settings")
          .update({ visitor_webhook_secret: newSecret, updated_at: new Date().toISOString() })
          .eq("owner_id", userId);
        if (updErr) return sendJson(res, 500, { error: updErr.message });
        const webhookUrl = `${getBaseOrigin(req)}/api/visitors?token=${encodeURIComponent(newSecret)}`;
        return sendJson(res, 200, {
          ok: true,
          webhookUrl,
          appsScriptCode: buildAppsScriptTemplate(webhookUrl),
        });
      }

      // Action 2: Save / Pull Google Sheet CSV URL
      if (body.action === "sync_sheet_csv") {
        const csvUrlInput = String(body.csv_url || "").trim();
        const { data: cfg } = await supabase
          .from("mgmt_settings")
          .select("visitor_sheet_csv_url")
          .eq("owner_id", userId)
          .maybeSingle();

        const csvUrl = csvUrlInput || String(cfg?.visitor_sheet_csv_url || "").trim();
        if (!csvUrl || !/^https:\/\//i.test(csvUrl)) {
          return sendJson(res, 400, { error: "Please provide a valid published Google Sheet CSV URL starting with https://" });
        }

        if (csvUrlInput && csvUrlInput !== cfg?.visitor_sheet_csv_url) {
          await supabase
            .from("mgmt_settings")
            .update({ visitor_sheet_csv_url: csvUrlInput, updated_at: new Date().toISOString() })
            .eq("owner_id", userId);
        }

        const csvResp = await fetch(csvUrl);
        if (!csvResp.ok) {
          return sendJson(res, 400, { error: `Failed to fetch Google Sheet CSV (HTTP ${csvResp.status}). Make sure the Sheet is published or set to "Anyone with link -> Viewer".` });
        }
        const csvText = await csvResp.text();
        if (csvText.trim().startsWith("<!DOCTYPE") || csvText.trim().startsWith("<html")) {
          return sendJson(res, 400, { error: "URL returned an HTML page instead of CSV. Use File -> Share -> Publish to web -> CSV format." });
        }

        const matrix = parseCsvRows(csvText);
        if (matrix.length < 2) {
          return sendJson(res, 200, { ok: true, imported: 0, skipped: 0, message: "No visitor rows found in Sheet yet." });
        }

        const headers = matrix[0].map((h) => String(h || "").trim().toLowerCase());
        const findCol = (pats) => headers.findIndex((h) => pats.some((p) => h === p || h.includes(p)));
        const tsIdx = findCol(["timestamp", "date"]);
        const nameIdx = findCol(["full name", "name"]);
        const mobIdx = findCol(["mobile", "phone", "number"]);
        const roomIdx = findCol(["room required", "room", "sharing"]);
        const refIdx = findCol(["how did you hear", "hear about", "source", "referral"]);

        if (nameIdx === -1) {
          return sendJson(res, 400, { error: "Could not find a 'Full Name' column in Google Sheet CSV." });
        }

        const rowsToInsert = [];
        for (let r = 1; r < matrix.length; r += 1) {
          const line = matrix[r];
          const fullName = String(line[nameIdx] || "").trim();
          if (!fullName) continue;
          const tsRaw = tsIdx >= 0 ? String(line[tsIdx] || "").trim() : "";
          const parsedTs = tsRaw ? new Date(tsRaw) : new Date();
          const visitTimestamp = Number.isNaN(parsedTs.getTime()) ? new Date().toISOString() : parsedTs.toISOString();
          const mobileRaw = mobIdx >= 0 ? String(line[mobIdx] || "").trim() : "";
          const mobile = cleanPhoneNumber(mobileRaw) || mobileRaw.slice(0, 20);
          const roomRequired = normalizeRoomChoice(roomIdx >= 0 ? line[roomIdx] : "Two sharing");
          const referralSource = normalizeReferralSource(refIdx >= 0 ? line[refIdx] : "Google");
          const billingMonth = monthFromTimestamp(visitTimestamp);
          const externalKey = `gsheet_${crypto
            .createHash("sha256")
            .update(`${fullName.toLowerCase()}|${mobile}|${tsRaw || r}`)
            .digest("hex")
            .slice(0, 24)}`;

          rowsToInsert.push({
            owner_id: userId,
            billing_month: billingMonth,
            visit_timestamp: visitTimestamp,
            full_name: fullName,
            mobile_number: mobile,
            room_required: roomRequired,
            referral_source: referralSource,
            visit_status: "New",
            source: "google_sheet",
            external_key: externalKey,
            notes: "",
            raw_payload: { csv_row: line },
          });
        }

        if (rowsToInsert.length === 0) {
          return sendJson(res, 200, { ok: true, imported: 0, skipped: 0 });
        }

        const { data: existingRows } = await supabase
          .from("mgmt_visitors")
          .select("external_key")
          .eq("owner_id", userId)
          .in("external_key", rowsToInsert.map((x) => x.external_key));

        const existingSet = new Set((existingRows || []).map((x) => x.external_key));
        const fresh = rowsToInsert.filter((x) => !existingSet.has(x.external_key));

        if (fresh.length > 0) {
          const { error: batchErr } = await supabase.from("mgmt_visitors").insert(fresh);
          if (batchErr) return sendJson(res, 500, { error: batchErr.message });

          await supabase.from("mgmt_notifications").insert({
            owner_id: userId,
            billing_month: fresh[0].billing_month,
            title: `Synced ${fresh.length} Visitor${fresh.length === 1 ? "" : "s"} from Google Sheet`,
            message: fresh.slice(0, 3).map((x) => `${x.full_name} (${x.room_required})`).join(", "),
            category: "system",
            is_read: false,
          });
        }

        return sendJson(res, 200, {
          ok: true,
          imported: fresh.length,
          skipped: rowsToInsert.length - fresh.length,
        });
      }

      // Action 3: Admin Manual Add / Test Lead Entry
      const fullName = String(body.full_name || "").trim();
      if (!fullName) {
        return sendJson(res, 400, { error: "Visitor Full Name is required." });
      }
      const mobile = cleanPhoneNumber(body.mobile_number || "") || String(body.mobile_number || "").trim().slice(0, 20);
      const roomRequired = normalizeRoomChoice(body.room_required || "Two sharing");
      const referralSource = normalizeReferralSource(body.referral_source || "Google");
      const visitStatus = ALLOWED_STATUS.has(body.visit_status) ? body.visit_status : "New";
      const billingMonth = clampBillingMonth(body.billing_month, "2026-12");

      const { data: created, error: createErr } = await supabase
        .from("mgmt_visitors")
        .insert({
          owner_id: userId,
          billing_month: billingMonth,
          visit_timestamp: body.visit_timestamp || new Date().toISOString(),
          full_name: fullName,
          mobile_number: mobile,
          room_required: roomRequired,
          referral_source: referralSource,
          visit_status: visitStatus,
          source: "manual",
          notes: String(body.notes || "").trim().slice(0, 500),
          is_favorite: Boolean(body.is_favorite),
        })
        .select("*")
        .single();

      if (createErr) return sendJson(res, 500, { error: createErr.message });

      await supabase.from("mgmt_notifications").insert({
        owner_id: userId,
        billing_month: billingMonth,
        title: `Visitor Added: ${fullName}`,
        message: `${roomRequired} • ${referralSource} • ${mobile || "No Phone"}`,
        category: "system",
        is_read: false,
      });

      return sendJson(res, 201, { ok: true, visitor: created });
    }

    // All non-webhook methods require authenticated session
    const session = requireAuth(req, res);
    if (!session) return;
    const { supabase, userId } = await signInStatelessAdmin();

    // -------------------------------------------------------------------------
    // GET /api/visitors?month=2026-12 (or month=all)
    // -------------------------------------------------------------------------
    if (req.method === "GET") {
      const requestedMonth = String(query.get("month") || "2026-12").trim();
      const monthFilter = requestedMonth === "all" ? "all" : clampBillingMonth(requestedMonth, "2026-12");

      let listQuery = supabase
        .from("mgmt_visitors")
        .select("*")
        .eq("owner_id", userId)
        .order("visit_timestamp", { ascending: false })
        .order("id", { ascending: false });

      if (monthFilter !== "all") {
        listQuery = listQuery.eq("billing_month", monthFilter);
      }

      const [listRes, allCountsRes, settingsRes] = await Promise.all([
        listQuery,
        supabase
          .from("mgmt_visitors")
          .select("billing_month, room_required, referral_source, visit_status")
          .eq("owner_id", userId),
        session.role === "admin"
          ? supabase
              .from("mgmt_settings")
              .select("visitor_webhook_secret, visitor_sheet_csv_url, visitor_form_url")
              .eq("owner_id", userId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);

      const err = listRes.error || allCountsRes.error || settingsRes.error;
      if (err) return sendJson(res, 500, { error: err.message });

      const visitors = listRes.data || [];
      const allRows = allCountsRes.data || [];

      const byRoom = Object.fromEntries(ROOM_OPTIONS.map((r) => [r, 0]));
      const byReferral = Object.fromEntries(REFERRAL_OPTIONS.map((r) => [r, 0]));
      const byStatus = { New: 0, Contacted: 0, Visited: 0, Converted: 0, Closed: 0 };

      for (const v of visitors) {
        const rm = ROOM_OPTIONS.includes(v.room_required) ? v.room_required : normalizeRoomChoice(v.room_required);
        byRoom[rm] = (byRoom[rm] || 0) + 1;
        const rf = REFERRAL_OPTIONS.includes(v.referral_source) ? v.referral_source : normalizeReferralSource(v.referral_source);
        byReferral[rf] = (byReferral[rf] || 0) + 1;
        byStatus[v.visit_status || "New"] = (byStatus[v.visit_status || "New"] || 0) + 1;
      }

      let setupInfo = null;
      if (session.role === "admin") {
        let secret = String(settingsRes.data?.visitor_webhook_secret || "");
        if (!secret) {
          secret = crypto.randomBytes(24).toString("hex");
          await supabase
            .from("mgmt_settings")
            .update({ visitor_webhook_secret: secret })
            .eq("owner_id", userId);
        }
        const webhookUrl = `${getBaseOrigin(req)}/api/visitors?token=${encodeURIComponent(secret)}`;
        setupInfo = {
          formUrl: settingsRes.data?.visitor_form_url || DEFAULT_FORM_URL,
          sheetCsvUrl: settingsRes.data?.visitor_sheet_csv_url || "",
          webhookUrl,
          appsScriptCode: buildAppsScriptTemplate(webhookUrl),
        };
      }

      return sendJson(res, 200, {
        ok: true,
        month: monthFilter,
        formUrl: DEFAULT_FORM_URL,
        visitors,
        totalAllMonths: allRows.length,
        summary: {
          total: visitors.length,
          byRoom,
          byReferral,
          byStatus,
        },
        setupInfo,
      });
    }

    // -------------------------------------------------------------------------
    // PATCH /api/visitors (Admin Only)
    // -------------------------------------------------------------------------
    if (req.method === "PATCH") {
      if (session.role !== "admin") {
        return sendJson(res, 403, { error: "Admin access required." });
      }
      const body = await readJsonBody(req);
      const id = Number(body.id);
      if (!id) return sendJson(res, 400, { error: "Valid visitor id is required." });

      const { data: visitor, error: fetchErr } = await supabase
        .from("mgmt_visitors")
        .select("*")
        .eq("owner_id", userId)
        .eq("id", id)
        .maybeSingle();

      if (fetchErr || !visitor) {
        return sendJson(res, 404, { error: "Visitor record not found." });
      }

      if (body.action === "convert_to_profile") {
        if (visitor.converted_profile_id) {
          return sendJson(res, 200, {
            ok: true,
            alreadyConverted: true,
            visitor,
            profileId: visitor.converted_profile_id,
          });
        }

        const billingMonth = clampBillingMonth(body.billing_month || visitor.billing_month, "2026-12");
        const { data: profile, error: profErr } = await supabase
          .from("mgmt_profiles")
          .insert({
            owner_id: userId,
            billing_month: billingMonth,
            form_timestamp: new Date().toISOString(),
            resident_type: body.resident_type === "Employee" ? "Employee" : "Student",
            full_name: visitor.full_name,
            mobile_number: visitor.mobile_number,
            room_number: String(body.room_number || "").trim(),
            room_type: visitor.room_required || "Two sharing",
            monthly_rent: Math.max(0, Number(body.monthly_rent || 0)),
            notes: `Converted from Visitor Enquiry (${visitor.referral_source})`,
            is_active: true,
          })
          .select("*")
          .single();

        if (profErr) return sendJson(res, 500, { error: profErr.message });

        const { data: updatedVisitor, error: updErr } = await supabase
          .from("mgmt_visitors")
          .update({
            visit_status: "Converted",
            converted_profile_id: profile.id,
            updated_at: new Date().toISOString(),
          })
          .eq("owner_id", userId)
          .eq("id", id)
          .select("*")
          .single();

        if (updErr) return sendJson(res, 500, { error: updErr.message });

        await supabase.from("mgmt_notifications").insert({
          owner_id: userId,
          billing_month: billingMonth,
          title: `Visitor Converted to Resident: ${visitor.full_name}`,
          message: `Added to ${billingMonth} Profiles (${visitor.room_required})`,
          category: "system",
          is_read: false,
        });

        return sendJson(res, 200, { ok: true, visitor: updatedVisitor, profile });
      }

      const updates = { updated_at: new Date().toISOString() };
      if (body.full_name !== undefined && String(body.full_name).trim()) {
        updates.full_name = String(body.full_name).trim();
      }
      if (body.mobile_number !== undefined) {
        updates.mobile_number = cleanPhoneNumber(body.mobile_number) || String(body.mobile_number || "").trim().slice(0, 20);
      }
      if (body.room_required !== undefined) {
        updates.room_required = normalizeRoomChoice(body.room_required);
      }
      if (body.referral_source !== undefined) {
        updates.referral_source = normalizeReferralSource(body.referral_source);
      }
      if (body.visit_status !== undefined && ALLOWED_STATUS.has(body.visit_status)) {
        updates.visit_status = body.visit_status;
      }
      if (body.billing_month !== undefined) {
        updates.billing_month = clampBillingMonth(body.billing_month, visitor.billing_month);
      }
      if (body.notes !== undefined) {
        updates.notes = String(body.notes || "").trim().slice(0, 500);
      }
      if (typeof body.is_favorite === "boolean") {
        updates.is_favorite = body.is_favorite;
      }

      const { data: updated, error: updErr } = await supabase
        .from("mgmt_visitors")
        .update(updates)
        .eq("owner_id", userId)
        .eq("id", id)
        .select("*")
        .single();

      if (updErr) return sendJson(res, 500, { error: updErr.message });
      return sendJson(res, 200, { ok: true, visitor: updated });
    }

    // -------------------------------------------------------------------------
    // DELETE /api/visitors?id=... (Admin Only)
    // -------------------------------------------------------------------------
    if (req.method === "DELETE") {
      if (session.role !== "admin") {
        return sendJson(res, 403, { error: "Admin access required." });
      }
      const id = Number(query.get("id"));
      if (!id) return sendJson(res, 400, { error: "Valid visitor id is required." });

      const { error: delErr } = await supabase
        .from("mgmt_visitors")
        .delete()
        .eq("owner_id", userId)
        .eq("id", id);

      if (delErr) return sendJson(res, 500, { error: delErr.message });
      return sendJson(res, 200, { ok: true, deletedId: id });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Visitor API failure." });
  }
};
