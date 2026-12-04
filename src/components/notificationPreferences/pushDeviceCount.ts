/**
 * How many devices can get a push: phones (push_tokens) plus browsers (push_subscriptions, JOB-543:
 * send-push-notification sends there too). Moved unchanged out of NotificationPreferences.tsx (2026-12-03) to keep
 * that screen under the 600-line component threshold.
 *
 * Q2321: a failed count read is "don't know" (null), not zero devices.
 */
import { supabase } from "@/integrations/supabase/client";

export async function readPushDeviceCount(userId: string): Promise<number | null> {
  // head:true so we only get the count, not rows.
  const [tokenRead, webSubRead] = await Promise.all([
    supabase.from("push_tokens").select("*", { count: "exact", head: true }).eq("user_id", userId),
    supabase.from("push_subscriptions").select("*", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  if (tokenRead.error || webSubRead.error) {
    console.error("[NotificationPreferences] failed to count registered devices:", tokenRead.error ?? webSubRead.error);
    return null;
  }
  return (tokenRead.count ?? 0) + (webSubRead.count ?? 0);
}
