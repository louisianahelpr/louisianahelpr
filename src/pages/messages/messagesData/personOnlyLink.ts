import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enMessages";
import type { Conversation } from "@/components/messages/types";

/**
 * V-255: a link that names a person but no job (`/messages?userId=<id>`). Every chat here is one job and one other
 * person, so the link opens the newest chat with that person. With none, there is nothing a message could go
 * through, and the member reads why instead of a bare inbox.
 */
export function newestThreadWith(list: readonly Conversation[], userId: string): Conversation | undefined {
  return list
    .filter((c) => c.otherUserId === userId && !c.teamThread)
    .sort((a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt))[0];
}

/** V-255: "You can message Dana once one of you has applied to a job the other posted." (first name when we have it). */
export async function noThreadWithPersonCopy(userId: string): Promise<string> {
  const { data, error } = await supabase.rpc("get_safe_profiles", { user_ids: [userId] });
  if (error) report(error, { severity: "warning", tags: { source: "personOnlyLink.name" } });
  const rows = (data ?? []) as { user_id?: string | null; full_name?: string | null }[];
  const first = rows.find((r) => r.user_id === userId)?.full_name?.trim().split(/\s+/)[0] || null;
  return first
    ? wordInLang("msg.person.none", `You can message ${first} once one of you has applied to a job the other posted.`, { name: first })
    : wordInLang("msg.person.noneAnon", "You can message this person once one of you has applied to a job the other posted.");
}
