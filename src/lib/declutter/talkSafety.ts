/**
 * MNO-16 (messages audit 12-27): block the person who wrote a message in a Declutter chat (order, pickup or delivery).
 * The server finds who that is from the message and never says (declutter_block_talk_writer, 20261228102835); a report of
 * the message goes through the shared ReportDialog as 'declutter_talk_message'.
 */
import { supabase } from "@/integrations/supabase/client";
import { rpcData } from "@/lib/declutter/api";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";

export async function blockTalkWriter(messageId: string): Promise<void> {
  rpcData(await supabase.rpc("declutter_block_talk_writer", { p_message_id: messageId }), (e) => rpcErrorMessage("declutter_block_talk_writer", e));
}
