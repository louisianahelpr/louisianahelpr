/**
 * The seller's settings as rows of the listing summary (owner 2026-11-01, 11:29 and 11:30 AM: the review's settings
 * block "could have been better organized"; "include it with the posting info"). Three labeled rows in the summary
 * card's own row style, Pickup, Price drops and Make it free, under one "From your settings" line whose ONE "Change"
 * goes to Declutter settings. Used by Sell one (inside "Your listing", SellSummaryCard) and by Sell a bunch's list
 * step (DeclutterBunchListStep). No "Uses your settings · Settings" line, no "Pickup at Home" repeat, no lone "Sat".
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import type { PickupWindow, SellerHandover } from "@/lib/declutter/api";
import { formatPrice } from "@/lib/declutter/distance";
import { fetchMyPorchPlaces, MY_PORCH_PLACES_KEY } from "@/lib/declutter/porchPlaces";
import { dollarsToCents } from "@/lib/declutter/money";
import { dropStepCents } from "@/lib/declutter/priceDrop";
import { dayWords, daysAndHours } from "./DeclutterPickupTimes";

export { dayWords, daysAndHours };
import { SELLER_WAYS, wayTitle } from "./SellHandoverChoices";
import { priceChoiceToSave, type FormState } from "./sellForm";
import "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";

/** The ways under "Pickup": porch pickup is just "Porch" there (the label already says pickup). */
function waysWords(ways: readonly SellerHandover[]): string {
  return SELLER_WAYS.filter((w) => ways.includes(w)).map((w) => (w === "porch" ? t("lp.sr.porch") : wayTitle(w))).join(", ");
}

// dayWords and daysAndHours live in DeclutterPickupTimes so the approval cards don't pull the sell form in (bootReach).

export type PickupPlaceForRow = { label: string | null; area: string; weekdays?: number[] | null; windows?: PickupWindow[] | null };

/**
 * The Pickup row's lines. One saved place: "Porch · Home, Mid-City, Baton Rouge · Saturdays 9:00 AM–12:00 PM".
 * Several: the ways, then each place on its own line. No saved place: the ways, the area and the usual times.
 */
export function pickupLines({ ways, places, areaLabel, windows }: {
  ways: readonly SellerHandover[];
  places: readonly PickupPlaceForRow[];
  areaLabel: string;
  windows: readonly PickupWindow[];
}): string[] {
  const how = waysWords(ways);
  if (places.length > 0) {
    const each = places.map((p) => [[p.label?.trim(), p.area.trim()].filter(Boolean).join(", "), daysAndHours(p.windows, p.weekdays)].filter(Boolean).join(" · "));
    return places.length === 1 ? [[how, each[0]].filter(Boolean).join(" · ")] : [how, ...each].filter(Boolean);
  }
  const line = [how, areaLabel.trim(), daysAndHours(windows)].filter(Boolean).join(" · ");
  return line ? [line] : [];
}

/** The Pickup row's lines for the signed-in seller, with their saved places (the same read and cache as Settings). */
export function usePickupLines(ways: readonly SellerHandover[], areaLabel: string, windows: readonly PickupWindow[], signedIn = true): string[] {
  // Not read for a guest (owner 11-21, guestSellDraft.ts): they have no saved places, and nothing is asked of the server.
  const mine = useQuery({ queryKey: MY_PORCH_PLACES_KEY, queryFn: fetchMyPorchPlaces, enabled: signedIn });
  const places = Array.isArray(mine.data) ? [...mine.data].sort((a, b) => a.position - b.position) : [];
  return pickupLines({ ways, places, areaLabel, windows });
}

/**
 * Sell one's Price drops value, from what gets saved (priceChoiceToSave). Null for a free item or before a price.
 * `starting` (FTU-1778): the seller never saved settings, so the drops are spelled out as what will happen, not as a
 * choice they made.
 */
export function dropsValue(f: Pick<FormState, "free" | "price" | "floor" | "drops" | "dropPct">, starting = false): string | null {
  if (f.free || dollarsToCents(f.price) === null) return null;
  const choice = priceChoiceToSave(f);
  if (choice && choice.dropPct === 0) return t("lp.sr.off");
  if (!choice) return t("lp.sr.dropsNoFloor", { pct: f.dropPct });
  const floor = formatPrice(choice.floorCents);
  // FTU-0847 (fix queue 12-03): the evening drop rounds down to a whole dollar (dropStepCents), so under $20 a "5%"
  // step is really $1 or more a night (an $8 item goes $7, $6, $5). Those prices say the first drop in dollars.
  const price = dollarsToCents(f.price) ?? 0;
  if (price < SMALL_PRICE_CENTS) {
    const step = formatPrice(price - Math.max(choice.floorCents, dropStepCents(price, choice.dropPct)));
    return t(starting ? "lp.sr.dropsStartDollars" : "lp.sr.dropsFloorDollars", { step, floor });
  }
  return t(starting ? "lp.sr.dropsStart" : "lp.sr.dropsFloor", { pct: choice.dropPct, floor });
}

/** Below this the whole-dollar rounding makes a percent step read smaller than it is (FTU-0847). */
const SMALL_PRICE_CENTS = 2000;

