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
import { closeCustomRequest, formatCents } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import ShopCustomQuoteForm from "./ShopCustomQuoteForm";
import ShopCustomOrderForm from "./ShopCustomOrderForm";
import { ShopOrderMessageButton } from "./ShopTalk";
import { OrderStatusPill } from "./ShopOrderCard";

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

/** A plain YYYY-MM-DD date (a wanted date): no clock in it. */
function dayText(iso: string): string {
  return parseLocalDate(iso.slice(0, 10)).toLocaleDateString(undefined, { month: "long", day: "numeric" });
}

/**
 * SHO-324: a price's end (expires_at) is a moment, not a date: read in the member's own clock with its time, so a
 * price sent in the evening never shows the next day's date (a UTC slice did).
 */
export function goodUntilText(expiresAt: string): string {
  return new Date(expiresAt).toLocaleString(undefined, { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * S2-021 (Shops audit 2): an unanswered request ends 7 days after it was sent (shops_custom_request_lapse,
 * 20261112091830), so both sides see the day. A full date-time read in the member's own clock, not a UTC slice.
 * SHO-325: the sweep also ends it the day after the buyer's need-by date when that comes sooner (the shop's own
 * notice names LEAST(wanted, today + 7)), so the card names that day then.
 */
export function answerByText(createdAt: string, wantedDate: string | null, side: "buyer" | "shop"): string {
  const end = new Date(new Date(createdAt).getTime() + 7 * 24 * 60 * 60 * 1000);
  const sevenDays = end.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const wanted = wantedDate?.slice(0, 10) ?? null;
  const day = wanted && wanted < sevenDays ? dayText(wanted) : end.toLocaleDateString(undefined, { month: "long", day: "numeric" });
  return side === "shop" ? `, answer by ${day}` : `, the shop has until ${day}`;
}

/**
 * SHO-346 (fix queue 12-03): the deadline sits on its own line under the status pill ("Answer by November 17",
 * "Good until November 20, 5:00 PM"), no longer joined to a grey status line by a comma.
 */
function deadlineLine(r: CustomRequest, side: "buyer" | "shop"): string | null {
  if (r.status === "quoted" && r.expires_at) return `Good until ${goodUntilText(r.expires_at)}`;
  if (r.status !== "requested") return null;
  const words = answerByText(r.created_at, r.wanted_date, side).replace(/^, /, "");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export default function ShopCustomRequestsList({ side, part = "all" }: {
  side: "buyer" | "shop";
  /** SHO-333: the dashboard shows open requests under "Waiting for your answer" and closed ones under Done. */
  part?: "all" | "open" | "closed";
}) {
  const qc = useQueryClient();
  const { t } = useLanguage();
  // The one request whose price form (shop) or order form (buyer) is open.
  const [openId, setOpenId] = useState<string | null>(null);
  // S2-023 (Shops audit 2): Decline and Withdraw can't be undone (and Decline tells the buyer), so each asks first.
  // SHO-338 (fix queue 12-03): the whole request, so the dialog can word a priced request differently.
  const [closing, setClosing] = useState<CustomRequest | null>(null);
  const closingQuoted = closing?.status === "quoted";
  const list = useQuery({ queryKey: ["shops", "custom-requests"], queryFn: fetchMyCustomRequests });
  const close = useMutation({
    mutationFn: (id: string) => closeCustomRequest(id),
    onSuccess: () => toast(side === "buyer" ? "Request withdrawn." : "Request declined. The buyer is told."),
    onError: (err) => toast.error(shopsErrorMessage(err)),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["shops", "custom-requests"] });
      // SHO-241: an answered request leaves the badge and Home's To-do (my_badge_reads 'shop_requests').
      void qc.invalidateQueries({ queryKey: ["needs-you", "badge-reads"] });
    },
  });
  // S2-017: open requests (the ones that need someone to act) first; S2-024: closed ones fold under "Earlier".
  const mine = (list.data ?? []).filter((r) => r.role === side);
  const open = part === "closed" ? [] : mine.filter((r) => OPEN.has(r.status));
  const earlier = part === "open" ? [] : mine.filter((r) => !OPEN.has(r.status));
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
  if (open.length + earlier.length === 0) return null;
  const card = (r: CustomRequest) => (
    <li key={r.id} className="space-y-1 rounded-2xl border border-border bg-card p-4" data-testid="shop-custom-request">
      <div className="flex items-start justify-between gap-2">
        {/* SHO-334 (fix queue 12-03): the shop sees whose request it is, as on order cards and in the chat. */}
        <p className="min-w-0 font-semibold [overflow-wrap:anywhere]">
          {side === "buyer" ? (r.shop_name ?? "A shop") : r.buyer_first_name ? t("shb.req.named", { name: r.buyer_first_name }) : "A buyer's request"}
        </p>
        {r.quote_cents !== null && <p className="shrink-0 text-ds-13 font-semibold">{formatCents(r.quote_cents)}</p>}
      </div>
      {/* SHO-346: the status is the same pill as the order cards beside it; the deadline is its own line. */}
      <OrderStatusPill text={closedByShop(r) ? t(side === "buyer" ? "shb.custom.shopClosedBuyer" : "shb.custom.shopClosedShop") : STATUS_WORDS[r.status][side]} />
      {deadlineLine(r, side) && <p className="text-ds-13">{deadlineLine(r, side)}</p>}
      {/* SHO-350: a price that came back after an order that didn't go through says why. */}
      {side === "buyer" && r.status === "quoted" && r.reopened && (
        <p className="text-ds-13" data-testid="shop-custom-request-reopened">{t("shb.req.reopened")}</p>
      )}
      <p className="text-ds-13 whitespace-pre-line [overflow-wrap:anywhere]">{r.description}</p>
      {r.wanted_date && <p className="text-ds-13">Wanted by {dayText(r.wanted_date)}</p>}
      {/* SHO-323: the first day the shop can have it ready, on both sides' cards. */}
      {r.ready_from && <p className="text-ds-13">{t("shb.custom.readyFromDay", { date: customDayText(r.ready_from) })}</p>}
      {r.quote_note && <p className="text-ds-13 whitespace-pre-line [overflow-wrap:anywhere]">Shop's note: {r.quote_note}</p>}
      {/* SHO-330: an open price can be changed (a typo like $4 for $40), through the same form. */}
      {openId === r.id && side === "shop" && (r.status === "requested" || r.status === "quoted") && (
        <ShopCustomQuoteForm requestId={r.id} shopId={r.shop_id} wantedDate={r.wanted_date} onDone={() => setOpenId(null)} />
      )}
      {openId === r.id && side === "buyer" && r.status === "quoted" && (
        <ShopCustomOrderForm request={r} onDone={() => setOpenId(null)} />
      )}
      {OPEN.has(r.status) && openId !== r.id && (
        <div className="flex flex-wrap gap-2">
          {side === "shop" && r.status === "requested" && (
            <Button type="button" size="sm" className="btn-grad-primary rounded-full" onClick={() => setOpenId(r.id)}>Send a price</Button>
          )}
          {side === "shop" && r.status === "quoted" && (
            <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => setOpenId(r.id)}>Change price</Button>
          )}
          {side === "buyer" && r.status === "quoted" && (
            <Button type="button" size="sm" className="btn-grad-primary rounded-full" onClick={() => setOpenId(r.id)}>Order at this price</Button>
          )}
          <Button type="button" size="sm" variant="outline" className="rounded-full" disabled={close.isPending} onClick={() => setClosing(r)}>
            {r.status === "quoted"
              ? side === "buyer" ? t("shb.req.turnDown") : t("shb.req.takeBack")
              : side === "buyer" ? "Withdraw request" : "Decline"}
          </Button>
          {/* S2-018 (Shops audit 2): either side can ask a question about an open request (the one shop chat).
              SHO-346 / SHO-412: in the same row and the same pill shape as the actions beside it. */}
          <ShopOrderMessageButton requestId={r.id} side={side} />
        </div>
      )}
    </li>
  );
  return (
    <section className="space-y-2" aria-labelledby={`shop-custom-requests-${side}`}>
      <h2 id={`shop-custom-requests-${side}`} className="text-ds-13 font-semibold">Custom requests</h2>
      {open.length > 0 && <ul className="space-y-3">{open.map(card)}</ul>}
      {earlier.length > 0 && (
        // SHO-333: always folded, so closed requests never fill a "waiting" group or push the orders down.
        <details className="space-y-3" data-testid="shop-custom-requests-earlier">
          <summary className="cursor-pointer text-ds-13 text-muted-foreground">Earlier requests ({earlier.length})</summary>
          <ul className="mt-3 space-y-3">{earlier.map(card)}</ul>
        </details>
      )}
      <BrandConfirmDialog
        open={closing !== null}
        onOpenChange={(o) => { if (!o) setClosing(null); }}
        title={closingQuoted
          ? side === "buyer" ? t("shb.req.turnDownTitle") : t("shb.req.takeBackTitle")
          : side === "buyer" ? "Withdraw this request?" : "Decline this request?"}
        description={closingQuoted
          ? side === "buyer" ? t("shb.req.turnDownBody") : t("shb.req.takeBackBody")
          : side === "buyer" ? "The shop won't send a price for it. This can't be undone." : "The buyer is told. This can't be undone."}
        primaryLabel={closingQuoted
          ? side === "buyer" ? t("shb.req.turnDown") : t("shb.req.takeBack")
          : side === "buyer" ? "Withdraw request" : "Decline request"}
        primaryTone="sienna"
        onPrimary={() => { if (closing) close.mutate(closing.id); setClosing(null); }}
        secondaryLabel="Keep it"
      />
    </section>
  );
}
