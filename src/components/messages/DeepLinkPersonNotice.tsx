import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { MessageCircle } from "lucide-react";
import UserAvatar from "@/components/UserAvatar";
import { EmptyState, MAIN_TAB_EMPTY_BODY_LINES } from "@/components/ui/EmptyState";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import { memberProfilePath } from "@/lib/profileLink/memberProfilePath";
import type { InboxLeadPanel } from "./SectionInboxEmpty";
import type { DeepLinkPerson } from "@/pages/messages/messagesData/personOnlyLink";

/**
 * V-255: `/messages?userId=<person>` when the member has no chat with that person. It stays in the inbox until the
 * member leaves the page (a toast over the bare "No messages yet" was gone in 4 seconds and said nothing after).
 * `full`: the inbox is empty, so it takes the empty state's place; otherwise a card above the member's threads.
 */
function DeepLinkPersonNotice({ person, full }: { person: DeepLinkPerson; full: boolean }) {
  const navigate = useNavigate();
  const name = person.firstName;
  const title = name ? t("msg.person.noneTitle", { name }) : t("msg.person.noneTitleAnon");
  const body = name ? t("msg.person.none", { name }) : t("msg.person.noneAnon");
  const profile = (
    <BarkPillButton variant="outline" onClick={() => navigate(memberProfilePath(person.userId))}>
      {t("msg.person.profile")}
    </BarkPillButton>
  );
  if (full) {
    return (
      <div className="flex-1 min-h-0 flex" data-deep-link-person={person.userId}>
        <EmptyState
          icon={MessageCircle}
          illustration={<UserAvatar userId={person.userId} src={person.avatarUrl} name={name} pixelSize={72} className="h-[72px] w-[72px]" fallbackClassName="text-ds-20" />}
          title={title}
          body={body}
          bodyLines={MAIN_TAB_EMPTY_BODY_LINES}
          action={profile}
        />
      </div>
    );
  }
  return (
    <div data-deep-link-person={person.userId} className="mx-3 mt-3 flex min-w-0 items-start gap-3 rounded-[20px] border border-border bg-card px-4 py-4 text-left">
      <UserAvatar userId={person.userId} src={person.avatarUrl} name={name} pixelSize={44} className="h-11 w-11 shrink-0" fallbackClassName="text-ds-13" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-sans text-ds-15 font-bold leading-tight break-words text-foreground">{title}</p>
        <p className="font-sans text-ds-13 leading-relaxed break-words text-muted-foreground">{body}</p>
        <div className="pt-1">{profile}</div>
      </div>
    </div>
  );
}

/**
 * The inbox lead for that notice. With no threads it is given the empty state and shows the notice in its place;
 * a section lead already there (the shop chats) still draws under it, never the generic empty state.
 */
export function deepLinkPersonLead(person: DeepLinkPerson, Base: InboxLeadPanel | null): InboxLeadPanel {
  function PersonLead({ empty, query }: { empty: ReactNode; query?: string }) {
    // SHO-395: while searching, only the lead's own matches (the person notice is not a search result).
    if (query) return Base ? <Base empty={empty} query={query} /> : <>{empty}</>;
    return (
      <>
        <DeepLinkPersonNotice person={person} full={empty != null && !Base} />
        {Base ? <Base empty={null} /> : null}
      </>
    );
  }
  return PersonLead;
}
