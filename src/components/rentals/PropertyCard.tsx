/**
 * One property under Homes > Owning: its ownership review, its units (each with its people, UnitTenants.tsx, and its
 * listing), and the landlord's repair setting. The name, the address and the units can be fixed or removed (HOM-28)
 * within the server's rules: nothing a tenant has a record on is ever removed.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { Input } from "@/components/ui/input";
import { addUnit, removeProperty, removeUnit, renameUnit, setAutoApprove, type HomePerson, type MyIdentity, type RentalProperty, type RentalUnit, type UnitTenancy } from "@/lib/rentals/api";
import { dollarsToCents, ownershipStatusLabel, rentalsErrorMessage } from "@/lib/rentals/copy";
import type { RentalListing } from "@/lib/rentals/listings";
import { listingStatusLabel } from "@/lib/rentals/listingCopy";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { RENTALS_ITEM_CARD } from "./rentalsUi";
import { SendForReview, idPhotoNeeded } from "./LandlordIdReview";
import { LabeledBox, PropertyForm } from "./PropertyForm";
import { UnitTenants } from "./UnitTenants";

/**
 * A property an admin took down (Q2187): the owner sees, once, that its listings are gone and why, and that
 * nothing on it can be listed until Louisiana Helpr lifts it (lead review must-fix 3: shown from the property,
 * never from an old removed row that could hide a live listing).
 */
function TakenDown({ reason }: { reason: string | null }) {
  return (
    <p role="status" className="rounded-xl bg-muted px-3 py-2 text-xs">
      <span className="font-semibold">{t("hm.prop.takenDown")}</span> {reason} {t("hm.prop.takenDownHelp")}
    </p>
  );
}

/** Homes -> Rent (RL1a): list a unit for rent, or open its listing. Only once ownership is approved. */
function UnitListingLink({ unitId, approved, listing }: { unitId: string; approved: boolean; listing: RentalListing | undefined }) {
  if (!approved) return null;
  return listing ? (
    <Link to={`/rentals/listings/${listing.id}/edit`} className="flex min-h-11 items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">{t("hm.unit.listing", { status: listingStatusLabel(listing.status, listing.expires_at) })}</span>
      <span className="font-semibold">{t("hm.unit.editListing")}</span>
    </Link>
  ) : (
    <Link to={`/rentals/listings/new?unit=${unitId}`} className="flex min-h-11 items-center text-xs font-semibold">
      {t("hm.unit.list")}
    </Link>
  );
}

/**
 * Homes -> Buy (20261019061241): the property's own for-sale listing. Only an
 * approved owner sees it (the server refuses anyone else too).
 */
function SaleListingLink({ propertyId, approved, listing }: { propertyId: string; approved: boolean; listing: RentalListing | undefined }) {
  if (!approved) return null;
  return listing ? (
    <Link to={`/rentals/listings/${listing.id}/edit`} className="flex min-h-11 items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{t("hm.prop.forSale", { status: listingStatusLabel(listing.status, listing.expires_at) })}</span>
      <span className="font-semibold">{t("hm.edit")}</span>
    </Link>
  ) : (
    <Link to={`/rentals/listings/new?sell=${propertyId}`} className="flex min-h-11 items-center text-sm font-semibold">
      {t("hm.prop.sell")}
    </Link>
  );
}

