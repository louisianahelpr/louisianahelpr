/**
 * Selling under the section tabs (owner, 2026-10-19). The EXISTING lists and cards (listings, offers on your items,
 * sales waiting for payment, paid sales) are only placed under status boxes: a chip row (boards 47 + 26, spec v2 §3
 * "Status filters on mine tabs"): "All · n" first, then one chip per list with its count inside; a chip shows only that
 * list, "All" shows every list (no "tap again for all"). The counts are what needs the member (the same reads as the
 * tab badges, useDeclutterTodo), so a chip never counts what its list hides. ?status= keeps the choice, as the boxes
 * did.
 *
 * Buying lives in DeclutterBuyingViews.tsx (Q178, 11-20): in this module it put the cart, checkout and order tracker on
 * the Selling tab's first screen. So this module imports the shared order views from their own files
 * (DeclutterOffersSection, DeclutterTabParts), never from DeclutterTradeViews, whose own code is the buyer's cart.
 * Guard: src/boot/declutterTabsLoadAlone.test.ts.
 */
import { lazy, Suspense, useState, type ComponentProps, type ReactNode } from "react";
import { loadModule, untilReload } from "@/lib/loadModule";
import { useQuery } from "@tanstack/react-query";
import { Wrench } from "lucide-react";
import { CardDisclosureHeader } from "@/components/ui/CardDisclosureHeader";
import { fetchMyAway, fetchMyShopSale } from "@/lib/declutter/api";
import { useSearchParams } from "react-router-dom";
import { PRICE_NUDGE_FIRST } from "@/lib/declutter/priceNudge";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { useStatusFilter, type StatusBoxDef } from "@/components/sections/StatusBoxes";
import { isListingsRow, myItemsQuery, PAST_LISTING } from "./myItemsQuery";
import { isHauledAway, useHauledIds } from "./hauledAway";
import type { DeclutterTodo } from "@/lib/declutter/tabs";
import { OffersSection } from "./DeclutterOffersSection";
import { PaidOrders } from "./DeclutterTabParts";
import { OlderOrdersToggle } from "./OlderOrdersToggle";
import { SalesWaiting, useWaitingChipLabel } from "./DeclutterSalesWaiting";
import { useEndedSales } from "./DeclutterEndedSales";
import { DeclutterNotice } from "./declutterUi";
import { QuestionsToAnswer, useUnansweredQuestions } from "./SellerQuestionsToAnswer";
import { FreeAsksToPick, useFreeAsksToPick } from "./FreeAsksToPick";
import { useSellerReportsToAnswer } from "./useSellerReportsToAnswer";
import { BundleRequestsSection, useBundleAsksToAnswer } from "./DeclutterBundleRequests";
import { TradeOffersSection, useTradeOffersToAnswer } from "./DeclutterTradeOffers";
import { SellingTodo, SellingWeek, useSellingTopSettled } from "./SellingHome";
import { SectionHeading } from "./DeclutterTabHeads";
import { DeclutterTabBones } from "./DeclutterSkeletons";
import { useSalesToHandOver } from "./useSalesToHandOver";
import { useBumpReturn } from "./useBumpReturn";
import { ShopToolBones } from "./ShopToolBones";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclSellTabs";
import { t } from "@/lib/i18n/language";

/**
 * The payout prompt (SellerPayoutPrompt.tsx), its code fetched beside the Selling tab's first screen, not in it (land
 * #5157, Q178): with DEC-287/288/289 it reads Stripe's status, the fee debts and the manager shares, and statically it
 * put Profile's payout chunk, Money's words and the payout hooks (~12 KB gz) on every /declutter?tab=selling. It draws
 * nothing until its own reads answer (money owed, a sale not paid out, Stripe not ready), so the chunk lands first.
 * Same name and place in the sold group (sellerPayoutPrompt.test.tsx).
 */
const LazySellerPayoutPrompt = lazy(() => loadModule(() => import("./SellerPayoutPrompt")).then((m) => (m ? { default: m.SellerPayoutPrompt } : untilReload())));
function SellerPayoutPrompt() {
  return <Suspense fallback={null}><LazySellerPayoutPrompt /></Suspense>;
}

