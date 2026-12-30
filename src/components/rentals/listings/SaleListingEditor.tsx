import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { saveSaleListing, type RentalListing } from "@/lib/rentals/listings";
import { listingWords, saleHowItWorks } from "@/lib/rentals/listingCopy";
import { wordingFlagWords } from "@/lib/rentals/wordingFlags";
import { EMPTY_SALE, saleDraftErrors, saleDraftOf, saleFields, type SaleDraft } from "@/lib/rentals/listingDraft";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { LabeledBox } from "../PropertyForm";
import { RentalsCard } from "../rentalsUi";
import { Checks, ListingForm, Photos, StatusActions, useListingSave } from "./editorParts";

/**
 * Homes -> Buy: the owner's for-sale listing (20261019061241). One price, no
 * offers and no commission on our side; the server flags haggling words and
 * fair-housing words alike. A new listing saves as a draft first, then takes
 * photos, then shows.
 */
export function SaleEditorForm({ listing, propertyId, uid }: { listing: RentalListing | null; propertyId: string | null; uid: string }) {
  const { d, set, error, dirty, saving, saveNow } = useListingSave<SaleDraft>({
    listing,
    start: listing ? saleDraftOf(listing) : EMPTY_SALE,
    errorsOf: saleDraftErrors,
    send: (x) => saveSaleListing(listing?.id ?? null, listing ? null : propertyId, saleFields(x)),
  });
  const flags = listing?.wording_flags ?? [];
  return (
    <div className="max-w-2xl space-y-6">
      <p className="px-1 text-ds-14 text-muted-foreground">{saleHowItWorks()}</p>
      {flags.length > 0 && (
        <p role="alert" className="rounded-2xl border border-destructive p-4 text-ds-14">
          {t("hm.le.saleFlags", { words: wordingFlagWords(flags) })}
        </p>
      )}
      <ListingForm isNew={!listing} saving={saving} saveNow={saveNow}>
        <RentalsCard title={t("hm.le.theHome")}>
          <LabeledBox label={t("hm.le.headline")} error={error("headline")}>
            <Input value={d.headline} maxLength={80} placeholder={t("hm.le.saleHeadlineExample")} onChange={(e) => set("headline", e.target.value)} />
          </LabeledBox>
          <LabeledBox label={t("hm.le.description")}>
            <Textarea value={d.description} maxLength={4000} rows={5} placeholder={t("hm.le.saleDescriptionExample")} onChange={(e) => set("description", e.target.value)} />
          </LabeledBox>
          <div className="grid grid-cols-2 gap-2">
            <LabeledBox label={t("hm.le.beds")}>
              <NativeSelect value={d.beds} onChange={(e) => set("beds", e.target.value)}>
                {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n} value={String(n)}>{n === 0 ? t("hm.le.studio") : n}</option>
                ))}
              </NativeSelect>
            </LabeledBox>
            <LabeledBox label={t("hm.le.baths")}>
              <NativeSelect value={d.baths} onChange={(e) => set("baths", e.target.value)}>
                {[1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((n) => (
                  <option key={n} value={String(n)}>{n}</option>
                ))}
              </NativeSelect>
            </LabeledBox>
            <LabeledBox label={t("hm.le.homeSqFt")} error={error("sq_ft")}>
              <Input inputMode="numeric" value={d.sq_ft} onChange={(e) => set("sq_ft", e.target.value)} />
            </LabeledBox>
            <LabeledBox label={t("hm.le.lotSqFt")} error={error("lot_sq_ft")}>
              <Input inputMode="numeric" value={d.lot_sq_ft} onChange={(e) => set("lot_sq_ft", e.target.value)} />
            </LabeledBox>
            <LabeledBox label={t("hm.le.yearBuilt")} error={error("year_built")}>
              <Input inputMode="numeric" maxLength={4} value={d.year_built} onChange={(e) => set("year_built", e.target.value)} />
            </LabeledBox>
            <LabeledBox label={t("hm.le.parking")}>
              <NativeSelect value={d.parking} onChange={(e) => set("parking", e.target.value as SaleDraft["parking"])}>
                {Object.entries(listingWords("parking")).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </NativeSelect>
            </LabeledBox>
          </div>
          <Checks legend={t("hm.le.access")} options={listingWords("access")} value={d.accessibility} onChange={(v) => set("accessibility", v)} />
        </RentalsCard>
        <RentalsCard title={t("hm.le.priceTitle")}>
          <LabeledBox label={t("hm.le.price")} error={error("price")} hint={t("hm.le.priceHint")}>
            <Input inputMode="decimal" value={d.price} placeholder="245,000" onChange={(e) => set("price", e.target.value)} />
          </LabeledBox>
        </RentalsCard>
      </ListingForm>
      {listing && <Photos listing={listing} uid={uid} />}
      {listing && <StatusActions listing={listing} dirty={dirty} saving={saving} saveNow={saveNow} />}
    </div>
  );
}
