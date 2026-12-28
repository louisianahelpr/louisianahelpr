/**
 * How an order reaches the buyer, one copy for both order forms (SHO-328, SHO-329): the order sheet (ShopOrderSheet)
 * and a custom order (ShopCustomOrderForm). Pickup, the shop delivers, or a Helpr delivers, with the drop-off address;
 * and the work address for a service done at the buyer's place. The forms keep the state and send it; shop-checkout
 * checks the address, the distance and the price again.
 */
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { t as tr } from "@/lib/i18n/language";
import "@/lib/i18n/enShopOrders";
import { shopHelprDeliveryWords, type DeliveryOffer, type HelprQuote } from "@/lib/shops/delivery";
import { formatCents, type ServiceAddressInput } from "@/lib/shops/orders";
import { isLouisianaZip } from "@/lib/shipping/policy";

export type FulfillmentHow = "pickup" | "shop" | "helpr";
export interface DropoffDraft { line1: string; line2: string; city: string; postal_code: string }
export const EMPTY_DROPOFF: DropoffDraft = { line1: "", line2: "", city: "", postal_code: "" };
export const EMPTY_WORK_ADDRESS: ServiceAddressInput = { line1: "", city: "", postal_code: "" };

/** The drop-off as it is sent (trimmed; no empty line 2). Its JSON is what a Helpr price belongs to. */
export function dropoffSent(a: DropoffDraft): { line1: string; line2?: string; city: string; postal_code: string } {
  return { line1: a.line1.trim(), ...(a.line2.trim() ? { line2: a.line2.trim() } : {}), city: a.city.trim(), postal_code: a.postal_code.trim() };
}

/** A complete Louisiana work address (the server checks the same). */
export function workAddressOk(a: ServiceAddressInput): boolean {
  return a.line1.trim().length >= 3 && a.city.trim().length >= 2 && /^[0-9]{5}$/.test(a.postal_code.trim()) && isLouisianaZip(a.postal_code);
}

