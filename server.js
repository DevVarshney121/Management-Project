const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { loadLocalEnv } = require("./lib/supabase");

loadLocalEnv();

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, "public");

// Static route map ensures Vercel bundles all API routes and /lib helpers cleanly
const API_ROUTES = {
  "auth/login": require("./api/auth/login"),
  "auth/session": require("./api/auth/session"),
  "auth/logout": require("./api/auth/logout"),
  "auth/forgot-password": require("./api/auth/forgot-password"),
  "dashboard": require("./api/dashboard"),
  "profiles": require("./api/profiles"),
  "payments": require("./api/payments"),
  "payment-reminder": require("./api/payment-reminder"),
  "expenses": require("./api/expenses"),
  "favorites": require("./api/favorites"),
  "upload": require("./api/upload"),
  "backups": require("./api/backups"),
  "backup-full": require("./api/backup-full"),
  "restore-full": require("./api/restore-full"),
  "google-sync": require("./api/google-sync"),
  "visitors": require("./api/visitors"),
  "staff": require("./api/staff"),
  "file": require("./api/file"),
  "notifications": require("./api/notifications"),
  "settings": require("./api/settings"),
  "ai": require("./api/ai"),
  "storage": require("./api/storage"),
  "health": require("./api/health"),
};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

/**
 * Request handler shared between local Node server and serverless environments.
 */
async function handleRequest(req, res) {
  const urlObj = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  // 1. Handle /api/* endpoints
  if (pathname.startsWith("/api/")) {
    const cleanRel = pathname.replace(/^\/api\//, "").replace(/\/+$/, "");
    const handler = API_ROUTES[cleanRel];

    if (!handler) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: `API route not found: ${pathname}` }));
      return;
    }

    try {
      await handler(req, res);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: err?.message || "Internal server error." }));
    }
    return;
  }

  // 2. Serve static files from /public
  let filePath = path.join(PUBLIC_DIR, pathname === "/" ? "index.html" : pathname);
  filePath = path.resolve(filePath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.statusCode = 403;
    res.end("Forbidden");
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // Fallback to index.html for clean routes
    filePath = path.join(PUBLIC_DIR, "index.html");
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || "application/octet-stream";

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.statusCode = 500;
      res.end("Error reading file.");
      return;
    }
    res.statusCode = 200;
    res.setHeader("Content-Type", mime);
    res.end(content);
  });
}

if (require.main === module && !process.env.VERCEL) {
  const server = http.createServer(handleRequest);
  server.listen(PORT, () => {
    console.log(`\n  The Elite Stay PG — Management Project running at:`);
    console.log(`  http://localhost:${PORT}\n`);
  });
}

module.exports = handleRequest;
