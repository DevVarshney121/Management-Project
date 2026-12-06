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

    // Also sync Expenses sheet dynamically (auto-expands if future Excel categories are added)
    var expenses = payload.expenses || [];
    if (expenses.length > 0) {
      var expSheet = ss.getSheetByName("Backup_Expenses") || ss.insertSheet("Backup_Expenses");
      expSheet.clearContents();

      // Discover all dynamic category columns across all expense rows
      var dynamicCats = [];
      var catSeen = {};
      for (var d = 0; d < expenses.length; d++) {
        var catsObj = expenses[d].category_amounts || {};
        for (var cKey in catsObj) {
          if (Object.prototype.hasOwnProperty.call(catsObj, cKey) && !catSeen[cKey]) {
            catSeen[cKey] = true;
            dynamicCats.push(cKey);
          }
        }
      }

      var expHeaders = [
        "Billing Month", "Date", "Week", "Timestamp", "Email Address",
        "Expense Frequency", "Submitted By", "Total Amount (Rs)"
      ].concat(dynamicCats).concat(["Receipt URL", "Notes", "Category JSON"]);

      var expRows = [expHeaders];
      for (var j = 0; j < expenses.length; j++) {
        var ex = expenses[j];
        var exCats = ex.category_amounts || {};
        var rowArr = [
          ex.billing_month || "", ex.expense_date || "", ex.week_number || 1, ex.expense_timestamp || "",
          ex.email || "", ex.expense_frequency || "", ex.submitted_by || "", Number(ex.total_amount || 0)
        ];
        for (var k = 0; k < dynamicCats.length; k++) {
          var v = Number(exCats[dynamicCats[k]] || 0);
          rowArr.push(v > 0 ? v : "");
        }
        rowArr.push(ex.receipt_url || "", ex.notes || "", JSON.stringify(exCats));
        expRows.push(rowArr);
      }
      expSheet.getRange(1, 1, expRows.length, expHeaders.length).setValues(expRows);
      expSheet.getRange(1, 1, 1, expHeaders.length).setFontWeight("bold").setBackground("#0b2c5e").setFontColor("#ffffff");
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
