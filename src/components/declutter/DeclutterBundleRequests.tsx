/**
 * Q2268 bundle requests (Board 161, migration 20261104103528), both sides:
 *  - BundleAsk (the item page, under "More from this seller"): the buyer ticks this item and others of the same
 *    seller and taps "Ask for these": one ask, the seller has 48 hours to answer.
 *  - BundleRequestsSection side="seller" (Selling, with the offers to answer): each open ask with its items ticked,
 *    and Accept all / Accept picked / Decline. Accepted items go to the buyer's cart (24 hours to pay, BUY-1).
 *  - BundleRequestsSection side="buyer" (Buying): what became of each ask from the last 7 days.
 * Nothing is charged on any of these screens; the buyer pays at the existing one-seller checkout.
 * Before the migration is on the server every read is null and nothing shows.
 */
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ErrorState } from "@/components/ui/ErrorState";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice } from "@/lib/declutter/distance";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclOffers";
import { deadlineWords } from "@/lib/declutter/timeLeft";
import { oneItemTotalDollars } from "./BuyerPrice";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { fetchMyCard, type DeclutterItem } from "@/lib/declutter/api";
import { fetchBundleRule } from "@/lib/declutter/bundle";
import { bundleIdsFromState, bundleReturnFromState } from "@/lib/declutter/afterCard";
import { BundleCardStep } from "./BundleCardStep";
import { bundleErrorMessage } from "@/lib/declutter/bundleErrors";
import { itemPriceLabel } from "@/lib/declutter/distance";
import {
  BUNDLE_MAX_ITEMS,
  BUNDLE_MIN_ITEMS,
  answerBundle,
  bundleAskMissing,
  bundleBeforeDiscountWords,
  bundleWaitsOnCard,
  rememberBundleWaitsOnCard,
  bundleCheckoutTotalCents,
  bundleItemChip,
  bundleProgressWords,
  bundleTotalCents,
  buyerStatusWords,
  fetchBundleRequests,
  requestBundle,
  withdrawBundle,
  type BundleRequest,
} from "@/lib/declutter/bundleRequest";

const KEY = ["declutter", "bundle-requests"] as const;

/** Back from Stripe's card page: how often to look for the card the webhook files, and for how long at most. */
const CARD_POLL_MS = 1_500;
const CARD_POLL_WINDOW_MS = 60_000;

/**
 * FTU-0769: the buyer's saved card (the same read and key as the offer panel). `none` only when the read answered
 * with no card: while loading or on a failed read the ask goes as before (the server does not need a card to ask).
 */
function useNoCard(userId: string | null, polling: boolean): { none: boolean; refetch: () => void } {
  // Fixed at mount: a return from the card page polls for at most CARD_POLL_WINDOW_MS, never for the page's life.
  const [pollUntil] = useState(() => (polling ? Date.now() + CARD_POLL_WINDOW_MS : 0));
  const card = useQuery({
    queryKey: ["declutter", "card", userId],
    queryFn: () => fetchMyCard(userId as string),
    enabled: !!userId,
    // Back from Stripe's page: the webhook files the card a moment later, so look again until it is there (then stop).
    refetchInterval: (q) => (q.state.data == null && Date.now() < pollUntil ? CARD_POLL_MS : false),
  });
  return { none: card.isSuccess && card.data === null, refetch: () => void card.refetch() };
}

function useBundleRequests(side: "buyer" | "seller", userId: string | null) {
  return useQuery({
    queryKey: [...KEY, side, userId],
    queryFn: () => fetchBundleRequests(side, userId as string),
    enabled: !!userId,
  });
}

/** FTUD-83: the seller's bundle discount percent (null: none, or not read yet). */
function useBundleRule(sellerId: string | null): number | null {
  return useQuery({ queryKey: ["declutter", "bundle-rule", sellerId], queryFn: () => fetchBundleRule(sellerId as string), enabled: !!sellerId }).data ?? null;
}

/** DEC-111: how many bundle asks the buyer has (same read and key the Buying section uses: no extra request); null while it loads. */
export function useBuyerBundleAskCount(userId: string | null): number | null {
  const q = useBundleRequests("buyer", userId);
  return q.isLoading ? null : (q.data?.length ?? 0);
}

