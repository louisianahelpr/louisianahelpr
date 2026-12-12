/**
 * Shipping S2/S3 buyer picker ("Ship it to me" in How you'll get it; docs/specs/shipping-draft.md section 4; Q2259).
 * The buyer types a US address (any of the 50 states or DC; OWN-10, 2026-12-11), gets up to 3 postage options from ship-rates (cheapest first and pre-picked),
 * and picks one. Checkout sends only the picked quote's id; the server reads its price and address again
 * (declutter_start_checkout p_quote_id). Shown only while declutter_shipping is on for this account (testers).
 * Kept out of DeclutterTradeViews (the component-size ratchet).
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/nativeSelect";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { fetchShipRates, type ShipQuote } from "@/lib/declutter/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice } from "@/lib/declutter/distance";
import { isUsShipTo, US_SHIP_STATES } from "@/lib/shipping/policy";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclShip";
import type { MsgKey } from "@/lib/i18n/en";

const SHIP_SERVICE_NAME: Record<ShipQuote["service"], string> = {
  usps_ground_advantage: "USPS Ground Advantage",
  usps_priority: "USPS Priority Mail",
  ups_ground: "UPS Ground",
};

/** ship-rates' own refusals, in the buyer's words (its 5xx answers are already a sentence). */
const SHIP_RATES_CODES = ["address_incomplete", "us_only", "not_shippable", "parcel_too_big", "seller_zip_missing", "no_rates", "nothing_to_ship"];

function shipRatesMessage(err: unknown): string {
  const m = err instanceof Error ? err.message : "";
  if (SHIP_RATES_CODES.includes(m)) return t(`ship.err.${m}` as MsgKey);
  if (/\s/.test(m) && m.endsWith(".")) return m;
  return declutterErrorMessage(err);
}

function daysWords(d: number | null): string | null {
  if (d === null || d <= 0) return null;
  return d === 1 ? t("ship.day1") : t("ship.dayN", { n: d });
}

export function ShipToMe({ sellerId, picked, onPick }: {
  sellerId: string;
  picked: ShipQuote | null;
  onPick: (q: ShipQuote | null) => void;
}) {
  const [street1, setStreet1] = useState("");
  const [street2, setStreet2] = useState("");
  const [city, setCity] = useState("");
  // Louisiana first (most buyers are local); any of the 50 states or DC may be picked.
  const [usState, setUsState] = useState("LA");
  const [zip, setZip] = useState("");
  const [quotes, setQuotes] = useState<ShipQuote[]>([]);
  const [error, setError] = useState<string | null>(null);
  const zipOk = isUsShipTo(usState, zip.trim());
  const ready = street1.trim().length >= 3 && city.trim().length >= 2 && zipOk;
  const getRates = useMutation({
    mutationFn: () => fetchShipRates(sellerId, { street1: street1.trim(), ...(street2.trim() ? { street2: street2.trim() } : {}), city: city.trim(), state: usState, zip: zip.trim() }),
    onSuccess: (q) => {
      setError(null);
      setQuotes(q);
      onPick(q.find((x) => x.preselected) ?? q[0] ?? null);
    },
    onError: (err) => { setQuotes([]); onPick(null); setError(shipRatesMessage(err)); },
  });
  // A changed address is a new price: the old options go.
  const typed = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    set(e.target.value);
    if (quotes.length > 0 || picked) { setQuotes([]); onPick(null); }
  };
  const id = `ship-${sellerId}`;
  return (
    <div className="space-y-2 rounded-xl border border-border p-3" data-ship-to-me="">
      <label className="block text-ds-13 font-semibold text-foreground" htmlFor={`${id}-street`}>{t("ship.street")}</label>
      <Input id={`${id}-street`} autoComplete="address-line1" value={street1} onChange={typed(setStreet1)} />
      {/* FTUD-111: an apartment or unit line, sent as street2 (ship-rates already accepts it). */}
      <label className="block text-ds-13 font-semibold text-foreground" htmlFor={`${id}-street2`}>{t("ship.street2")}</label>
      <Input id={`${id}-street2`} autoComplete="address-line2" maxLength={100} value={street2} onChange={typed(setStreet2)} />
      <label className="block text-ds-13 font-semibold text-foreground" htmlFor={`${id}-city`}>{t("ship.city")}</label>
      <Input id={`${id}-city`} autoComplete="address-level2" value={city} onChange={typed(setCity)} />
      <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
        <div>
          <label className="block text-ds-13 font-semibold text-foreground" htmlFor={`${id}-state`}>{t("ship.state")}</label>
          <NativeSelect id={`${id}-state`} autoComplete="address-level1" value={usState} onChange={typed(setUsState)} className="pl-3 pr-7">
            {[...US_SHIP_STATES].sort().map((s) => <option key={s} value={s}>{s}</option>)}
          </NativeSelect>
        </div>
        <div className="min-w-0">
          <label className="block text-ds-13 font-semibold text-foreground" htmlFor={`${id}-zip`}>{t("ship.zip")}</label>
          <Input id={`${id}-zip`} inputMode="numeric" autoComplete="postal-code" maxLength={10} value={zip} onChange={typed(setZip)} />
        </div>
      </div>
      {zip.trim().length >= 5 && !zipOk && <p className="text-ds-12 text-destructive-ink">{t("ship.err.zip5")}</p>}
      <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={!ready || getRates.isPending}
        onClick={() => getRates.mutate()}>
        {getRates.isPending ? t("ship.gettingPrices") : t("ship.getPrices")}
      </Button>
      {error && <p role="alert" className="text-ds-13 text-destructive-ink">{error}</p>}
      {quotes.length > 0 && (
        <div className="space-y-2" data-ship-quotes="">
          <p className="text-ds-12 font-semibold text-muted-foreground">{t("ship.shipping")}</p>
          <RadioCardList
            label={t("ship.shipping")}
            options={quotes.map((q) => ({
              value: q.quote_id,
              label: (
                <span className="flex items-center gap-3">
                  <span className="min-w-0 flex-1">{SHIP_SERVICE_NAME[q.service]}</span>
                  <span className="shrink-0 font-bold tabular-nums text-[hsl(var(--accent-ink))]">{formatPrice(q.rate_cents)}</span>
                </span>
              ),
              sub: daysWords(q.delivery_days) || undefined,
            }))}
            value={picked?.quote_id ?? ""}
            onChange={(v) => { const q = quotes.find((x) => x.quote_id === v); if (q) onPick(q); }}
          />
          <p className="text-ds-12 text-muted-foreground">{t("ship.holdsThirty")}</p>
        </div>
      )}
    </div>
  );
}
