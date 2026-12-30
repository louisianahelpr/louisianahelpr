import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Home } from "lucide-react";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { fetchMyListing, saveListing, type RentalListing } from "@/lib/rentals/listings";
import { assistanceAnimalsLine, listingWords } from "@/lib/rentals/listingCopy";
import { wordingFlagWords } from "@/lib/rentals/wordingFlags";
import { EMPTY_RENT, rentDraftErrors, rentDraftOf, rentFields, type RentDraft } from "@/lib/rentals/listingDraft";
import { wordInLang } from "@/lib/i18n/inLang";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { LabeledBox } from "../PropertyForm";
import { RentalsCard } from "../rentalsUi";
import { Checks, ListingForm, Photos, StatusActions, useListingSave } from "./editorParts";
import { SaleEditorForm } from "./SaleListingEditor";
import { isListingId, ListingUnavailable } from "./ListingView";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function EditorForm({ listing, unitId, uid }: { listing: RentalListing | null; unitId: string | null; uid: string }) {
  const { d, set, error, dirty, saving, saveNow } = useListingSave<RentDraft>({
    listing,
    start: listing ? rentDraftOf(listing) : EMPTY_RENT,
    errorsOf: rentDraftErrors,
    send: (x) => saveListing(listing?.id ?? null, listing ? null : unitId, rentFields(x)),
  });
  const flags = listing?.wording_flags ?? [];
  const every = listingWords("every");
  return (
    <div className="max-w-2xl space-y-4">
      {flags.length > 0 && (
        <p role="alert" className="rounded-xl border border-destructive p-3 text-sm">
          {t("hm.le.flags", { words: wordingFlagWords(flags) })}
        </p>
      )}
      <ListingForm isNew={!listing} saving={saving} saveNow={saveNow}>
        <RentalsCard title={t("hm.le.theHome")}>
          <LabeledBox label={t("hm.le.headline")} error={error("headline")}>
            <Input value={d.headline} maxLength={80} placeholder={t("hm.le.headlineExample")} onChange={(e) => set("headline", e.target.value)} />
          </LabeledBox>
          <LabeledBox label={t("hm.le.description")} hint={t("hm.le.descriptionHint")}>
            <Textarea value={d.description} maxLength={4000} rows={5} placeholder={t("hm.le.descriptionExample")} onChange={(e) => set("description", e.target.value)} />
          </LabeledBox>
          <div className="grid grid-cols-2 gap-2">
            <LabeledBox label={t("hm.le.beds")}>
              <NativeSelect value={d.beds} onChange={(e) => set("beds", e.target.value)}>
                <option value="0">{t("hm.le.studio")}</option>
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={String(n)}>{n}</option>
                ))}
              </NativeSelect>
            </LabeledBox>
            <LabeledBox label={t("hm.le.baths")}>
              <NativeSelect value={d.baths} onChange={(e) => set("baths", e.target.value)}>
                {[1, 1.5, 2, 2.5, 3, 3.5, 4].map((n) => (
                  <option key={n} value={String(n)}>{n}</option>
                ))}
              </NativeSelect>
            </LabeledBox>
            <LabeledBox label={t("hm.le.sqFt")} error={error("sq_ft")}>
              <Input inputMode="numeric" value={d.sq_ft} onChange={(e) => set("sq_ft", e.target.value)} />
            </LabeledBox>
            <LabeledBox label={t("hm.le.parking")}>
              <NativeSelect value={d.parking} onChange={(e) => set("parking", e.target.value as RentDraft["parking"])}>
                {Object.entries(listingWords("parking")).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </NativeSelect>
            </LabeledBox>
          </div>
        </RentalsCard>
        <RentalsCard title={t("hm.le.rentTitle")}>
          <div className="grid grid-cols-2 gap-2">
            <LabeledBox label={t("hm.rent.amount")} error={error("rent")}>
              <Input inputMode="decimal" value={d.rent} onChange={(e) => set("rent", e.target.value)} />
            </LabeledBox>
            <LabeledBox label={t("hm.le.every")}>
              <NativeSelect value={d.rent_frequency} onChange={(e) => set("rent_frequency", e.target.value as RentDraft["rent_frequency"])}>
                {Object.entries(every).map(([k, v]) => (
                  <option key={k} value={k}>{v.charAt(0).toUpperCase() + v.slice(1)}</option>
                ))}
              </NativeSelect>
            </LabeledBox>
            <LabeledBox label={t("hm.le.deposit")} error={error("deposit")}>
              <Input inputMode="decimal" value={d.deposit} onChange={(e) => set("deposit", e.target.value)} />
            </LabeledBox>
            <LabeledBox label={t("hm.le.from")} error={error("available_on")}>
              <Input type="date" className="min-w-0" value={d.available_on} onChange={(e) => set("available_on", e.target.value)} />
            </LabeledBox>
            <LabeledBox label={t("hm.le.shortest")} error={error("lease_min")}>
              <Input inputMode="numeric" value={d.lease_min} onChange={(e) => set("lease_min", e.target.value)} />
            </LabeledBox>
            <LabeledBox label={t("hm.le.longest")} error={error("lease_max")}>
              <Input inputMode="numeric" value={d.lease_max} onChange={(e) => set("lease_max", e.target.value)} />
            </LabeledBox>
          </div>
          <Checks legend={t("hm.lv.utilities")} options={listingWords("util")} value={d.utilities_included} onChange={(v) => set("utilities_included", v)} />
          <LabeledBox label={t("hm.lv.vouchers")}>
            <NativeSelect value={d.accepts_vouchers} onChange={(e) => set("accepts_vouchers", e.target.value as RentDraft["accepts_vouchers"])}>
              {Object.entries(listingWords("vouch")).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </NativeSelect>
          </LabeledBox>
        </RentalsCard>
        <RentalsCard title={t("hm.le.petsTitle")}>
          <LabeledBox label={t("hm.lv.pets")}>
            <NativeSelect value={d.pets} onChange={(e) => set("pets", e.target.value as RentDraft["pets"])}>
              {Object.entries(listingWords("pets")).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </NativeSelect>
          </LabeledBox>
          {d.pets === "none" && <p className="text-xs text-muted-foreground">{t("hm.le.willSay", { words: assistanceAnimalsLine() })}</p>}
          <LabeledBox label={t("hm.le.petRules")}>
            <Input value={d.pet_rules} maxLength={300} placeholder={t("hm.le.petRulesExample")} onChange={(e) => set("pet_rules", e.target.value)} />
          </LabeledBox>
          <Checks legend={t("hm.le.access")} options={listingWords("access")} value={d.accessibility} onChange={(v) => set("accessibility", v)} />
        </RentalsCard>
      </ListingForm>
      {listing && <Photos listing={listing} uid={uid} />}
      {listing && <StatusActions listing={listing} dirty={dirty} saving={saving} saveNow={saveNow} />}
    </div>
  );
}

/**
 * V-483 (visual audit 12-03): /rentals/listings/new with no home named (no ?unit= or ?sell=) said "This listing isn't
 * available." under "Home for rent", which reads like a broken page on the create route. A listing always starts from
 * one of the member's homes, so this says that and leads back to Homes.
 */
function PickAHomeFirst({ title }: { title: string }) {
  return (
    <AppPage title={title} backTo="/rentals?tab=own">
      <div data-rentals-pick-home="">
        <EmptyState
          variant="inline"
          icon={Home}
          title={wordInLang("rent.pickHomeTitle", "Pick a home first")}
          body={wordInLang("rent.pickHomeBody", "Every listing starts from one of your homes. Go to Homes and tap \"List this unit for rent\".")}
          action={
            <Button asChild size="sm" variant="outline">
              <Link to="/rentals?tab=own">{wordInLang("rent.backToHomes", "Back to Homes")}</Link>
            </Button>
          }
        />
      </div>
    </AppPage>
  );
}

/**
 * /rentals/listings/new?unit=<unit id> and /rentals/listings/:id/edit
 * (Homes -> Rent, RL1a): the landlord's listing editor. A new listing saves as
 * a draft first, then takes photos, then shows. The server checks every rule
 * (approved ownership, 5-25 photos, the fair-housing wording check).
 */
export default function ListingEditor() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { user } = useCurrentUser();
  const uid = user?.id ?? "";
  const isNew = id === undefined;
  const unitId = params.get("unit");
  // Homes -> Buy: /rentals/listings/new?sell=<property id> starts a for-sale listing.
  const sellId = params.get("sell");
  const sellNew = isNew && !!sellId && UUID.test(sellId);
  const q = useQuery({
    queryKey: ["rentals-my-listing", id],
    enabled: !isNew && isListingId(id) && !!uid,
    queryFn: () => fetchMyListing(id as string),
  });
  const title = t(sellNew ? "hm.le.titleSale" : isNew ? "hm.le.titleRent" : "hm.unit.editListing");
  if (isNew && !sellNew && !(unitId && UUID.test(unitId))) return <PickAHomeFirst title={title} />;
  if (!isNew && (!isListingId(id) || q.data === null)) return <ListingUnavailable />;
  if (!isNew && !q.data) {
    return (
      <AppPage title={title} backTo="/rentals?tab=own">
        {q.isError ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : (
          <div role="status" aria-label={t("hm.lv.loading")}>
            <Skeleton className="h-64 w-full rounded-2xl" aria-hidden />
          </div>
        )}
      </AppPage>
    );
  }
  return (
    <AppPage title={title} backTo="/rentals?tab=own">
      {sellNew || q.data?.kind === "sale" ? (
        <SaleEditorForm key={q.data?.updated_at ?? "new"} listing={q.data ?? null} propertyId={sellNew ? sellId : null} uid={uid} />
      ) : (
        <EditorForm key={q.data?.updated_at ?? "new"} listing={q.data ?? null} unitId={unitId} uid={uid} />
      )}
    </AppPage>
  );
}
