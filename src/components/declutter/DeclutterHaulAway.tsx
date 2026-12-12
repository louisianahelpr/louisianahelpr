/**
 * Declutter haul-away on My listings (docs/specs/declutter-haul-away.md):
 * when listings haven't sold, one tap books a Helpr to take them to a
 * donation center or the dump. The tap opens Post a Job pre-filled
 * (`/post-job?haulAway=<ids>`); the seller checks it and pays like any job.
 * Hidden unless the 'declutter_haul_away' switch is on for the member; the
 * server refuses without it too.
 */
import { lazy, Suspense, useState } from "react";
import { Link } from "react-router-dom";
import { Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { daysUntil, haulAwayAtMinimum, haulAwayPostJobPath, haulAwaySuggestedPay, haulJobLead } from "@/lib/declutter/haulAwayLink";
import type { HaulAwayRow } from "@/lib/declutter/haulAwayParam";
import { DonatePicker, DonationReceipts } from "./DeclutterDonate";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSellTabs";

// Only an ended item's card draws the opt-in row; loaded then, so its switch and enListingParts stay off the
// Declutter first screen (critical-path budget, 12-12).
const HaulAwayOptInRow = lazy(() => import("./HaulAwayOptInRow").then((m) => ({ default: m.HaulAwayOptInRow })));

/** "Dresser, 2 chairs, boxes": the first few titles, then how many more. */
export function leftoversLine(titles: string[], shown = 3): string {
  const head = titles.slice(0, shown).join(", ");
  const more = titles.length - shown;
  return more > 0 ? t("dsl.haul.andMore", { head, n: more }) : head;
}

/**
 * Owner, 2026-10-21 (Q2261): a paused listing must be relisted before a
 * haul-away can take it. The server keeps refusing one (declutter_link_haul_away
 * takes only 'live' or 'ended'; declutter_haul_away_state lists only those), so
 * the screen says so: under each paused listing, and on the card when the seller
 * has paused items it left out.
 */
const PAUSED_HAUL_AWAY_CARD_LINE = () => t("dsl.haul.pausedCard");
const PAUSED_HAUL_AWAY_ITEM_LINE = () => t("dsl.haul.pausedItem");

/**
 * The one-tap card above the list (board 164, "Haul it away"): the items one
 * trip can take, where they go, and one button that opens Post a Job
 * pre-filled. The day and the price are set there, like any job.
 */
export function HaulAwayCard({ group, pausedCount = 0, moreCount = 0 }: {
  group: HaulAwayRow[];
  pausedCount?: number;
  /** FTUD-21: ready items past one trip's 10, said on the card (they show here again once this trip is booked). */
  moreCount?: number;
}) {
  // DEC-390 (fix queue 12-03): where it goes is ONE choice (the Helpr's pick, or a charity with a receipt) with ONE
  // button: a charity picked in DonatePicker turns the button into the donation job, so no job skips the charity.
  const [donatePath, setDonatePath] = useState<string | null>(null);
  // DEC-390 review: with charities near, the choice list IS "where it goes", so the fixed "The Helpr's pick" line goes.
  const [hasPartners, setHasPartners] = useState(false);
  // FTUD-103: while a charity pick saves, the post button waits (it would book the wrong job).
  const [savingPick, setSavingPick] = useState(false);
  // Q2428: the seller's donation receipts sit with the haul-away (they come from it), shown even when nothing is left to haul.
  if (group.length === 0) return <DonationReceipts />;
  const n = group.length;
  // DEC-542: the pay Post a Job will suggest, said on the card.
  const pay = haulAwaySuggestedPay(group.map((r) => r.delivery_size));
  return (
    <>
    <DonationReceipts />
    <section
      aria-labelledby="haul-away-title"
      className="rounded-2xl border border-border bg-card p-4 space-y-3"
      data-haul-away-card=""
    >
      <div className="flex items-start gap-3 min-w-0">
        <span className="shrink-0 rounded-full bg-muted p-2" aria-hidden>
          <Truck className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 id="haul-away-title" className="text-base font-semibold">{t("dsl.haul.title")}</h2>
          <p className="text-ds-13 text-muted-foreground">{t("dsl.haul.subJob")}</p>
        </div>
      </div>
      <dl className="divide-y divide-border rounded-2xl border border-border">
        <div className="px-4 py-3 min-w-0">
          <dt className="text-ds-15 font-semibold">{n === 1 ? t("dsl.haul.notSoldOne") : t("dsl.haul.notSoldMany", { n })}</dt>
          <dd className="text-ds-13 text-muted-foreground [overflow-wrap:anywhere]">{leftoversLine(group.map((r) => r.title))}</dd>
        </div>
        {!hasPartners && (
          <div className="px-4 py-3 min-w-0" data-haul-where="">
            <dt className="text-ds-15 font-semibold">{t("dsl.haul.where")}</dt>
            <dd className="text-ds-13 text-muted-foreground">
              {n === 1 ? t("dsl.haul.whereOne") : t("dsl.haul.whereMany")}
            </dd>
          </div>
        )}
      </dl>
      <DonatePicker itemIds={group.map((r) => r.item_id)} onPostPath={setDonatePath} onHasPartners={setHasPartners} onSaving={setSavingPick} />
      {/* FTUD-24: a charity drop says donating is free and the pay is the Helpr's trip, with no dump-fee line. */}
      <p className="text-ds-13 text-muted-foreground" data-haul-cost={donatePath ? "donate" : "haul"}>
        {donatePath
          ? (n === 1 ? t("dsl.don.costOne", { n: pay }) : t("dsl.don.costMany", { n: pay }))
          : (n === 1 ? t("dsl.haul.jobOne", { n: pay }) : t("dsl.haul.jobMany", { n: pay }))}
      </p>
      {moreCount > 0 && (
        <p className="text-ds-13 text-muted-foreground" data-haul-more="">
          {t(moreCount === 1 ? "dsl.haul.capMoreOne" : "dsl.haul.capMore", { n: moreCount })}
        </p>
      )}
      {/* FTUD-101: a small item suggests the one-trip minimum; say why it is more than a $5 delivery. */}
      {haulAwayAtMinimum(group.map((r) => r.delivery_size)) && (
        <p className="text-ds-13 text-muted-foreground" data-haul-min-note="">{t("dsl.haul.minNote", { n: pay })}</p>
      )}
      {pausedCount > 0 && (
        <p className="text-ds-13 text-muted-foreground" data-haul-paused="">
          {PAUSED_HAUL_AWAY_CARD_LINE()}
        </p>
      )}
      {/* Q2638 (audit 1102c R13): secondary, so it does not compete with the listing's own next step (Drop the price?). */}
      {savingPick ? (
        <Button type="button" variant="outline" className="w-full sm:w-auto" disabled data-haul-away-post="saving">
          {t("dsl.don.savingPick")}
        </Button>
      ) : donatePath ? (
        <Button asChild variant="outline" className="w-full sm:w-auto" data-haul-away-post="donate">
          <Link to={donatePath}>{t("dsl.don.post")}</Link>
        </Button>
      ) : (
      <Button asChild variant="outline" className="w-full sm:w-auto" data-haul-away-post="">
        <Link to={haulAwayPostJobPath(group.map((r) => r.item_id))}>
          {n === 1 ? t("dsl.haul.postOne") : t("dsl.haul.postMany", { n })}
        </Link>
      </Button>
      )}
    </section>
    </>
  );
}

/** The buttons an unpaid haul-away adds to its listing's action row: finish booking, or put it back on sale (spec step 1). */
export function HaulAwayItemActions({
  row,
  rows,
  shown,
  onFinishBooking,
  onPutBack,
  pending,
}: {
  row: HaulAwayRow | undefined;
  /** DEC-541: every haul-away row, so one unpaid job's items show its buttons once (on its first row). */
  rows?: readonly HaulAwayRow[];
  /** DEC-541: the listings on screen, so the job's buttons sit on a row the seller can see (a search can hide some). */
  shown?: readonly { id: string }[];
  onFinishBooking: (row: HaulAwayRow) => void;
  onPutBack: (row: HaulAwayRow) => void;
  pending: boolean;
}) {
  if (row?.state !== "unpaid") return null;
  const job = haulJobLead(row, rows, shown && new Set(shown.map((i) => i.id)));
  if (!job.lead) return <p className="text-ds-13 text-muted-foreground" data-haul-part-of="">{t("dsl.haul.partOf", { n: job.n })}</p>;
  return (
    <>
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => onFinishBooking(row)}>
        {t("dsl.haul.finish")}
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => onPutBack(row)}>
        {/* DEC-541: Put back acts on this item only, so a job with more items says so. */}
        {job.n > 1 ? t("dsl.haul.putBackOne") : t("dsl.haul.putBack")}
      </Button>
    </>
  );
}