/** A unit's name, with Rename and (while nobody has joined it) Remove. */
function UnitName({ unit, removable, onChange }: { unit: RentalUnit; removable: boolean; onChange: () => void }) {
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [label, setLabel] = useState(unit.label);
  const onError = (e: unknown) => toast.error(rentalsErrorMessage(e));
  const rename = useMutation({ mutationFn: () => renameUnit(unit.id, label), onSuccess: () => { setEditing(false); onChange(); }, onError });
  const remove = useMutation({ mutationFn: () => removeUnit(unit.id), onSuccess: () => { setAsking(false); onChange(); }, onError });
  if (editing) {
    return (
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          rename.mutate();
        }}
      >
        <LabeledBox label={t("hm.unit.name")} className="flex-1">
          <Input value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} required />
        </LabeledBox>
        <Button type="submit" size="sm" disabled={rename.isPending}>{t("hm.save")}</Button>
      </form>
    );
  }
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="min-w-0 truncate font-semibold" title={unit.label}>{unit.label}</span>
      <span className="flex shrink-0">
        <Button type="button" size="sm" variant="ghost" aria-label={t("hm.unit.rename", { unit: unit.label })} onClick={() => setEditing(true)}>
          <Pencil aria-hidden />
        </Button>
        {removable && (
          <Button type="button" size="sm" variant="ghost" aria-label={t("hm.unit.remove", { unit: unit.label })} onClick={() => setAsking(true)}>
            <Trash2 aria-hidden />
          </Button>
        )}
      </span>
      <BrandConfirmDialog
        open={asking}
        onOpenChange={(o) => { if (!remove.isPending) setAsking(o); }}
        title={t("hm.unit.removeTitle", { unit: unit.label })}
        description={t("hm.unit.removeBody")}
        primaryLabel={remove.isPending ? t("hm.working") : t("hm.remove")}
        primaryTone="sienna"
        primaryDisabled={remove.isPending}
        primaryHaptic="warning"
        onPrimary={(e) => { e.preventDefault(); if (!remove.isPending) remove.mutate(); }}
        secondaryLabel={t("hm.back")}
      />
    </div>
  );
}

/**
 * HOM-14: what this setting really does. No cost is known when a tenant asks, so it approves every repair that is not an
 * emergency; the amount is only a reminder shown while the landlord sets the job's price.
 */
