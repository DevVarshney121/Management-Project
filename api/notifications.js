const { getQuery, readJsonBody, sendJson } = require("../lib/http");
const { cleanPhoneNumber, requireAuth } = require("../lib/auth");
const { sendCloudWhatsAppMessage, signInStatelessAdmin } = require("../lib/supabase");

function makeWhatsAppUrl(phone, text, mode = "web") {
  const cleaned = cleanPhoneNumber(phone);
  if (!cleaned) return "";
  const encoded = encodeURIComponent(text);
  if (mode === "desktop") {
    return `whatsapp://send?phone=${cleaned}&text=${encoded}`;
  }
  return `https://wa.me/${cleaned}?text=${encoded}`;
}

/**
 * /api/notifications
 * GET   -> List recent in-app + WhatsApp notifications
 * POST  -> Send a notification simultaneously to Admin & Client (In-app + Cloud WhatsApp / wa.me)
 * PATCH -> Mark notifications as read for current role
 */
module.exports = async function handler(req, res) {
  try {
    if (req.method === "GET") {
      const session = requireAuth(req, res);
      if (!session) return;

      const { supabase, userId } = await signInStatelessAdmin();
      const { data, error } = await supabase
        .from("mgmt_notifications")
        .select("*")
        .eq("owner_id", userId)
        .order("created_at", { ascending: false })
        .limit(40);

      if (error) return sendJson(res, 500, { error: error.message });
      return sendJson(res, 200, { ok: true, notifications: data || [] });
    }

    if (req.method === "POST") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const body = await readJsonBody(req);
      const title = String(body?.title || "Report Updated & Ready").trim();
      const message = String(body?.message || "").trim();
      const billingMonth = String(body?.billing_month || "").trim();

      if (!message) {
        return sendJson(res, 400, { error: "Notification message cannot be empty." });
      }

      const { supabase, userId } = await signInStatelessAdmin();
      const { data: settings } = await supabase
        .from("mgmt_settings")
        .select("pg_name, owner_phone, client_phone, whatsapp_mode")
        .eq("owner_id", userId)
        .maybeSingle();

      const adminPhone = cleanPhoneNumber(settings?.owner_phone || "918006234586");
      const clientPhone = cleanPhoneNumber(settings?.client_phone || "");
      const mode = settings?.whatsapp_mode || "web";
      const fullText = `*${settings?.pg_name || "The Elite Stay PG"}*\n${title}\n\n${message}`;

      const [adminRes, clientRes] = await Promise.all([
        adminPhone ? sendCloudWhatsAppMessage(adminPhone, fullText) : Promise.resolve({ sent: false }),
        clientPhone ? sendCloudWhatsAppMessage(clientPhone, fullText) : Promise.resolve({ sent: false }),
      ]);

      const { data: saved, error } = await supabase
        .from("mgmt_notifications")
        .insert({
          owner_id: userId,
          billing_month: billingMonth,
          title,
          message,
          target_role: "both",
          category: "whatsapp",
          whatsapp_sent_admin: adminRes.sent,
          whatsapp_sent_client: clientRes.sent,
        })
        .select("*")
        .single();

      if (error) return sendJson(res, 500, { error: error.message });

      return sendJson(res, 201, {
        ok: true,
        notification: saved,
        whatsappLinks: {
          adminUrl: adminPhone ? makeWhatsAppUrl(adminPhone, fullText, mode) : "",
          clientUrl: clientPhone ? makeWhatsAppUrl(clientPhone, fullText, mode) : "",
          cloudAdminSent: adminRes.sent,
          cloudClientSent: clientRes.sent,
        },
      });
    }

    if (req.method === "PATCH") {
      const session = requireAuth(req, res);
      if (!session) return;

      const { supabase, userId } = await signInStatelessAdmin();
      const field = session.role === "admin" ? { is_read_admin: true } : { is_read_client: true };

      const { error } = await supabase
        .from("mgmt_notifications")
        .update(field)
        .eq("owner_id", userId)
        .eq(session.role === "admin" ? "is_read_admin" : "is_read_client", false);

      if (error) return sendJson(res, 500, { error: error.message });
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "DELETE") {
      const session = requireAuth(req, res, { adminOnly: true });
      if (!session) return;

      const query = getQuery(req);
      const { supabase, userId } = await signInStatelessAdmin();

      if (query.get("clear_last5") === "1") {
        const { data: rows, error: fErr } = await supabase
          .from("mgmt_notifications")
          .select("id")
          .eq("owner_id", userId)
          .order("created_at", { ascending: false })
          .limit(5);

        if (fErr) return sendJson(res, 500, { error: fErr.message });
        const ids = (rows || []).map((r) => r.id);
        if (ids.length > 0) {
          const { error: dErr } = await supabase
            .from("mgmt_notifications")
            .delete()
            .eq("owner_id", userId)
            .in("id", ids);
          if (dErr) return sendJson(res, 500, { error: dErr.message });
        }
        return sendJson(res, 200, { ok: true, deletedIds: ids });
      }

      const id = Number(query.get("id"));
      if (!id) {
        return sendJson(res, 400, { error: "Missing notification id." });
      }

      const { error: dErr } = await supabase
        .from("mgmt_notifications")
        .delete()
        .eq("id", id)
        .eq("owner_id", userId);

      if (dErr) return sendJson(res, 500, { error: dErr.message });
      return sendJson(res, 200, { ok: true, deletedId: id });
    }

    return sendJson(res, 405, { error: "Method not allowed." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Notifications API error." });
  }
};
