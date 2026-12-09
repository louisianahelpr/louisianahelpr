/**
 * ConversationListBody's props (moved out of ConversationListBody.tsx, a god component, on 2026-12-03).
 */
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from "react";
import type { NavigateFunction } from "react-router-dom";
import type { InboxLeadPanel, SectionEmpty } from "./SectionInboxEmpty";
import type { InboxView } from "@/lib/inboxDefault";
import type { VirtualListHandle } from "@/components/VirtualList";
import type { OrderTalkInbox } from "./DeclutterOrderTalkInbox";
import type { Conversation } from "./types";
import type { RowMuteActions } from "./ConversationRowLongPress";

export interface ConversationListBodyProps {
  /** F420: the Declutter order chats that belong under this chip (useMessageSections), or null when none do. */
  orderTalks: OrderTalkInbox | null;
  inboxLead?: InboxLeadPanel | null;
  loading: boolean;
  loadError: boolean;
  conversations: Conversation[];
  retryInbox: () => void | Promise<void>;
  isSpecialFilterView: boolean;
  containerRef: RefObject<HTMLDivElement>;
  pullDistance: number;
  refreshing: boolean;
  isPulling: boolean;
  canTrigger: boolean;
  sectionEmpty: SectionEmpty | null;
  navigate: NavigateFunction;
  mainEmptyBody: string;
  /** FTU-1133: Declutter is on; the empty inbox adds a Browse Declutter link. */
  browseDeclutter?: boolean;
  isWebDesktop: boolean;
  inboxTab: InboxView;
  searchQuery: string;
  agedOutCount: number;
  cachedHiddenUnread: number;
  dismissedHiddenUnread: number;
  hiddenUnreadCount: number;
  setInboxFilter: Dispatch<SetStateAction<string | null>>;
  dismissHiddenUnread: () => void;
  noTabMatches: boolean;
  allTabConversations: Conversation[];
  noSearchMatches: boolean;
  selectMode: boolean;
  showAllConvos: boolean;
  filteredConversations: Conversation[];
  listHandleRef: MutableRefObject<VirtualListHandle | null>;
  pinnedSetForRender: Set<string>;
  activeKey: string | null;
  selectedKeys: Set<string>;
  isRecentlyDeletedView: boolean;
  userId: string | null;
  openConvo: (convo: Conversation) => void;
  toggleSelect: (c: Conversation) => void;
  handleArchive: (convo: Conversation) => void;
  onDeleteForMe?: (convo: Conversation) => void; // "Delete for me" confirm: the desktop ⋯ menu and the phone swipe
  rowMute?: RowMuteActions; // FTU-0464: Mute / Unmute in the phone row's long-press sheet (the chat header's handlers)
  handleTogglePin: (convo: Conversation) => void;
  setShowAllConvos: Dispatch<SetStateAction<boolean>>;
  hasThreads: boolean;
  embedded: boolean;
  exitSelectMode: () => void;
  handleBatchDelete: () => void;
  /** The most threads one multi-select may hold (ConversationList's MAX_SELECT). */
  maxSelect: number;
  /** The rendered-list cap before "Show all" (ConversationList's CONVO_LIMIT). */
  convoLimit: number;
}
