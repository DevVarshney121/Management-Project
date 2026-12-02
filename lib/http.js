/**
 * Simple HTTP Helpers for both Vercel Serverless Functions and Local server.js
 */

const MAX_BODY_BYTES = 5 * 1024 * 1024; // 5 MB max JSON upload limit

/**
 * Reads and parses JSON body safely from an incoming request.
 */
async function readJsonBody(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === "string") {
    return req.body.trim() ? JSON.parse(req.body) : {};
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("File or payload is too large (max 5 MB)."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON request body."));
      }
    });

    req.on("error", reject);
  });
}

/**
 * Sends a clean JSON response with optional extra headers (like Set-Cookie).
 */
function sendJson(res, statusCode, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");

  for (const [key, value] of Object.entries(headers)) {
    res.setHeader(key, value);
  }

  res.end(body);
}

/**
 * Extracts query parameters safely from req.url.
 */
function getQuery(req) {
  const fullUrl = new URL(req.url || "/", "http://localhost");
  return fullUrl.searchParams;
}

module.exports = {
  readJsonBody,
  sendJson,
  getQuery,
};
