import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { isInQuietHours } from "@/lib/quietHours";
import { teamThreadKey } from "@/lib/teamThread";
import { categoryAllows, loadArrivalLookups, resetArrivalCategory } from "./arrivalCategory";
import type { Notification } from "./types";

/**
 * Whether a live arrival on the website may chime and show its toast (JOB-607 / FTU-0498, fix queue 12-03 Q4-61).
 *
 * The server push (fan_out_push_on_notification + send-push-notification) is the path that honours the member's
 * settings, and it delivers the alert when the tab is in the background. The page itself only adds a chime and a
 * toast while it is on screen, and only when the member would get a push for it too:
 *   - Push on (All notifications), and outside their quiet hours;
 *   - the row's own switch on: its Job reminders switch or its category's Push switch (arrivalCategory.ts);
 *   - never for the broadcast kinds (new job matches, giveaway reminders): those are many a day, read in the Inbox;
 *   - never for a message in the chat the member has open right now.
 */

/** The broadcast kinds that never chime or pop up on the website. */
const QUIET_ARRIVAL_TYPES: ReadonlySet<string> = new Set(["job_match", "giveaway_reminders"]);

/** The member's whole notification_preferences row (the category columns are read by name, like the push). */
type ArrivalPrefs = { push_enabled: boolean; quiet_start: string | null; quiet_end: string | null } & Record<string, unknown>;
const PREFS_TTL_MS = 5 * 60_000;
let cached: { userId: string; at: number; prefs: ArrivalPrefs | null } | null = null;
let openChat: { jobId: string; otherUserId: string } | null = null;

/** The Messages page says which job chat is open (null when none), so its own messages do not chime. Returns the
 * clean-up for an effect: the chat is no longer open. */
export function setOpenChat(chat: { jobId: string; otherUserId: string | null } | null): () => void {
  const mine = chat && chat.otherUserId ? { jobId: chat.jobId, otherUserId: chat.otherUserId } : null;
  openChat = mine;
  return () => { if (openChat === mine) openChat = null; };
}

/** Test seam: forget the cached settings and the open chat. */
export function resetArrivalGate(): void {
  cached = null;
  openChat = null;
  resetArrivalCategory();
}

async function loadPrefs(userId: string): Promise<ArrivalPrefs | null> {
  if (cached && cached.userId === userId && Date.now() - cached.at < PREFS_TTL_MS) return cached.prefs;
  const { data, error } = await supabase
    .from("notification_preferences")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    // The server push still applies the real settings; here an unread setting means the row arrives in the badge
    // without a chime (never a chime the member may have turned off).
    report(error, { severity: "warning", tags: { area: "notifications", op: "arrivalPrefs" } });
    return null;
  }
  // No row = the column defaults: push on, no quiet hours, each category at its default (categoryAllows).
  const prefs: ArrivalPrefs = data ? { ...data } : { push_enabled: true, quiet_start: null, quiet_end: null };
  cached = { userId, at: Date.now(), prefs };
  return prefs;
}

/** Is this the link of the chat on screen? The phone's push listener asks too (nativePush.ts, MNO-27). */
export function isOpenChatLink(link: string | null): boolean {
  if (!openChat || !link) return false;
  const q = link.indexOf("?");
  if (q < 0) return false;
  const params = new URLSearchParams(link.slice(q + 1));
  // A support chat is one chat whichever staff member wrote.
  const teamThread = params.get("teamThread");
  if (teamThread) return openChat.jobId === teamThreadKey(teamThread);
  return params.get("jobId") === openChat.jobId && params.get("userId") === openChat.otherUserId;
}

export async function arrivalMayAlert(n: Notification, now: Date = new Date()): Promise<boolean> {
  if (typeof document === "undefined" || document.visibilityState !== "visible") return false;
  if (QUIET_ARRIVAL_TYPES.has(n.type)) return false;
  if (n.type === "message" && isOpenChatLink(n.link)) return false;
  const prefs = await loadPrefs(n.user_id);
  if (!prefs || !prefs.push_enabled) return false;
  if (prefs.quiet_start && prefs.quiet_end && isInQuietHours(prefs.quiet_start, prefs.quiet_end, now)) return false;
  const lookups = await loadArrivalLookups();
  // Unread lookups: the row still arrives in the badge, without a chime the member may have switched off.
  if (!lookups) return false;
  return categoryAllows(n, prefs, lookups);
}
