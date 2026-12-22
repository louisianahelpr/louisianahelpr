import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";
import type React from "react";
import type { AddFormState, StrConnection } from "./types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
/**
 * Q1996: what the host is told after "Connect calendar". The connection row is saved first, then str-ical-sync runs
 * once for it; its answer is `{ synced, results: [{ connection_id, turnovers_imported?, error? }] }`. A saved row
 * whose first read failed must not say a plain "Calendar connected" while the card below already reads
 * "Sync failed". `syncError` is that first result's error (null when the read worked, or when no answer came back:
 * the 6-hourly cron syncs it then, and the card shows the outcome). It is safe to show: str-ical-sync only ever answers
 * with sanitizeSyncError()'s own sentences (supabase/functions/str-ical-sync/syncError.ts), never the raw error.
 */
export function connectedToastText(syncError: string | null): string {
  return syncError ? wordInLang("jt.str.calendarSavedButWeCouldnt", `Calendar saved, but we couldn't read it yet: ${syncError}`, { error: syncError }) : wordInLang("jt.str.calendarConnected", "Calendar connected");
}

/** The first result's error from a str-ical-sync answer, or null. Anything unreadable is null (see above). */
export function firstSyncError(body: unknown): string | null {
  const results = (body as { results?: Array<{ error?: unknown }> } | null)?.results;
  const err = Array.isArray(results) ? results[0]?.error : undefined;
  return typeof err === "string" && err.trim() ? err.trim() : null;
}

export function formatSyncTime(ts: string | null): string {
  if (!ts) return wordInLang("jt.str.neverSynced", "Never synced");
  const d = new Date(ts);
  const now = Date.now();
  const diff = now - d.getTime();
  if (diff < 60_000) return wordInLang("jt.str.justSynced", "Just synced");
  if (diff < 3_600_000) return wordInLang("jt.str.mAgo", `${Math.round(diff / 60_000)}m ago`, { n: Math.round(diff / 60_000) });
  if (diff < 86_400_000) return wordInLang("jt.str.hAgo", `${Math.round(diff / 3_600_000)}h ago`, { n: Math.round(diff / 3_600_000) });
  return d.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "short", day: "numeric" });
}

// ---------------------------------------------------------------------------
// Styles (matching SubscriptionPage / StrSettings design language)
//
// DELIBERATE deviation from the app's `rounded-2xl liquid-glass p-card` card
// convention: /str-settings shares SubscriptionPage's premium-surface
// treatment (burnt-sienna wash over --surface-premium, bark hairline) so the
// two paid-feature screens read as one product tier. `liquid-glass`'s flat
// white fill would flatten that gradient away. Radius/padding stay on the
// call sites because several of these containers are edge-to-edge (their rows
// own the padding) — see StrSettings.tsx and ConnectionCard.tsx.
// ---------------------------------------------------------------------------
export const cardStyle: React.CSSProperties = {
  background:
    "radial-gradient(70% 90% at 100% 0%, hsl(var(--burnt-sienna) / 0.06) 0%, transparent 55%), " +
    "var(--surface-premium)",
  border: "0.5px solid hsl(var(--bark) / 0.18)",
  borderColor: "hsl(var(--bark) / 0.18)",
  boxShadow:
    "inset 0 1px 1px 0 rgba(255,255,255,0.55), " +
    "0 1px 2px hsl(var(--olivewood) / 0.06), " +
    "0 8px 20px -6px hsl(var(--olivewood) / 0.10)",
};

/**
 * FTU-0635: a connected calendar as the add form's values, so Edit opens filled in. A budget never set stays empty
 * (the form asks for one when the cleaning switch is on), never a made-up figure.
 */
export function connectionForm(conn: StrConnection): AddFormState {
  return {
    platform: conn.platform,
    ical_url: conn.ical_url,
    property_name: conn.property_name ?? "",
    property_address: conn.property_address ?? "",
    auto_create_cleaning: conn.auto_create_cleaning,
    cleaning_budget: conn.cleaning_budget != null ? String(conn.cleaning_budget) : "",
    cleaning_notes: conn.cleaning_notes ?? "",
  };
}
