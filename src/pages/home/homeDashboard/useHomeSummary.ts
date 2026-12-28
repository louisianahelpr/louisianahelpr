import { useEffect, useMemo, useState } from "react";
import { liveListingCount } from "@/lib/declutter/liveListingCount";
import { useQuery } from "@tanstack/react-query";
import type { User as SupaUser } from "@supabase/supabase-js";
import { useActivityData } from "@/hooks/useActivityData";
import { postedActivityBucket, postedJobIsLive, appliedActivityBucket } from "@/components/job-card/activityFilters";
import { loadModule, untilReload } from "@/lib/loadModule";
// Declutter / Shops / Rentals reads load with their query, not with Home (AUD31-60/66, the /home cut B84 measured):
// a section that is off, or a member with nothing there, never downloads that section's data code.
// B87: Home's two Declutter reads have their own small module (myReads.ts): through api.ts this import fetched
// signed-in-pages and its ~150 KB gz closure beside the dock. src/test/homeLazyReadsStayLight.test.ts.
const declutterApi = () => loadModule(() => import("@/lib/declutter/myReads"));
const shopOrdersApi = () => loadModule(() => import("@/lib/shops/orders"));
// Only the import goes through Vite's preload wrapper: a read made INSIDE `import(...).then(...)` runs inside it, so
// its failure is dispatched as vite:preloadError (a chunk-reload) and, prevented, resolves undefined (Sentry
// JAVASCRIPT-54, '["shops","mine"] data is undefined'). Guard: src/test/dynamicImportThenDoesNoWork.test.ts.
const rentalsApi = () => loadModule(() => import("@/lib/rentals/api"));
const handoverApi = () => loadModule(() => import("@/lib/declutter/handover"));
// The section cards' live counts load after Home has painted (owner request 2026-11-01): their module and reads.
const nearCountsApi = () => loadModule(() => import("./sectionNearCounts"));
import { whenPageSettled } from "@/lib/routePrefetch";
import { useFeature, useFeatureStatus } from "@/hooks/useFeature";
import { useHomeDerive, useNeedsYouTodos } from "./useNeedsYouTodos";
import { deriveComingUp, notInNeedsYou, withPickupTimes, type ComingUpItem } from "./comingUp";
import "@/lib/i18n/enHome";
import { useLanguage } from "@/lib/i18n/language";
import { useOnlineStatus } from "@/lib/useOnlineStatus";
import { wordInLang } from "@/lib/i18n/inLang";
import { inProgressJobIds, useContinueDays } from "@/hooks/useContinueDays";
import type { HomeActiveSource } from "./homeActive";

const DAY = 86_400_000;
/** Board 7 and board 11 both show four Coming up rows. */
const COMING_UP_MAX = 4;

/**
 * The both-sides invitation a Home section card shows when nothing real is
 * there yet (HELPR-DESIGN-SPEC v2 §1.5 + §5.5, board 19): never a "0".
 */
export const SECTION_INVITE = {
  jobs: "Hire help or find work",
  declutter: "Sell or find a deal",
  shops: "Shop local or open a shop",
  homes: "Find a place or list one",
} as const;

/**
 * A section card's one line from REAL counts: only the non-zero ones, joined
 * ("2 need you · 1 in progress"). All zero -> null, and the card shows its
 * SECTION_INVITE instead (lead review 2026-10-20: no big "0 need you").
 */
