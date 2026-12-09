import { createClient } from "npm:@supabase/supabase-js@2";
import { boundedFetch } from "../_shared/boundedFetch.ts";
import { cronError, cronResult } from "../_shared/cron-result.ts";
import { serve } from "../_shared/buildStamp.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

/** FTU-0486: the broadcast kinds (every member gets them) and how long they stay, read or not. */
const BROADCAST_TYPES = ["job_match", "giveaway_reminders"];
const BROADCAST_DAYS = 14;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Verify cron secret
  const cronSecret = Deno.env.get("CRON_SECRET");
  const serviceRoleKey = (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || ((!cronSecret || authHeader !== `Bearer ${cronSecret}`) && (!serviceRoleKey || authHeader !== `Bearer ${serviceRoleKey}`))) {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
      { auth: { persistSession: false }, global: { fetch: boundedFetch() } }
    );

    // Delete read notifications older than 30 days
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 30);

    const { data, error } = await supabase
      .from("notifications")
      .delete()
      .eq("read", true)
      .lt("created_at", cutoff.toISOString())
      .select("id");

    if (error) throw error;

    // FTU-0486 (audit 12-03): statewide "New job posted" notices and giveaway reminders were deleted only once read,
    // so unread ones stayed forever and kept the Inbox badge high (313 job posts over 30 days old on 12-03). Those
    // two broadcast kinds go after 14 days, read or not. Personal notices keep the read-only rule above.
    const broadcastCutoff = new Date();
    broadcastCutoff.setDate(broadcastCutoff.getDate() - BROADCAST_DAYS);
    const { data: broadcast, error: broadcastError } = await supabase
      .from("notifications")
      .delete()
      .in("type", BROADCAST_TYPES)
      .lt("created_at", broadcastCutoff.toISOString())
      .select("id");

    if (broadcastError) throw broadcastError;

    const count = (data?.length ?? 0) + (broadcast?.length ?? 0);
    console.log(`[CLEANUP] Deleted ${data?.length ?? 0} old read notifications and ${broadcast?.length ?? 0} old broadcast notices`);

    // Nothing partial to report: the delete either applied or threw to the
    // catch. The value added here is `fn`, so the sweep attributes a failure to
    // this function rather than to cleanup-abandoned-accounts, which shares its
    // 0 9 * * * slot.
    return cronResult("cleanup-notifications", { deleted: count }, { count: 0 }, corsHeaders);
  } catch (err) {
    console.error("[CLEANUP] Error:", err);
    return cronError("cleanup-notifications", (err as Error).message, corsHeaders);
  }
});
