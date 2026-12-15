/**
 * Declutter: shared words and small pieces for the three screens
 * (docs/specs/declutter-auctions.md). Plain words only: no "draft",
 * "pending_review" or other codes reach the member.
 */
import { Notice } from "@/components/ui/Notice";
import { Checkbox } from "@/components/ui/checkbox";
import { useFeature } from "@/hooks/useFeature";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthReady } from "@/hooks/useAuthReady";
import { definitelyGuest } from "@/lib/persistedAuthToken";
import { featureSwitchSettled } from "@/lib/featureSwitchQuery";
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

/** The four sales-tax confirmations (row 54), asked before every listing. */
export const TAX_STATEMENTS = [
  "I got this item for my own personal or household use (bought, gifted or handed down), not to resell.",
  "I'm not in the business of selling items like this.",
  "I don't sell things often. This is an occasional sale.",
  "I'll keep the item until I hand it over to the buyer.",
] as const;

/**
 * The ONE checkbox under the four statements, on every sell form (owner 2026-10-28: "make these checks 1"; 2026-10-30:
 * "only need to be 1 check box"). One tick records all four attestations (attestItem sends each as true;
 * declutter_attest_item stores each column), so the R.S. 47:305(A) occasional-sale record is unchanged. On a bunch or
 * a move, one tick covers every item in the run.
 */
export const TAX_TICK_LABEL = "All of this is true for what I'm listing";
/** The same promises for a give-away, where nothing is sold (lead's wording, audit single-free #14), one per line (audit 1110 F340). */
const TAX_FREE_STATEMENTS = [
  "I own this.",
  "It's from my own household.",
  "I don't do this as a business.",
  "I'll keep it until it's picked up.",
] as const;

/** The four statements as one short list, and the one checkbox that confirms them. Shared by every sell form. */
export function TaxStatementsCheck({ id, checked, onChange, free = false }: { id: string; checked: boolean; onChange: (on: boolean) => void; free?: boolean }) {
  // Audit 12-1 #5: the promises a Spanish seller ticks are in Spanish (decl.tax.*; the English keys read the constants above).
  const { t } = useLanguage();
  const box = <Checkbox id={id} className="mt-0.5" checked={checked} onCheckedChange={(v) => onChange(v === true)} />;
  // Nothing is sold in a giveaway, so it says so (lead's wording, audit single-free #14), as bullets like the paid form
  // rather than one long line (audit 1110 F340). The server keeps the same record.
  if (free) {
    return (
      <div className="space-y-2" data-tax-statements="free">
        <ul className="list-disc space-y-1 pl-5 text-ds-13 text-foreground">
          {TAX_FREE_STATEMENTS.map((s, i) => <li key={s}>{t(`decl.taxFree.${i + 1}` as MsgKey)}</li>)}
        </ul>
        <div className="flex items-start gap-3 text-ds-14 font-semibold">
          {box}
          <label htmlFor={id} className="min-h-11 flex-1">{t("decl.taxFree.tick")}</label>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2" data-tax-statements="">
      <ul className="list-disc space-y-1 pl-5 text-ds-13 text-foreground">
        {TAX_STATEMENTS.map((s, i) => <li key={s}>{t(`decl.tax.${i + 1}` as MsgKey)}</li>)}
      </ul>
      <div className="flex items-start gap-3 text-ds-14 font-semibold">
        {box}
        <label htmlFor={id} className="min-h-11 flex-1">{t("decl.tax.tick")}</label>
      </div>
    </div>
  );
}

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
export function DeclutterGate({ children, skeleton, agreedSales }: { children: ReactNode; skeleton: ReactNode; agreedSales?: ReactNode }) {
  const enabled = useFeature("declutter");
  const { user, isReady } = useAuthReady();
  const qc = useQueryClient();
  const settled = isReady && (!user || featureSwitchSettled(qc, "declutter", user.id));
  // Row 62 (B44): with the switch off, a member with a sale in flight still
  // gets `agreedSales` (the cart and their sales) to finish it.
  const agreed = useQuery({
    queryKey: ["declutter", "has-agreed-sales", user?.id ?? null],
    enabled: !!agreedSales && settled && !enabled && !!user,
    queryFn: fetchHasAgreedSales,
  });
  if (enabled) return <>{children}</>;
  // Q2705: a provable guest (no stored session, readable storage) does not wait for auth to settle (the Supabase chunk
  // and its session read, ~2.3 s on Slow 4G): the guest gate starts at once, on the entry's own answer.
  if (!isReady && !definitelyGuest()) return <>{skeleton}</>;
  // BUY-16: a guest reads Declutter while it is open to everyone; otherwise the login wall, as before.
  if (!user) return <DeclutterGuestGate skeleton={skeleton}>{children}</DeclutterGuestGate>;
  if (!settled) return <>{skeleton}</>;
  if (agreedSales && user) {
    if (agreed.isLoading) return <>{skeleton}</>;
    if (agreed.data === true) return <>{agreedSales}</>;
  }
  return <Suspense fallback={skeleton}><NotFound /></Suspense>;
}