export function ShopDeliveryChoice({ idPrefix, offer, delivers, helprOffered, how, onHow, addr, onAddr, addrProblem, helprCents, quote, quoting, onSeePrice }: {
  idPrefix: string;
  offer: DeliveryOffer | undefined;
  delivers: boolean;
  helprOffered: boolean;
  how: FulfillmentHow;
  onHow: (how: FulfillmentHow) => void;
  addr: DropoffDraft;
  onAddr: (next: (a: DropoffDraft) => DropoffDraft) => void;
  addrProblem: string | null;
  /** The Helpr price for the address as typed now, else null. */
  helprCents: number | null;
  quote: HelprQuote | null;
  quoting: boolean;
  onSeePrice: () => void;
}) {
  if (!delivers && !helprOffered) return null;
  // SSH-17: full-width rows on a phone, the cost on the right (three columns squeezed them into ovals at 375).
  const choiceButton = (value: FulfillmentHow, label: string) => {
    const [name, cost] = label.split(" · ");
    return (
      <Button type="button" variant={how === value ? "default" : "outline"}
        className={`${how === value ? "btn-grad-primary " : ""}h-auto justify-between gap-3 whitespace-normal rounded-2xl px-4 py-2.5 text-left sm:justify-center sm:text-center`}
        aria-pressed={how === value} aria-label={label} onClick={() => onHow(value)}>
        <span>{name}</span>
        {cost ? <span className="shrink-0 font-normal">{cost}</span> : null}
      </Button>
    );
  };
  return (
    <div className="space-y-2" data-testid="shop-order-delivery">
      <p className="text-ds-13 font-semibold">{tr("sho.sheet.how")}</p>
      <div className={`grid grid-cols-1 gap-2 ${delivers && helprOffered ? "sm:grid-cols-3" : "sm:grid-cols-2"}`} role="group" aria-label={tr("sho.sheet.how")}>
        {choiceButton("pickup", tr("sho.sheet.pickupBtn"))}
        {/* SHO-224: each choice names its cost on the button; the totals keep "Shop delivery" / "Helpr delivery". */}
        {delivers ? choiceButton("shop", offer && offer.fee_cents > 0 ? tr("sho.sheet.shopDeliversFor", { price: formatCents(offer.fee_cents) }) : tr("sho.sheet.shopDeliversFree")) : null}
        {helprOffered ? choiceButton("helpr", tr("sho.sheet.helprBtn", shopHelprDeliveryWords())) : null}
      </div>
      {how !== "pickup" ? (
        <div className="space-y-2">
          <p className="text-ds-11 text-muted-foreground">
            {how === "helpr"
              ? tr("sho.sheet.helprAbout", shopHelprDeliveryWords())
              : tr("sho.sheet.shopAbout", { n: offer?.radius_miles ?? 0 })}
          </p>
          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-addr1`}>{tr("sho.sheet.street")}</Label>
            <Input id={`${idPrefix}-addr1`} autoComplete="address-line1" value={addr.line1} onChange={(e) => onAddr((a) => ({ ...a, line1: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-addr2`}>{tr("sho.sheet.apt")}</Label>
            <Input id={`${idPrefix}-addr2`} autoComplete="address-line2" value={addr.line2} onChange={(e) => onAddr((a) => ({ ...a, line2: e.target.value }))} />
          </div>
          <div className="grid grid-cols-[1fr_8rem] gap-2">
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-city`}>{tr("sho.sheet.city")}</Label>
              <Input id={`${idPrefix}-city`} autoComplete="address-level2" value={addr.city} onChange={(e) => onAddr((a) => ({ ...a, city: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-zip`}>{tr("sho.sheet.zip")}</Label>
              <Input id={`${idPrefix}-zip`} inputMode="numeric" autoComplete="postal-code" maxLength={5} value={addr.postal_code}
                onChange={(e) => onAddr((a) => ({ ...a, postal_code: e.target.value }))} />
            </div>
          </div>
          {addrProblem && (addr.line1 || addr.city || addr.postal_code) ? (
            <p className="text-ds-11 text-muted-foreground">{addrProblem}</p>
          ) : null}
          {how === "helpr" ? (
            <div className="flex items-center justify-between gap-2" data-testid="shop-order-helpr-price">
              <p className="text-ds-13" aria-live="polite">
                {helprCents !== null && quote
                  ? tr(quote.delivery_miles === 1 ? "sho.sheet.helprPrice1" : "sho.sheet.helprPrice", { price: formatCents(helprCents), n: quote.delivery_miles })
                  : tr("sho.sheet.seePriceHelp")}
              </p>
              <Button type="button" variant="outline" size="sm" disabled={addrProblem !== null || quoting || helprCents !== null} onClick={onSeePrice}>
                {quoting ? tr("sho.sheet.looking") : tr("sho.sheet.seePrice")}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** SSH-20: what happens with a delivery, and what to do if it never comes (the pickup box's words don't fit one). */
export function DeliveryHowNote({ by }: { by: "shop" | "helpr" }) {
  return (
    <div className="space-y-1 rounded-xl bg-muted/60 p-3" data-testid="shop-order-delivery-how">
      <p className="text-ds-13 font-semibold">{tr("sho.sheet.deliveryHowHead")}</p>
      <p className="text-ds-11 text-muted-foreground">{tr(by === "helpr" ? "sho.sheet.deliveryHowHelpr" : "sho.sheet.deliveryHowShop")}</p>
    </div>
  );
}

/** H8 (b): where a service at the buyer's place is done (taxed there). */
export function ShopWorkAddressFields({ idPrefix, value, onValue, mixed }: {
  idPrefix: string;
  value: ServiceAddressInput;
  onValue: (next: (a: ServiceAddressInput) => ServiceAddressInput) => void;
  /** Ordered with something else: the server refuses a mix, so say so here. */
  mixed?: boolean;
}) {
  return (
    <fieldset className="space-y-2" data-testid="shop-order-service-address">
      <legend className="text-ds-13 font-semibold">{tr("sho.sheet.where")}</legend>
      {mixed && <p className="text-ds-11 text-destructive-ink">{tr("sho.sheet.mixed")}</p>}
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-svc-line1`}>{tr("sho.sheet.street")}</Label>
        <Input id={`${idPrefix}-svc-line1`} autoComplete="address-line1" maxLength={120} value={value.line1}
          onChange={(e) => onValue((a) => ({ ...a, line1: e.target.value }))} />
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-svc-city`}>{tr("sho.sheet.city")}</Label>
          <Input id={`${idPrefix}-svc-city`} autoComplete="address-level2" maxLength={60} value={value.city}
            onChange={(e) => onValue((a) => ({ ...a, city: e.target.value }))} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-svc-zip`}>{tr("sho.sheet.zipCode")}</Label>
          <Input id={`${idPrefix}-svc-zip`} autoComplete="postal-code" inputMode="numeric" maxLength={5} value={value.postal_code}
            onChange={(e) => onValue((a) => ({ ...a, postal_code: e.target.value }))} />
        </div>
      </div>
      <p className="text-ds-11 text-muted-foreground">{tr("sho.sheet.svcHelp")}</p>
    </fieldset>
  );
}
