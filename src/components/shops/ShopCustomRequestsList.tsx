/**
 * Custom orders (20261106202917): the member's requests, on their side. The buyer (My orders) reads each ask, the
 * shop's price when it comes, and can withdraw an open one; the shop (dashboard) reads each ask and can decline it.
 * Withdraw and decline go through shop-checkout close_request (it also closes the buyer's unpaid page for a price).
 * The shop sends its price from here (ShopCustomQuoteForm, 20261106205852) and the buyer orders a price from here
 * (ShopCustomOrderForm: the ready date, then Stripe's page).
 * Nothing shows while the member has no request on that side.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { parseLocalDate } from "@/lib/dateUtils";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import { customDayText, fetchMyCustomRequests, type CustomRequest } from "@/lib/shops/customRequests";
import { closeCustomRequest, formatCents, louisianaMidnightMs } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import ShopCustomQuoteForm from "./ShopCustomQuoteForm";
import ShopCustomOrderForm from "./ShopCustomOrderForm";
import { ShopOrderMessageButton } from "./ShopTalk";

const STATUS_WORDS: Record<CustomRequest["status"], { buyer: string; shop: string }> = {
  requested: { buyer: "Waiting for the shop's price", shop: "New request" },
  quoted: { buyer: "The shop sent a price", shop: "Price sent" },
  accepted: { buyer: "Ordered", shop: "Ordered" },
  declined: { buyer: "The shop declined", shop: "Declined" },
  withdrawn: { buyer: "You withdrew it", shop: "The buyer withdrew it" },
  expired: { buyer: "The price expired", shop: "The price expired" },
  lapsed: { buyer: "The shop didn't answer in time", shop: "Not answered in time" },
};
const OPEN = new Set<CustomRequest["status"]>(["requested", "quoted"]);
/** SHO-036 review: a request the shop's close withdrew (20261207112408) never reads as the buyer's own withdraw. */
const closedByShop = (r: CustomRequest) => r.status === "withdrawn" && r.closed_reason === "shop_closed";

function dayText(iso: string): string {
  return parseLocalDate(iso.slice(0, 10)).toLocaleDateString(undefined, { month: "long", day: "numeric" });
}

/** SHO-324 (deep audit 12-03): when a price ends, as a day AND time in the member's own clock. expires_at is a
 * timestamp (quoted_at + 7 days), so a UTC slice read a price sent after 6 PM in Louisiana as good a day longer
 * than shops_order_custom_quote allows. */
