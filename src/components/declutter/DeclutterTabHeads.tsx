/**
 * The small Buying / Selling pieces Declutter's first screen draws before any tab's body: the to-do counts behind the
 * tab badges, a section heading, and the strikes line. A leaf on purpose (the /declutter order chunk, lead 11-01): it
 * imports no order, handover or offer view, so DeclutterHomeView can load the Buying and Selling bodies on demand.
 * DeclutterTabParts and DeclutterTradeViews re-export these, so every older import still works.
 * Guard: src/test/declutterTabsLoadOnDemand.test.ts.
 */
import { lazy, Suspense, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { fetchMyActiveStrikeReasons, fetchMyActiveStrikes, fetchMyCart, fetchMyOffers } from "@/lib/declutter/api";
import { declutterReopensOn, DECLUTTER_STRIKES_HELP_HREF, fetchMyListingsHidden } from "@/lib/declutter/strikes";
import { strikeReasonWords } from "@/lib/declutter/strikeReasons";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { declutterTodo, type DeclutterTodo } from "@/lib/declutter/tabs";
import { DeclutterNotice } from "./declutterUi";
import { getLang, t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSellTabs";

// DEC-492: the appeal sheet loads only when a strike's reasons are on screen (this file is on the tabs' first screen).
const StrikeAppealControl = lazy(() => import("./DeclutterStrikeAppeal").then((m) => ({ default: m.StrikeAppealControl })));

/** DEC-506: a strike day in the reader's app language and Louisiana time, never the device's locale or zone. */
const strikeDay = (iso: string) =>
  new Date(iso).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" });

/**
 * What needs the member on each side (the Buying / Selling badges), from the
 * same two reads the tabs show, so a tab never counts something it doesn't list.
 * `settled` is true once both reads answered (an error is an answer: no badge).
 */
export function useDeclutterTodo(): { todo: DeclutterTodo | null; settled: boolean } {
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart });
  const offers = useQuery({ queryKey: ["declutter", "my-offers"], queryFn: fetchMyOffers });
  const settled = !cart.isLoading && !offers.isLoading;
  const todo = cart.data && offers.data ? declutterTodo(cart.data, offers.data) : null;
  return { todo, settled };
}

/** A Buying / Selling section's heading, with how many of its things need the member. */
export function SectionHeading({ title, todo, todoWords }: { title: string; todo?: number; todoWords?: string }) {
  return (
    <h2 className="text-base font-semibold">
      {title}
      {todo ? <span className="font-normal text-muted-foreground"> · {todo} {todoWords}</span> : null}
    </h2>
  );
}

/**
 * "You have N of 3 strikes" (rows 7, 16, 17). Nothing when there are none.
 * Design audit 11-17 #2: the full card sat above every tab's feed. It is full on Selling (`full`) and whenever
 * Declutter is paused (3 strikes); every other tab gets the one line, in the same warning tone.
 * Deep audit 11-22 #40: the line showed on every Browse visit with no reason, and screen readers announced it each time.
 * `pausedOnly` (Browse, Free, Wanted, Deliver): nothing under 3 strikes; strikes come from buying and selling, so the
 * line lives on those tabs. The line is no longer a live region, and its "Why?" opens each strike's reason, the day it
 * goes away and what happens at 3.
 */
export function StrikeCount({ userId, full = true, pausedOnly = false }: { userId: string; full?: boolean; pausedOnly?: boolean }) {
  const strikes = useQuery({ queryKey: ["declutter", "strikes", userId], queryFn: () => fetchMyActiveStrikes(userId) });
  const [why, setWhy] = useState(false);
  const whyId = useId();
  const n = strikes.data ?? 0;
  // DEC-506 (Q4-34): at 3 or more, the day Declutter opens again, from the reasons read the card already shows (same
  // key as StrikeReasons), its end dates soonest first.
  const rows = useQuery({ queryKey: ["declutter", "strikes", userId, "reasons"], queryFn: () => fetchMyActiveStrikeReasons(userId), enabled: n >= 3 });
  const reopens = n >= 3 && rows.data?.length === n ? declutterReopensOn(rows.data.map((r) => r.expires_at).sort()) : null;
  // DEC-513: a failed read must not look like "no strikes"; the Selling and Buying tabs say so and offer Try again.
  if (strikes.isError && !pausedOnly) return <ErrorState variant="inline" title={t("dsl.strike.loadFailed")} onRetry={() => void strikes.refetch()} />;
  if (n === 0) return null;
  if (pausedOnly && n < 3) return null;
  // Audit 12-1 #6: the strike line in the reader's language (#66 too; the same words as the full notice's title).
  // DEC-506: "You have 4 of 3 strikes" can't be right, so past 3 it is "You have 4 strikes."
  const title = n > 3 ? t("dsl.strike.many", { n }) : t("dsl.sw.strikesNow", { n });
  if (!full && n < 3) {
    return (
      <div data-strike-line="" className="rounded-xl border border-[hsl(var(--burnt-sienna)/0.3)] bg-[hsl(var(--burnt-sienna)/0.06)] px-3 py-2 text-ds-13 text-foreground">
        <p className="flex flex-wrap items-center gap-x-2">
          <span className="font-semibold">{title}</span>
          <Button type="button" variant="link" size="sm" className="px-0 text-ds-13 font-semibold underline underline-offset-2 text-[color:inherit]"
            aria-expanded={why} aria-controls={whyId} onClick={() => setWhy((w) => !w)} data-strike-why="">
            {why ? t("dsl.strike.hide") : t("dsl.strike.why")}
          </Button>
        </p>
        {why && <div id={whyId}><StrikeReasons userId={userId} /><p>{t("dsl.strike.each")}</p><StrikeHelpLink /></div>}
      </div>
    );
  }
  return (
    <DeclutterNotice tone="warn" title={title}>
      <StrikeReasons userId={userId} />
      {n >= 3
        ? (reopens ? t("dsl.strike.opensOn", { date: strikeDay(reopens) }) : t("dsl.strike.pausedUnder3"))
        : t("dsl.strike.each")}
      <StrikeHelpLink />
    </DeclutterNotice>
  );
}

