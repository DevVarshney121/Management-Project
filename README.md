# The Elite Stay PG — Management Reports (Phase 1)

A mobile-app-style & laptop-friendly PG / Hostel Management Portal built with **pure HTML5, CSS3, Bootstrap 5, Vanilla JavaScript**, **Node.js Serverless APIs**, and **Supabase**.

## Features Implemented (Phase 1)
1. **Common Glass Login & 15-Minute Auto-Lock**
   - Single prompt (`"Please enter your password"`) for both Admin (`admin123`) and Client View (`client123`).
   - Automatic session lock every 15 minutes (`900s`).
   - Forgot Password recovery via **Date of Birth (`05-06-2006`)** or **Mobile OTP (`8006234586`)**.
2. **Resident Profiles Module (All 28 Excel Headers)**
   - Month Dropdown (`December 2026` + `January 2027` to `December 2027`).
   - 12 dummy residents pre-loaded in `Dec 2026` and `Jan 2027` (`Feb–Dec 2027` kept empty).
   - Interactive **Chart.js** analytics + Mathematical KPIs + Full Search & Multi-Filters.
   - Image & PDF Document Previews (`Your ID`, `Aadhaar Front`, `Aadhaar Back`, `Payment Receipt`) + Upload to private Supabase Storage.
   - Individual Profile **PDF & PNG Image Card** downloads.
   - **Auto Monthly Complete PDF Safety Backup** stored automatically in Supabase whenever Admin adds, edits, or deletes a profile.
3. **Dual Admin + Client Notifications**
   - In-app Glass Notifications + WhatsApp Report Ready alerts (`wa.me` + optional Cloud API).
4. **Coming Soon Roadmap**
   - Monthly Payments, Expenses, Beds & Rooms, and Visitor/Feedback modules prepared in the navigation dock.
