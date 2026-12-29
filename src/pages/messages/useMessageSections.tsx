import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import { navKey } from "@/lib/i18n/navLabels";
import { lazy, Suspense, useCallback, useEffect, useMemo, type ReactNode } from "react";
import { FilterChips } from "@/components/ui/FilterChips";
import { useSearchParams } from "react-router-dom";
import { MailCheck } from "lucide-react";
import { sectionByKey, type SectionKey } from "@/components/sections/sectionsConfig";
import { useSectionPrefs } from "@/components/sections/useSectionPrefs";
import { useQuery } from "@tanstack/react-query";
import { loadModule, untilReload } from "@/lib/loadModule";
import { useFeature } from "@/hooks/useFeature";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useOpenToEveryoneAnswer } from "@/components/landing/useSectionsOpen";
import type { Conversation } from "@/components/messages/types";
import type { OrderTalkInbox } from "@/components/messages/DeclutterOrderTalkInbox";
import type { SectionEmpty } from "@/components/messages/SectionInboxEmpty";
import { deepLinkPersonLead } from "@/components/messages/DeepLinkPersonNotice";
import type { DeepLinkPerson } from "@/pages/messages/messagesData/personOnlyLink";
import { fetchMyOrderTalks, MY_ORDER_TALKS_KEY, type OrderTalkListRow } from "@/lib/declutter/orderTalk";
import { offerFirstRows, takeFirstRows } from "@/lib/firstRowsHandoff";
import type { HomeTalkRow } from "@/lib/rentals/talk";
import { ORDER_TALKS_UNREAD_EVENT, orderTalksToDo, unreadOrderTalks } from "@/lib/declutter/orderTalkUnread";
import { fetchShopTalkSummary, SHOP_TALKS_SUMMARY_KEY, SHOP_TALKS_UNREAD_EVENT } from "@/lib/shops/talkUnread";
import { HOME_TALKS_UNREAD_EVENT } from "@/lib/rentals/talkUnread";
import {
  coerceInboxFilter,
  messageSectionTabs,
  SECTION_INBOX_EMPTY,
  mainInboxEmptyBody,
  threadSection,
  threadsForFilter,
  type InboxFilter,
} from "@/components/messages/messageSections";

// Q1947: Messages -> Shops lists the member's shop chats (ShopTalkInbox). Its own chunk: only a member with Shops on
// the Shops chip loads it, so the inbox every signed-in member opens does not carry the Shops chat sheet.
/** The section chips' words: the nav's own keys, so Spanish reads Trabajos / Declutter / Tiendas / Casas. */
const SECTION_CHIP_KEY: Partial<Record<SectionKey, "nav.jobs" | "nav.declutter" | "nav.shops" | "nav.homes">> = {
  jobs: "nav.jobs", declutter: "nav.declutter", shops: "nav.shops", homes: "nav.homes",
};

const ShopTalkRows = lazy(() => import("@/components/messages/ShopTalkInbox").then((m) => ({ default: m.ShopTalkRows })));
function ShopTalkLead({ empty, query }: { empty: ReactNode; query?: string }) {
  return <Suspense fallback={null}><ShopTalkRows empty={empty} query={query} /></Suspense>;
}
// S2-016 (Shops audit 2): under Unread, only the shop chats with an unread message.
function ShopTalkUnreadLead({ empty, query }: { empty: ReactNode; query?: string }) {
  return <Suspense fallback={null}><ShopTalkRows empty={empty} onlyUnread query={query} /></Suspense>;
}
// Q2209 (audit 11-05 A-H1): Messages -> Homes lists the member's Homes chats (HomeTalkInbox), in its own chunk the
// same way: only a member with Homes on the Homes chip loads it.
const HomeTalkRows = lazy(() => import("@/components/messages/HomeTalkInbox").then((m) => ({ default: m.HomeTalkRows })));
function HomeTalkLead({ empty, query }: { empty: ReactNode; query?: string }) {
  return <Suspense fallback={null}><HomeTalkRows empty={empty} query={query} /></Suspense>;
}
// HOM-22 (homes audit 12-27): Homes chats sit above the threads under All and (unread ones) Unread, as Shops' do.
function HomeTalkUnreadLead({ empty, query }: { empty: ReactNode; query?: string }) {
  return <Suspense fallback={null}><HomeTalkRows empty={empty} onlyUnread query={query} /></Suspense>;
}
/** A member with both: Homes above Shops. The empty state is the last one's, so it is never drawn twice. */
function BothTalksLead({ empty, query }: { empty: ReactNode; query?: string }) {
  return <><HomeTalkLead empty={empty ? <></> : null} query={query} /><ShopTalkLead empty={empty} query={query} /></>;
}
function BothTalksUnreadLead({ empty, query }: { empty: ReactNode; query?: string }) {
  return <><HomeTalkUnreadLead empty={empty ? <></> : null} query={query} /><ShopTalkUnreadLead empty={empty} query={query} /></>;
}
// The Homes chat sheet sits on the page for the same reason as the Shops one below (?home_talk=).
const HomeTalkFromLink = lazy(() => import("@/components/rentals/listings/HomeTalk").then((m) => ({ default: m.HomeTalkFromLink })));
// SHO-385 (Shops audit 12-03): the shop chat sheet for ?talk= sits on the page, not inside the row list. Under Unread
// the list drops a chat once it is read (and the whole Lead goes at unread 0), which closed the sheet a second after it
// opened. Its own chunk, loaded only while a ?talk= is open. Never under Homes: an old Homes link's ?talk= is a Homes chat.
const ShopTalkFromLink = lazy(() => import("@/components/shops/ShopTalk").then((m) => ({ default: m.ShopTalkFromLink })));

