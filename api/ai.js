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
 * GET    -> Verified DB snapshot + AI provider readiness OR saved chat threads (?action=chats)
 * POST   -> Conversational EliteMind AI Q&A + auto-saves chat session in `mgmt_ai_chats`
 * DELETE -> Deletes single chat, trims last 5 messages (?clear_last5_msgs=ID),
 *           deletes oldest 5 chats (?clear_last5_chats=1), or clears all chats
 */
module.exports = async function handler(req, res) {
  try {
    const session = requireAuth(req, res);
    if (!session) return;

    if (req.method === "GET") {
      const query = getQuery(req);
      const action = query.get("action") || "status";
      const { supabase, userId } = await signInStatelessAdmin();

      if (action === "chats") {
        const { data, error } = await supabase
          .from("mgmt_ai_chats")
          .select("id, role, title, messages, created_at, updated_at")
          .eq("owner_id", userId)
          .eq("role", session.role)
          .order("updated_at", { ascending: false })
          .limit(50);

        if (error) return sendJson(res, 500, { error: error.message });
        return sendJson(res, 200, { ok: true, chats: data || [] });
      }

      const month = query.get("month") || "2026-12";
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
      const rl = checkRateLimit(`${session.userId}:${session.role}`, 25, 60_000);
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
      const chatId = body?.chatId ? Number(body.chatId) : null;

      if (!message) {
        return sendJson(res, 400, { error: "Please enter a question for EliteMind AI." });
      }
      if (message.length > 1500) {
        return sendJson(res, 400, { error: "Question is too long (max 1500 characters)." });
      }

      const { supabase, userId } = await signInStatelessAdmin();
      const snap = await buildPgBusinessSnapshot(supabase, userId, month, session.role);
      const { _secretKey, ...safeProvider } = snap.providerStatus || {};
      const verified = answerFromVerifiedData(message, snap, session.role, history);

      let mode = "builtin_verified";
      let providerStatus = "not_configured";
      let providerError = "";
      let reply = verified.reply;
      let containsEstimate = verified.containsEstimate;

      // For simple greetings OR empty-month "Data does not exist" guard, reply directly from verified SQL analytics
      const isSimpleGreeting =
        /^\s*(hi+|hy+|hey+|hlo+|hello+|namaste|namaskar|thanks|thank\s*you|shukriya|ok+|okay|kaise\s*ho|how\s*are\s*you)\b[\s!?.]*$/i.test(message);
      const isMissingMonthGuard = verified.reply.startsWith("❌ **Data does not exist");

      if (!isSimpleGreeting && !isMissingMonthGuard && snap.providerStatus?.configured) {
        const llm = await callExternalLlm(message, history, snap, session.role);
        if (llm.ok) {
          mode = "llm";
          providerStatus = "ok";
          reply = llm.reply;
          containsEstimate = /estimate|projection/i.test(llm.reply) || verified.containsEstimate;
        } else {
          mode = "fallback_after_error";
          providerStatus = llm.providerStatus;
          providerError = llm.error;
        }
      }

      // Persist turn in `mgmt_ai_chats` for Today / Yesterday (Kal) / Day Before (Parso) history
      const nowIso = new Date().toISOString();
      const userTurn = { role: "user", text: message, ts: nowIso };
      const aiTurn = {
        role: "assistant",
        text: reply,
        suggestedActions: verified.suggestedActions || [],
        reportSpec: verified.reportSpec || null,
        mode,
        providerStatus,
        providerError,
        ts: nowIso,
      };

      let savedChat = null;
      try {
        if (chatId) {
          const { data: existingChat } = await supabase
            .from("mgmt_ai_chats")
            .select("id, title, messages")
            .eq("id", chatId)
            .eq("owner_id", userId)
            .eq("role", session.role)
            .maybeSingle();

          if (existingChat) {
            const nextMsgs = [...(Array.isArray(existingChat.messages) ? existingChat.messages : []), userTurn, aiTurn].slice(-60);
            const { data: upd } = await supabase
              .from("mgmt_ai_chats")
              .update({ messages: nextMsgs, updated_at: nowIso })
              .eq("id", chatId)
              .eq("owner_id", userId)
              .select("id, role, title, messages, created_at, updated_at")
              .single();
            savedChat = upd || null;
          }
        }
        if (!savedChat) {
          const cleanTitle = message.replace(/\s+/g, " ").slice(0, 42) + (message.length > 42 ? "…" : "");
          const { data: ins } = await supabase
            .from("mgmt_ai_chats")
            .insert({
              owner_id: userId,
              role: session.role,
              title: cleanTitle || "New Chat",
              messages: [userTurn, aiTurn],
              created_at: nowIso,
              updated_at: nowIso,
            })
            .select("id, role, title, messages, created_at, updated_at")
            .single();
          savedChat = ins || null;
        }
      } catch {
        // Non-fatal if chat history insert hits transient error
      }

      return sendJson(res, 200, {
        ok: true,
        mode,
        providerStatus,
        providerError,
        provider: safeProvider,
        reply,
        suggestedActions: verified.suggestedActions,
        reportSpec: verified.reportSpec || null,
        containsEstimate,
        focusMonth: snap.focusMonth,
        focusMonthLabel: snap.focusMonthLabel,
        chat: savedChat,
      });
    }

    if (req.method === "DELETE") {
      const query = getQuery(req);
      const { supabase, userId } = await signInStatelessAdmin();

      if (query.get("clear_last5_chats") === "1") {
        // Delete 5 oldest chats (or last 5 chats when too many accumulate)
        const { data: rows, error: fErr } = await supabase
          .from("mgmt_ai_chats")
          .select("id")
          .eq("owner_id", userId)
          .eq("role", session.role)
          .order("updated_at", { ascending: true })
          .limit(5);

        if (fErr) return sendJson(res, 500, { error: fErr.message });
        const ids = (rows || []).map((r) => r.id);
        if (ids.length > 0) {
          const { error: dErr } = await supabase
            .from("mgmt_ai_chats")
            .delete()
            .eq("owner_id", userId)
            .in("id", ids);
          if (dErr) return sendJson(res, 500, { error: dErr.message });
        }
        return sendJson(res, 200, { ok: true, clearedChatsCount: ids.length });
      }

      if (query.get("clear_all") === "1") {
        const { error: dErr } = await supabase
          .from("mgmt_ai_chats")
          .delete()
          .eq("owner_id", userId)
          .eq("role", session.role);
        if (dErr) return sendJson(res, 500, { error: dErr.message });
        return sendJson(res, 200, { ok: true, clearedAll: true });
      }

      const trimChatId = Number(query.get("clear_last5_msgs"));
      if (trimChatId) {
        const { data: existing, error: fErr } = await supabase
          .from("mgmt_ai_chats")
          .select("id, messages")
          .eq("id", trimChatId)
          .eq("owner_id", userId)
          .eq("role", session.role)
          .maybeSingle();

        if (fErr) return sendJson(res, 500, { error: fErr.message });
        if (!existing) return sendJson(res, 404, { error: "Chat not found." });

        const curMsgs = Array.isArray(existing.messages) ? existing.messages : [];
        const keptMsgs = curMsgs.length > 5 ? curMsgs.slice(0, curMsgs.length - 5) : [];
        const { data: updated, error: uErr } = await supabase
          .from("mgmt_ai_chats")
          .update({ messages: keptMsgs, updated_at: new Date().toISOString() })
          .eq("id", trimChatId)
          .eq("owner_id", userId)
          .select("id, role, title, messages, created_at, updated_at")
          .single();

        if (uErr) return sendJson(res, 500, { error: uErr.message });
        return sendJson(res, 200, { ok: true, chat: updated, removedCount: curMsgs.length - keptMsgs.length });
      }

      const chatId = Number(query.get("chatId"));
      if (chatId) {
        const { error: dErr } = await supabase
          .from("mgmt_ai_chats")
          .delete()
          .eq("id", chatId)
          .eq("owner_id", userId)
          .eq("role", session.role);
        if (dErr) return sendJson(res, 500, { error: dErr.message });
        return sendJson(res, 200, { ok: true, deletedChatId: chatId });
      }

      return sendJson(res, 400, { error: "Missing chat delete parameter." });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "EliteMind AI request failed." });
  }
};
