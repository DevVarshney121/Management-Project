# Easy Guide — How to Run, Edit, and Deploy on Vercel

## 1. Run Locally on Your Laptop
1. Double-click **`START_APP.bat`**.
2. Your browser will open **`http://localhost:3000`**.
3. Passwords (same login screen for both):
   - **Admin (Full Edit Access):** `admin123`
   - **Client (View-Only Reports):** `client123`
4. **Auto-Lock:** For security, the app automatically locks every **15 minutes**.
5. **Forgot Password:** Click **Forgot Password?** and verify with Date of Birth (`05-06-2006`) or OTP (`8006234586`).

---

## 2. Easy File Structure (Where Everything Lives)
- **`public/index.html`** — Main page layout (Bootstrap 5 + HTML)
- **`public/css/glass-ui.css`** — Light iOS Frosted Glass design & animations
- **`public/js/config.js`** — Months dropdown & simple Sample Image URLs
- **`public/js/auth.js`** — Login screen, 15-min countdown & Forgot Password
- **`public/js/profiles.js`** — Resident Profiles, filters, detail view & Add/Edit form
- **`public/js/charts.js`** — Chart.js graphs & trend charts
- **`public/js/pdf-export.js`** — Profile PDF/PNG download & Auto Monthly PDF Backup
- **`public/js/notifications.js`** — Bell Notification Center & WhatsApp alerts
- **`api/*.js`** — Backend API routes (Login, Profiles, Upload, Backups, Notifications)
- **`.env.local`** — Secret Supabase keys & passwords (do not push to GitHub)

---

## 3. Deploy Live on Vercel
1. Go to [Vercel](https://vercel.com) → **Add New Project** → Import **`DevVarshney121/Management-Project`**.
2. Framework Preset: **`Other`** (leave Build Command empty, Output Directory: `public` or default).
3. Add these Environment Variables in **Vercel → Settings → Environment Variables** (copy values from `.env.local`):
   - `ADMIN_PASSWORD` (`admin123`)
   - `CLIENT_PASSWORD` (`client123`)
   - `OWNER_DOB` (`05-06-2006`)
   - `OWNER_PHONE` (`918006234586`)
   - `SESSION_SECRET` (copy from `.env.local`)
   - `SUPABASE_URL`
   - `SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_ADMIN_EMAIL`
   - `SUPABASE_ADMIN_PASSWORD`
4. Click **Deploy**! Every time we push to GitHub (`git push`), Vercel will automatically rebuild and update live in seconds.