/** Selling's "To answer" chip counts the open asks too (the same read and key the section uses: no extra request). */
export function useBundleAsksToAnswer(userId: string | null): number {
  return useBundleRequests("seller", userId).data?.length ?? 0;
}

/** Items a bundle ask can hold: on sale now, with a price (free items are claimed on their own). */
function askable(it: DeclutterItem): boolean {
  return it.status === "live" && it.current_price_cents >= 100;
}

/** The buyer's "Ask for these" on an item page: this item plus the seller's other live items. */
export function BundleAsk({ item, others, viewerId, saveBoxShown = false }: {
  item: DeclutterItem; others: DeclutterItem[]; viewerId: string | null;
  /** FTU-0778: the item page shows "Bundle and save" (the seller's discount), which already says Buy now on each. */
  saveBoxShown?: boolean;
}) {
  const qc = useQueryClient();
  const choices = useMemo(() => [item, ...others].filter(askable).slice(0, BUNDLE_MAX_ITEMS), [item, others]);
  // FTU-0769: back from Stripe's card page (afterCard.ts "bundle"), the ask is open again with the same items ticked.
  // Read once, then dropped from history (as the offer panel does) so a reload or Back never replays it.
  const location = useLocation();
  const navigate = useNavigate();
  const [back] = useState(() => bundleReturnFromState(location.state));
  const [backIds] = useState(() => bundleIdsFromState(location.state));
  useEffect(() => {
    if (back !== null) navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
  }, []);
  const [open, setOpen] = useState(back !== null);
  const [needCard, setNeedCard] = useState(back === "cancelled");
  const card = useNoCard(viewerId, back === "saved");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(backIds ?? [item.id]));
  const [missing, setMissing] = useState(false);
  const mine = useBundleRequests("buyer", viewerId);
  const rulePct = useBundleRule(open ? item.seller_id : null);
  const openAsk = (mine.data ?? []).find((r) => r.seller_id === item.seller_id && r.status === "open" && new Date(r.respond_by).getTime() > Date.now());
  const ask = useMutation({
    // Only items still on offer here (remembered ids that sold meanwhile are left out).
    mutationFn: () => requestBundle(choices.filter((c) => picked.has(c.id)).map((c) => c.id)),
    onSuccess: () => {
      toast(t("dof.bq.asked"));
      setOpen(false);
      void qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (err) => {
      if (bundleAskMissing(err)) { setMissing(true); return; }
      toast.error(bundleErrorMessage(err));
    },
  });
  if (!viewerId || viewerId === item.seller_id || missing || mine.data === null || choices.length < BUNDLE_MIN_ITEMS || !askable(item)) return null;
  if (openAsk) {
    return (
      <p data-bundle-ask-open="" className="rounded-2xl border border-border bg-card p-3 text-ds-13">
        <span className="font-semibold">{t("dof.bq.askedSeller", { n: openAsk.items.length })}</span>{" "}
        {buyerStatusWords(openAsk)} {t("dof.bq.seeInBuying")}
      </p>
    );
  }
  if (!open) {
    return (
      <div className="space-y-2">
        {/* FTU-0778: with no "Bundle and save" box above (no seller discount), the simple rule: Buy now on each. */}
        {!saveBoxShown && <p className="text-ds-13 text-muted-foreground" data-bundle-tap-each="">{t("dof.ba.tapEach")}</p>}
        <Button
          type="button"
          variant="ghost"
          size="wrap"
          data-bundle-ask-start=""
          onClick={() => setOpen(true)}
          className="w-full justify-start gap-3 border border-dashed border-border px-4 py-3 text-left text-ds-13 font-normal"
        >
          <Layers className="text-primary" aria-hidden />
          {/* FTU-0778: say how the ask differs from Buy now (it holds items for later; nothing is charged yet). */}
          <span><span className="font-semibold">{t("dof.ba.start")}</span> {t("dof.ba.startRest")}</span>
        </Button>
      </div>
    );
  }
  const pickedItems = choices.filter((c) => picked.has(c.id));
  const toggle = (id: string, on: boolean) => setPicked((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  return (
    <section data-bundle-ask="" aria-labelledby="bundle-ask-title" className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <div className="space-y-1">
        <h2 id="bundle-ask-title" className="text-base font-semibold">{t("dof.bq.title")}</h2>
        {/* DEC-084: a missed checkout after the seller accepts is a strike, said before the ask is sent. */}
        <p className="text-ds-13 text-muted-foreground">{t("dof.ba.intro")}</p>
      </div>
      {/* Vinted vs Declutter 12-11 #12: how close the pick is to the seller's bundle deal, on top. */}
      {bundleProgressWords(pickedItems.length, rulePct) && (
        <p className="text-ds-13 font-semibold text-primary" data-bundle-progress="" aria-live="polite">{bundleProgressWords(pickedItems.length, rulePct)}</p>
      )}
      <ul className="divide-y divide-border">
        {choices.map((c) => (
          <li key={c.id}>
            <label className="flex min-h-11 items-center gap-3 py-2 text-ds-13">
              <Checkbox checked={picked.has(c.id)} onCheckedChange={(v) => toggle(c.id, v === true)} aria-label={c.title} />
              <span className="min-w-0 flex-1 line-clamp-2 break-words">{c.title}</span>
              {/* DEC-092: the buyer's one price, fee included, as on the item's own page and card (owner 11-27). */}
              <span className="shrink-0 font-semibold tabular-nums">{oneItemTotalDollars(c.current_price_cents)}</span>
            </label>
          </li>
        ))}
      </ul>
      {/* #12: a running total of what is picked (fee in, before any bundle deal), at the bottom of the list. */}
      {pickedItems.length > 0 && (
        <p className="flex items-center justify-between text-ds-13" data-bundle-running-total="" aria-live="polite">
          <span className="text-muted-foreground">{t(rulePct ? "dof.ba.totalBeforeDeal" : "dof.ba.total", { n: pickedItems.length })}</span>
          <span className="font-semibold tabular-nums">{formatPrice(bundleCheckoutTotalCents(pickedItems.map((p) => p.current_price_cents)))}</span>
        </p>
      )}
      {/* FTU-0769: no card saved, so the seller could never accept: ask for one first, then come back to this ask. */}
      {needCard && card.none && (
        <BundleCardStep
          body={t("dof.ba.cardFirst")}
          itemId={item.id}
          bundleIds={pickedItems.map((p) => p.id)}
          note={back === "cancelled" ? t("dof.card.notSaved") : undefined}
          onReturned={card.refetch}
          onCancel={() => setNeedCard(false)}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => setOpen(false)}>{t("dof.bq.notNow")}</Button>
        <Button
          type="button"
          data-bundle-ask-send=""
          className="btn-grad-primary"
          disabled={pickedItems.length < BUNDLE_MIN_ITEMS || ask.isPending}
          onClick={() => (card.none ? setNeedCard(true) : ask.mutate())}
        >
          {pickedItems.length < BUNDLE_MIN_ITEMS ? t("dof.bq.pick2") : t("dof.bq.askFor", { n: pickedItems.length, total: formatPrice(bundleCheckoutTotalCents(pickedItems.map((p) => p.current_price_cents))) })}
        </Button>
      </div>
      {bundleBeforeDiscountWords(rulePct, pickedItems.length) && (
        <p className="text-ds-13 text-muted-foreground" data-bundle-before-discount="">{bundleBeforeDiscountWords(rulePct, pickedItems.length)}</p>
      )}
    </section>
  );
}

function ItemLines({ r, pick, onPick }: { r: BundleRequest; pick?: Set<string>; onPick?: (id: string, on: boolean) => void }) {
  return (
    <ul className="divide-y divide-border">
      {r.items.map((i) => (
        <li key={i.item_id} data-bundle-request-item="">
          <label className="flex min-h-11 items-center gap-3 py-2 text-ds-13">
            {pick && onPick && (
              <Checkbox checked={pick.has(i.item_id)} onCheckedChange={(v) => onPick(i.item_id, v === true)} aria-label={i.title ?? t("dof.bq.anItem")} />
            )}
            <span className="min-w-0 flex-1 line-clamp-2 break-words">{i.title ?? t("dof.bq.anItem")}</span>
            {!pick && i.outcome && (
              <span className="shrink-0 text-ds-11 text-muted-foreground">{bundleItemChip(i)}</span>
            )}
            {/* DEC-092: the buyer's own list shows what they pay (fee in), like the item's page; the seller sees their price. */}
            <span className="shrink-0 font-semibold tabular-nums">{pick ? itemPriceLabel(i.price_cents) : oneItemTotalDollars(i.price_cents)}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

function SellerRequest({ r }: { r: BundleRequest }) {
  const qc = useQueryClient();
  const rulePct = useBundleRule(r.seller_id);
  // FTUD-84: Accept with no card on the buyer's side keeps the request open; it says so here, not only in a toast.
  const [waitCard, setWaitCard] = useState(() => bundleWaitsOnCard(r.id));
  const [pick, setPick] = useState<Set<string>>(() => new Set(r.items.map((i) => i.item_id)));
  const answer = useMutation({
    mutationFn: (ids: string[] | null) => answerBundle(r.id, ids),
    onSuccess: (n, ids) => {
      if (n < 0 && ids?.length !== 0) { rememberBundleWaitsOnCard(r.id); setWaitCard(true); }
      // -1: the buyer has no card saved; they were asked to save one and the request stays open (review 11-04).
      toast(ids !== null && ids.length === 0 ? t("dof.bq.declined")
        : n < 0 ? t("dof.bq.noCard")
        // Q2731: every picked item sold or came down meanwhile; the request is closed and the buyer is told.
        : n === 0 ? t("dof.bq.noneLeft")
        : t("dof.bq.acceptedN", { n }));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => toast.error(bundleErrorMessage(err)),
  });
  const all = pick.size === r.items.length;
  // DEC-092: Accept reserves the items and starts the buyer's 24 hours, so it asks first (as cash offers and trades do).
  const [confirm, setConfirm] = useState<string[] | null | undefined>(undefined);
  const confirmItems = confirm === undefined ? [] : confirm === null ? r.items : r.items.filter((i) => confirm.includes(i.item_id));
  const onPick = (id: string, on: boolean) => setPick((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  // DEC-092: saying no closes the ask for good, so it asks first too.
  const [sayNo, setSayNo] = useState(false);
  return (
    <li data-bundle-request-seller={r.id} className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <p className="text-ds-13">
        {/* DEC-092: the buyer by name ("Ann S."), as the notice names them; none across a block or ban. */}
        <span className="font-semibold">
          {r.buyer_display ? t("dof.bq.namedWants", { name: r.buyer_display, n: r.items.length }) : t("dof.bq.buyerWants", { n: r.items.length })}
        </span>{" "}
        {t("dof.bq.inAll", { total: itemPriceLabel(bundleTotalCents(r.items)), when: deadlineWords(r.respond_by) })}
      </p>
      <ItemLines r={r} pick={pick} onPick={onPick} />
      {waitCard && (
        <p className="text-ds-13 font-semibold" data-bundle-waits-card="">
          {r.buyer_display ? t("dof.bq.waitCardNamed", { name: r.buyer_display }) : t("dof.bq.waitCard")}
        </p>
      )}
      {/* DEC-092: with every item ticked there is nothing to "pick"; say how instead of a disabled button. */}
      {all && <p className="text-ds-13 text-muted-foreground" data-bundle-untick-hint="">{t("dof.bq.untickHint")}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" data-bundle-accept-all="" className="btn-grad-primary" disabled={answer.isPending} onClick={() => setConfirm(null)}>
          {t("dof.bq.acceptAll")}
        </Button>
        {!all && (
          <Button
            type="button"
            variant="outline"
            data-bundle-accept-picked=""
            disabled={answer.isPending || pick.size === 0}
            onClick={() => setConfirm([...pick])}
          >
            {pick.size === 0 ? t("dof.bq.pickSome") : t("dof.bq.acceptPicked", { n: pick.size })}
          </Button>
        )}
        <Button type="button" variant="ghost" data-bundle-decline="" disabled={answer.isPending} onClick={() => setSayNo(true)}>
          {t("dof.bq.sayNo")}
        </Button>
      </div>
      <ConfirmSheet
        open={sayNo}
        title={t("dof.bq.sayNoTitle")}
        confirmLabel={t("dof.bq.sayNo")}
        pending={answer.isPending}
        testId="bundle-say-no-confirm"
        onClose={() => setSayNo(false)}
        onConfirm={() => { answer.mutate([]); setSayNo(false); }}
      >
        {t("dof.bq.sayNoBody")}
      </ConfirmSheet>
      <ConfirmSheet
        open={confirm !== undefined}
        title={t(confirmItems.length === 1 ? "dof.br.confirmTitle1" : "dof.br.confirmTitle", { n: confirmItems.length, sum: itemPriceLabel(bundleTotalCents(confirmItems)) })}
        confirmLabel={t("dof.br.confirmYes")}
        pending={answer.isPending}
        testId="bundle-accept-confirm"
        onClose={() => setConfirm(undefined)}
        onConfirm={() => { if (confirm !== undefined) answer.mutate(confirm); setConfirm(undefined); }}
      >
        {t("dof.br.confirmBody")}{bundleBeforeDiscountWords(rulePct, confirmItems.length) ? ` ${bundleBeforeDiscountWords(rulePct, confirmItems.length)}` : ""}
      </ConfirmSheet>
    </li>
  );
}

function BuyerRequest({ r, userId }: { r: BundleRequest; userId: string | null }) {
  const qc = useQueryClient();
  const live = r.status === "open" && new Date(r.respond_by).getTime() > Date.now();
  // FTU-0769: the "Save a card to get your bundle" notice links here; an open ask with no card on file can save one.
  const card = useNoCard(live ? userId : null, false);
  const [askingBack, setAskingBack] = useState(false);
  const back = useMutation({
    mutationFn: () => withdrawBundle(r.id),
    onSettled: () => setAskingBack(false),
    onSuccess: () => { toast(t("dof.bq.takenBack")); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (err) => toast.error(bundleErrorMessage(err)),
  });
  return (
    <li data-bundle-request-buyer={r.id} data-bundle-status={r.status} className="space-y-2 rounded-2xl border border-border bg-card p-4">
      <p className="text-ds-13"><span className="font-semibold">{t("dof.bq.askedFor", { n: r.items.length })}</span> {buyerStatusWords(r)}</p>
      <ItemLines r={r} />
      {live && card.none && <BundleCardStep body={t("dof.bq.cardToGet")} onReturned={card.refetch} />}
      {live && (
        <Button type="button" variant="outline" data-bundle-withdraw="" disabled={back.isPending} onClick={() => setAskingBack(true)}>
          {t("dof.bq.takeBack")}
        </Button>
      )}
      {/* DEC-110: a bundle request asks before it is taken back, as a cash offer does. */}
      {live && (
        <ConfirmSheet open={askingBack} plain pending={back.isPending} testId="bundle-take-back-confirm" onClose={() => setAskingBack(false)} onConfirm={() => back.mutate()}
          title={t("dof.bq.takeBackQ", { n: r.items.length })} confirmLabel={t("dof.bq.takeBack")} cancelLabel={t("dof.bq.keepIt")}>
          {t("dof.bq.takeBackBody")}
        </ConfirmSheet>
      )}
    </li>
  );
}

/** Selling: the asks left to answer. Buying: what became of each ask (7 days). Nothing at all when there is none. */
export function BundleRequestsSection({ side, userId }: { side: "buyer" | "seller"; userId: string | null }) {
  const q = useBundleRequests(side, userId);
  const rows = q.data ?? [];
  // DEC-094: on Selling a failed read shows a retry (asks expire in 48 hours unanswered); on Buying it says nothing.
  if (side === "seller" && q.isError) {
    return <ErrorState variant="inline" title={t("dof.br.loadFailed")} body={declutterErrorMessage(q.error)} onRetry={() => void q.refetch()} />;
  }
  if (!rows.length) return null;
  return (
    <section className="space-y-2" aria-label={t(side === "seller" ? "dof.bq.toAnswer" : "dof.bq.yours")} data-bundle-requests={side}>
      <h2 className="text-base font-semibold">{t(side === "seller" ? "dof.bq.toAnswer" : "dof.bq.yours")}</h2>
      <ul className="space-y-3">
        {rows.map((r) => (side === "seller" ? <SellerRequest key={r.id} r={r} /> : <BuyerRequest key={r.id} r={r} userId={userId} />))}
      </ul>
    </section>
  );
}
