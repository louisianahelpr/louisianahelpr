/**
 * Edit my shop's storefront box and "What buyers can do" (split out of ShopEditView.tsx for componentSizeRatchet,
 * fix queue 12-03 Q2-06).
 *
 * SHO-044: the storefront box used to promise a pin "at its exact place". No screen draws a map yet (Q1955) and the
 * pin comes from the town, so the box now says only what the shop page shows: "Storefront" next to the town.
 * SHO-045: since 11-05 every category sells at a set price (20261105235833), so the first box is the price list for
 * makers, services and rentals alike, not "things I make or have". Unticking it on a shop with live items takes them
 * off the shop page (D12), so the form says so before the save.
 */
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import { FieldError, type FieldErrors, type Form } from "./shopEditForm";

export function ShopOffersFields({ form, set, errors, savedSelling, liveItems, needsSetup }: {
  form: Pick<Form, "storefront" | "offersSelling" | "offersQuotes">;
  set: <K extends "storefront" | "offersSelling" | "offersQuotes">(k: K, v: Form[K]) => void;
  errors: FieldErrors;
  /** The saved shop's price-list switch (false for a new shop). */
  savedSelling: boolean;
  /** How many of the shop's items are live right now. */
  liveItems: number;
  /** SHO-322: custom orders are on, but buyers can't ask until the shop has a pickup address and an open day. */
  needsSetup: boolean;
}) {
  const { t } = useLanguage();
  const sellingOff = savedSelling && !form.offersSelling && liveItems > 0;
  return (
    <>
      <div className="flex items-start gap-2">
        <Checkbox id="shop-storefront" checked={form.storefront} onCheckedChange={(v) => set("storefront", v === true)} />
        <Label htmlFor="shop-storefront" className="flex min-h-11 flex-1 flex-col justify-center font-normal leading-snug">
          <span>{t("shb.edit.storefront")}</span>
          <span className="text-ds-11 text-muted-foreground">{t("shb.edit.storefrontHint")}</span>
        </Label>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-ds-13 font-medium">{t("shb.edit.offersLegend")}</legend>
        <div className="flex items-start gap-2">
          <Checkbox id="shop-selling" checked={form.offersSelling} onCheckedChange={(v) => set("offersSelling", v === true)} />
          <Label htmlFor="shop-selling" className="flex min-h-11 flex-1 flex-col justify-center font-normal leading-snug">
            <span>{t("shb.edit.selling")}</span>
            <span className="text-ds-11 text-muted-foreground">{t("shb.edit.sellingHint")}</span>
          </Label>
        </div>
        {sellingOff && (
          <p className="text-ds-13 text-destructive-ink" role="note" data-testid="shop-selling-off-warning">
            {liveItems === 1 ? t("shb.edit.sellingOffOne") : t("shb.edit.sellingOffMany", { n: liveItems })}
          </p>
        )}
        <div className="flex items-start gap-2">
          <Checkbox id="shop-quotes" checked={form.offersQuotes} onCheckedChange={(v) => set("offersQuotes", v === true)} />
          <Label htmlFor="shop-quotes" className="flex min-h-11 flex-1 flex-col justify-center font-normal leading-snug">
            <span>{t("shb.edit.quotes")}</span>
            <span className="text-ds-11 text-muted-foreground">{t("shb.edit.quotesHint")}</span>
          </Label>
        </div>
        {/* V-466 (fix queue 12-03 Q3-26): service categories (Cleaning, Lawn and landscaping) sit in the same list as
            goods, so a cleaner sees how they sell here: buyers book them through the custom-order flow (the same switch). */}
        <div className="flex items-start gap-2">
          <Checkbox id="shop-services" checked={form.offersQuotes} onCheckedChange={(v) => set("offersQuotes", v === true)} />
          <Label htmlFor="shop-services" className="flex min-h-11 flex-1 flex-col justify-center font-normal leading-snug">
            <span>{t("shb.edit.services")}</span>
            <span className="text-ds-11 text-muted-foreground">{t("shb.edit.servicesHint")}</span>
          </Label>
        </div>
        {form.offersQuotes && needsSetup && (
          <p className="text-ds-13 text-destructive-ink" role="note" data-testid="custom-orders-need-setup">{t("shb.set.customNeedsSetup")}</p>
        )}
        <FieldError field="offers" errors={errors} />
      </fieldset>
    </>
  );
}
