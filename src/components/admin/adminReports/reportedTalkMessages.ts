/**
 * The reports queue's half for a message in a Declutter order, pickup or delivery chat (MNO-16, 20261228102835).
 * `reported_id` is the message's id, never a person; the writer is read as admin, because the report's own copy, which
 * its reporter can read, never says who wrote it.
 */
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";

export const DECLUTTER_TALK_REPORT = "declutter_talk_message";

type ReportedTalkMessage = { reported_id: string; writer: string | null; chat: string; writer_side: string };

/** Messages by id. A failed read is reported and yields an empty map (each row then reads "... unavailable"). */
export async function hydrateReportedTalkMessages(rows: { reported_type: string; reported_id: string }[]): Promise<{
  talkMessages: Map<string, ReportedTalkMessage>;
  failed: boolean;
}> {
  const ids = [...new Set(rows.filter((r) => r.reported_type === DECLUTTER_TALK_REPORT).map((r) => r.reported_id))];
  const talkMessages = new Map<string, ReportedTalkMessage>();
  if (ids.length === 0) return { talkMessages, failed: false };
  const { data, error } = await supabase.rpc("declutter_admin_reported_talk_messages", { p_ids: ids });
  if (error) {
    report(error, { severity: "warning", tags: { source: "AdminReports.hydrateTalkMessages" } });
    return { talkMessages, failed: true };
  }
  for (const m of data ?? []) talkMessages.set(m.reported_id, m);
  return { talkMessages, failed: false };
}

/** What the card calls it: "Message from the seller in an order chat". */
export function talkMessageSubject(m: ReportedTalkMessage | undefined, failed: boolean): string {
  if (m) return `Message from the ${m.writer_side === "helpr" ? "Helpr" : m.writer_side} in ${m.chat === "order chat" ? "an" : "a"} ${m.chat}`;
  return failed ? "Declutter message unavailable" : "Deleted Declutter message";
}
