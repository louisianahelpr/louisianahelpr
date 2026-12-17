import type { ComponentType, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { EmptyState, MAIN_TAB_EMPTY_BODY_LINES } from "@/components/ui/EmptyState";
import { BarkPillButton } from "@/components/ui/BarkPillButton";

/**
 * What a Declutter / Shops / Homes inbox tab shows while it has no threads (useMessageSections). `Lead` is a
 * section's own list that is not message threads (Shops' and Homes' chat lists): drawn above the chip's threads, and
 * given the empty state to show in its place only when it has nothing either. Declutter's order chats were a Lead
 * until F420 (audit 11-10); they are now rows in the list itself (ConversationListBody, OrderTalkRow).
 */
/** A panel that leads a section's inbox (S2-016: the shop chats), given the empty box to show when it has nothing. */
export type InboxLeadPanel = ComponentType<{ empty: ReactNode; query?: string }>;
export type SectionEmpty = {
  icon: LucideIcon; title: string; body: string; action?: { label: string; to: string };
  Lead?: InboxLeadPanel;
};

/** The same EmptyState box as the Jobs inbox's, with the section's own icon and words. */
export function SectionInboxEmpty({ empty, onGo }: { empty: SectionEmpty; onGo: (to: string) => void }) {
  const box = (
    <EmptyState
      icon={empty.icon}
      title={empty.title}
      bodyLines={MAIN_TAB_EMPTY_BODY_LINES} body={empty.body}
      action={empty.action ? <BarkPillButton onClick={() => onGo(empty.action!.to)}>{empty.action.label}</BarkPillButton> : undefined}
    />
  );
  return empty.Lead ? <empty.Lead empty={box} /> : box;
}