/** Sell a bunch's Price drops value: the lowest is a share of each item's own price. */
export function bunchDropsValue(c: { drops: boolean; dropPct: number; floorPct: number }): string {
  return c.drops ? t("lp.sr.bunchDrops", { pct: c.dropPct, floor: c.floorPct }) : t("lp.sr.off");
}

/** The Make it free value. */
export function makeFreeValue(days: number | null): string {
  return days === null ? t("lp.sr.never") : t("lp.sr.after", { n: days });
}

/** `sellRow`: the Pickup row is where Post's settings problem is said and scrolled to (data-sell-row="settings"). */
function SettingRow({ id, title, children, extra, sellRow }: { id: string; title: string; children: ReactNode; extra?: ReactNode; sellRow?: string }) {
  return (
    <li className="space-y-2 px-4 py-3.5" data-settings-row={id} data-sell-row={sellRow}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-ds-13 font-semibold text-muted-foreground">{title}</p>
          <div className="text-ds-15 font-semibold text-foreground [overflow-wrap:anywhere]" data-settings-value="">{children}</div>
        </div>
        {extra}
      </div>
    </li>
  );
}

/**
 * FTU-1696: Sell one's price drops, said in the Price row in body text. A starting seller gets the switch (`control`),
 * a set-up one a Change link; a first sale with saved settings gets neither (DEC-312: nothing leaves mid-listing).
 */
export function SellDropsLine({ value, firstSale, control, changeTo }: { value: string | null; firstSale: boolean; control?: ReactNode; changeTo: string }) {
  if (value === null) return null;
  return (
    <div className="flex items-start gap-3" data-settings-row="drops">
      <div className="min-w-0 flex-1">
        <p className="text-ds-13 font-semibold text-muted-foreground">{t(firstSale ? "lp.sr.dropsStartsAs" : "lp.sr.drops")}</p>
        <p className="text-ds-15 text-foreground [overflow-wrap:anywhere]" data-settings-value="">{value}</p>
      </div>
      {control ?? (firstSale ? null : (
        <Button asChild variant="link" size="sm" className="shrink-0 px-2 text-ds-14 font-bold text-[hsl(var(--sage-ink))]">
          <Link to={changeTo} aria-label={t("lp.dropsChange")} data-drops-change="">{t("lp.sr.change")}</Link>
        </Button>
      ))}
    </div>
  );
}

/**
 * The rows themselves, as <li>s for a summary card's list. `drops`/`makeFree` null: that row is left out (a free item).
 * `dropsControl`: a switch beside the drops value (Sell a bunch's for this bunch; Sell one's for a starting seller).
 * `problem`: what blocks Post here.
 * `starting` (FTU-1778): nothing saved yet, so the head says these are starting choices, not "From your settings".
 * `hidePickup` (FTU-1229): a first sale's Pickup box (FirstSalePickup) shows and edits the times, so they aren't said
 * twice with two different Change buttons. `changeTo`: where Change goes (Sell one adds ?from=sell so Back returns).
 */
export function SellingSettingsRows({ pickup, drops, makeFree, dropsControl, problem, starting = false, hidePickup = false, hideHead = false, changeTo = "/declutter/settings", stays = null }: {
  pickup: string[];
  drops: string | null;
  makeFree: string | null;
  dropsControl?: ReactNode;
  problem?: ReactNode;
  starting?: boolean;
  hidePickup?: boolean;
  /**
   * DEC-312: a first sale (FirstSalePickup asks the address or times) has nothing saved, so there is no "From your
   * settings" head and no Change link that leaves mid-listing; Price drops and Make it free read as what they start as.
   */
  hideHead?: boolean;
  changeTo?: string;
  /** DEC-315: how long the listing stays up (lp.lifeKeepUp / lp.life), after Pickup. Null: the row is left out. */
  stays?: string | null;
}) {
  return (
    <>
      {!hideHead && (
      <li className="flex items-center gap-3 bg-muted/40 px-4 py-1" data-selling-settings={starting ? "starting" : ""}>
        <p className="min-w-0 flex-1 text-ds-14 font-semibold text-foreground">{t(starting ? "lp.sr.starting" : "lp.sr.from")}</p>
        <Button asChild variant="link" size="sm" className="shrink-0 px-2 text-ds-14 font-bold text-[hsl(var(--sage-ink))]">
          <Link to={changeTo} aria-label={t("lp.sr.changeAria")} data-settings-change="">{t("lp.sr.change")}</Link>
        </Button>
      </li>
      )}
      {hidePickup ? (
        problem ? <li className="px-4 py-3.5" data-sell-row="settings">{problem}</li> : null
      ) : (
        <SettingRow id="pickup" title={t("lp.sr.pickup")} sellRow="settings">
          {pickup.length === 0 ? <span className="font-normal text-muted-foreground">{t("lp.sr.notSet")}</span> : pickup.map((l, i) => <p key={i}>{l}</p>)}
          {problem}
        </SettingRow>
      )}
      {stays !== null && <SettingRow id="stays" title={t("lp.sr.stays")}>{stays}</SettingRow>}
      {drops !== null && <SettingRow id="drops" title={t(hideHead ? "lp.sr.dropsStartsAs" : "lp.sr.drops")} extra={dropsControl}>{drops}</SettingRow>}
      {makeFree !== null && <SettingRow id="free" title={t(hideHead ? "lp.sr.freeStartsAs" : "lp.sr.free")}>{makeFree}</SettingRow>}
    </>
  );
}
