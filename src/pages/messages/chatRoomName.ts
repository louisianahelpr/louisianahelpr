import type { Conversation } from "@/components/messages/types";

/**
 * The room two people in a chat share for "online" and "typing" (useChatPresence adds "presence-"). The two ids are in
 * order, so both sides open the same one. A team thread is one room whichever staff member has it open (review #6).
 * The database lets in only the people these names name: 20261228062000_chat_rooms_only_for_the_two_people.sql (SEQ-11).
 * Keep the two in step; src/test/chatRoomsArePrivate.test.ts does.
 */
export function chatRoomName(convo: Pick<Conversation, "jobId" | "otherUserId" | "teamThread"> | null, userId: string | null | undefined): string {
  if (!convo) return "none";
  return convo.teamThread ? `chat-${convo.jobId}` : `chat-${convo.jobId}-${[userId, convo.otherUserId].sort().join("-")}`;
}