/** FTUD-326: the Help answer on strikes and "Not approved", from the strike card and the paused notice. */
function StrikeHelpLink() {
  return (
    <p className="mt-1">
      <Link to={DECLUTTER_STRIKES_HELP_HREF} className="font-semibold underline underline-offset-2" data-strike-help="">{t("dsl.strike.help")}</Link>
    </p>
  );
}

/**
 * FTUD-172: a seller whose listings the server hides (declutter_items.seller_hidden: 3+ strikes, a suspension, or
 * flagged as business-like) is told so, and that sales already paid for still need handing over. At 3+ strikes the
 * strike notice above already says when Declutter opens again; otherwise it says to contact us. Nothing shows when no
 * listing is hidden or the read fails.
 */
export function SellerHiddenNotice({ userId }: { userId: string }) {
  const hidden = useQuery({ queryKey: ["declutter", "listings-hidden", userId], queryFn: () => fetchMyListingsHidden(userId), retry: false });
  const strikes = useQuery({ queryKey: ["declutter", "strikes", userId], queryFn: () => fetchMyActiveStrikes(userId), enabled: hidden.data === true });
  if (hidden.data !== true) return null;
  const byStrikes = (strikes.data ?? 0) >= 3;
  return (
    <DeclutterNotice tone="warn" title={t(byStrikes ? "dsl.hidden.byStrikes" : "dsl.hidden.paused")}>
      <span data-seller-hidden="">
        {!byStrikes && <><Link to="/support" className="font-semibold underline underline-offset-2" data-seller-hidden-contact="">{t("dsl.hidden.contact")}</Link>{" "}</>}
        {t("dsl.hidden.paidStill")}
      </span>
    </DeclutterNotice>
  );
}

/** Each active strike's reason and the day it goes away (deep audit 11-22 #40). */
export function StrikeReasons({ userId }: { userId: string }) {
  const rows = useQuery({ queryKey: ["declutter", "strikes", userId, "reasons"], queryFn: () => fetchMyActiveStrikeReasons(userId) });
  if (rows.isError) return <ErrorState variant="inline" title={t("dsl.strike.whyFailed")} onRetry={() => void rows.refetch()} />;
  if (!rows.data?.length) return null;
  return (
    <ul className="my-1 list-disc space-y-0.5 pl-5" data-strike-reasons="">
      {rows.data.map((r, i) => (
        <li key={r.id ?? `${r.reason}-${i}`}>
          {strikeReasonWords(r.reason)}{r.item_title ? <> {t("dsl.strike.item", { title: r.item_title })}</> : null} {t("dsl.strike.goesAway", { day: strikeDay(r.expires_at) })}
          {/* DEC-492: each strike's one appeal (the Terms promise it). */}
          {r.id ? <> <Suspense fallback={null}><StrikeAppealControl row={r} reasonWords={strikeReasonWords(r.reason)} /></Suspense></> : null}
        </li>
      ))}
      {/* FTUD-51: a strike can be a mistake; the way to say so sits under the reasons (notice and paused Sell screen). */}
      <li className="list-none -ml-5 pt-1" data-strike-appeal="">
        {t("dsl.strike.wrong")}{" "}
        <Link to="/profile?tab=support&topic=declutter_order" className="font-semibold underline underline-offset-2">{t("dsl.strike.tellUs")}</Link>
      </li>
    </ul>
  );
}