export function priceGoodUntilText(expiresAt: string): string {
  return new Date(expiresAt).toLocaleString(undefined, { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** The day after a `YYYY-MM-DD` day. */
function nextDay(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/**
 * S2-021 (Shops audit 2): an unanswered request ends 7 days after it was sent (shops_custom_request_lapse,
 * 20261112091830), so both sides see the day. A full date-time read in the member's own clock, not a UTC slice.
 * SHO-325 (deep audit 12-03): the sweep also ends it once its need-by day is over in Louisiana
 * (wanted_date < shop_local_today()), and the shop's notice names the sooner of the two, so the card does too.
 */
export function answerByText(createdAt: string, wantedDate: string | null, side: "buyer" | "shop"): string {
  const weekEnd = new Date(createdAt).getTime() + 7 * 24 * 60 * 60 * 1000;
  // The end of the need-by day in Louisiana is the start of the next one; the last moment to answer is just before it.
  const wantedEnd = wantedDate ? louisianaMidnightMs(nextDay(wantedDate)) - 1 : Number.NaN;
  const end = new Date(Number.isFinite(wantedEnd) ? Math.min(weekEnd, wantedEnd) : weekEnd);
  const day = end.toLocaleDateString(undefined, { month: "long", day: "numeric" });
  return side === "shop" ? `, answer by ${day}` : `, the shop has until ${day}`;
}

/**
 * SHO-333 (deep audit 12-03): `part` splits the list for the shop's dashboard, open requests under "Waiting for your
 * answer" and closed ones under "Done"; My orders shows both ("all"). Closed requests always start folded.
 */
export default function ShopCustomRequestsList({ side, part = "all" }: { side: "buyer" | "shop"; part?: "all" | "open" | "closed" }) {
  const qc = useQueryClient();
  const { t } = useLanguage();
  // The one request whose price form (shop) or order form (buyer) is open.
  const [openId, setOpenId] = useState<string | null>(null);
  // S2-023 (Shops audit 2): Decline and Withdraw can't be undone (and Decline tells the buyer), so each asks first.
  const [closing, setClosing] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["shops", "custom-requests"], queryFn: fetchMyCustomRequests });
  const close = useMutation({
    mutationFn: (id: string) => closeCustomRequest(id),
    onSuccess: () => toast(side === "buyer" ? "Request withdrawn." : "Request declined. The buyer is told."),
    onError: (err) => toast.error(shopsErrorMessage(err)),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["shops", "custom-requests"] }),
  });
  // S2-017: open requests (the ones that need someone to act) first; S2-024: closed ones fold under "Earlier".
  const mine = (list.data ?? []).filter((r) => r.role === side);
  const open = mine.filter((r) => OPEN.has(r.status));
  const earlier = mine.filter((r) => !OPEN.has(r.status));
  // S2-024 (Shops audit 2): a failed read says so, with Try again, instead of showing nothing (a shop could not tell
  // its requests were missing). An empty read still shows nothing: the orders around it stand on their own.
  if (list.isError && part !== "closed") {
    return (
      <section className="space-y-2" role="alert" aria-labelledby={`shop-custom-requests-${side}`} data-testid="shop-custom-requests-error">
        <h2 id={`shop-custom-requests-${side}`} className="text-ds-13 font-semibold">Custom requests</h2>
        <p className="text-ds-13 text-destructive-ink">We couldn't load your custom requests.</p>
        <ReportErrorScreen source="ShopCustomRequestsList.load" title="We couldn't load your custom requests." />
        <Button type="button" size="sm" variant="outline" onClick={() => void list.refetch()}>Try again</Button>
      </section>
    );
  }
  if (list.isError) return null;
  const shownOpen = part === "closed" ? [] : open;
  const shownEarlier = part === "open" ? [] : earlier;
  if (shownOpen.length + shownEarlier.length === 0) return null;
  const card = (r: CustomRequest) => (
    <li key={r.id} className="space-y-1 rounded-2xl border border-border bg-card p-4" data-testid="shop-custom-request">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 font-semibold [overflow-wrap:anywhere]">{side === "buyer" ? (r.shop_name ?? "A shop") : r.buyer_first_name ? `${r.buyer_first_name}'s request` : "A buyer's request"}</p>
        {r.quote_cents !== null && <p className="shrink-0 text-ds-13 font-semibold">{formatCents(r.quote_cents)}</p>}
      </div>
      <p className="text-ds-11 text-muted-foreground">
        {closedByShop(r) ? t(side === "buyer" ? "shb.custom.shopClosedBuyer" : "shb.custom.shopClosedShop") : STATUS_WORDS[r.status][side]}
        {r.status === "quoted" && r.expires_at ? `, good until ${priceGoodUntilText(r.expires_at)}` : ""}
        {r.status === "requested" ? answerByText(r.created_at, r.wanted_date, side) : ""}
      </p>
      <p className="text-ds-13 whitespace-pre-line [overflow-wrap:anywhere]">{r.description}</p>
      {r.wanted_date && <p className="text-ds-13">Wanted by {dayText(r.wanted_date)}</p>}
      {/* SHO-323: the first day the shop can have it ready, on both sides' cards. */}
      {r.ready_from && <p className="text-ds-13">{t("shb.custom.readyFromDay", { date: customDayText(r.ready_from) })}</p>}
      {r.quote_note && <p className="text-ds-13 whitespace-pre-line [overflow-wrap:anywhere]">Shop's note: {r.quote_note}</p>}
      {openId === r.id && side === "shop" && r.status === "requested" && (
        <ShopCustomQuoteForm requestId={r.id} shopId={r.shop_id} wantedDate={r.wanted_date} onDone={() => setOpenId(null)} />
      )}
      {openId === r.id && side === "buyer" && r.status === "quoted" && (
        <ShopCustomOrderForm request={r} onDone={() => setOpenId(null)} />
      )}
      {OPEN.has(r.status) && openId !== r.id && (
        <div className="flex flex-wrap gap-2">
          {side === "shop" && r.status === "requested" && (
            <Button type="button" size="sm" className="btn-grad-primary" onClick={() => setOpenId(r.id)}>Send a price</Button>
          )}
          {side === "buyer" && r.status === "quoted" && (
            <Button type="button" size="sm" className="btn-grad-primary" onClick={() => setOpenId(r.id)}>Order at this price</Button>
          )}
          <Button type="button" size="sm" variant="outline" disabled={close.isPending} onClick={() => setClosing(r.id)}>
            {side === "buyer" ? "Withdraw request" : "Decline"}
          </Button>
        </div>
      )}
      {/* S2-018 (Shops audit 2): either side can ask a question about an open request (the one shop chat). */}
      {OPEN.has(r.status) && openId !== r.id && <ShopOrderMessageButton requestId={r.id} side={side} />}
    </li>
  );
  return (
    <section className="space-y-2" aria-labelledby={`shop-custom-requests-${side}-${part}`} data-testid={`shop-custom-requests-${part}`}>
      <h2 id={`shop-custom-requests-${side}-${part}`} className="text-ds-13 font-semibold">Custom requests</h2>
      {shownOpen.length > 0 && <ul className="space-y-3">{shownOpen.map(card)}</ul>}
      {/* SHO-333: closed requests always start folded (they opened whenever nothing was open, under a "waiting" head). */}
      {shownEarlier.length > 0 && (
        <details className="space-y-3" data-testid="shop-custom-requests-earlier">
          <summary className="cursor-pointer text-ds-13 text-muted-foreground">Earlier requests ({shownEarlier.length})</summary>
          <ul className="mt-3 space-y-3">{shownEarlier.map(card)}</ul>
        </details>
      )}
      <BrandConfirmDialog
        open={closing !== null}
        onOpenChange={(o) => { if (!o) setClosing(null); }}
        title={side === "buyer" ? "Withdraw this request?" : "Decline this request?"}
        description={side === "buyer" ? "The shop won't send a price for it. This can't be undone." : "The buyer is told. This can't be undone."}
        primaryLabel={side === "buyer" ? "Withdraw request" : "Decline request"}
        primaryTone="sienna"
        onPrimary={() => { if (closing) close.mutate(closing); setClosing(null); }}
        secondaryLabel="Keep it"
      />
    </section>
  );
}