function RepairSetting({ p, onChange }: { p: RentalProperty; onChange: () => void }) {
  const [limit, setLimit] = useState(p.auto_approve_limit_cents != null ? String(p.auto_approve_limit_cents / 100) : "");
  const [error, setError] = useState<string | null>(null);
  const on = p.auto_approve_limit_cents != null;
  const auto = useMutation({
    mutationFn: (cents: number | null) => setAutoApprove(p.id, cents),
    onSuccess: (_d, cents) => {
      if (cents == null) setLimit("");
      onChange();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  return (
    <form
      className="space-y-2 border-t border-border pt-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const cents = dollarsToCents(limit);
        setError(cents == null || cents < 100 || cents > 1_000_000 ? t("hm.auto.bad") : null);
        if (cents != null && cents >= 100 && cents <= 1_000_000) auto.mutate(cents);
      }}
    >
      <p className="text-sm font-medium">{on ? t("hm.auto.on") : t("hm.auto.off")}</p>
      <p className="text-xs text-muted-foreground">{t("hm.auto.what")}</p>
      <div className="flex items-end gap-2">
        <LabeledBox label={t("hm.auto.amount")} error={error} className="flex-1">
          <Input id={`auto-${p.id}`} inputMode="decimal" value={limit} onChange={(e) => { setLimit(e.target.value); setError(null); }} />
        </LabeledBox>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={auto.isPending}>
          {on ? t("hm.auto.saveAmount") : t("hm.auto.turnOn")}
        </Button>
        {on && (
          <Button type="button" size="sm" variant="ghost" disabled={auto.isPending} onClick={() => auto.mutate(null)}>
            {t("hm.auto.turnOff")}
          </Button>
        )}
      </div>
    </form>
  );
}

export function PropertyCard({ p, units, tenancies, people, listings, uid, onChange, identity }: {
  p: RentalProperty; units: RentalUnit[]; tenancies: UnitTenancy[]; people: HomePerson[]; listings: RentalListing[];
  uid: string; onChange: () => void; identity: MyIdentity;
}) {
  const [unitLabel, setUnitLabel] = useState("");
  const [fixing, setFixing] = useState(false);
  const [asking, setAsking] = useState(false);
  const onError = (e: unknown) => toast.error(rentalsErrorMessage(e));
  const unit = useMutation({
    mutationFn: () => addUnit(p.id, unitLabel),
    onSuccess: () => {
      setUnitLabel("");
      onChange();
    },
    onError,
  });
  const remove = useMutation({ mutationFn: () => removeProperty(p.id), onSuccess: () => { setAsking(false); onChange(); }, onError });
  const approved = p.ownership_status === "approved";
  const needsProof = !approved && p.ownership_status !== "pending_review";
  // An admin took this property's listings down: nothing on it can be listed until that is lifted (Q2187).
  const takenDown = !!p.listings_taken_down_at;
  const lived = (unitId?: string) => tenancies.some((x) => units.some((u) => u.id === x.unit_id && (!unitId || u.id === unitId)) && x.status !== "invited")
    || listings.some((l) => l.property_id === p.id && (!unitId || l.unit_id === unitId));
  return (
    <div className={`${RENTALS_ITEM_CARD} space-y-3`}>
      {fixing ? (
        <PropertyForm property={p} onDone={() => { setFixing(false); onChange(); }} onCancel={() => setFixing(false)} />
      ) : (
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold">{p.label}</p>
              <p className="text-xs text-muted-foreground">
                {p.street_address}, {p.city} {p.zip_code}
              </p>
            </div>
            <span className="flex shrink-0">
              <Button type="button" size="sm" variant="ghost" aria-label={t("hm.prop.fixAria", { name: p.label })} onClick={() => setFixing(true)}>
                <Pencil aria-hidden />
              </Button>
              {!takenDown && !lived() && (
                <Button type="button" size="sm" variant="ghost" aria-label={t("hm.prop.removeAria", { name: p.label })} onClick={() => setAsking(true)}>
                  <Trash2 aria-hidden />
                </Button>
              )}
            </span>
          </div>
          <p className="mt-2">
            <span
              className={`inline-flex rounded-full px-2.5 py-1 text-ds-12 font-semibold ${approved ? "bg-[hsl(var(--bark)/0.12)] text-[hsl(var(--bark))]" : "bg-muted"}`}
            >
              {ownershipStatusLabel(p.ownership_status)}
            </span>
          </p>
          {p.ownership_status === "rejected" && p.ownership_review_note && (
            <p className="text-xs text-muted-foreground">{t("hm.prop.reason", { why: p.ownership_review_note })}</p>
          )}
        </div>
      )}
      {/* The ID rides with this property's proof; with no proof to send, the ID form stands alone above. */}
      <SendForReview uid={uid} propertyId={p.id} needsId={needsProof && idPhotoNeeded(identity)} needsProof={needsProof} onSent={onChange} />
      {takenDown && <TakenDown reason={p.listings_taken_down_reason} />}
      <SaleListingLink
        propertyId={p.id}
        approved={approved && !takenDown}
        listing={listings.find((l) => l.kind === "sale" && l.property_id === p.id && l.status !== "sold")}
      />
      <div className="space-y-3">
        <p className="text-sm font-medium">{t("hm.unit.units")}</p>
        {units.length === 0 && <p className="text-xs text-muted-foreground">{t("hm.unit.none")}</p>}
        {units.map((u) => (
          <div key={u.id} className="space-y-2">
            <UnitName unit={u} removable={!lived(u.id)} onChange={onChange} />
            <UnitListingLink unitId={u.id} approved={approved && !takenDown} listing={listings.find((l) => l.kind === "rent" && l.unit_id === u.id && l.status !== "leased")} />
            <UnitTenants p={p} unit={u} tenancies={tenancies} people={people} canInvite={approved && identity.verified} onChange={onChange} />
          </div>
        ))}
        {!approved && <p className="text-xs text-muted-foreground">{t("hm.unit.afterProof")}</p>}
        {approved && !identity.verified && <p className="text-xs text-muted-foreground">{t("hm.unit.afterId")}</p>}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            unit.mutate();
          }}
        >
          <LabeledBox label={t("hm.unit.newName")} className="flex-1">
            <Input placeholder={t("hm.unit.example")} value={unitLabel} maxLength={40} onChange={(e) => setUnitLabel(e.target.value)} required />
          </LabeledBox>
          <Button type="submit" size="sm" variant="outline" disabled={unit.isPending}>
            {t("hm.add")}
          </Button>
        </form>
      </div>
      <RepairSetting p={p} onChange={onChange} />
      <BrandConfirmDialog
        open={asking}
        onOpenChange={(o) => { if (!remove.isPending) setAsking(o); }}
        title={t("hm.prop.removeTitle", { name: p.label })}
        description={t("hm.prop.removeBody")}
        primaryLabel={remove.isPending ? t("hm.working") : t("hm.remove")}
        primaryTone="sienna"
        primaryDisabled={remove.isPending}
        primaryHaptic="warning"
        onPrimary={(e) => { e.preventDefault(); if (!remove.isPending) remove.mutate(); }}
        secondaryLabel={t("hm.back")}
      />
    </div>
  );
}
