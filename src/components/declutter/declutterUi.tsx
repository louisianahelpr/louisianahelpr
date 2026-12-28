/**
 * Declutter: shared words and small pieces for the three screens
 * (docs/specs/declutter-auctions.md). Plain words only: no "draft",
 * "pending_review" or other codes reach the member.
 */
import { Notice } from "@/components/ui/Notice";
import { useFeature } from "@/hooks/useFeature";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthReady } from "@/hooks/useAuthReady";
import { definitelyGuest } from "@/lib/persistedAuthToken";
import { useOnlineStatus } from "@/lib/useOnlineStatus";
import { FEATURE_SWITCH_PREFIX, featureSwitchMissed, featureSwitchSettled } from "@/lib/featureSwitchQuery";
import { DeclutterGuestGate } from "./DeclutterGuest";
import { fetchHasAgreedSales, type DeclutterStatus, type DeliverySize } from "@/lib/declutter/api";
import { lazy, Suspense, type ReactNode } from "react";
import { loadModule, untilReload } from "@/lib/loadModule";
import { CONDITION_LABEL } from "@/lib/declutter/conditionLabels";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclutter";

// Drawn only when Declutter is not open to this member (rare since it opened to everyone, 10-30), so the Not found page
// loads on its own and never rides every Declutter page's first load (/declutter/item's critical-path budget, 11-14).
const NotFound = lazy(() => loadModule(() => import("@/pages/info/NotFound")).then((m) => m ?? untilReload()));
// Drawn only while the server cannot be reached, so it loads on its own too.
const DeclutterServerDown = lazy(() => loadModule(() => import("./DeclutterServerDown")).then((m) => m ?? untilReload()));

/** The gate's own offline card: drawn only with no signal and nothing kept, so it loads on its own too. */
const DeclutterOffline = lazy(() => loadModule(() => import("./DeclutterOffline")).then((m) => m ?? untilReload()));

/** A listing's status words (F260q: decl.st.<status> in the member's language). */
const statusLabel = (status: DeclutterStatus) => tr(`decl.st.${status}` as MsgKey);

/**
 * A seller's own listing's status word. A FREE item is claimed, never sold (deep audit SE-4, 2026-10-28: a claimed
 * free item read "Sold" before anyone had picked it up): declutter_claim_free reserves it, declutter_checkout_free
 * moves it to 'sold' with nothing paid, and only the handover makes it 'completed'.
 */
export function sellerStatusLabel(item: { status: DeclutterStatus; current_price_cents: number }, tradedFor?: string | null): string {
  // Lead 11-08: a listing that went in a trade says what it was traded for, never "Someone is buying it".
  if (tradedFor && (item.status === "reserved" || item.status === "sold" || item.status === "completed")) return tr("decl.st.tradedFor", { item: tradedFor });
  if (item.current_price_cents === 0 && item.status === "reserved") return tr("decl.st.claimed");
  if (item.current_price_cents === 0 && item.status === "sold") return tr("decl.st.claimedWaiting");
  // Area 06 M2 (11-18): the seller's row said "Someone is buying it" under the checkout box's "Waiting for the buyer to
  // pay"; one wording on both.
  if (item.status === "reserved") return tr("decl.st.reservedSeller");
  return statusLabel(item.status);
}

const STATUS_HELP_ON = new Set<DeclutterStatus>(["draft", "pending_review", "rejected", "removed", "paused", "withdrawn"]);
/** What a seller's own listing's status means, when it needs saying (decl.help.<status>), or null. */
export function statusHelp(status: DeclutterStatus): string | null {
  return STATUS_HELP_ON.has(status) ? tr(`decl.help.${status}` as MsgKey) : null;
}

export const SIZE_LABEL: Record<DeliverySize, string> = {
  small: "Small (fits in a car)",
  large: "Large (needs a truck)",
  xl: "Extra large (truck and two people)",
};

// The one category-name map (src/lib/declutter/categoryIcons.ts), re-exported for the screens that import it here.
export { CATEGORY_GROUPS, CATEGORY_LABEL } from "@/lib/declutter/categoryIcons";

// The one condition-name map (src/lib/declutter/conditionLabels.ts), re-exported likewise; read here below too.
export { CONDITION_LABEL };

/**
 * The one line by Post, Save or Approve once a seller has confirmed the four statements on an earlier listing (TICK-1,
 * owner 2026-12-11; useTaxTick's askBox is false). The same four facts are still recorded for every item.
 */