/**
 * The seller tools and the history, their code fetched beside the first screen, not in it (Q178). Shop sale and Away hold
 * the same place their own reads hold (ShopToolBones), and the trades prompt and an unset sale draw nothing until their
 * reads answer, so nothing jumps. The history is last on the tab and is fetched only when there is some.
 * Guard: src/test/sellingToolsOnDemand.test.ts.
 */
const LazyShopSaleCard = lazy(() => loadModule(() => import("./ShopSaleCard")).then((m) => (m ? { default: m.ShopSaleCard } : untilReload())));
const LazyAwayCard = lazy(() => loadModule(() => import("./AwayMode")).then((m) => (m ? { default: m.AwayCard } : untilReload())));
const LazyDeclutterTradesPrompt = lazy(() => loadModule(() => import("./DeclutterTradesPrompt")).then((m) => (m ? { default: m.DeclutterTradesPrompt } : untilReload())));
const LazyTakenDownSection = lazy(() => loadModule(() => import("./DeclutterTakenDown")).then((m) => (m ? { default: m.TakenDownSection } : untilReload())));
function ShopSaleCard(props: ComponentProps<typeof LazyShopSaleCard>) {
  return <Suspense fallback={props.onlyIfSet ? null : <ShopToolBones name="sale" />}><LazyShopSaleCard {...props} /></Suspense>;
}
function AwayCard(props: ComponentProps<typeof LazyAwayCard>) {
  return <Suspense fallback={<ShopToolBones name="away" />}><LazyAwayCard {...props} /></Suspense>;
}
function DeclutterTradesPrompt(props: ComponentProps<typeof LazyDeclutterTradesPrompt>) {
  return <Suspense fallback={null}><LazyDeclutterTradesPrompt {...props} /></Suspense>;
}
function TakenDownSection(props: ComponentProps<typeof LazyTakenDownSection>) {
  if (props.items.length + (props.ended?.length ?? 0) === 0) return null;
  return <Suspense fallback={null}><LazyTakenDownSection {...props} /></Suspense>;
}

function StatusChips<K extends string>({ chips, value, onPick }: { chips: readonly StatusBoxDef<K>[]; value: K | null; onPick: (k: K | null) => void }) {
  // Deep audit 11-22 #50: "All · 25" added reports, listings and sales into one number nobody could check; All has no
  // number (each chip keeps its own).
  return (
    // AUD31-4 (lead 10-31): at 375 the last chip runs off the right edge on purpose: the row scrolls sideways. The right
    // edge fades so the cut chip reads as "more to scroll"; the end padding (>= the fade) lets the last chip scroll clear
    // of it, so nothing stays faded once the row is at its end. Never wrapped.
    <div role="group" aria-label={t("decl.mv.filter")} data-status-chips="" className="-mx-3 flex items-center gap-2 overflow-x-auto pb-1 pl-3 pr-10 [mask-image:linear-gradient(to_right,#000_calc(100%-40px),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <ToggleChip pressed={value === null} onClick={() => onPick(null)}>
        {t("decl.mv.all")}
      </ToggleChip>
      {chips.map((c) => (
        <ToggleChip key={c.key} pressed={value === c.key} data-status-box={c.key} onClick={() => onPick(value === c.key ? null : c.key)}>
          {c.label}
          {c.count > 0 && <span className={value === c.key || !c.hot ? "" : "text-[hsl(var(--accent-ink))]"}> · {c.count}</span>}
        </ToggleChip>
      ))}
    </div>
  );
}

const SELLING = ["listings", "offers", "waiting", "sold", "taken"] as const;
type SellingGroup = (typeof SELLING)[number];

/** `searching` (deep audit 11-22 #53): a search of the seller's own listings is on, so only the listings show. */
/** A seller with fewer listings than this and no sale yet sees the tools folded into one row (FTU-1774 / FTU-1185). */
const TOOLS_OPEN_AT = 3;

/**
 * `promos` (FTU-0844): the "Let a friend sell for you" ask and "Deliver for pay". A seller who has never listed does
 * not see them; a newer seller finds them inside the folded "Seller tools" row.
 */
