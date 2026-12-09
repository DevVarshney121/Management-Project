/**
 * THE ELITE STAY PG — GOOGLE SHEETS AUTO-BACKUP WEBHOOK SCRIPT
 * ---------------------------------------------------------------------------
 * How to set up in 2 minutes (100% Free, Zero Coding):
 * 1. Open Google Sheets (sheets.new) -> name it "EliteStay Backup".
 * 2. Click Extensions -> Apps Script.
 * 3. Delete any code inside and paste ALL of this code, then click Save.
 * 4. Click Deploy -> New deployment -> Select type: "Web app".
 *    - Execute as: "Me"
 *    - Who has access: "Anyone"
 * 5. Click Deploy -> Authorize access -> Copy the "Web app URL".
 * 6. Paste that URL inside Management Portal -> Backup Center -> Google Sync.
 */

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents || "{}");

    // 1-Click Free Gmail Sender Action (up to ~100/day via MailApp)
    if (payload.action === "send_emails") {
      var emails = payload.emails || [];
      var quotaBefore = MailApp.getRemainingDailyQuota();
      if (quotaBefore <= 0 && emails.length > 0) {
        return ContentService
          .createTextOutput(JSON.stringify({ ok: false, error: "Gmail daily Apps Script quota (100/day) reached. Try tomorrow or connect Brevo (300/day free).", quotaLeft: 0 }))
          .setMimeType(ContentService.MimeType.JSON);
      }
      var sent = 0;
      var errors = [];
      for (var k = 0; k < emails.length; k++) {
        var em = emails[k];
        if (!em || !em.to) continue;
        try {
          MailApp.sendEmail({
            to: String(em.to).trim(),
            name: String(em.senderName || "The Elite Stay PG"),
            subject: String(em.subject || "The Elite Stay PG - Rent Notification"),
            body: String(em.text || ""),
            htmlBody: String(em.html || "")
          });
          sent += 1;
        } catch (mailErr) {
          errors.push({ to: em.to, error: String(mailErr) });
        }
      }
      return ContentService
        .createTextOutput(JSON.stringify({ ok: true, sent: sent, quotaLeft: MailApp.getRemainingDailyQuota(), errors: errors }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var profiles = payload.profiles || [];
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName("Backup_Profiles") || ss.insertSheet("Backup_Profiles");

    sheet.clearContents();

    var headers = [
      "Billing Month",
      "Timestamp",
      "Email Address",
      "Student or Employee",
      "Full Name",
      "Mobile Number",
      "College/University Name",
      "Course / Program",
      "Which Year",
      "Father / Guardian Name",
      "Parent / Guardian Mobile Number",
      "Home Address",
      "Booking Date",
      "Shifting Date",
      "Room Number",
      "Room Type",
      "Booking Amount",
      "Registration Fee",
      "Monthly Rent",
      "Security Deposit",
      "Payment Mode",
      "Payment Receipt",
      "Aadhaar Card - Front",
      "Aadhaar Card - Back",
      "Your ID",
      "Emp / Ref Full Name",
      "Emp / Ref Mobile",
      "Company Name",
      "Company Address",
      "Bookmarked",
      "Last Synced At"
    ];

    var rows = [headers];
    var syncedAt = payload.syncedAt || new Date().toISOString();

    for (var i = 0; i < profiles.length; i++) {
      var p = profiles[i];
      rows.push([
        p.billing_month || "",
        p.form_timestamp || "",
        p.email || "",
        p.resident_type || "",
        p.full_name || "",
        p.mobile_number || "",
        p.college_name || "",
        p.course_program || "",
        p.study_year || "",
        p.guardian_name || "",
        p.guardian_mobile || "",
        p.home_address || "",
        p.booking_date || "",
        p.shifting_date || "",
        p.room_number || "",
        p.room_type || "",
        Number(p.booking_amount || 0),
        Number(p.registration_fee || 0),
        Number(p.monthly_rent || 0),
        Number(p.security_deposit || 0),
        p.payment_mode || "",
        p.payment_receipt_url || "",
        p.aadhaar_front_url || "",
        p.aadhaar_back_url || "",
        p.your_id_url || "",
        p.emp_contact_name || "",
        p.emp_contact_mobile || "",
        p.company_name || "",
        p.company_address || "",
        p.is_favorite ? "YES" : "NO",
        syncedAt
      ]);
    }

    sheet.getRange(1, 1, rows.length, headers.length).setValues(rows);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#0f8a5f").setFontColor("#ffffff");

    // Also sync Expenses sheet if expenses are included
    var expenses = payload.expenses || [];
    if (expenses.length > 0) {
      var expSheet = ss.getSheetByName("Backup_Expenses") || ss.insertSheet("Backup_Expenses");
      expSheet.clearContents();
      var expHeaders = [
        "Billing Month", "Date", "Week", "Timestamp", "Email Address",
        "Expense Frequency", "Submitted By", "Total Amount (Rs)", "Category Breakdown", "Bill Files", "Receipt URL", "Notes"
      ];
      var expRows = [expHeaders];
      for (var j = 0; j < expenses.length; j++) {
        var ex = expenses[j];
        expRows.push([
          ex.billing_month || "", ex.expense_date || "", ex.week_number || 1, ex.expense_timestamp || "",
          ex.email || "", ex.expense_frequency || "", ex.submitted_by || "", Number(ex.total_amount || 0),
          JSON.stringify(ex.category_amounts || {}), JSON.stringify(ex.bill_files || {}), ex.receipt_url || "", ex.notes || ""
        ]);
      }
      expSheet.getRange(1, 1, expRows.length, expHeaders.length).setValues(expRows);
      expSheet.getRange(1, 1, 1, expHeaders.length).setFontWeight("bold").setBackground("#0b2c5e").setFontColor("#ffffff");
    }

    // Also sync Payments sheet (exact Student Payment Excel columns)
    var payments = payload.payments || [];
    if (payments.length > 0) {
      var paySheet = ss.getSheetByName("Backup_Payments") || ss.insertSheet("Backup_Payments");
      paySheet.clearContents();
      var payHeaders = [
        "Billing Month", "Timestamp", "Email Address", "Are you a Student or Employee", "Full Name",
        "Mobile Number", "Room Number", "Room Type", "Fee Month", "Monthly Rent",
        "Amount Type", "Amount Paid", "Balance Due",
        "Status", "Payment Date", "Payment Mode", "Payment Screenshot / Receipt", "Rating", "Custom Fields", "Notes"
      ];
      var payRows = [payHeaders];
      for (var pIdx = 0; pIdx < payments.length; pIdx++) {
        var py = payments[pIdx];
        var bal = Math.max(0, Number(py.monthly_rent || 0) - Number(py.amount_paid || 0));
        payRows.push([
          py.billing_month || "", py.payment_timestamp || "", py.email || "", py.resident_type || "",
          py.full_name || "", py.mobile_number || "", py.room_number || "", py.room_type || "",
          py.fee_month_label || "", Number(py.monthly_rent || 0), py.amount_type || "",
          Number(py.amount_paid || 0), bal,
          py.payment_status || "", py.payment_date || "", py.payment_mode || "",
          py.receipt_url || "", Number(py.rating || 0), JSON.stringify(py.custom_fields || {}), py.notes || ""
        ]);
      }
      paySheet.getRange(1, 1, payRows.length, payHeaders.length).setValues(payRows);
      paySheet.getRange(1, 1, 1, payHeaders.length).setFontWeight("bold").setBackground("#1d4ed8").setFontColor("#ffffff");
    }

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, rows: profiles.length }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * OPTIONAL: REAL-TIME VISITOR ENQUIRY GOOGLE FORM TRIGGER
 * Attach this function to "On form submit" inside the Visitor Form's
 * linked Google Sheet (or Form Script Editor) using the webhook URL shown inside
 * Management Portal -> More -> Visitor Enquiries -> Google Form Setup.
 */
function onVisitorFormSubmit(e) {
  var webhookUrl = "PASTE_VISITOR_WEBHOOK_URL_FROM_PORTAL";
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
}