export function TaxByPosting() {
  const { t } = useLanguage();
  return <p className="text-ds-13 text-muted-foreground" data-tax-by-posting="">{t("decl.tax.byPosting")}</p>;
}

/**
 * An item's condition as a word chip ("Lightly used"), never stars (Cowork
 * design audit 2026-10-20, D5; HELPR-DESIGN-SPEC: stars are only for people's
 * ratings, and a gold star row next to the seller's star rating read as a
 * second rating). Pill, card white, hairline border, 13px.
 */
export function ConditionChip({ stars }: { stars: number }) {
  const { t } = useLanguage();
  // F260q (owner 11-11): the condition in the reader's language.
  const label = CONDITION_LABEL[stars] ? t(`decl.cond.${stars}` as MsgKey) : null;
  if (!label) return null;
  return (
    <span
      data-condition-chip=""
      className="inline-flex items-center rounded-full border border-border bg-card px-3 py-1 text-ds-13 font-medium text-foreground"
    >
      <span className="sr-only">{t("decl.item.conditionSr")}</span>
      {label}
    </span>
  );
}

/** A plain-English block in place of a control the member cannot use yet. */
export function DeclutterNotice({ title, children, tone = "info" }: { title: string; children?: ReactNode; tone?: "info" | "warn" }) {
  // The app's one notice card (ui/Notice, M1 11-16).
  return <Notice title={title} tone={tone}>{children}</Notice>;
}

/**
 * Renders Declutter only when the hidden switch is on for this member.
 * While the server's answer is loading it renders the screen's own
 * `skeleton` (DeclutterSkeletons.tsx: the page's real AppPage shell and
 * title, bones where the data lands), never a blank page and never a flash
 * of the 404 for a tester; a settled "off" is the 404, exactly as if the
 * route did not exist. Never the protection: every RPC refuses too.
 */
export function DeclutterGate({ children, skeleton: bones, agreedSales }: { children: ReactNode; skeleton: ReactNode; agreedSales?: ReactNode }) {
  const { online } = useOnlineStatus();
  // IPH-11 (audit 2026-12-27): offline, the answer this gate waits for is not on its way, so it says so.
  const skeleton = online ? bones : <Suspense fallback={bones}><DeclutterOffline /></Suspense>;
  const enabled = useFeature("declutter");
  const { user, isReady } = useAuthReady();
  const qc = useQueryClient();
  const settled = isReady && (!user || featureSwitchSettled(qc, "declutter", user.id));
  // BDQ-03: a switch read that failed is not a "no". It threw a member off the page they were on and onto "Page not found".
  const missed = isReady && user ? featureSwitchMissed(qc, "declutter", user.id) : null;
  // Row 62 (B44): with the switch off, a member with a sale in flight still
  // gets `agreedSales` (the cart and their sales) to finish it.
  const agreed = useQuery({
    queryKey: ["declutter", "has-agreed-sales", user?.id ?? null],
    enabled: !!agreedSales && settled && !enabled && !!user && !missed,
    queryFn: fetchHasAgreedSales,
  });
  if (enabled || missed === "was-on") return <>{children}</>;
  // Q2705: a provable guest (no stored session, readable storage) does not wait for auth to settle (the Supabase chunk
  // and its session read, ~2.3 s on Slow 4G): the guest gate starts at once, on the entry's own answer.
  if (!isReady && !definitelyGuest()) return <>{skeleton}</>;
  // BUY-16: a guest reads Declutter while it is open to everyone; otherwise the login wall, as before.
  if (!user) return <DeclutterGuestGate skeleton={skeleton}>{children}</DeclutterGuestGate>;
  if (!settled) return <>{skeleton}</>;
  // With no signal the skeleton is the offline card (IPH-11): the phone is what is away, not the server.
  if (missed && !online) return <>{skeleton}</>;
  if (missed) return <Suspense fallback={skeleton}><DeclutterServerDown onRetry={() => void qc.refetchQueries({ queryKey: [FEATURE_SWITCH_PREFIX] })} /></Suspense>;
  if (agreedSales && user) {
    if (agreed.isLoading) return <>{skeleton}</>;
    if (agreed.data === true) return <>{agreedSales}</>;
  }
  return <Suspense fallback={skeleton}><NotFound /></Suspense>;
}
