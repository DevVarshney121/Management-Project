/**
 * Helper to automatically mirror Resident Profiles to the user's Google Apps Script Web App
 * so a live copy is always maintained inside their personal Google Sheet & Drive.
 */
async function syncProfilesToGoogleSheet(supabase, userId) {
  try {
    const { data: settings } = await supabase
      .from("mgmt_settings")
      .select("pg_name, google_backup_webhook")
      .eq("owner_id", userId)
      .maybeSingle();

    const webhookUrl = String(settings?.google_backup_webhook || "").trim();
    if (!webhookUrl || !webhookUrl.startsWith("https://")) {
      return { synced: false, reason: "webhook_not_configured" };
    }

    const [{ data: profiles, error }, { data: expenses }, { data: payments }] = await Promise.all([
      supabase
        .from("mgmt_profiles")
        .select("*")
        .eq("owner_id", userId)
        .eq("is_active", true)
        .order("billing_month", { ascending: true })
        .order("id", { ascending: true }),
      supabase
        .from("mgmt_expenses")
        .select("*")
        .eq("owner_id", userId)
        .order("billing_month", { ascending: true })
        .order("expense_date", { ascending: true })
        .order("id", { ascending: true }),
      supabase
        .from("mgmt_payments")
        .select("*")
        .eq("owner_id", userId)
        .order("billing_month", { ascending: true })
        .order("payment_timestamp", { ascending: true })
        .order("id", { ascending: true }),
    ]);

    if (error) {
      return { synced: false, reason: error.message };
    }

    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "The Elite Stay PG — Management Project",
        pgName: settings.pg_name || "The Elite Stay PG",
        syncedAt: new Date().toISOString(),
        totalProfiles: (profiles || []).length,
        profiles: profiles || [],
        expenses: expenses || [],
        payments: payments || [],
      }),
    });

    if (!res.ok) {
      return { synced: false, reason: `Google webhook returned HTTP ${res.status}` };
    }

    return { synced: true, count: (profiles || []).length };
  } catch (err) {
    return { synced: false, reason: err?.message || "Google sync failed" };
  }
}

module.exports = {
  syncProfilesToGoogleSheet,
};
