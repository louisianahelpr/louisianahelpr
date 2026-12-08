/**
 * Selling's small parts (split out of DeclutterHomeView.tsx for componentSizeRatchet, owner train 2026-11-13): a listing
 * row's price, the in-place search over the seller's own rows (owner 11-13), the one row to the seller's settings, and
 * the gate that loads the "Listed for you" approval card only when one waits.
 */
import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRight, Settings } from "lucide-react";
import type { DeclutterItem } from "@/lib/declutter/api";
import { itemPriceLabel } from "@/lib/declutter/distance";
import { fetchListedForMe, LISTED_FOR_ME_KEY } from "@/lib/declutter/listForSeller";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";
import { useFeature } from "@/hooks/useFeature";

// Q178 (12-03 train): the approval card's code (its pickup times, the Select, the sell-form and list-for-seller words)
// loads only when a Helpr-written listing waits for this seller. Static, it put ~23 KB gz on every Selling and Buying
// first load. Same query key as the card, so the card reads the rows this already fetched.
const ListedForYouCardBody = lazy(() => import("./ListedForYouCard").then((m) => ({ default: m.ListedForYouCard })));
export function ListedForYouCard({ userId }: { userId: string }) {
  const { data: rows = [] } = useQuery({ queryKey: LISTED_FOR_ME_KEY, queryFn: fetchListedForMe });
  if (rows.length === 0) return null;
  return <Suspense fallback={null}><ListedForYouCardBody userId={userId} /></Suspense>;
}

// Q178 (fix queue 12-03 Q3-43, FTU-1260): the sell chooser draws ManagerPanelGate too, so the gate became a chunk of
// its own, statically on every Selling and Buying first load (+1.3 KB gz; Buying 579 against 548 + 5%). Selling loads
// it from here instead, and still only while the declutter_manager switch is on for the viewer.
const ManagerPanelGateBody = lazy(() => import("./ManagerPanelGate").then((m) => ({ default: m.ManagerPanelGate })));
export function ManagerPanelGate({ only }: { only: "status" | "setup" }) {
  const on = useFeature("declutter_manager");
  if (!on) return null;
  return <Suspense fallback={null}><ManagerPanelGateBody only={only} /></Suspense>;
}

export const SOLD = new Set<DeclutterItem["status"]>(["sold", "completed"]);

/**
 * A listing row's price. A sold one shows what it sold for (deep audit SE-5: $40 listed, sold for $32), and nothing
 * while that is unknown, never the list price in its place.
 */
export function ListingPrice({ item, sold, agreed }: { item: DeclutterItem; sold: number | undefined; agreed?: number }) {
  // Area 06 L7 (11-18): a listing whose offer was accepted showed its $40 list price beside a $36 sale; while the buyer
  // pays, it shows the agreed price (the seller's own cart line).
  const cents = SOLD.has(item.status) ? sold : item.status === "reserved" && agreed !== undefined ? agreed : item.current_price_cents;
  if (cents === undefined) return null;
  return (
    <span className="shrink-0 text-ds-15 font-bold tabular-nums text-[hsl(var(--burnt-sienna))]" data-listing-price="">
      {itemPriceLabel(cents)}
    </span>
  );
}

/**
 * Owner 11-13 ("I'm trying to look in my items I'm selling"): Selling's search bar filters the seller's own rows in
 * place, by title and description, case and accents ignored. The whole list is already loaded (fetchMyItems reads
 * every listing), so this is a plain filter on the device, never a server round.
 */
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export function matchesListingSearch(item: Pick<DeclutterItem, "title" | "description">, q: string): boolean {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = fold(`${item.title ?? ""} ${item.description ?? ""}`);
  return words.every((w) => hay.includes(w));
}

/** Selling's one row to the seller's settings, in the same row look as "Deliver for pay" under it. */
export function SellingSettingsEntry() {
  return (
    <Link
      to={DECLUTTER_SETTINGS.path}
      data-selling-settings=""
      className="flex items-center gap-3 rounded-[20px] border border-border bg-card px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Settings className="h-5 w-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-ds-14 font-semibold">{t("decl.hv.settings")}</span>
        <span className="block text-ds-13 text-muted-foreground">{t("decl.hv.settingsSub")}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}

export const DECLUTTER_SETTINGS = { get label() { return t("decl.hv.settings"); }, path: "/declutter/settings" } as const;
