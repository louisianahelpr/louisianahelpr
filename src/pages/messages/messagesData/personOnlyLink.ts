import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import type { Conversation } from "@/components/messages/types";

/**
 * V-255: a link that names a person but no job (`/messages?userId=<id>`). Every chat here is one job and one other
 * person, so the link opens the newest chat with that person. With none, there is nothing a message could go
 * through, and the inbox shows who they are and why (DeepLinkPersonNotice) instead of a bare "No messages yet".
 */
export function newestThreadWith(list: readonly Conversation[], userId: string): Conversation | undefined {
  return list
    .filter((c) => c.otherUserId === userId && !c.teamThread)
    .sort((a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt))[0];
}

/** The person a `?userId=` link named, when the member has no chat with them (first name and photo when we have them). */
export type DeepLinkPerson = { userId: string; firstName: string | null; avatarUrl: string | null };

/** V-255: who the link named, read through get_safe_profiles. A failed read still gives a notice, just without a name. */
export async function fetchDeepLinkPerson(userId: string): Promise<DeepLinkPerson> {
  const { data, error } = await supabase.rpc("get_safe_profiles", { user_ids: [userId] });
  if (error) report(error, { severity: "warning", tags: { source: "personOnlyLink.name" } });
  const rows = (data ?? []) as { user_id?: string | null; full_name?: string | null; avatar_url?: string | null }[];
  const row = rows.find((r) => r.user_id === userId);
  const firstName = row?.full_name?.trim().split(/\s+/)[0] || null;
  return { userId, firstName, avatarUrl: row?.avatar_url || null };
}
