/**
 * Selling's list of the seller's own listings (MyListingsView) and its row tap target, moved out of
 * DeclutterHomeView.tsx unchanged (component size ratchet, Q184). DeclutterHomeView re-exports MyListingsView.
 */
import { lazy, Suspense, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AutoLikerOfferRow, SaverOfferLine, useSaverOfferData } from "./SaverOffer";
import { BulkBar, BulkHeading, BulkPick, bulkPickable, useBulkSelect } from "./BulkActions";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { fetchMyCart, fetchMySales, fetchOpenFreeRequestCounts, fetchPhotos, fetchDropStates, photoPublicUrl, withdrawItem } from "@/lib/declutter/api";
import { SellingHowSteps } from "./SellingHowSteps";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { useSoldPayouts } from "./useSoldPayouts";
import { listingNextStep, listingRowLine } from "./listingStatusLine";
import { ChevronRight, Eye, Search, Tags } from "lucide-react";
import { useTradedFor } from "./useMyTrades";
import type { DeclutterItem } from "@/lib/declutter/api";
import { firstPhotos } from "./DeclutterItemCard";
import { PriceNudgeSummary, priceNudgeItems, usePriceNudgeLink, useSellingNudge } from "./DeclutterPriceNudge";
import { ConfirmSheet } from "./ConfirmSheetOnDemand";
import { useMyDropsTonight } from "./useMyDropsTonight";
import { SectionHeading } from "./DeclutterTabHeads";
import { liveListingCount } from "@/lib/declutter/liveListingCount";
import { ItemViewsCount } from "./ItemViewsCount";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import { sectionByKey } from "@/components/sections/sectionsConfig";
import { SectionActionPill } from "@/components/ui/SectionActionPill";
import { HaulAwayCard, HaulAwayItemActions, HaulAwayItemLine, HaulAwayTooSoonTip } from "./DeclutterHaulAway";
import { DonationReceipts } from "./DeclutterDonate";
import { DeclutterEmptyCard } from "./DeclutterEmptyCard";
import type { HaulAwayRow } from "@/lib/declutter/haulAwayParam";
import { ListingsSkeleton } from "./DeclutterSkeletons";
import { ListingThumb } from "./ListingThumb";
import { isListingsRow, myItemsQuery, PAST_LISTING, useMyItemsFollowNotices } from "./myItemsQuery";
import { useOpenProblems } from "./useOpenProblems";
import { haulLib, useHaulRowActions } from "./useHaulRowActions";
import { PutBackOnSaleButton, ReopenListingButton } from "./DeclutterReopenListing";
import { useEndedPutBack } from "./useEndedPutBack";
import { untilReload } from "@/lib/loadModule";
import { t, useLanguage } from "@/lib/i18n/language";
import { ListingPrice, matchesListingSearch, SOLD } from "./declutterSellingParts";
import { ListRow } from "@/components/ui/ListRow";
import "@/lib/i18n/enDeclutter";

// Opened from a listing's Manage button (or a price-drop notice), never part of the first screen.
const ManageListingSheet = lazy(() => import("./DeclutterManageListing").then((m) => ({ default: m.ManageListingSheet })));
/**
 * FTUD-272: a Selling row's main tap target. With `manage` (a live or paused row, not in Select mode) it opens Manage
 * listing, as the row's ">" does; otherwise it links (a draft to Finish listing, anything else to its item page).
 */
function RowOpen({ manage, to, children }: { manage: (() => void) | null; to: string; children: ReactNode }) {
  const cls = "flex min-w-0 flex-1 items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  if (manage) {
    return <ListRow className={`${cls} w-auto justify-start p-0`} onClick={manage} data-listing-open="manage">{children}</ListRow>;
  }
  return <Link to={to} className={cls} data-listing-open="">{children}</Link>;
}