/**
 * Messages = ONE inbox (board 13, owner 2026-10-20; it replaced the 10-19
 * "never mixed" tabs): chips All / Unread · n / Jobs / Declutter / Shops /
 * Homes over one list. The chip lives in `?section=` (all when absent,
 * `unread`, or a section key) so a link can open a section's threads. Section
 * chips follow the member's Customize order and hidden sections (see
 * messageSectionTabs for the one exception). Returns the chip row, the
 * chip's threads, and the empty state a section with no threads yet shows.
 */
export function useMessageSections(conversations: Conversation[], allConversations: Conversation[] | undefined, deepLinkPerson: DeepLinkPerson | null = null) {
  const [params, setParams] = useSearchParams();
  const { prefs, visible } = useSectionPrefs();
  const { user } = useCurrentUser();
  const uid = user?.id ?? "";
  const shopsOn = useFeature("shops");
  const homesOn = useFeature("rentals");
  // F133 (owner UI audit 11-09: "Filter chips include Shops and Homes, which are Coming soon. Hide those chips until
  // the sections open"): a tester has Shops and Homes switched on before they open to everyone, so their chips stay
  // hidden until features_open_to_everyone says the section is open (unknown counts as not yet, so no chip flashes).
  const openToEveryone = useOpenToEveryoneAnswer(shopsOn || homesOn);
  const live = {
    jobs: true,
    declutter: useFeature("declutter"),
    shops: shopsOn && !!openToEveryone?.has("shops"),
    homes: homesOn && !!openToEveryone?.has("rentals"),
  } as const;

  const jobThreads = useMemo(() => conversations.filter((c) => threadSection(c) === "jobs").length, [conversations]);
  // This page's first read and the Messages badge's are one read, whichever starts it (firstRowsHandoff.ts), so the list comes down once.
  // D2-1: Declutter's order chats (DeclutterOrderTalkInbox, same query key, so one request). A paid sale carries on
  // with the switch off (row 62), so a member who has one keeps the Declutter chip that lists it.
  const orderTalks = useQuery({ queryKey: MY_ORDER_TALKS_KEY, queryFn: () => takeFirstRows<OrderTalkListRow[]>("order", "page", uid) ?? offerFirstRows("order", "page", uid, fetchMyOrderTalks()), staleTime: 30_000 });
  const hasOrderTalks = (orderTalks.data?.length ?? 0) > 0;
  // Walk 3 (12-1) DB3-5: an order chat is listed only once someone has written in it, so a buyer with paid orders
  // and no message yet read "No Declutter messages yet" over "Browse Declutter", with nothing pointing at the order
  // (where "Message the seller" is). Read only on the Declutter chip with nothing to list; the cart's own key, and
  // the Declutter api comes in its own chunk so the inbox does not carry it.
  const buyingOrders = useQuery({
    queryKey: ["declutter", "my-cart"],
    queryFn: async () => ((await loadModule(() => import("@/lib/declutter/api"))) ?? (await untilReload())).fetchMyCart(),
    enabled: params.get("section") === "declutter" && orderTalks.isSuccess && !hasOrderTalks,
    staleTime: 30_000,
  });
  const hasOrderToMessage = (buyingOrders.data ?? []).some((l) => l.my_side === "buyer" && l.status === "paid" && !!l.order_id && l.order_status !== "refunded");
  // FTU-0472 (audit 12-3): a seller with live listings expected buyer chats here, but questions are answered on the
  // item and offers are in Selling, so the empty Declutter chip points there. The seller's own listings key (one read
  // with Selling), in the Declutter reads' own chunk; only while the Declutter chip is empty and no order is paid.
  const myListings = useQuery({
    queryKey: ["declutter", "mine", uid],
    queryFn: async () => ((await loadModule(() => import("@/lib/declutter/myReads"))) ?? (await untilReload())).fetchMyItems(uid),
    enabled: !!uid && params.get("section") === "declutter" && orderTalks.isSuccess && !hasOrderTalks && buyingOrders.isSuccess && !hasOrderToMessage,
    staleTime: 30_000,
  });
  const hasLiveListing = (myListings.data ?? []).some((i) => i.status === "live");
  // S2-016 (Shops audit 2): the member's shop chats count under All, Unread and the badge (same key as the badge, so
  // one request). Read whenever the member has the shops switch, so a tester reaches them before Shops opens.
  // SHO-404: with the Shops switch off, a member with an open shop order (held or accepted) still reaches that order's
  // chats (owner decision L91; the chat RPCs let them through, 20261217022619). ShopsGate's own key, so one read.
  const shopsOpenOrder = useQuery({
    queryKey: ["shops", "has-open-order", uid],
    queryFn: async () => ((await loadModule(() => import("@/lib/shops/orders"))) ?? (await untilReload())).fetchHasOpenShopOrder(uid),
    enabled: !shopsOn && !!uid,
    staleTime: 60_000,
  });
  const shopsChats = shopsOn || shopsOpenOrder.data === true;
  const shopSummary = useQuery({ queryKey: SHOP_TALKS_SUMMARY_KEY, queryFn: () => fetchShopTalkSummary(), enabled: shopsChats, staleTime: 30_000 });
  const hasShopTalks = shopsChats && (shopSummary.data?.total ?? 0) > 0;
  const shopUnread = shopsChats ? shopSummary.data?.unread ?? 0 : 0;
  // HOM-22: the member's Homes chats (HomeTalkRows' own key, so one read), only with the rentals switch on.
  const homeTalks = useQuery({
    queryKey: ["rentals", "my-talks"],
    queryFn: async () => takeFirstRows<HomeTalkRow[]>("home", "page", uid) ?? offerFirstRows("home", "page", uid, loadModule(() => import("@/lib/rentals/talk")).then(async (m) => (m ?? (await untilReload())).fetchMyHomeTalks())),
    enabled: homesOn,
    staleTime: 30_000,
  });
  const hasHomeTalks = homesOn && (homeTalks.data?.length ?? 0) > 0;
  const homeUnread = homesOn ? (homeTalks.data ?? []).filter((r) => r.unread).length : 0;
  const homesAnswered = homesOn && !!homeTalks.data;
  useEffect(() => {
    if (homesAnswered) window.dispatchEvent(new CustomEvent(HOME_TALKS_UNREAD_EVENT, { detail: { unread: homeUnread } }));
  }, [homesAnswered, homeUnread, homeTalks.dataUpdatedAt]);
  // The badge takes each fresh count from here (opening a chat refreshes this query), not only on its own reads.
  const freshShopUnread = shopSummary.data?.unread;
  useEffect(() => {
    if (typeof freshShopUnread === "number") window.dispatchEvent(new CustomEvent(SHOP_TALKS_UNREAD_EVENT, { detail: { unread: freshShopUnread } }));
  }, [freshShopUnread, shopSummary.dataUpdatedAt]);
  // DEC-464: the badge takes this fresh count of unread order chats too, so it agrees with the Unread chip.
  const freshOrderUnread = orderTalks.data ? unreadOrderTalks(orderTalks.data).length : undefined;
  useEffect(() => {
    if (typeof freshOrderUnread === "number") window.dispatchEvent(new CustomEvent(ORDER_TALKS_UNREAD_EVENT, { detail: { unread: freshOrderUnread } }));
  }, [freshOrderUnread, orderTalks.dataUpdatedAt]);
  // Owner 2026-10-21: no chip for a section that isn't open yet (Declutter / Shops / Homes while their switch is
  // off), unless the member already has threads there, so no thread is ever unreachable by its chip.
  const tabs = messageSectionTabs(visible.map((s) => s.key), prefs.order, jobThreads).filter(
    (k) => live[k] || conversations.some((c) => threadSection(c) === k) || (k === "declutter" && hasOrderTalks) || (k === "shops" && hasShopTalks) || (k === "homes" && hasHomeTalks),
  );
  // A3-L8 (app audit 2026-10-29): a lone section chip ("Jobs" while it is the
  // only section) shows exactly what All shows, so it is not drawn; a
  // `?section=` link to it reads as All.
  const chipTabs = tabs.length > 1 ? tabs : [];
  const section = coerceInboxFilter(params.get("section"), chipTabs);

  const setSection = useCallback(
    (next: InboxFilter) => {
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (next === "all") p.delete("section");
          else p.set("section", next);
          return p;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const shown = useMemo(() => threadsForFilter(conversations, section), [conversations, section]);
  // The Archived chip lists from the WHOLE pre-archive list (ConversationList filters it to the archive).
  const shownAll = useMemo(
    () => (allConversations && section !== "archived" ? threadsForFilter(allConversations, section) : allConversations),
    [allConversations, section],
  );

  // Audit 1122 #138: an unread order chat counts, and lists under Unread, like an unread job thread.
  const orderTalkUnread = unreadOrderTalks(orderTalks.data ?? []);
  const unread = conversations.filter((c) => c.unread > 0).length + shopUnread + homeUnread + orderTalkUnread.length;
  // Vinted vs Declutter 12-11 #11: order chats whose next step is the member's (a reply owed, or a sale to hand over).
  const orderTalkTodo = orderTalksToDo(orderTalks.data ?? []);
  const chips: { value: InboxFilter; label: string }[] = [
    { value: "all", label: t("msg.filterAll") },
    // The real unread-thread count, or no number at all (never "· 0").
    { value: "unread", label: unread > 0 ? t("msg.filterUnreadN", { n: unread }) : t("msg.filterUnread") },
    // #11: "To do" only for a member who has order chats; the count of the ones waiting on them, or no number.
    ...(hasOrderTalks || section === "todo" ? [{ value: "todo" as const, label: orderTalkTodo.length > 0 ? t("msg.filterTodoN", { n: orderTalkTodo.length }) : t("msg.filterTodo") }] : []),
    // Area 08 H2: the section chips in the app language (the nav's own words: Trabajos, Declutter, Tiendas, Casas).
    ...chipTabs.map((k) => ({ value: k, label: SECTION_CHIP_KEY[k] ? t(SECTION_CHIP_KEY[k]) : sectionByKey(k).label })),
    // Archived (owner-approved polish 2026-11-20): the archive as the last chip, the way back to a hidden thread.
    { value: "archived", label: t("msg.filterArchived") },
  ];
  // M6 (iOS audit 11-16): the shared FilterChips, the same row the Notifications tab uses (All first).
  const strip = (
    <FilterChips chips={chips} value={section} onChange={setSection}
      // Archived lists itself (ConversationList), so its number is not known here.
      shown={section === "archived" ? null : section === "unread" ? unread : section === "todo" ? orderTalkTodo.length
        : shown.length + (["all", "declutter"].includes(section) ? orderTalks.data?.length ?? 0 : 0)} label={t("msg.filterAria")} testId="messages-filter-chips" chipAttr="data-inbox-chip" />
  );

  let empty: SectionEmpty | null = null;
  if (section !== "all" && section !== "unread" && section !== "todo" && section !== "archived" && section !== "jobs") {
    const def = sectionByKey(section);
    const copy = SECTION_INBOX_EMPTY[section];
    // A closed section only has a chip while it holds threads, so its chip never shows an empty list.
    const noun = navKey(def.path, def.label);
    empty = { icon: def.icon, title: t("msg.sectionEmpty", { noun: noun ? t(noun) : copy.noun }), body: t(`msg.empty.${section}.body`), action: { label: t(`msg.empty.${section}.browse`), to: def.path } };
    // DB3-5: a buyer with a paid order is told where its chat starts, and the button goes there.
    if (section === "declutter" && hasOrderToMessage) {
      empty.body = t("msg.empty.declutter.orderBody");
      empty.action = { label: t("msg.empty.declutter.goBuying"), to: "/declutter?tab=buying" };
    }
    // FTU-0472: questions live on the item page and offers in Selling; a seller with a live listing goes to Selling.
    else if (section === "declutter" && hasLiveListing) {
      empty.action = { label: t("msg.empty.declutter.goSelling"), to: "/declutter?tab=selling" };
    }
    // D2-1: Declutter lists the member's order chats above its threads, in place of this empty state when it has any.
    // Q1947: Shops lists the member's shop chats the same way (shops_my_talks needs the switch, so only while it's on).
    if (section === "shops" && shopsOn) empty.Lead = ShopTalkLead;
    // Q2209: Homes the same way (rentals_my_talks needs the rentals switch, so only while it's on).
    if (section === "homes" && homesOn) empty.Lead = HomeTalkLead;
  }
  // Q2663 (account audit 1102d row 23): Unread with nothing unread said "No messages yet", even beside a full
  // All tab. It says what is true and goes back to All.
  // V-268 (visual audit 12-3): a member with no conversations at all was told "You're all caught up" and sent to an
  // All that is just as empty. Then Unread shows the inbox's own "No messages yet" (Post a job / Find jobs) instead.
  const noChatsAtAll = conversations.length === 0 && (allConversations?.length ?? 0) === 0 && !hasOrderTalks && !hasShopTalks && !hasHomeTalks;
  if (section === "unread" && shown.length === 0 && orderTalkUnread.length === 0 && !noChatsAtAll) {
    empty = { icon: MailCheck, title: t("msg.noUnread"), body: t("msg.noUnreadBody"), action: { label: t("msg.seeAll"), to: "/messages" } };
    if (homeUnread > 0) empty.Lead = shopUnread > 0 ? BothTalksUnreadLead : HomeTalkUnreadLead;
    else if (shopUnread > 0) empty.Lead = ShopTalkUnreadLead;
  }
  // #11: nothing waiting on the member says so and goes back to All.
  if (section === "todo" && orderTalkTodo.length === 0) {
    empty = { icon: MailCheck, title: t("msg.todoNone"), body: t("msg.todoNoneBody"), action: { label: t("msg.seeAll"), to: "/messages" } };
  }
  // S2-016: shop chats sit above the threads under All (every one) and Unread (unread ones), as the Shops chip lists
  // them; with no threads they take the inbox's empty state's place.
  const sectionLead =
    section === "all" ? (hasHomeTalks ? (hasShopTalks ? BothTalksLead : HomeTalkLead) : hasShopTalks ? ShopTalkLead : null)
      : section === "unread" && !empty ? (homeUnread > 0 ? (shopUnread > 0 ? BothTalksUnreadLead : HomeTalkUnreadLead) : shopUnread > 0 ? ShopTalkUnreadLead : null)
        : null;
  // V-255: a `?userId=` link to someone the member has no chat with leads the All inbox with who they are and why.
  const personUnderAll = section === "all" ? deepLinkPerson : null;
  const inboxLead = useMemo(
    () => (personUnderAll ? deepLinkPersonLead(personUnderAll, sectionLead) : sectionLead),
    [personUnderAll, sectionLead],
  );

  // F420 (audit 11-10): the order chats are inbox rows, mixed with the threads newest first, under All and under the
  // Declutter chip (ConversationListBody), and the unread ones under Unread (#138). Not under Jobs, Shops or Homes.
  const orderTalkInbox: OrderTalkInbox | null =
    section === "all" || section === "declutter"
      ? { rows: orderTalks.data ?? [], pending: orderTalks.isPending, error: orderTalks.isError ? orderTalks.error : null, reload: () => void orderTalks.refetch() }
      : section === "todo" && orderTalkTodo.length > 0
        ? { rows: orderTalkTodo, pending: false, error: null, reload: () => void orderTalks.refetch() }
      : section === "unread" && orderTalkUnread.length > 0
        ? { rows: orderTalkUnread, pending: false, error: null, reload: () => void orderTalks.refetch() }
        // SHO-385: an open order chat (?order_talk=) keeps its sheet mounted under Unread after it is read.
        : (section === "unread" || section === "todo") && params.get("order_talk")
          ? { rows: [], pending: false, error: null, reload: () => void orderTalks.refetch() }
          : null;
  const talkSheet = shopsOn && section !== "homes" && params.get("talk")
    ? <Suspense fallback={null}><ShopTalkFromLink /></Suspense>
    : homesOn && (params.get("home_talk") || (section === "homes" && params.get("talk")))
      ? <Suspense fallback={null}><HomeTalkFromLink param={params.get("home_talk") ? "home_talk" : "talk"} /></Suspense>
      : null;
  return {
    section, strip, talkSheet, conversations: shown, allConversations: shownAll, sectionEmpty: empty, orderTalks: orderTalkInbox, inboxLead,
    archivedView: section === "archived", setSection,
    mainEmptyBody: mainInboxEmptyBody(live.declutter),
    browseDeclutter: live.declutter, // FTU-1133: the empty inbox's quiet Browse Declutter link
  };
}