/** FTUD-124: from this many listings up, Selling's Tools group (Sale, Away, settings) goes above the lists. */
export const TOOLS_FIRST_AT = 20;
export function toolsAboveList(listed: number): boolean {
  return listed > TOOLS_FIRST_AT;
}

export function SellingDash({ todo, userId, listings, settings, promos, searching = false }: { todo: DeclutterTodo | null; userId: string; listings: ReactNode; settings?: ReactNode; promos?: ReactNode; searching?: boolean }) {
  const [only, toggle] = useStatusFilter(SELLING);
  useBumpReturn(); // MON-04: back from paying for a bump
  // FTU-0867 / FTU-1204: the To do "drops" row acts, like the nudge it replaces: Manage at Change price for the first
  // listing due (MyListingsView's usePriceNudgeLink reads manage=first), not just the Listings chip.
  const [, setNudgeParams] = useSearchParams();
  const openFirstNudge = () => setNudgeParams((p) => { const next = new URLSearchParams(p); next.set("manage", PRICE_NUDGE_FIRST); next.set("drop", "1"); return next; }, { replace: true });
  // The same read (and key) My listings uses, so this adds no request.
  const mine = useQuery(myItemsQuery(userId));
  // NIGHT-SELL-Sellinglist-2: the rows Your listings shows (everything but history), so "Listed · n" opens n rows.
  // Deep audit 11-22 #49: a sold item is its sale card, so it is not counted here as well (isListingsRow).
  const hauledIds = useHauledIds(userId); // DEC-556: a hauled-away item is history, not a listing
  const listed = (mine.data ?? []).filter((i) => isListingsRow(i) && !isHauledAway(i, hauledIds)).length;
  // Owner 2026-10-28 (shots 48-49): a taken-down listing keeps its history here, with Relist; A2-5: so does one
  // marked sold elsewhere (no Relist: it was sold).
  const takenDown = (mine.data ?? []).filter((i) => PAST_LISTING.has(i.status)).concat((mine.data ?? []).filter((i) => isHauledAway(i, hauledIds))); // Q4-65 FTU-1189: rejected/removed too
  // A2-20: and every sale that ended without a handover (no-show, ran out, called off) from the last 30 days.
  const ended = useEndedSales();
  const history = takenDown.length + ended.length;
  const show = (g: SellingGroup) => only === null || only === g;
  const pricedLive = (mine.data ?? []).some((i) => i.status === "live" && i.current_price_cents > 0);
  // Audit DC-9: "To answer" is the offers waiting for the seller AND the questions waiting for an answer, and only
  // those (no buyer-turn offers, no settings). NIGHT-BUYINGopenpr-3 (lead 10-31): and the sales with a buyer's report
  // waiting on the seller's side, listed there too, so the chip never counts what it hides.
  const questions = useUnansweredQuestions(userId);
  const reports = useSellerReportsToAnswer();
  const bundleAsks = useBundleAsksToAnswer(userId); // Q2268
  const tradeAsks = useTradeOffersToAnswer(userId); // Declutter trades slice 3: open trade offers wait on the seller too
  // F359b: free listings people asked for wait on the giver's pick (read only while one is up).
  const freeAsks = useFreeAsksToPick(userId, (mine.data ?? []).some((i) => i.status === "live" && i.current_price_cents === 0));
  const toAnswer = (todo?.sellerOffers ?? 0) + questions.count + reports.size + bundleAsks + tradeAsks + freeAsks.length;
  const waitingLabel = useWaitingChipLabel();
  // 11-20 #6: the to-do, the chip and the Sold heading say ONE number of sales to hand over (on-hold sales left out).
  const handOver = useSalesToHandOver();
  const hasListings = (mine.data?.length ?? 0) > 0;
  // AUD31-4: a sale to hand over is the seller's next move, so on the whole tab it comes before the offers, the
  // listings and their empty cards (at 375 it sat at the very bottom, behind the floating +).
  // Area 06 M1 (11-18): so do a refund request or report waiting on the seller and a Helpr delivery still to hand to its
  // Helpr; they sat under "No offers yet" and Your listings. (Order only: the chip counts are unchanged.)
  const soldFirst = only === null && ((todo?.salesOpen ?? 0) + (todo?.salesDelivering ?? 0) > 0 || reports.size > 0);
  // VERIFY 11-20: the first screen waits for the reads it is laid out from (useSellingTopSettled), so nothing above the
  // chips and the sales pops in or drops a row after they draw. A failed read lets it through (no listings, no to-do).
  // FTU-1205: the chips show only while one of their lists holds something (owner rule; History already followed it).
  const chipsHoldSomething = hasListings || toAnswer > 0 || history > 0 || (todo?.salesOpen ?? 0) > 0 || (todo?.salesAwaitingPayment ?? 0) > 0;
  const topSettled = useSellingTopSettled(userId, only === null && hasListings);
  // FTU-1774 / FTU-1185: one listing in, the tab stacked the week's zeros, Shop sale, Away mode, the trades card, the
  // friend ask and Deliver for pay. Until a seller has 3 listings or a first sale, those sit behind one "Seller tools"
  // row that opens in place. It opens by itself while away mode is on or a shop sale is set, so neither is hidden.
  const anySale = (mine.data ?? []).some((i) => i.status === "sold" || i.status === "reserved") || (todo?.salesOpen ?? 0) > 0 || (todo?.salesAwaitingPayment ?? 0) > 0;
  const toolsFolded = hasListings && listed < TOOLS_OPEN_AT && !anySale;
  const [toolsOpen, setToolsOpen] = useState(false);
  // The away card's and the sale card's own reads and keys (AwayMode, ShopSaleCard), so they add no request once open.
  const awayOn = useQuery({ queryKey: ["declutter", "away", userId], queryFn: () => fetchMyAway(userId), enabled: only === null && toolsFolded });
  const saleSet = useQuery({ queryKey: ["declutter", "shop-sale", userId], queryFn: () => fetchMyShopSale(userId), enabled: only === null && toolsFolded });
  const showTools = !toolsFolded || toolsOpen || !!awayOn.data || !!saleSet.data;
  const sold = show("sold") && <>
    {/* SE-3 + owner 2026-10-28: the payout prompt where the money is, above the sold sales (only while Declutter money waits). */}
    <SellerPayoutPrompt />
    {/* Deep audit 11-22 #50: the "To hand over" chip lists the sales its count counts, headed after the chip. */}
    {/* FTU-0844 / FTU-1185: the whole tab leaves out the empty "Nothing sold yet" card; the To hand over chip keeps it. */}
    <PaidOrders side="seller" handOverOnly={only === "sold"} quietWhenEmpty={only === null} />
    {only === null && <OlderOrdersToggle side="seller" />}
  </>;
  // Deep audit 11-22 #53: searching "lamp" filtered Your listings to one row about 7,000 px down, under the to-dos, the
  // chips and every sale card, so the search looked like it did nothing. While a search is on, only the listings show
  // (with "1 listing matches" or the no-match card at the top, MyListingsView).
  if (searching) return <div className="space-y-6" data-selling-searching="">{listings}</div>;
  // FTUD-124: a seller with many listings had Away mode, Sale and settings below every row (about 340 rows down). Over
  // TOOLS_FIRST_AT listings, the Tools group sits above the lists instead.
  const toolsFirst = toolsAboveList(listed);
  // Deep audit 11-22 #49: Shop sale, Away mode, Trades, Let a friend sell and the settings row sat one after another
  // down the tab; they are one "Tools" group now, after the work and the lists. The shop-wide sale shows while
  // something is for sale (#4); the trades card until answered (owner 11-08, F399); settings belong to the whole
  // tab, not one chip's list (DC-9).
  const tools = only === null ? (
        <section className="space-y-3" aria-label={t("decl.mv.tools")} data-selling-tools="">
          <SectionHeading title={t("decl.mv.tools")} />
          {toolsFolded && (
            <div className="rounded-[20px] border border-border bg-card" data-seller-tools-toggle="">
              <CardDisclosureHeader icon={Wrench} title={t("decl.mv.sellerTools")} summary={t("decl.mv.sellerToolsSub")} open={showTools} onToggle={() => setToolsOpen((v) => !v)} />
            </div>
          )}
          {hasListings && showTools && (
            <div className={`grid gap-3 ${pricedLive ? "sm:grid-cols-2" : ""}`} data-shop-tools="">
              {/* DEC-353: with nothing priced live (away, or all sold or reserved) a sale that is on or set still shows. */}
              <ShopSaleCard userId={userId} onlyIfSet={!pricedLive} />
              <AwayCard userId={userId} />
            </div>
          )}
          {showTools && <DeclutterTradesPrompt userId={userId} />}
          {hasListings && showTools && promos}
          {settings}
        </section>
  ) : null;
  if (mine.isPending || !topSettled) return <DeclutterTabBones />;
  return (
    <div className="space-y-6">
      {/* Declutter top 5 #2 (owner 11-19): the Selling home's to-dos, on the whole tab only and only for a seller with
          listings (a first-time seller sees the empty card below, not empty numbers). Post-merge check 11-20 #5: only the
          to-dos sit up here; the week's numbers, Shop sale and Away mode are below the lists, so a sale to hand over is
          on the first screen. */}
      {only === null && hasListings && <SellingTodo todo={todo} handOver={handOver} reports={reports.size} asks={{ questions: questions.count, trades: tradeAsks, bundles: bundleAsks, free: freeAsks.length }} userId={userId} onPick={(g) => toggle(g)} onDrops={openFirstNudge} />}
      {/* Filters only (owner 2026-10-28): the filled "Sell an item" pill that ended this row looked like a second
          selected filter beside the pressed one; the header's "Sell an item" button is the section's one add action. */}
      {/* FTU-1205: a seller with nothing listed, sold or asked goes straight to the empty card, not four empty filters. */}
      {chipsHoldSomething && <StatusChips
        value={only}
        onPick={(k) => (k === null ? only && toggle(only) : toggle(k))}
        chips={[
          { key: "offers", label: t("decl.mv.toAnswer"), count: toAnswer, hot: true },
          // Audit 11-10 F406: "Listed" read as "still for sale" over rows that are sold, handed over or being bought.
          // "Listings" names the list it opens (Your listings), every row of it, as the count already does.
          { key: "listings", label: t("decl.mv.listings"), count: listed },
          { key: "waiting", label: waitingLabel, count: todo?.salesAwaitingPayment ?? 0 },
          // F128 (UI audit 11-09): "Hand over" was unclear; these are the sales still to hand to the buyer.
          { key: "sold", label: t("decl.mv.pickups"), count: handOver ?? todo?.salesOpen ?? 0, hot: true },
          // Only while there is one (owner 2026-10-28: chips only for lists that hold something).
          ...(history > 0 ? [{ key: "taken" as const, label: t("decl.mv.history"), count: history }] : []),
        ]}
      />}
      {toolsFirst && tools}
      {soldFirst && sold}
      {only === "offers" && toAnswer === 0 && todo && <DeclutterNotice title={t("decl.mv.nothingToAnswer")} />}
      {only === "offers" && reports.size > 0 && <PaidOrders side="seller" show={(id) => reports.has(id)} title={t("dsl.reportsTitle")} />}
      {show("offers") && <QuestionsToAnswer userId={userId} />}
      {show("offers") && <FreeAsksToPick rows={freeAsks} />}
      {show("offers") && <BundleRequestsSection side="seller" userId={userId} />}
      {show("offers") && <TradeOffersSection side="seller" userId={userId} />}
      {/* Area 06b L3: "No offers yet" only while something priced is up for an offer (not over free or sold rows). */}
      {/* FTU-1185: and on the whole tab, only while there is an offer (the To answer chip keeps the empty card). */}
      {show("offers") && <OffersSection side="seller" onlyMyTurn={only === "offers"} quietWhenEmpty={!pricedLive || only === null} />}
      {show("listings") && listings}
      {show("waiting") && <SalesWaiting emptyNotice={only === "waiting"} />}
      {!soldFirst && sold}
      {show("taken") && <TakenDownSection items={takenDown} ended={ended} userId={userId} />}
      {/* Declutter top 5 (owner 11-19), after the work that waits on the seller (11-20 #5): the week's numbers (#2). */}
      {only === null && hasListings && <SellingWeek />}
      {!toolsFirst && tools}
    </div>
  );
}