export function countLine(parts: ReadonlyArray<readonly [number, string, string?]>): string | null {
  const shown = parts.filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : (many ?? one)}`);
  return shown.length ? shown.join(" · ") : null;
}

/**
 * SHO-232 (Shops deep audit 12-03): the Shops chip on Home. The member's shop side (orders to answer, accepted orders
 * still to do) and the orders the member placed as a buyer are told apart ("2 open orders" read as the shop's own),
 * and with something for the shop to do the chip opens the Shop tab, not Browse.
 */
export function shopsChip(
  shopTodos: number,
  shopOrders: readonly { status: string }[],
  boughtOrders: readonly { status: string }[],
): { line: string | null; path: string | null } {
  const toDo = shopOrders.filter((o) => o.status === "accepted").length;
  const bought = boughtOrders.filter((o) => o.status === "held" || o.status === "accepted").length;
  return {
    line: countLine([[shopTodos, wordInLang("home.c.toAnswer", "to answer")], [toDo, wordInLang("home.c.toDo", "to do")], [bought, wordInLang("home.c.youOrdered", "you ordered")]]),
    path: shopTodos > 0 || toDo > 0 ? "/shops?tab=shop" : null,
  };
}

/**
 * The Jobs and Declutter cards' lines with their live counts (owner request 2026-11-01): Jobs keeps "N need you" when
 * something needs the member, otherwise "N open jobs" (FTU-0069: the count is statewide, never "near you"); Declutter says "N for sale" (V-079: short enough not to cut off). A count that is 0 or
 * not in yet keeps the card's current line (its own counts, or the invitation), so a card never looks empty and the
 * line only changes once, when the count arrives.
 */
export function sectionCardLines(
  current: { jobs: string | null; declutter: string | null },
  jobTodos: number,
  near: { jobs?: number; declutter?: number },
  declutterTodos = 0,
): { jobs: string | null; declutter: string | null } {
  // Design audit r2 #37: in the reader's language ("241 items near you" was English in Spanish).
  const jobsNear = jobTodos === 0 && (near.jobs ?? 0) > 0
    ? near.jobs === 1
      ? wordInLang("home.c.openJob", "1 open job")
      : wordInLang("home.c.openJobs", `${near.jobs} open jobs`, { n: near.jobs! })
    : null;
  const declutterNear = (near.declutter ?? 0) > 0
    ? near.declutter === 1
      ? wordInLang("home.c.itemNear", `${near.declutter} for sale`, { n: 1 })
      : wordInLang("home.c.itemsNear", `${near.declutter} for sale`, { n: near.declutter! })
    : null;
  // HSU-18: what needs the member comes first here too, as it does for Jobs; the for-sale count always hid it.
  const declutterMine = countLine([[declutterTodos, wordInLang("home.c.needsYou", "needs you"), wordInLang("home.c.needYou", "need you")]]);
  return { jobs: jobsNear ?? current.jobs, declutter: declutterMine ?? declutterNear ?? current.declutter };
}

/** True once the page has finished loading (routePrefetch's whenPageSettled): the cards' counts wait for it. */
export function usePageSettled(): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => whenPageSettled(() => setSettled(true), 300, 4000), []);
  return settled;
}

/**
 * Home's numbers, all from data the section screens already read (no new
 * query shape): the poster's and helper's activity (the same buckets Jobs
 * uses), the member's Declutter listings, Shops orders and Homes properties.
 * A section whose switch is off for the viewer is never queried.
 */
const BOOKED_STATUSES: ReadonlySet<string> = new Set(["accepted", "in_progress", "revision_requested"]);

/** A job of mine, either side, with a Helpr booked on it and not finished (JA-36). */
export function hasBookedJob(postedJobs: readonly { status: string; helper_id?: string | null; is_group_job?: boolean | null }[], appliedApps: readonly { helper_id?: string | null; job?: { status: string; helper_id?: string | null } | null }[]): boolean {
  return postedJobs.some((j) => BOOKED_STATUSES.has(j.status) && (!!j.helper_id || j.is_group_job === true))
    || appliedApps.some((a) => !!a.job && BOOKED_STATUSES.has(a.job.status) && !!a.helper_id && a.job.helper_id === a.helper_id);
}

export function useHomeSummary(user: SupaUser | null) {
  // Q2812: the LEAN posted core (only the posted jobs Home can act on), never every job the member ever posted.
  const posted = useActivityData(user, "posted", { lean: true });
  const applied = useActivityData(user, "applied", { lean: true });
  const { on: declutterOn, settled: declutterSettled, failed: declutterFailed } = useFeatureStatus("declutter");
  const homesOn = useFeature("rentals");
  const uid = user?.id ?? "";
  const declutter = useQuery({ queryKey: ["declutter", "mine", uid], queryFn: () => declutterApi().then((m) => (m ? m.fetchMyItems(uid) : untilReload())), enabled: !!uid && declutterOn });
  const orders = useQuery({ queryKey: ["shops", "my-orders", uid], queryFn: () => shopOrdersApi().then((m) => (m ? m.fetchMyOrders(uid) : untilReload())), enabled: !!uid });
  // The to-do list is the ONE the nav badges count (badge = To-do, owner 2026-10-20).
  // onOldCall: the badge's one read (my_badge_reads) seeds the cart and shop-order keys; Home reads them from
  // the cache and fetches them itself only when that section is on its old single call (Blockers 8, 2026-11-03).
  // V-077 (Q3-05 review): the Posted read's Helpr names, so a confirm-arrival or approve row names who and which job.
  const { todos, loading: todosLoading, onOldCall } = useNeedsYouTodos(user, { helperNames: posted.helperNames });
  // The live job and the waiting line come from the same lazily loaded derivations (useNeedsYouTodos.ts, B51).
  const derive = useHomeDerive();
  const homes = useQuery({ queryKey: ["rentals", "my-properties", uid], queryFn: () => rentalsApi().then((m) => (m ? m.fetchMyProperties(uid) : untilReload())), enabled: !!uid && homesOn });
  // Coming up's Declutter pickups and shop orders: the SAME reads (keys and fetches) the Buying/Selling
  // tabs and the Shop dashboard make, so Home adds no query shape.
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: () => declutterApi().then((m) => (m ? m.fetchMyCart() : untilReload())), enabled: !!uid && declutterOn && onOldCall("cart") });
  const paidIds = [...new Set((cart.data ?? []).filter((l) => l.status === "paid" && l.order_id).map((l) => l.order_id!))];
  const bookings = useQuery({ queryKey: ["declutter", "bookings", paidIds.join(",")], queryFn: () => handoverApi().then((m) => (m ? m.fetchMyBookings(paidIds) : untilReload())), enabled: paidIds.length > 0 });
  const shopOrders = useQuery({ queryKey: ["shops", "shop-orders", uid], queryFn: () => shopOrdersApi().then((m) => (m ? m.fetchShopOrders(uid) : untilReload())), enabled: !!uid && onOldCall("shop_orders") });
  // Continue another day (Auditor 11, 11-01): the jobs under way that continue on another day, one shared read.
  const continueDays = useContinueDays(inProgressJobIds([...(posted.postedJobs ?? []), ...(applied.appliedApps ?? []).map((a) => a.job)]));
  // Live "near you" counts for the Jobs and Declutter cards: head-only count reads, started after first paint.
  const settled = usePageSettled();
  const appliedIds = useMemo(() => [...new Set((applied.appliedApps ?? []).map((a) => a.job_id))].sort(), [applied.appliedApps]);
  const jobsNear = useQuery({
    queryKey: ["home", "jobs-open-near", uid, appliedIds],
    queryFn: () => nearCountsApi().then((m) => (m ? m.fetchOpenJobsNearCount(uid, appliedIds) : untilReload())),
    enabled: !!uid && settled && !applied.loading,
    staleTime: 60_000,
  });
  const declutterNear = useQuery({
    queryKey: ["home", "declutter-near", uid],
    queryFn: () => nearCountsApi().then((m) => (m ? m.fetchDeclutterNearCount(uid) : untilReload())),
    enabled: !!uid && settled && declutterOn,
    staleTime: 60_000,
  });

  // Coming up's day words and titles are written in the member's language: a change of language, or its words
  // arriving (the Spanish chunk loads after the switch), re-derives them.
  const wordsKey = useLanguage().t("home.day.today");
  // IPH-11 (audit 2026-12-27): no signal and my jobs never read. Those reads are paused, neither failed nor on their way,
  // so Home said "Nothing scheduled yet", which it could not know, and "Checking your to-dos" without end.
  const { online } = useOnlineStatus();
  const offlineUnread = !online && (posted.loading || applied.loading); // an unread list comes back as [], not undefined
  return useMemo(() => {
    const now = Date.now();
    const pj = posted.postedJobs ?? [];
    const aa = applied.appliedApps ?? [];
    const postedUpcoming = pj.filter((j) => postedActivityBucket(j, posted.pendingApplicantCounts?.[j.id] ?? 0) === "scheduled");
    // You tab's Posted tile (board 18) counts every live post: waiting for applicants, with applicants to answer
    // (F260a), or booked.
    const postedLive = pj.filter((j) => postedJobIsLive(j, posted.pendingApplicantCounts?.[j.id] ?? 0));
    const appliedLive = aa.filter((a) => a.job && appliedActivityBucket(a) === "scheduled");
    const jobTodos = todos.filter((t) => t.section === "jobs").length;
    const shopTodos = todos.filter((t) => t.section === "shops").length;

    const upcoming: ComingUpItem[] = deriveComingUp({
      postedJobs: pj,
      appliedApps: aa,
      cart: (declutterOn ? cart.data : undefined) ?? [],
      bookings: bookings.data ?? [],
      // SHO-004 (L91): an open shop order still shows with Shops switched off; the shop_orders reads need no switch.
      myOrders: orders.data ?? [],
      shopOrders: shopOrders.data ?? [],
      continueDays,
    }, now);
    const thisWeek = upcoming.filter((c) => c.at < now + 7 * DAY).length;
    // A failed read is not "nothing booked" (spec v2 §1.5): Home says it could not load instead.
    const upcomingFailed = offlineUnread || posted.loadError || applied.loadError || cart.isError || bookings.isError || orders.isError || shopOrders.isError || !!declutterFailed;
    // BDQ-03: a read still on its way is not "nothing scheduled yet" either.
    const upcomingPending = !!(posted.loading || applied.loading || cart.isLoading || bookings.isLoading || orders.isLoading || shopOrders.isLoading);

    const items = declutter.data ?? [];
    const myOrders = (orders.data ?? []).filter((o) => o.status === "held" || o.status === "accepted");
    const shops = shopsChip(shopTodos, shopOrders.data ?? [], orders.data ?? []);
    const props = homes.data ?? [];

    // Board 165: a job happening now sits above Next up. Board 83: with nothing to do, who is up (never the live job again).
    const liveNow = derive ? derive.deriveLiveNow(pj, aa, posted.helperNames ?? {}, continueDays) : null;
    const waiting = todos.length || !derive ? null : derive.deriveWaiting(pj, posted.pendingApplicantCounts ?? {}, aa, liveNow?.jobId ?? null, posted.helperNames ?? {}, continueDays);
    // V-080 (fix queue 12-03): Coming up leaves out what Needs you already lists (before the cap, so it still fills).
    const agenda = notInNeedsYou(upcoming, todos.map((td) => td.id), waiting?.jobId ?? null);
    return {
      loading: (posted.loading && applied.loading) || !derive,
      // Q2706 (B98): the to-do reads have not answered yet, so Next up cannot say "all caught up" (a false empty
      // state that then jumped to "Next up · 1 of 9", half of /home's layout shift). A failed read is not loading.
      todosLoading: todosLoading && !offlineUnread && !(posted.loadError || applied.loadError),
      // FTU-0077 (fix queue 12-03): a to-do read failed, so an empty list means nothing; Needs you says it could not check.
      todosFailed: offlineUnread || !!(posted.loadError || applied.loadError),
      /** IPH-11: with no signal and nothing read, both cards say "You're offline", the error card's own words. */
      offlineUnread,
      // V-086 (Q3-05 review): a pickup left out of Coming up keeps its booked day and time on its Needs you row.
      todos: withPickupTimes(todos, upcoming),
      /** FTU-0086 (fix queue 12-03): jobs I applied to; the quiet-day "Jobs near you" leaves them out, like the chip count. */
      appliedJobIds: appliedIds,
      // Page settle /home at 375 (builder3g-1115 handoff, shift 2): the section chips' "near you" counts are asked after
      // the page settles, so they land late and a longer line wrapped a chip onto a new row. True until each count the
      // chips would show has answered (data or error); HomeDashboard holds the chips row on it, capped.
      tilesPending: (jobTodos === 0 && jobsNear.data === undefined && !jobsNear.isError)
        || (declutterOn && declutterNear.data === undefined && !declutterNear.isError),
      liveNow,
      waiting,
      thisWeek,
      upcoming: agenda.rows.slice(0, COMING_UP_MAX),
      /** V-080: how many dated rows were left out of Coming up because Needs you lists them (empty line: "Nothing else"). */
      upcomingInNeedsYou: agenda.inNeedsYou,
      upcomingFailed,
      upcomingPending,
      // JA-36 (audit 11-01): a booked job is live (on the way, under way) but not in Coming up: the empty line says
      // "Nothing else booked", never "Nothing booked yet" under that very job.
      hasBookedJob: hasBookedJob(pj, aa),
      // Owner polish 11-20: "Your active listings and jobs" (HomeMoreRows), from the reads above; no request of its own.
      activeFrom: { postedJobs: pj, pendingApplicantCounts: posted.pendingApplicantCounts ?? {}, items: declutterOn ? items : [] } as HomeActiveSource,
      // A3-82 (audit 11-01): a member who sells or buys on Declutter is not new to the app: never the Jobs checklist.
      usesDeclutter: items.length > 0 || (cart.data ?? []).length > 0,
      // F259p (whole-app audit 11-10, measured B3g 11-12): until the Declutter reads answer, usesDeclutter is not known.
      // Home showed the new member's welcome card for ~300 ms and then swapped it for Needs you once the member's
      // Declutter items arrived (a 174 -> 244 -> 157 px card swap, most of /home's 0.24 cold-load shift).
      // The Declutter switch counts too: while it is unanswered the item read has not even started.
      // The cart usually arrives seeded by the badge's one read (its own query idles meanwhile), so it is pending until
      // it holds data or failed, whichever call answers it.
      declutterPending: !declutterSettled || declutter.isLoading || (declutterOn && cart.data === undefined && !cart.isError),
      // You tab's activity tiles (board 18): real counts, 0 = no number shown.
      counts: {
        posted: postedLive.length,
        // Working is counted on the You page itself (bookedWork.ts, audit 12-1 #8), out of Home's boot chunk.
        selling: liveListingCount(items),
        shopOrders: myOrders.length,
        // F088 (owner UI audit 11-09): the You page's Buying tile says what is under way: items in the cart and paid
        // orders not picked up yet (the member's own buyer lines).
        buying: declutterOn
          ? (cart.data ?? []).filter((l) => l.my_side === "buyer" && (l.status === "in_cart" || (l.status === "paid" && l.order_status === "paid"))).length
          : 0,
      },
      // Owner 2026-11-17 (signed-in tweaks, item 8): a tile whose count has ANSWERED with 0 says "None yet"; one still
      // loading (or failed) says nothing, so a tile never claims "None yet" for a read that has not come back.
      countsKnown: {
        posted: !posted.loading && !posted.loadError && posted.postedJobs !== undefined,
        working: !applied.loading && !applied.loadError && applied.appliedApps !== undefined,
        selling: declutter.data !== undefined,
        shopOrders: orders.data !== undefined,
        buying: cart.data !== undefined,
      },
      // SHO-232: with something for the member's shop to do, the Shops chip opens the Shop tab, not Browse.
      shopsPath: shops.path,
      tiles: {
        // H5 (Cowork audit 2026-10-20): "N in progress" counted open jobs still
        // WAITING for applicants as in progress. The second count is the jobs that
        // are booked and ahead of you, in the Jobs status boxes' own word.
        ...sectionCardLines(
          {
            jobs: countLine([[jobTodos, wordInLang("home.c.needsYou", "needs you"), wordInLang("home.c.needYou", "need you")], [postedUpcoming.length + appliedLive.length, wordInLang("home.c.upcoming", "upcoming")]]),
            declutter: countLine([[items.filter((i) => i.status === "live").length, wordInLang("home.c.listed", "listed")], [items.filter((i) => i.status === "pending_review").length, wordInLang("home.c.inReview", "in review")]]),
          },
          jobTodos,
          { jobs: jobsNear.data, declutter: declutterOn ? declutterNear.data : undefined },
          todos.filter((t) => t.section === "declutter").length,
        ),
        shops: shops.line,
        homes: countLine([[props.length, wordInLang("home.c.property", "property"), wordInLang("home.c.properties", "properties")]]),
      },
    };
  }, [posted.postedJobs, posted.pendingApplicantCounts, posted.helperNames, posted.loading, posted.loadError, applied.appliedApps, applied.loading, applied.loadError, declutter.data, declutter.isLoading, declutterSettled, declutterFailed, orders.data, orders.isError, orders.isLoading, todos, todosLoading, homes.data, declutterOn, cart.data, cart.isError, cart.isLoading, bookings.data, bookings.isError, bookings.isLoading, shopOrders.data, shopOrders.isError, shopOrders.isLoading, jobsNear.data, jobsNear.isError, declutterNear.data, declutterNear.isError, continueDays, derive, wordsKey, offlineUnread]);
}
