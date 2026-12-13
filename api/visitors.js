const crypto = require("node:crypto");
const { getQuery, readJsonBody, sendJson } = require("../lib/http");
const { cleanPhoneNumber, requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");

const DEFAULT_FORM_URL = "https://forms.gle/sQusQkz8KfgMtGpJ9";
const DEFAULT_SHEET_EXPORT_URL =
  "https://docs.google.com/spreadsheets/d/1rfsn0opAu7LOUx29jpGI5nxiA8zqXt3L7fSLST2tiBY/export?format=csv&gid=1487696435";
const ALLOWED_STATUS = new Set(["New", "Contacted", "Visited", "Converted", "Closed"]);
const ROOM_OPTIONS = ["One sharing", "Two sharing", "Three sharing", "Four sharing"];
const REFERRAL_OPTIONS = ["Friend/Reference", "Google Map", "Instagram", "Google"];

function clampBillingMonth(rawMonth, fallback = "2026-12") {
  const m = String(rawMonth || "").trim();
  if (/^\d{4}-\d{2}$/.test(m)) return m;
  return fallback;
}

function nextMonotonicTimestamp(prevIso) {
  const prevMs = prevIso ? new Date(prevIso).getTime() : 0;
  const nowMs = Date.now();
  const safeMs = Number.isNaN(prevMs) ? nowMs : Math.max(nowMs, prevMs + 5);
  return new Date(safeMs).toISOString();
}

function monthFromTimestamp(tsRaw) {
  const d = tsRaw ? new Date(tsRaw) : new Date();
  if (Number.isNaN(d.getTime())) return "2026-12";
  // Derive month strictly in IST (+05:30) without clamping so Nov 2026, Jan 2027, Mar 2027, etc. match exact submission month
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function parseSheetTimestampToIso(tsRaw) {
  const raw = String(tsRaw || "").trim();
  if (!raw) return new Date().toISOString();
  // Match Google Forms M/D/YYYY H:MM:SS or D/M/YYYY H:MM:SS
  const mdy = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (mdy) {
    let [, mm, dd, yyyy, hh = "0", mi = "0", ss = "0"] = mdy;
    if (Number(mm) > 12 && Number(dd) <= 12) {
      const tmp = mm;
      mm = dd;
      dd = tmp;
    }
    const isoLocal = `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}T${hh.padStart(2, "0")}:${mi.padStart(2, "0")}:${ss.padStart(2, "0")}+05:30`;
    const parsed = new Date(isoLocal);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  const fallback = new Date(raw);
  return Number.isNaN(fallback.getTime()) ? new Date().toISOString() : fallback.toISOString();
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

function inferStatusFromResponse(discussion, response) {
  const combined = `${discussion || ""} ${response || ""}`.toLowerCase();
  if (!combined.trim()) return "New";
  if (
    combined.includes("already shifted") ||
    combined.includes("taken the") ||
    combined.includes("other pg") ||
    combined.includes("not interested") ||
    combined.includes("cancelled")
  ) {
    return "Closed";
  }
  if (combined.includes("booked") || combined.includes("confirmed") || combined.includes("joined")) {
    return "Converted";
  }
  if (combined.includes("visited")) {
    return "Visited";
  }
  if (combined.includes("waiting for response") || combined.includes("shared all details") || combined.includes("called")) {
    return "Contacted";
  }
  return "New";
}

function formatVisitorNotes(discussion, response, fallbackNotes = "") {
  const parts = [];
  if (discussion && String(discussion).trim()) parts.push(`Discussion: ${String(discussion).trim()}`);
  if (response && String(response).trim()) parts.push(`Response: ${String(response).trim()}`);
  if (!parts.length && fallbackNotes) parts.push(String(fallbackNotes).trim());
  return parts.join(" • ").slice(0, 500);
}

function extractDiscussionAndResponse(row) {
  const raw = row?.raw_payload && typeof row.raw_payload === "object" ? row.raw_payload : {};
  let discussion = String(raw.discussionNotes ?? raw["Discussion Notes"] ?? "").trim();
  let response = String(raw.visitorResponse ?? raw["Visitor Response"] ?? "").trim();
  const noteStr = String(row?.notes || "").trim();
  if (!discussion && !response && noteStr) {
    if (/Discussion:|Response:/i.test(noteStr)) {
      const dm = noteStr.match(/Discussion:\s*(.*?)(?:\s*•\s*Response:|$)/i);
      const rm = noteStr.match(/Response:\s*(.*)$/i);
      discussion = dm ? String(dm[1] || "").trim() : "";
      response = rm ? String(rm[1] || "").trim() : "";
    } else {
      discussion = noteStr;
    }
  }
  return { discussion_notes: discussion, visitor_response: response };
}

function withVisitorFields(row) {
  if (!row || typeof row !== "object") return row;
  const { discussion_notes, visitor_response } = extractDiscussionAndResponse(row);
  return {
    ...row,
    discussion_notes,
    visitor_response,
  };
}

function dedupeSignature(fullName, mobile) {
  const name = String(fullName || "").trim().toLowerCase().replace(/\s+/g, " ");
  const digits = String(mobile || "").replace(/\D+/g, "").slice(-10);
  return `${name}|${digits}`;
}

function normalizeGoogleSheetCsvUrl(rawUrl) {
  const uStr = String(rawUrl || "").trim();
  if (!uStr) return "";
  try {
    const u = new URL(uStr);
    if (!u.hostname.includes("docs.google.com")) return uStr;
    if (u.pathname.includes("/pub")) {
      u.searchParams.set("output", "csv");
      return u.toString();
    }
    const idMatch = u.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    if (!idMatch) return uStr;
    const sheetId = idMatch[1];
    let gid = u.searchParams.get("gid") || "";
    if (!gid && u.hash) {
      const hm = u.hash.match(/gid=(\d+)/);
      if (hm) gid = hm[1];
    }
    const out = new URL(`https://docs.google.com/spreadsheets/d/${sheetId}/export`);
    out.searchParams.set("format", "csv");
    if (gid) out.searchParams.set("gid", gid);
    const rk = u.searchParams.get("resourcekey");
    if (rk) out.searchParams.set("resourcekey", rk);
    return out.toString();
  } catch {
    return uStr;
  }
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

  const discussion = String(
    body.discussion_notes ||
      body["Discussion Notes"] ||
      extractFieldFromNamedValues(nv, ["discussion"]) ||
      ""
  ).trim();
  const response = String(
    body.visitor_response ||
      body["Visitor Response"] ||
      extractFieldFromNamedValues(nv, ["visitor response", "response"]) ||
      ""
  ).trim();

  const visitTsRaw =
    extractFieldFromNamedValues(nv, ["timestamp"]) ||
    body.visit_timestamp ||
    body.timestamp ||
    body.Timestamp ||
    new Date().toISOString();
  const visitTimestamp = parseSheetTimestampToIso(visitTsRaw);

  const billingMonth = clampBillingMonth(
    body.billing_month || monthFromTimestamp(visitTimestamp),
    monthFromTimestamp(visitTimestamp)
  );

  const mobile = cleanPhoneNumber(rawMobile) || rawMobile.slice(0, 20);
  const responseId = String(body.response_id || body.responseId || "").trim();
  const externalKey = responseId
    ? `gform_${responseId}`
    : `gf_${crypto
        .createHash("sha256")
        .update(`${fullName.toLowerCase()}|${mobile.slice(-10)}`)
        .digest("hex")
        .slice(0, 24)}`;

  return {
    full_name: fullName,
    mobile_number: mobile,
    room_required: roomRequired,
    referral_source: referralSource,
    visit_status: inferStatusFromResponse(discussion, response),
    visit_timestamp: visitTimestamp,
    billing_month: billingMonth,
    external_key: externalKey,
    notes: formatVisitorNotes(discussion, response, body.notes),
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

async function syncVisitorSheetForOwner(supabase, userId, rawSheetUrl) {
  const csvUrl = normalizeGoogleSheetCsvUrl(rawSheetUrl);
  if (!csvUrl || !/^https:\/\//i.test(csvUrl)) {
    return { configured: false, ok: false, needsSharePermission: false, imported: 0, updated: 0, message: "" };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const csvResp = await fetch(csvUrl, { redirect: "follow", signal: controller.signal });
    clearTimeout(timer);

    if (csvResp.status === 401 || csvResp.status === 403) {
      return {
        configured: true,
        ok: false,
        needsSharePermission: true,
        imported: 0,
        updated: 0,
        message: "Google Sheet is currently Restricted (Private). Click Share -> 'Anyone with the link (Viewer)' once inside your Google Sheet so new entries auto-sync automatically.",
      };
    }

    const csvText = await csvResp.text();
    if (!csvResp.ok || csvText.trim().startsWith("<!DOCTYPE") || csvText.trim().startsWith("<html")) {
      return {
        configured: true,
        ok: false,
        needsSharePermission: true,
        imported: 0,
        updated: 0,
        message: "Google Sheet returned a sign-in page instead of CSV. Change Sheet Share setting to 'Anyone with the link -> Viewer' (or use Apps Script trigger).",
      };
    }

    const matrix = parseCsvRows(csvText);
    if (matrix.length < 2) {
      return { configured: true, ok: true, needsSharePermission: false, imported: 0, updated: 0, message: "Sheet connected (0 rows)." };
    }

    const headers = matrix[0].map((h) => String(h || "").trim().toLowerCase());
    const findCol = (pats) => headers.findIndex((h) => pats.some((p) => h === p || h.includes(p)));
    const tsIdx = findCol(["timestamp", "date"]);
    const nameIdx = findCol(["full name", "name"]);
    const mobIdx = findCol(["mobile", "phone", "number"]);
    const roomIdx = findCol(["room required", "room", "sharing"]);
    const refIdx = findCol(["how did you hear", "hear about", "source", "referral"]);
    const discIdx = findCol(["discussion", "discussion notes"]);
    const respIdx = findCol(["visitor response", "response"]);

    if (nameIdx === -1) {
      return {
        configured: true,
        ok: false,
        needsSharePermission: false,
        imported: 0,
        updated: 0,
        message: "Could not find a 'Full Name' column in Google Sheet CSV.",
      };
    }

    const { data: existingAll } = await supabase
      .from("mgmt_visitors")
      .select("id, full_name, mobile_number, external_key, is_deleted")
      .eq("owner_id", userId);

    const byExtKey = new Map();
    const bySig = new Map();
    for (const ex of existingAll || []) {
      if (ex.external_key) byExtKey.set(ex.external_key, ex);
      bySig.set(dedupeSignature(ex.full_name, ex.mobile_number), ex);
    }

    const freshRows = [];

    for (let r = 1; r < matrix.length; r += 1) {
      const line = matrix[r];
      const fullName = String(line[nameIdx] || "").trim();
      if (!fullName) continue;

      const tsRaw = tsIdx >= 0 ? String(line[tsIdx] || "").trim() : "";
      const visitTimestamp = parseSheetTimestampToIso(tsRaw);
      const mobileRaw = mobIdx >= 0 ? String(line[mobIdx] || "").trim() : "";
      const mobile = cleanPhoneNumber(mobileRaw) || mobileRaw.slice(0, 20);
      const roomRequired = normalizeRoomChoice(roomIdx >= 0 ? line[roomIdx] : "Two sharing");
      const referralSource = normalizeReferralSource(refIdx >= 0 ? line[refIdx] : "Google");
      const discussion = discIdx >= 0 ? String(line[discIdx] || "").trim() : "";
      const response = respIdx >= 0 ? String(line[respIdx] || "").trim() : "";
      const notes = formatVisitorNotes(discussion, response);
      const inferredStatus = inferStatusFromResponse(discussion, response);
      const billingMonth = monthFromTimestamp(visitTimestamp);
      const sig = dedupeSignature(fullName, mobile);
      const externalKey = `gsheet_${crypto.createHash("sha256").update(sig).digest("hex").slice(0, 24)}`;

      // One-way import: if already fetched (active OR Admin-deleted tombstone), never overwrite or re-import!
      const existing = byExtKey.get(externalKey) || bySig.get(sig);
      if (existing) {
        continue;
      }

      const newObj = {
        owner_id: userId,
        billing_month: billingMonth,
        visit_timestamp: visitTimestamp,
        full_name: fullName,
        mobile_number: mobile,
        room_required: roomRequired,
        referral_source: referralSource,
        visit_status: inferredStatus,
        source: "google_sheet",
        external_key: externalKey,
        notes,
        raw_payload: { discussionNotes: discussion, visitorResponse: response },
      };
      byExtKey.set(externalKey, newObj);
      bySig.set(sig, newObj);
      freshRows.push(newObj);
    }

    if (freshRows.length > 0) {
      const { error: batchErr } = await supabase.from("mgmt_visitors").insert(freshRows);
      if (batchErr) {
        return {
          configured: true,
          ok: false,
          needsSharePermission: false,
          imported: 0,
          updated: 0,
          message: batchErr.message,
        };
      }
    }

    if (freshRows.length > 0) {
      await supabase.from("mgmt_notifications").insert({
        owner_id: userId,
        billing_month: freshRows[0].billing_month,
        title: `Synced ${freshRows.length} Visitor${freshRows.length === 1 ? "" : "s"} from Google Sheet`,
        message: freshRows.slice(0, 3).map((x) => `${x.full_name} (${x.room_required})`).join(", "),
        category: "system",
        is_read: false,
      });
    }

    return {
      configured: true,
      ok: true,
      needsSharePermission: false,
      imported: freshRows.length,
      updated: 0,
      message: "Live Google Sheet Sync Active",
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      needsSharePermission: false,
      imported: 0,
      updated: 0,
      message: err?.name === "AbortError" ? "Sheet sync timed out; try Refresh." : err?.message || "Sheet sync error.",
    };
  }
}

function buildAppsScriptTemplate(webhookUrl) {
  return `/**
 * Google Form + Sheet Live Auto-Sync ("The Elight Stay - Visitor Form")
 * 1. Open Visitor Form Sheet -> Extensions -> Apps Script -> Paste ALL code -> Save
 * 2. Click Run -> choose "syncAllExistingVisitors" once (authorizes & syncs past rows including Ansg!)
 * 3. Click Triggers (Clock icon left) -> + Add Trigger ->
 *    Function: onVisitorFormSubmit | Event: From spreadsheet -> On form submit -> Save!
 */
var VISITOR_WEBHOOK_URL = "${webhookUrl}";

function onVisitorFormSubmit(e) {
  var named = (e && e.namedValues) ? e.namedValues : {};
  var formResp = (e && e.response && e.response.getItemResponses) ? e.response : null;

  if ((!named || Object.keys(named).length === 0) && e && e.range) {
    var sh = e.range.getSheet();
    var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    var rowVals = sh.getRange(e.range.getRow(), 1, 1, sh.getLastColumn()).getValues()[0];
    named = {};
    for (var c = 0; c < headers.length; c++) {
      named[String(headers[c] || "").trim()] = [rowVals[c]];
    }
  }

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

  UrlFetchApp.fetch(VISITOR_WEBHOOK_URL, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
}

function syncAllExistingVisitors() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return;
  var headers = data[0];
  var rows = [];
  for (var r = 1; r < data.length; r++) {
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      var h = String(headers[c] || "").trim();
      if (h) obj[h] = [String(data[r][c] || "")];
    }
    rows.push({ namedValues: obj });
  }
  UrlFetchApp.fetch(VISITOR_WEBHOOK_URL, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({ source: "google_form", rows: rows }),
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
 * GET    -> Auto-syncs linked Google Sheet (if accessible) + returns Visitors list & breakdowns
 * POST   -> External Google Form webhook (token-authenticated) OR Admin manual add / CSV sync
 * PATCH  -> Admin updates status/notes/favorite or converts visitor into active PG profile
 * DELETE -> Admin removes visitor record
 */
module.exports = async function handler(req, res) {
  try {
    const query = getQuery(req);

    // -------------------------------------------------------------------------
    // POST /api/visitors
    // -------------------------------------------------------------------------
    if (req.method === "POST") {
      const body = await readJsonBody(req);
      const tokenCandidate =
        req.headers["x-visitor-token"] ||
        query.get("token") ||
        body.webhookToken ||
        "";

      const isWebhookAttempt = Boolean(tokenCandidate);

      if (isWebhookAttempt) {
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

        // Handle batch rows push (e.g., from syncAllExistingVisitors) cleanly
        if (Array.isArray(body.rows)) {
          const { data: existingAll } = await supabase
            .from("mgmt_visitors")
            .select("*")
            .eq("owner_id", userId);
          const bySig = new Map((existingAll || []).map((x) => [dedupeSignature(x.full_name, x.mobile_number), x]));
          const byExt = new Map((existingAll || []).filter((x) => x.external_key).map((x) => [x.external_key, x]));

          const toInsert = [];
          for (const rawItem of body.rows) {
            const parsed = parseFormSubmissionPayload(rawItem);
            if (!parsed.full_name) continue;
            const sig = dedupeSignature(parsed.full_name, parsed.mobile_number);
            if (byExt.has(parsed.external_key) || bySig.has(sig)) continue;
            const rowObj = {
              owner_id: userId,
              billing_month: parsed.billing_month,
              visit_timestamp: parsed.visit_timestamp,
              full_name: parsed.full_name,
              mobile_number: parsed.mobile_number,
              room_required: parsed.room_required,
              referral_source: parsed.referral_source,
              visit_status: parsed.visit_status,
              source: "google_form",
              external_key: parsed.external_key,
              notes: parsed.notes,
              raw_payload: rawItem.namedValues || rawItem || {},
            };
            byExt.set(parsed.external_key, rowObj);
            bySig.set(sig, rowObj);
            toInsert.push(rowObj);
          }

          if (toInsert.length > 0) {
            const { error: bErr } = await supabase.from("mgmt_visitors").insert(toInsert);
            if (bErr) return sendJson(res, 500, { error: bErr.message });
            await supabase.from("mgmt_notifications").insert({
              owner_id: userId,
              billing_month: toInsert[0].billing_month,
              title: `Synced ${toInsert.length} Visitor${toInsert.length === 1 ? "" : "s"} from Google Form`,
              message: toInsert.slice(0, 3).map((x) => `${x.full_name} (${x.room_required})`).join(", "),
              category: "system",
              is_read: false,
            });
          }

          return sendJson(res, 200, { ok: true, imported: toInsert.length });
        }

        const parsed = parseFormSubmissionPayload(body);
        if (!parsed.full_name) {
          return sendJson(res, 400, { error: "Visitor Full Name is required in Google Form payload." });
        }

        const { data: existingAll } = await supabase
          .from("mgmt_visitors")
          .select("*")
          .eq("owner_id", userId);

        const sig = dedupeSignature(parsed.full_name, parsed.mobile_number);
        const existing = (existingAll || []).find(
          (x) =>
            (parsed.external_key && x.external_key === parsed.external_key) ||
            dedupeSignature(x.full_name, x.mobile_number) === sig
        );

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
            visit_status: parsed.visit_status,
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

        return sendJson(res, 201, { ok: true, visitor: withVisitorFields(inserted) });
      }

      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const { supabase, userId } = await signInStatelessAdmin();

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

      if (body.action === "sync_sheet_csv") {
        const csvUrlRaw = String(body.csv_url || "").trim();
        const { data: cfg } = await supabase
          .from("mgmt_settings")
          .select("visitor_sheet_csv_url")
          .eq("owner_id", userId)
          .maybeSingle();

        const chosenUrl = normalizeGoogleSheetCsvUrl(csvUrlRaw || cfg?.visitor_sheet_csv_url || DEFAULT_SHEET_EXPORT_URL);
        if (!chosenUrl || !/^https:\/\//i.test(chosenUrl)) {
          return sendJson(res, 400, { error: "Please provide a valid Google Sheet link starting with https://" });
        }

        if (csvUrlRaw && chosenUrl !== cfg?.visitor_sheet_csv_url) {
          await supabase
            .from("mgmt_settings")
            .update({ visitor_sheet_csv_url: chosenUrl, updated_at: new Date().toISOString() })
            .eq("owner_id", userId);
        }

        const syncRes = await syncVisitorSheetForOwner(supabase, userId, chosenUrl);
        if (!syncRes.ok) {
          return sendJson(res, 400, { error: syncRes.message || "Sheet sync failed.", needsSharePermission: syncRes.needsSharePermission });
        }
        return sendJson(res, 200, {
          ok: true,
          imported: syncRes.imported,
          updated: syncRes.updated,
          skipped: 0,
        });
      }

      const fullName = String(body.full_name || "").trim();
      if (!fullName) {
        return sendJson(res, 400, { error: "Visitor Full Name is required." });
      }
      const mobile = cleanPhoneNumber(body.mobile_number || "") || String(body.mobile_number || "").trim().slice(0, 20);
      const roomRequired = normalizeRoomChoice(body.room_required || "Two sharing");
      const referralSource = normalizeReferralSource(body.referral_source || "Google");
      const visitStatus = ALLOWED_STATUS.has(body.visit_status) ? body.visit_status : "New";
      const visitTs = body.visit_timestamp ? parseSheetTimestampToIso(body.visit_timestamp) : new Date().toISOString();
      const billingMonth = clampBillingMonth(body.billing_month, monthFromTimestamp(visitTs));
      const disc = body.discussion_notes !== undefined ? String(body.discussion_notes || "").trim() : "";
      const resp = body.visitor_response !== undefined ? String(body.visitor_response || "").trim() : "";
      const combinedNotes =
        body.discussion_notes !== undefined || body.visitor_response !== undefined
          ? formatVisitorNotes(disc, resp)
          : String(body.notes || "").trim().slice(0, 500);

      const { data: created, error: createErr } = await supabase
        .from("mgmt_visitors")
        .insert({
          owner_id: userId,
          billing_month: billingMonth,
          visit_timestamp: visitTs,
          full_name: fullName,
          mobile_number: mobile,
          room_required: roomRequired,
          referral_source: referralSource,
          visit_status: visitStatus,
          source: "manual",
          notes: combinedNotes,
          raw_payload: {
            discussionNotes: disc,
            visitorResponse: resp,
          },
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

      return sendJson(res, 201, { ok: true, visitor: withVisitorFields(created) });
    }

    const session = requireAuth(req, res);
    if (!session) return;
    const { supabase, userId } = await signInStatelessAdmin();

    // -------------------------------------------------------------------------
    // GET /api/visitors?month=all|2026-12
    // -------------------------------------------------------------------------
    if (req.method === "GET") {
      const requestedMonth = String(query.get("month") || "all").trim();
      const monthFilter = requestedMonth === "all" ? "all" : clampBillingMonth(requestedMonth, "2026-12");
      const wantSync = query.get("sync") === "1" && query.get("nosync") !== "1";
      const skipSetup = query.get("skipSetup") === "1";
      const sinceRaw = String(query.get("since") || "").trim();
      const limit = Math.min(200, Math.max(10, Number(query.get("limit")) || 100));
      const offset = Math.max(0, Number(query.get("offset")) || 0);

      const VISITOR_COLS =
        "id, billing_month, visit_timestamp, full_name, mobile_number, room_required, referral_source, visit_status, source, notes, raw_payload, converted_profile_id, is_favorite, updated_at, is_deleted";

      // Fast incremental sync path: fetch ONLY rows created/updated/deleted after `since`
      if (sinceRaw && !wantSync && offset === 0) {
        const sinceDate = new Date(sinceRaw);
        if (!Number.isNaN(sinceDate.getTime())) {
          const sinceIso = /^\d{4}-\d{2}-\d{2}T/.test(sinceRaw)
            ? sinceRaw.replace(/\+00:00$/, "Z")
            : sinceDate.toISOString();
          const { data: deltaRows, error: deltaErr } = await supabase
            .from("mgmt_visitors")
            .select(VISITOR_COLS)
            .eq("owner_id", userId)
            .gt("updated_at", sinceIso)
            .order("updated_at", { ascending: true })
            .limit(200);

          if (deltaErr) return sendJson(res, 500, { error: deltaErr.message });

          if (!deltaRows || deltaRows.length === 0) {
            return sendJson(res, 200, {
              ok: true,
              incremental: true,
              noChanges: true,
              month: monthFilter,
              serverTime: sinceIso,
              upserted: [],
              deletedIds: [],
            });
          }

          const { data: allCountRows, error: cntErr } = await supabase
            .from("mgmt_visitors")
            .select("billing_month")
            .eq("owner_id", userId)
            .eq("is_deleted", false);

          if (cntErr) return sendJson(res, 500, { error: cntErr.message });

          const upserted = [];
          const deletedIds = [];
          let maxUpdated = sinceIso;
          for (const row of deltaRows) {
            const normUpd = row.updated_at ? String(row.updated_at).replace(/\+00:00$/, "Z") : "";
            if (normUpd && normUpd > maxUpdated) {
              maxUpdated = normUpd;
            }
            const bm = row.billing_month || "2026-12";
            if (row.is_deleted || (monthFilter !== "all" && bm !== monthFilter)) {
              deletedIds.push(row.id);
            } else {
              upserted.push(withVisitorFields(row));
            }
          }

          const monthCounts = {};
          for (const r of allCountRows || []) {
            const bm = r.billing_month || "2026-12";
            monthCounts[bm] = (monthCounts[bm] || 0) + 1;
          }

          return sendJson(res, 200, {
            ok: true,
            incremental: true,
            noChanges: false,
            month: monthFilter,
            serverTime: maxUpdated,
            upserted,
            deletedIds,
            totalAllMonths: (allCountRows || []).length,
            monthCounts,
          });
        }
      }

      const buildListQuery = () => {
        let q = supabase
          .from("mgmt_visitors")
          .select(VISITOR_COLS)
          .eq("owner_id", userId)
          .eq("is_deleted", false)
          .order("visit_timestamp", { ascending: false })
          .order("id", { ascending: false })
          .range(offset, offset + limit - 1);
        if (monthFilter !== "all") q = q.eq("billing_month", monthFilter);
        return q;
      };

      const buildCountsQuery = () =>
        supabase
          .from("mgmt_visitors")
          .select("billing_month")
          .eq("owner_id", userId)
          .eq("is_deleted", false);

      const needSettings = (session.role === "admin" && !skipSetup) || wantSync;
      const [settingsRes, initListRes, initCountsRes] = await Promise.all([
        needSettings
          ? supabase
              .from("mgmt_settings")
              .select("visitor_webhook_secret, visitor_sheet_csv_url, visitor_form_url")
              .eq("owner_id", userId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        buildListQuery(),
        buildCountsQuery(),
      ]);

      const settingsRow = settingsRes.data;
      let listRes = initListRes;
      let allCountsRes = initCountsRes;

      // Only hit external Google Sheets when ?sync=1 is explicitly requested (keeps tab open <200ms)
      let sheetSyncStatus = { configured: Boolean(settingsRow?.visitor_sheet_csv_url), ok: true, needsSharePermission: false, imported: 0, message: "" };
      const sheetUrlToSync = settingsRow?.visitor_sheet_csv_url || DEFAULT_SHEET_EXPORT_URL;
      if (wantSync && sheetUrlToSync) {
        sheetSyncStatus = await syncVisitorSheetForOwner(supabase, userId, sheetUrlToSync);
        if (sheetSyncStatus.imported > 0) {
          [listRes, allCountsRes] = await Promise.all([buildListQuery(), buildCountsQuery()]);
        }
      }

      const err = listRes.error || allCountsRes.error;
      if (err) return sendJson(res, 500, { error: err.message });

      const visitors = (listRes.data || []).map(withVisitorFields);
      const allRows = allCountsRes.data || [];
      let serverTime = "";
      for (const v of visitors) {
        const normUpd = v.updated_at ? String(v.updated_at).replace(/\+00:00$/, "Z") : "";
        if (normUpd && normUpd > serverTime) serverTime = normUpd;
      }
      if (!serverTime) serverTime = new Date().toISOString();
      const totalMonthCount =
        monthFilter === "all"
          ? allRows.length
          : allRows.filter((r) => (r.billing_month || "2026-12") === monthFilter).length;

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
      if (session.role === "admin" && !skipSetup) {
        let secret = String(settingsRow?.visitor_webhook_secret || "");
        if (!secret) {
          secret = crypto.randomBytes(24).toString("hex");
          await supabase
            .from("mgmt_settings")
            .update({ visitor_webhook_secret: secret })
            .eq("owner_id", userId);
        }
        const webhookUrl = `${getBaseOrigin(req)}/api/visitors?token=${encodeURIComponent(secret)}`;
        setupInfo = {
          formUrl: settingsRow?.visitor_form_url || DEFAULT_FORM_URL,
          sheetCsvUrl: settingsRow?.visitor_sheet_csv_url || DEFAULT_SHEET_EXPORT_URL,
          webhookUrl,
          appsScriptCode: buildAppsScriptTemplate(webhookUrl),
        };
      }

      const monthCounts = {};
      for (const r of allRows) {
        const bm = r.billing_month || "2026-12";
        monthCounts[bm] = (monthCounts[bm] || 0) + 1;
      }

      return sendJson(res, 200, {
        ok: true,
        month: monthFilter,
        serverTime,
        formUrl: DEFAULT_FORM_URL,
        visitors,
        totalAllMonths: allRows.length,
        hasMore: offset + visitors.length < totalMonthCount,
        monthCounts,
        summary: {
          total: visitors.length,
          byRoom,
          byReferral,
          byStatus,
        },
        sheetSyncStatus,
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
            visitor: withVisitorFields(visitor),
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

        const prevRaw = visitor.raw_payload && typeof visitor.raw_payload === "object" ? visitor.raw_payload : {};
        const prevStatus = visitor.visit_status && visitor.visit_status !== "Converted" ? visitor.visit_status : "New";

        const { data: updatedVisitor, error: updErr } = await supabase
          .from("mgmt_visitors")
          .update({
            visit_status: "Converted",
            converted_profile_id: profile.id,
            raw_payload: { ...prevRaw, prevStatus },
            updated_at: nextMonotonicTimestamp(visitor.updated_at),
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

        return sendJson(res, 200, { ok: true, visitor: withVisitorFields(updatedVisitor), profile });
      }

      if (body.action === "unconvert_from_profile") {
        const linkedProfileId = visitor.converted_profile_id || null;
        if (linkedProfileId) {
          const { error: delProfErr } = await supabase
            .from("mgmt_profiles")
            .delete()
            .eq("owner_id", userId)
            .eq("id", linkedProfileId);
          if (delProfErr) {
            await supabase
              .from("mgmt_profiles")
              .update({ is_active: false, updated_at: new Date().toISOString() })
              .eq("owner_id", userId)
              .eq("id", linkedProfileId);
          }
        }

        const prevRaw = visitor.raw_payload && typeof visitor.raw_payload === "object" ? visitor.raw_payload : {};
        const restoredStatus =
          prevRaw.prevStatus && ALLOWED_STATUS.has(prevRaw.prevStatus) && prevRaw.prevStatus !== "Converted"
            ? prevRaw.prevStatus
            : "New";

        const { data: updatedVisitor, error: updErr } = await supabase
          .from("mgmt_visitors")
          .update({
            visit_status: restoredStatus,
            converted_profile_id: null,
            updated_at: nextMonotonicTimestamp(visitor.updated_at),
          })
          .eq("owner_id", userId)
          .eq("id", id)
          .select("*")
          .single();

        if (updErr) return sendJson(res, 500, { error: updErr.message });
        return sendJson(res, 200, { ok: true, visitor: withVisitorFields(updatedVisitor), unconvertedProfileId: linkedProfileId });
      }

      const updates = { updated_at: nextMonotonicTimestamp(visitor.updated_at) };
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
      if (body.visit_timestamp !== undefined) {
        const iso = parseSheetTimestampToIso(body.visit_timestamp);
        updates.visit_timestamp = iso;
        if (body.billing_month === undefined) {
          updates.billing_month = monthFromTimestamp(iso);
        }
      }
      if (body.discussion_notes !== undefined || body.visitor_response !== undefined) {
        const prev = extractDiscussionAndResponse(visitor);
        const nextDisc =
          body.discussion_notes !== undefined ? String(body.discussion_notes || "").trim() : prev.discussion_notes;
        const nextResp =
          body.visitor_response !== undefined ? String(body.visitor_response || "").trim() : prev.visitor_response;
        const prevRaw = visitor.raw_payload && typeof visitor.raw_payload === "object" ? visitor.raw_payload : {};
        updates.raw_payload = {
          ...prevRaw,
          discussionNotes: nextDisc,
          visitorResponse: nextResp,
        };
        updates.notes = formatVisitorNotes(nextDisc, nextResp);
      } else if (body.notes !== undefined) {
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
      return sendJson(res, 200, { ok: true, visitor: withVisitorFields(updated) });
    }

    // -------------------------------------------------------------------------
    // DELETE /api/visitors?id=... (Admin Only — decoupled from Google Form/Sheet)
    // -------------------------------------------------------------------------
    if (req.method === "DELETE") {
      if (session.role !== "admin") {
        return sendJson(res, 403, { error: "Admin access required." });
      }
      const id = Number(query.get("id"));
      const hardDelete = query.get("hard") === "1";
      if (!id) return sendJson(res, 400, { error: "Valid visitor id is required." });

      const { data: existingRow } = await supabase
        .from("mgmt_visitors")
        .select("id, source, external_key, updated_at")
        .eq("owner_id", userId)
        .eq("id", id)
        .maybeSingle();

      if (!existingRow) {
        return sendJson(res, 404, { error: "Visitor record not found." });
      }

      // If imported from Google Form/Sheet (and not explicit hard=1 test cleanup), mark soft-deleted
      // tombstone so Google Sheet auto-sync NEVER re-imports deleted records & Google Sheet stays untouched.
      if (!hardDelete && (existingRow.external_key || existingRow.source !== "manual")) {
        const tsNow = nextMonotonicTimestamp(existingRow.updated_at);
        const { error: softErr } = await supabase
          .from("mgmt_visitors")
          .update({
            is_deleted: true,
            deleted_at: tsNow,
            updated_at: tsNow,
          })
          .eq("owner_id", userId)
          .eq("id", id);

        if (softErr) return sendJson(res, 500, { error: softErr.message });
        return sendJson(res, 200, { ok: true, deletedId: id, tombstoned: true });
      }

      const { error: delErr } = await supabase
        .from("mgmt_visitors")
        .delete()
        .eq("owner_id", userId)
        .eq("id", id);

      if (delErr) return sendJson(res, 500, { error: delErr.message });
      return sendJson(res, 200, { ok: true, deletedId: id, tombstoned: false });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Visitor API failure." });
  }
};