/**
 * The haul-away line under one listing: hauled, booked, paying, not booked, or
 * when it opens. A paused listing has no row (the server lists only items for
 * sale or off sale), so its status says to relist it first (Q2261), only when the seller asked for a haul-away on
 * it (owner 2026-11-20: `optedIn`; a row My listings kept is already one the seller asked for or booked).
 */
export function HaulAwayItemLine({ row, itemId, itemStatus, optedIn = false }: { row: HaulAwayRow | undefined; itemId?: string; itemStatus?: string; optedIn?: boolean }) {
  if (!row) {
    // DEC-556: an off-sale ('ended') item can still be opted in (the server accepts it); Manage only opens for live and paused.
    if (itemStatus === "ended" && itemId) return <ul><Suspense fallback={null}><HaulAwayOptInRow itemId={itemId} rowClassName="flex items-center gap-3 pl-[68px] pt-2" /></Suspense></ul>;
    if (itemStatus !== "paused" || !optedIn) return null;
    return (
      <p className="text-ds-11 text-muted-foreground" data-haul-state="paused">
        {PAUSED_HAUL_AWAY_ITEM_LINE()}
      </p>
    );
  }
  if (row.state === "hauled") {
    return (
      <p className="text-ds-11 text-muted-foreground" data-haul-state="hauled">
        {t("dsl.haul.hauled")}{" "}
        {row.job_id && (
          <Link to={`/jobs/${row.job_id}`} className="font-medium text-foreground underline underline-offset-2">
            {t("dsl.haul.seeJob")}
          </Link>
        )}
      </p>
    );
  }
  if (row.state === "booked") {
    return (
      <p className="text-ds-11 text-muted-foreground" data-haul-state="booked">
        {t("dsl.haul.booked")}{" "}
        {row.job_id && (
          <Link to={`/jobs/${row.job_id}`} className="font-medium text-foreground underline underline-offset-2">
            {t("dsl.haul.seeJob")}
          </Link>
        )}
      </p>
    );
  }
  if (row.state === "paying") {
    return (
      <p className="text-ds-11 text-muted-foreground" data-haul-state="paying">
        {/* DEC-540 (fix queue 12-03): the line names the job and links there to finish paying (it has Pay to post). */}
        {row.job_id ? t("dsl.haul.payingOpen") : t("dsl.haul.payingWait")}{" "}
        {row.job_id ? (
          <Link to={`/jobs/${row.job_id}`} className="font-medium text-foreground underline underline-offset-2" data-haul-finish-paying="">
            {t("dsl.haul.finishPaying")}
          </Link>
        ) : null}
      </p>
    );
  }
  if (row.state === "unpaid") {
    return (
      <p className="text-ds-11 text-muted-foreground" data-haul-state="unpaid">
        {t("dsl.haul.unpaid")}
      </p>
    );
  }
  // too_soon: said once for the whole list by HaulAwayTooSoonTip (audit 11-10 F400), not under every row.
  return null;
}

/**
 * F400: the "not selling yet" tip, once at the top of Your listings, with the soonest day count. A free item cannot
 * "sell", so when every waiting item is free it asks whether anyone has claimed it instead.
 */
export function HaulAwayTooSoonTip({ rows, isFree }: { rows: HaulAwayRow[]; isFree: (itemId: string) => boolean }) {
  const waiting = rows.filter((r) => r.state === "too_soon");
  if (waiting.length === 0) return null;
  const d = Math.min(...waiting.map((r) => daysUntil(r.eligible_at)));
  const days = t(d === 1 ? "dsl.haul.day" : "dsl.haul.days", { n: d });
  const allFree = waiting.every((r) => isFree(r.item_id));
  return (
    <p className="text-ds-11 text-muted-foreground" data-haul-tip="too_soon">
      {allFree ? t("dsl.haul.tipFree", { days }) : t("dsl.haul.tipSell", { days })}
    </p>
  );
}
