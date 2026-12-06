const { getQuery, readJsonBody, sendJson } = require("../lib/http");
const { requireAuth } = require("../lib/auth");
const { signInStatelessAdmin } = require("../lib/supabase");
const {
  checkRateLimit,
  buildPgBusinessSnapshot,
  answerFromVerifiedData,
  callExternalLlm,
} = require("../lib/elitemind");

/**
 * /api/ai
 * GET  -> Verified DB snapshot + AI provider readiness (Admin gets full insights; Client gets safe overview)
 * POST -> Conversational EliteMind AI Q&A backed strictly by live Supabase PG data
 */
module.exports = async function handler(req, res) {
  try {
    const session = requireAuth(req, res);
    if (!session) return;

    if (req.method === "GET") {
      const query = getQuery(req);
      const month = query.get("month") || "2026-12";
      const { supabase, userId } = await signInStatelessAdmin();
      const snap = await buildPgBusinessSnapshot(supabase, userId, month, session.role);
      const { _secretKey, ...safeProvider } = snap.providerStatus || {};

      return sendJson(res, 200, {
        ok: true,
        role: session.role,
        snapshot: {
          ...snap,
          providerStatus: safeProvider,
        },
      });
    }

    if (req.method === "POST") {
      const rl = checkRateLimit(`${session.userId}:${session.role}`, 20, 60_000);
      if (!rl.allowed) {
        res.setHeader("Retry-After", String(rl.retryAfterSeconds));
        return sendJson(res, 429, {
          error: `Rate limit exceeded. Please wait ${rl.retryAfterSeconds}s before asking again.`,
          retryAfterSeconds: rl.retryAfterSeconds,
        });
      }

      const body = await readJsonBody(req);
      const message = String(body?.message || "").trim();
      const month = String(body?.month || "2026-12").trim();
      const history = Array.isArray(body?.history) ? body.history : [];

      if (!message) {
        return sendJson(res, 400, { error: "Please enter a question for EliteMind AI." });
      }
      if (message.length > 1500) {
        return sendJson(res, 400, { error: "Question is too long (max 1500 characters)." });
      }

      const { supabase, userId } = await signInStatelessAdmin();
      const snap = await buildPgBusinessSnapshot(supabase, userId, month, session.role);
      const { _secretKey, ...safeProvider } = snap.providerStatus || {};
      const verified = answerFromVerifiedData(message, snap, session.role);

      if (snap.providerStatus?.configured) {
        const llm = await callExternalLlm(message, history, snap, session.role);
        if (llm.ok) {
          return sendJson(res, 200, {
            ok: true,
            mode: "llm",
            providerStatus: "ok",
            provider: safeProvider,
            reply: llm.reply,
            suggestedActions: verified.suggestedActions,
            containsEstimate: /estimate|projection/i.test(llm.reply) || verified.containsEstimate,
            focusMonth: snap.focusMonth,
            focusMonthLabel: snap.focusMonthLabel,
          });
        }

        return sendJson(res, 200, {
          ok: true,
          mode: "fallback_after_error",
          providerStatus: llm.providerStatus,
          providerError: llm.error,
          provider: safeProvider,
          reply: verified.reply,
          suggestedActions: verified.suggestedActions,
          containsEstimate: verified.containsEstimate,
          focusMonth: snap.focusMonth,
          focusMonthLabel: snap.focusMonthLabel,
        });
      }

      return sendJson(res, 200, {
        ok: true,
        mode: "builtin_verified",
        providerStatus: "not_configured",
        provider: safeProvider,
        reply: verified.reply,
        suggestedActions: verified.suggestedActions,
        containsEstimate: verified.containsEstimate,
        focusMonth: snap.focusMonth,
        focusMonthLabel: snap.focusMonthLabel,
      });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "EliteMind AI request failed." });
  }
};
