// Saved-helper availability push
//
// Re-engagement channel for customers who've saved helpers. When a
// helper opens up new weekend availability (or generally publishes
// new slots), customers who saved them get a "X has weekend openings"
// nudge. The cron drives helpers → customers, not the other way around,
// so the push only fires on actual change.
//
// Schedule (recommended): every 6 hours. Low frequency on purpose —
// we'd rather a delayed "Maria has Saturday open" than a hot-glove
// instant notification stream.
//
// Detection model (FTU-0661): a cursor per (customer_id, helper_id) on
// profiles.saved_helper_seen holds a FINGERPRINT of the helper's weekly open
// slots as last seen (./openings.ts). A nudge goes out only when a day turns
// on or a day's hours widen, and names the days. It used to hold the newest
// helper_availability.updated_at, but save_weekly_availability re-inserts the
// whole week on every Save, so an unchanged Save read as "new openings".

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.99.0";
import { boundedFetch } from "../_shared/boundedFetch.ts";
import { cronError, cronResult, defectTracker } from "../_shared/cron-result.ts";
import { serve } from "../_shared/buildStamp.ts";
import { availabilityFingerprint, openingsChange, type AvailabilityRow } from "./openings.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const cronSecret = Deno.env.get("CRON_SECRET");
  // With no service-role key, `createClient(url, undefined)` throws
  // "supabaseKey is required" RIGHT HERE — before the try/catch below and
  // before the auth check, which already tolerates a missing key. The caller
  // got an opaque 500 with no CORS headers and no clue why. Answer instead.
  if (!serviceRoleKey) {
    console.error("[saved-helper-availability-push] SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY is not configured");
    return new Response("Service role key not configured", { status: 503, headers: corsHeaders });
  }
  const supabase = createClient(supabaseUrl, serviceRoleKey, { global: { fetch: boundedFetch() } });

  const defects = defectTracker();

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || ((!cronSecret || authHeader !== `Bearer ${cronSecret}`) && (!serviceRoleKey || authHeader !== `Bearer ${serviceRoleKey}`))) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }

    // 1. Fetch all favorite_helpers pairs along with the latest
    //    availability cursor we've already notified about (NULL on
    //    first run for that pair).
    const { data: favorites, error: favsErr } = await supabase
      .from("favorite_helpers")
      .select("customer_id, helper_id");
    if (favsErr) throw favsErr;
    if (!favorites || favorites.length === 0) {
      return cronResult("saved-helper-availability-push", { pairs: 0, notified: 0 }, { count: 0 }, corsHeaders);
    }

    const helperIds = [...new Set(favorites.map((f) => f.helper_id))];

    // 2. Each helper's weekly open slots, as one fingerprint (FTU-0661).
    const { data: avail, error: availErr } = await supabase
      .from("helper_availability")
      .select("helper_id, day_of_week, start_time, end_time, specific_date, is_available")
      .in("helper_id", helperIds)
      // JOB-251: a day marked off (set_day_off, is_available = false) is never read here, so it is never news.
      .eq("is_available", true);
    if (availErr) throw availErr;
    const rowsByHelper = new Map<string, AvailabilityRow[]>();
    for (const a of avail ?? []) {
      const list = rowsByHelper.get(a.helper_id) ?? [];
      list.push(a);
      rowsByHelper.set(a.helper_id, list);
    }
    const fingerprintByHelper = new Map<string, string>();
    for (const id of helperIds) fingerprintByHelper.set(id, availabilityFingerprint(rowsByHelper.get(id) ?? []));

    // 3. Cursor table — track what we already notified per (customer, helper).
    //    We piggyback on a simple key/value structure stored as JSONB on
    //    profiles to avoid a separate migration for this lightweight signal.
    //    Schema: profiles.saved_helper_seen jsonb defaults '{}'.
    //    Map: { [helper_id]: availability fingerprint last seen } (an ISO
    //    timestamp from before FTU-0661 is replaced silently on the next run).
    const customerIds = [...new Set(favorites.map((f) => f.customer_id))];
    const { data: customerRows } = await supabase
      .from("profiles")
      .select("user_id, saved_helper_seen, full_name")
      .in("user_id", customerIds);
    const cursorByCustomer = new Map<string, Record<string, string>>();
    for (const c of customerRows ?? []) {
      cursorByCustomer.set(c.user_id, (c.saved_helper_seen as Record<string, string> | null) ?? {});
    }

    // Opt-in gate (owner, 2026-09-15): these nudges are OFF by default. Only
    // customers who turned on `notification_preferences.saved_helper_availability`
    // receive them. A customer with no preferences row has not opted in and is
    // skipped — so no in-app notification row and no device push. This also
    // means an orphan `favorite_helpers` row (a customer_id in neither profiles
    // nor auth.users) can never be notified, closing the duplicate stream the
    // block below documents at its other source.
    const { data: prefRows } = await supabase
      .from("notification_preferences")
      .select("user_id")
      .in("user_id", customerIds)
      .eq("saved_helper_availability", true);
    const optedIn = new Set<string>((prefRows ?? []).map((p) => p.user_id));
    // A customer with NO `profiles` row has nowhere to store a cursor. Step 6's
    // `.update(...).eq("user_id", id)` then matches zero rows and — this is the
    // whole defect — PostgREST reports `{ data: null, error: null }`, so the
    // "best-effort" write below logged nothing and the cursor stayed empty.
    // Every run therefore re-sent the identical notification, forever: prod held
    // 20 copies each of two "updated availability" rows for customer
    // e977a30f-…, one per 6-hourly tick since 2026-09-07, still growing.
    // `favorite_helpers` has no FK to `profiles` (orphan rows are real — 7 of
    // the 12 pairs in prod point at a customer_id that is in neither `profiles`
    // nor `auth.users`), so this is reachable without any bug elsewhere.
    // No cursor storage ⇒ do not notify. One un-sent nudge to an account that
    // does not exist beats an unbounded duplicate stream to one that does.

    // 4. Pull helper names so the notification message can name the helper.
    const { data: helperProfiles } = await supabase
      .from("profiles")
      .select("user_id, full_name")
      .in("user_id", helperIds);
    const helperNameMap = new Map<string, string>();
    for (const h of helperProfiles ?? []) {
      const first = (h.full_name ?? "").trim().split(/\s+/)[0] || "Your Helpr";
      helperNameMap.set(h.user_id, first);
    }

    // 5. For each pair, decide if there's a fresh availability update.
    const notifications: Array<{
      user_id: string;
      title: string;
      message: string;
      type: string;
      link: string;
      read: boolean;
    }> = [];
    const cursorUpdates = new Map<string, Record<string, string>>();

    for (const fav of favorites) {
      const latest = fingerprintByHelper.get(fav.helper_id);
      if (latest === undefined) continue;
      if (!cursorByCustomer.has(fav.customer_id)) {
        // Data-integrity signal, checked BEFORE the opt-in gate: a
        // favorite_helpers row pointing at a customer with no profiles row is
        // an orphan worth surfacing regardless of preference.
        defects.record(`no profiles row for customer ${fav.customer_id} — cursor cannot be stored, skipping`);
        continue;
      }
      // Opt-in gate (owner, 2026-09-15): skip customers who have not enabled
      // saved-helper nudges (the default). No defect recorded — a deliberate
      // no-send, not a fault.
      if (!optedIn.has(fav.customer_id)) continue;
      const cursor = cursorByCustomer.get(fav.customer_id) ?? {};
      const lastSeen = cursor[fav.helper_id];
      if (lastSeen === latest) continue;
      const change = openingsChange(lastSeen, latest);

      // FTU-0661: only a day turning on or hours widening is news; a narrowed or re-saved week just moves the
      // cursor. The words stay JOB-182's one name (and their Spanish shape in _shared/noticeEs.ts).
      if (change.kind === "opened") {
        const helperName = helperNameMap.get(fav.helper_id) ?? "Your Helpr";
        notifications.push({
          user_id: fav.customer_id,
          title: `${helperName} updated availability`,
          // JOB-182 / FTU-0200 (fix queue 1203 Q4-58, Jobs small call Q22): the one name for it, "offer ... a job". Its
          // Spanish shape is in _shared/noticeEs.ts.
          message: `${helperName} has new openings. Tap to offer them a job.`,
          type: "info",
          link: `/post-job?offerTo=${fav.helper_id}`,
          read: false,
        });
      }
      // Stage the cursor bump.
      const next = cursorUpdates.get(fav.customer_id) ?? cursor;
      next[fav.helper_id] = latest;
      cursorUpdates.set(fav.customer_id, next);
    }

    if (notifications.length > 0) {
      const { error: notifyErr } = await supabase.from("notifications").insert(notifications);
      if (notifyErr) throw notifyErr;
    }

    // 6. Persist the cursor bumps. Best-effort — if any single update
    //    fails we still return success for the run since the notifications
    //    already went out (better one extra ping next run than silent loss).
    for (const [customerId, cursor] of cursorUpdates) {
      // `.select("user_id")`: a zero-row UPDATE returns a null error, which is
      // exactly how this cursor silently never advanced. Nothing here may close
      // on `error === null`.
      const { data: bumped, error: updateErr } = await supabase
        .from("profiles")
        .update({ saved_helper_seen: cursor })
        .eq("user_id", customerId)
        .select("user_id");
      if (updateErr) {
        console.warn("cursor update failed:", customerId, updateErr.message);
        // A cursor that never advances re-pings the same customer about the
        // same helper on every run — indefinitely, at 200.
        defects.record(`cursor update ${customerId}: ${updateErr.message}`);
      } else if (!bumped || bumped.length === 0) {
        console.warn("cursor update matched 0 rows:", customerId);
        defects.record(`cursor update ${customerId}: matched 0 rows — cursor did not advance`);
      }
    }

    return cronResult(
      "saved-helper-availability-push",
      { pairs: favorites.length, notified: notifications.length },
      defects.defects,
      corsHeaders,
    );
  } catch (error: any) {
    console.error("saved-helper-availability-push error:", error?.message ?? error);
    return cronError("saved-helper-availability-push", error?.message ?? "push failed", corsHeaders);
  }
});