/** Exported for the admin Declutter stage preview (Q2585), which draws Selling on sample data. */
export function MyListingsView({ userId, haulOn, search = "", onClearSearch }: { userId: string; haulOn: boolean; search?: string; onClearSearch?: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  useLanguage(); // the rows' status words follow the member's language (F260q)
  // Audit 1028 D1-8: read again while a listing waits for review, and on every new notice (an approval sends one).
  const mine = useQuery(myItemsQuery(userId));
  useMyItemsFollowNotices(userId);
  // Lead 11-08: a listing that went in a trade reads "Traded for <item>" (the trade sections' own read and key).
  const tradedFor = useTradedFor(userId);
  // Board 26's thumbs and "May drop tonight" line: the same batched reads Browse uses.
  const mineIds = (mine.data ?? []).filter((i) => !PAST_LISTING.has(i.status)).map((i) => i.id);
  const myPhotos = useQuery({ queryKey: ["declutter", "photos", mineIds.join(",")], queryFn: () => fetchPhotos(mineIds), enabled: mineIds.length > 0 });
  const myCover = useMemo(() => firstPhotos(myPhotos.data ?? []), [myPhotos.data]);
  const myDrops = useQuery({ queryKey: ["declutter", "drop-states", mineIds.join(",")], queryFn: () => fetchDropStates(mineIds), enabled: mineIds.length > 0 });
  const dropsTonight = useMyDropsTonight(mine.data ?? [], myDrops.data);
  // Declutter top 5 (owner 11-19): #1 "Send them an offer" under each saved row; #5 bulk actions (Select).
  const saverOffers = useSaverOfferData(userId, mine.data);
  const bulk = useBulkSelect();
  // The Free change (Q2487): each live free listing shows its open asks as "Requests (n)"; read only when there is one.
  // Builder 187: only once someone has asked; a "Requests (0)" button opened a list with nobody in it.
  const anyFreeLive = (mine.data ?? []).some((i) => i.status === "live" && i.current_price_cents === 0);
  const freeAsks = useQuery({ queryKey: ["declutter", "free-request-counts", userId], queryFn: () => fetchOpenFreeRequestCounts(userId), enabled: anyFreeLive });
  // SE-5: a sold listing shows what it SOLD for (the paid line), never its list price; read only when one is sold.
  const anySold = (mine.data ?? []).some((i) => SOLD.has(i.status));
  const sales = useQuery({ queryKey: ["declutter", "sales", userId], queryFn: () => fetchMySales(userId), enabled: anySold });
  // Area 06 L7: a reserved listing's agreed price, from the cart read Selling's checkout box already makes (same key).
  const anyReserved = (mine.data ?? []).some((i) => i.status === "reserved");
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, enabled: anyReserved });
  const agreed = new Map((cart.data ?? []).filter((l) => l.my_side === "seller" && l.status === "in_cart" && l.item_id).map((l) => [l.item_id as string, l.price_cents]));
  // #60 + DEC-277: where its payout stands, and what it waits on (useSoldPayouts.ts).
  const { payoutOf, waitOf } = useSoldPayouts(userId, mine.data ?? [], sales.data, anySold);
  // Audit 1b D2-2: a sold listing whose order has an open problem says the money is held.
  const problems = useOpenProblems([...(sales.data?.values() ?? [])].map((s) => s.orderId).filter((id): id is string => !!id), anySold);
  const problemOn = (itemId: string) => {
    const orderId = sales.data?.get(itemId)?.orderId;
    return !!orderId && problems.has(orderId);
  };
  // Haul-away (docs/specs/declutter-haul-away.md): hidden behind its own switch,
  // read by DeclutterHome so the page lands once (Q?declutter-settle).
  const haul = useQuery({
    queryKey: ["declutter", "haul-away", userId],
    enabled: haulOn,
    queryFn: async () => {
      const lib = (await haulLib()) ?? (await untilReload());
      const [all, optedIn] = await Promise.all([lib.fetchHaulAwayState(), lib.fetchHaulAwayOptIns()]);
      // Owner 2026-11-20: only listings the seller asked a haul-away for (plus one already booked or linked).
      const rows = lib.offeredHaulAwayRows(all, optedIn);
      // The items one trip can take, by the same rule as the server's link (isPostable).
      return { rows, optedIn, trip: lib.oneTripGroup(rows), tripMore: lib.oneTripLeftOver(rows) };
    },
  });
  const haulById = useMemo(() => new Map<string, HaulAwayRow>((haul.data?.rows ?? []).map((r) => [r.item_id, r])), [haul.data]);
  const freeIds = useMemo(() => new Set((mine.data ?? []).filter((i) => i.current_price_cents === 0).map((i) => i.id)), [mine.data]);
  // DEC-518 review: an ended listing no haul-away holds (the server decides which) gets "Put back on sale".
  const endedPutBack = useEndedPutBack(userId, (mine.data ?? []).some((i) => i.status === "ended"));
  // FTUD-49: ended, no haul-away holds it, and Put back on sale does not take it (the server's list): it ran all four rounds.
  // A haul-away row read first (when haul-away is on), so a haul-held item never shows these.
  const endedRoundsDone = (item: DeclutterItem) => item.status === "ended" && (!haulOn || haul.isSuccess) && !haulById.get(item.id) && endedPutBack.isSuccess && !endedPutBack.data.has(item.id);
  const { putBack, finishBooking } = useHaulRowActions(haul.data?.rows); // Put back on sale / Finish booking (DEC-541: the job's items)
  // An id, not a snapshot (money review 5): the sheet always shows the freshly read listing.
  const [managingId, setManagingId] = useState<string | null>(null);
  const managing = (mine.data ?? []).find((i) => i.id === managingId) ?? null;
  // CMP-5: opened from the "drop the price?" nudge (the row or the notice's link): Change price, about 15% off filled in.
  const [suggestDrop, setSuggestDrop] = useState(false);
  // DSE-11: the listings the nudge is for, as they were when it opened, so 31 of them are one round, not 31.
  const [nudgeIds, setNudgeIds] = useState<string[]>([]);
  const nudgeDue = useRef<() => string[]>(() => []);
  const openNudge = (id: string) => { setSuggestDrop(true); setNudgeIds([id, ...nudgeDue.current().filter((x) => x !== id)]); setManagingId(id); };
  usePriceNudgeLink(mine.data, openNudge);
  // FTU-0867 / FTU-1204: To do's "drops" row opens the first nudged listing; on the whole tab the To do card carries it.
  const nudge = useSellingNudge(mine.data, myDrops, mineIds.length, openNudge);
  nudgeDue.current = () => priceNudgeItems(mine.data ?? [], myDrops.data ?? new Map(), nudge.ids).map((i) => i.id);
  const nudgeAt = managingId ? nudgeIds.indexOf(managingId) : -1;
  // #18: "Take this item off sale?" asks in the app (ConfirmSheet), never window.confirm.
  const [asking, setAsking] = useState<DeclutterItem | null>(null);
  const takeDown = useMutation({
    mutationFn: (itemId: string) => withdrawItem(itemId),
    onSettled: () => setAsking(null),
    onSuccess: () => {
      toast(t("decl.sl.takenDown"));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });

  if (mine.isError) {
    return <ErrorState variant="inline" title={t("decl.sl.loadFail")} body={declutterErrorMessage(mine.error)} onRetry={() => void mine.refetch()} />;
  }
  if (mine.isLoading) return <ListingsSkeleton />;
  const searching = search.trim().length > 0;
  const all = (mine.data ?? []).filter((i) => isListingsRow(i, searching) && !(i.status === "ended" && haulById.get(i.id)?.state === "hauled")); // DEC-556: hauled away = history
  const list = searching ? all.filter((i) => matchesListingSearch(i, search)) : all;
  if (all.length === 0) {
    // Area 06 M15 (11-18): a seller with past listings (taken down, sold, ended) is not new here; "You haven't listed
    // anything yet" was wrong for them.
    const returning = (mine.data ?? []).length > 0;
    return (
      <section className="space-y-2" aria-label={t("decl.sl.yours")}>
        <SectionHeading title={t("decl.sl.yours")} />
        {/* D3 (Cowork audit 2026-10-20): the copy said 'Tap "Sell an item"' with no
            such button on screen (only the top bar's "+"). The action is here, as
            the section's own pill, to the same path as the "+". */}
        {/* Q2639 (audit 1102c R14): the same iconed empty card as "No offers yet" and "Nothing sold yet". */}
        <DeclutterEmptyCard icon={Tags} title={t(returning ? "decl.sl.emptyNow" : "decl.sl.empty")} data-seller-empty=""
          action={<><HideSectionCreateFab /><SectionActionPill className="mt-3" onClick={() => navigate(sectionByKey("declutter").add.path)}>{t("decl.hv.sellOne")}</SectionActionPill></>}>
          {t("decl.sl.emptyBody")}
        </DeclutterEmptyCard>
        {!returning && <SellingHowSteps />}
        {/* Q2667: a donation that took the last item still shows its receipt (HaulAwayCard, below, is not drawn here). */}
        {haulOn && <DonationReceipts />}
      </section>
    );
  }
  // Owner 11-13: a search that finds none of the seller's own listings says so here, with Clear; it never opens Browse.
  if (searching && list.length === 0) {
    return (
      <section className="space-y-2" aria-label={t("decl.sl.yours")} data-selling-search-empty="">
        <SectionHeading title={t("decl.sl.yours")} />
        {/* M5 (iOS audit 11-16): the shared empty card, not a dashed box of its own. */}
        <DeclutterEmptyCard icon={Search} title={t("decl.sl.noMatch", { q: search.trim() })}
          action={onClearSearch && (
            <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onClearSearch} data-selling-search-clear="">
              {t("decl.sl.clear")}
            </Button>
          )}>{null}</DeclutterEmptyCard>
        {/* FTUD-105: a search never hides the donation receipts (a seller looking for one types its item). */}
        {haulOn && <DonationReceipts />}
      </section>
    );
  }
  return (
    <section className="space-y-3" aria-label={t("decl.sl.yours")}>
      <BulkHeading title={searching ? t("decl.sl.yours") : t("decl.sl.yoursN", { n: liveListingCount(all) })} items={list} bulk={bulk} action={!searching && <SectionActionPill onClick={() => navigate(sectionByKey("declutter").add.path)}>{t("decl.hv.sellOne")}</SectionActionPill>} />
      {/* Deep audit 11-22 #53: what the search found, right under the search box (the rest of the tab steps aside). */}
      {searching && <p role="status" className="text-ds-13 text-muted-foreground" data-selling-search-count="">
        {t(list.length === 1 ? "decl.sl.matchOne" : "decl.sl.matchMany", { n: list.length, q: search.trim() })}</p>}
      {!searching && list.filter((i) => i.status === "draft").length > 1 && (
        <p className="text-ds-13"><Link className="underline" to="/declutter/sell?mode=bunch" data-list-all-drafts="">{t("decl.sl.allDrafts")}</Link></p>
      )}
      {/* FTUD-105: the receipts stay on screen during a search (HaulAwayCard, which carries them, steps aside). */}
      {haulOn && searching && <DonationReceipts />}
      {haulOn && !haul.isError && !searching && (
        <HaulAwayCard group={haul.data?.trip ?? []} moreCount={haul.data?.tripMore ?? 0} pausedCount={list.filter((i) => i.status === "paused" && !!haul.data?.optedIn.has(i.id)).length} />
      )}
    {haulOn && haul.isError && (
      <ErrorState variant="inline" title={t("decl.sl.haulFail")} body={declutterErrorMessage(haul.error)} onRetry={() => void haul.refetch()} />
    )}
      {haulOn && !haul.isError && <HaulAwayTooSoonTip rows={haul.data?.rows ?? []} isFree={(id) => freeIds.has(id)} />}
      {/* Polish audit 11-27 #11: the "drop the price?" nudge once above the list, not on every row. */}
      {!searching && !anySold && <SellingHowSteps folded />}
      {!searching && <PriceNudgeSummary due={priceNudgeItems(list, myDrops.data, nudge.ids)} onOpen={openNudge} hidden={nudge.onWholeTab} />}
      {/* Board 26: one card of rows; each row = thumb (the Browse card's photo or category icon), title, ONE status
          line, the price in money ink; the actions sit at the row's right end from sm up (owner 2026-10-28). */}
      <ul className="divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-card" data-selling-list="">
        {list.map((item) => {
          const drop = dropsTonight.has(item.id);
          const thumb = myCover.get(item.id);
          const next = listingNextStep(item, sales.data?.get(item.id)?.cents, payoutOf(item.id), problemOn(item.id), tradedFor.get(item.id) ?? null, waitOf(item.id));
          const statusLine = listingRowLine(next, drop);
          // Polish audit 11-27 #11: a live or paused row has one control (the Manage chevron), so it sits on the row's
          // right at every width; drafts and listings in review keep their labelled buttons under the row on a phone.
          const oneControl = (item.status === "live" || item.status === "paused") && !haulById.get(item.id);
          // Polish audit 11-27 #129: in Select mode a tickable row shows only its checkbox, photo, title and price (the
          // bulk bar acts on it); its own Manage chevron, haul actions and saver-offer line wait until Done.
          const picking = bulk.selecting && bulkPickable(item);
          // Audit 12-1 #54: a free listing's "Requests (n)" pill squeezed the title to "S…"; one-control rows give it its own line.
          const asks = item.status === "live" && item.current_price_cents === 0 ? (freeAsks.data?.get(item.id) ?? 0) : 0;
          const requestsPill = asks > 0 ? (
            <Button asChild variant="outline" size="sm"><Link to={`/declutter/item/${item.id}#free-requests`} data-free-request-count="">{t("decl.sl.requests", { n: asks })}</Link></Button>
          ) : null;
          return (
          <li key={item.id} className="space-y-2 px-4 py-3" data-listing-row="">
            <div className={oneControl ? "flex items-center gap-2" : "flex flex-col gap-3 sm:flex-row sm:items-center"}>
              <BulkPick item={item} selecting={bulk.selecting} picked={bulk.picked.has(item.id)} onToggle={() => bulk.toggle(item.id)}>
              {/* NIGHT-SELL-Sellinglist-4 (night audit 10-30): at 375 the title takes two lines and the row itself opens the
                  item (a draft's opens Finish listing), so View is only a button from sm up.
                  FTUD-272 (12-11): a live or paused row opened the public page while its ">" opened Manage, two places
                  for one row. Both open Manage now (Preview inside it shows the public page); in Select mode the row
                  keeps its link, as the tick does the picking. */}
              <RowOpen
                manage={!picking && (item.status === "live" || item.status === "paused") ? () => { setSuggestDrop(false); setManagingId(item.id); } : null}
                to={item.status === "draft" ? `/declutter/sell?item=${item.id}` : `/declutter/item/${item.id}`}
              >
                <ListingThumb row path={thumb} category={item.category} />
                <div className="min-w-0 flex-1">
                  {/* Audit 12-1 #39: the title wraps to two lines (cut at ~13 characters at 375, similar listings looked alike). */}
                  <p className="line-clamp-2 break-words text-ds-15 font-semibold" title={item.title}>{item.title}</p>
                  {/* Polish audit 11-27 #11: a live or paused row's status and views share ONE line (the status ends in an
                      ellipsis, its full words stay on title); a row that asks the seller to act keeps two lines. */}
                  <div className={oneControl ? "flex min-w-0 items-center gap-2" : undefined} data-listing-meta="">
                  <p data-listing-status={item.status} title={statusLine}
                    data-next-step={drop ? undefined : next.who}
                    className={`${oneControl ? "min-w-0 truncate" : "line-clamp-2"} text-ds-13 ${drop ? "font-medium text-[hsl(var(--sienna-ink))]" : next.who === "you" ? "font-medium text-foreground" : "text-muted-foreground"}`}
                  >
                    {statusLine}
                  </p>
                  {/* Owner request 11-05: how many people saw it (unique, the seller only). */}
                  {/* FTUD-278: and saves and days listed (live and paused rows). */}
                  {item.status !== "draft" && <ItemViewsCount sellerId={userId} itemId={item.id} className={oneControl ? "shrink-0" : ""}
                    saves={saverOffers.saves?.get(item.id)} listedAt={item.status === "live" || item.status === "paused" ? item.live_at : null} />}
                  </div>
                </div>
                <ListingPrice item={item} sold={sales.data?.get(item.id)?.cents} agreed={agreed.get(item.id)} />
              </RowOpen></BulkPick>
              {!picking && (
              <div className={oneControl ? "flex shrink-0" : "flex flex-wrap gap-2 sm:shrink-0 sm:justify-end"} data-listing-actions="">
                {item.status === "draft" ? (
                  <Button type="button" size="sm" aria-label={t("decl.sl.finishAria", { title: item.title })} onClick={() => navigate(`/declutter/sell?item=${item.id}`)}>
                    {t("decl.sl.finish")}
                  </Button>
                ) : !oneControl ? requestsPill : null}
                {/* Polish audit 11-27 #11: one control per live or paused row, a chevron that opens Manage; Preview and
                    Share (owner request 11-05) are rows inside it, not two more icon buttons on every row. */}
                {/* A listing in review has no Manage sheet, so it keeps its own Preview (LEAD-ONE-PREVIEW). */}
                {item.status === "pending_review" && (
                  <Button asChild variant="outline" size="iconCompact" className="rounded-full" data-listing-preview="">
                    <Link to={`/declutter/item/${item.id}?preview=buyer`} aria-label={t("decl.sl.previewAria", { title: item.title })}><Eye aria-hidden /><span className="sr-only">{t("decl.sl.preview")}</span></Link>
                  </Button>
                )}
                {(item.status === "live" || item.status === "paused") && (
                  <Button type="button" variant="ghost" size="iconCompact" className="-mr-2 rounded-full text-muted-foreground" data-listing-manage=""
                    aria-label={t("decl.sl.manageAria", { title: item.title })} onClick={() => { setSuggestDrop(false); setManagingId(item.id); }}>
                    <ChevronRight aria-hidden className="h-5 w-5" />
                  </Button>
                )}
                {item.status === "ended" && !haulById.get(item.id) && endedPutBack.data?.has(item.id) && (
                  <PutBackOnSaleButton itemId={item.id} quiet />
                )}
                {/* FTUD-49: an ended listing that ran all four rounds (no haul-away holds it, no Put back) was a dead row:
                    it can be listed again as a fresh listing, or taken down. */}
                {endedRoundsDone(item) && (
                  <>
                    <ReopenListingButton itemId={item.id} quiet kind="again" />
                    <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={takeDown.isPending} data-ended-take-down=""
                      aria-label={t("decl.sl.takeDownAria", { title: item.title })} onClick={() => { setAsking(item); }}>
                      {t("decl.sl.takeDown")}
                    </Button>
                  </>
                )}
                {(item.status === "draft" || item.status === "pending_review") && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={takeDown.isPending}
                    aria-label={t(item.status === "draft" ? "decl.sl.deleteAria" : "decl.sl.takeDownAria", { title: item.title })}
                    onClick={() => setAsking(item)}
                  >
                    {item.status === "draft" ? t("decl.sl.delete") : t("decl.sl.takeDown")}
                  </Button>
                )}
                {haulOn && (
                  <HaulAwayItemActions
                    row={haulById.get(item.id)} rows={haul.data?.rows} shown={list}
                    onFinishBooking={(row) => finishBooking.mutate(row)}
                    onPutBack={(row) => putBack.mutate(row)}
                    pending={putBack.isPending || finishBooking.isPending}
                  />
                )}
              </div>
              )}
            </div>
            {oneControl && !picking && requestsPill && <div className="pl-[68px]" data-free-request-line="">{requestsPill}</div>}
            {/* FTUD-49: an ended row says why it came off sale. */}
            {item.status === "ended" && !haulById.get(item.id) && endedPutBack.isSuccess && (
              <p className="text-ds-13 text-muted-foreground" data-ended-why="">{t(endedRoundsDone(item) ? "decl.end.whyRounds" : "decl.end.whyOther")}</p>
            )}
            {haulOn && !picking && <HaulAwayItemLine row={haulById.get(item.id)} itemId={item.id} itemStatus={item.status} optedIn={!!haul.data?.optedIn.has(item.id)} />}
            {!picking && <SaverOfferLine item={item} saves={saverOffers.saves?.get(item.id) ?? 0} lastSend={saverOffers.sends?.get(item.id)}
              floors={saverOffers.floors} onChangePrice={() => { setSuggestDrop(false); setManagingId(item.id); }} />}
          </li>
          );
        })}
      </ul>
      {bulk.selecting && <BulkBar items={list} picked={bulk.picked} onDone={bulk.stop} onKeep={bulk.keep} />}
      <ConfirmSheet open={!!asking} title={asking?.status === "draft" ? t("decl.sl.deleteQ") : t("decl.sl.takeDownQ")}
        confirmLabel={asking?.status === "draft" ? t("decl.sl.delete") : t("decl.sl.takeDown")} pending={takeDown.isPending} testId="declutter-take-down" destructive={asking?.status === "draft"}
        onConfirm={() => asking && takeDown.mutate(asking.id)} onClose={() => setAsking(null)}>
        {asking?.status === "draft" ? t("decl.sl.draftWords") : t("decl.sl.takeDownWords")}
      </ConfirmSheet>
      {managing && (
        <Suspense fallback={null}>
        <ManageListingSheet
          key={managing.id}
          item={managing}
          coverUrl={myCover.get(managing.id) ? photoPublicUrl(myCover.get(managing.id)!) : null}
          startOn={suggestDrop ? "price" : "menu"}
          suggestDrop={suggestDrop}
          queue={suggestDrop && nudgeAt >= 0 ? { at: nudgeAt + 1, total: nudgeIds.length, next: nudgeIds[nudgeAt + 1] ? () => setManagingId(nudgeIds[nudgeAt + 1]) : null } : null}
          autoOffer={managing.status === "live" && managing.current_price_cents >= 200
            ? <AutoLikerOfferRow item={managing} pct={saverOffers.auto?.get(managing.id) ?? null} /> : undefined}
          open
          onOpenChange={(o) => {
            if (!o) setManagingId(null);
          }}
        />
        </Suspense>
      )}
    </section>
  );
}
