/**
 * Add a property, or fix one (HOM-28). The same four boxes, each with its own label. The address can change only until
 * the ownership is approved, and a changed address needs its own proof: the form says so before saving.
 */
import { cloneElement, useId, useState, type ReactElement } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createProperty, updateProperty, type RentalProperty } from "@/lib/rentals/api";
import { rentalsErrorMessage } from "@/lib/rentals/copy";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";

/**
 * A box with its name always over it (HOM-04: a filled box hides its placeholder), and its hint or what is wrong under
 * it. The box is told about both (aria-describedby), so they are read out after its name, not as part of it.
 */
export function LabeledBox({ label, hint, error, children, className = "" }: { label: string; hint?: string; error?: string | null; children: ReactElement; className?: string }) {
  const id = useId();
  const under = error || hint;
  return (
    <div className={`min-w-0 space-y-1 text-sm ${className}`}>
      <label className="block space-y-1">
        <span className="block font-medium">{label}</span>
        {cloneElement(children as ReactElement<Record<string, unknown>>, {
          "aria-describedby": under ? id : undefined,
          "aria-invalid": error ? true : undefined,
        })}
      </label>
      {under && (
        <p id={id} role={error ? "alert" : undefined} className={`text-xs ${error ? "text-destructive-ink" : "text-muted-foreground"}`}>
          {under}
        </p>
      )}
    </div>
  );
}

export function PropertyForm({ property, onDone, onCancel }: { property?: RentalProperty; onDone: () => void; onCancel?: () => void }) {
  const [label, setLabel] = useState(property?.label ?? "");
  const [street, setStreet] = useState(property?.street_address ?? "");
  const [city, setCity] = useState(property?.city ?? "");
  const [zip, setZip] = useState(property?.zip_code ?? "");
  const locked = property?.ownership_status === "approved";
  const moved = !!property && !locked
    && (street.trim() !== property.street_address || city.trim() !== property.city || zip.trim() !== property.zip_code);
  const proofGoes = moved && (property.ownership_status === "pending_review" || property.ownership_status === "rejected");
  const m = useMutation({
    mutationFn: async () => {
      if (!property) return void (await createProperty(label, street, city, zip));
      await updateProperty(property.id, label, locked ? property.street_address : street, locked ? property.city : city, locked ? property.zip_code : zip);
    },
    onSuccess: onDone,
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  const zipOk = /^\d{5}$/.test(zip.trim());
  return (
    <form
      className="space-y-3"
      aria-label={property ? t("hm.prop.fix") : t("hm.prop.add")}
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate();
      }}
    >
      <LabeledBox label={t("hm.prop.name")} hint={t("hm.prop.nameHint")}>
        <Input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} required />
      </LabeledBox>
      {locked ? (
        <p className="text-xs text-muted-foreground">
          {property.street_address}, {property.city} {property.zip_code}. {t("hm.prop.locked")}
        </p>
      ) : (
        <>
          <LabeledBox label={t("hm.prop.street")}>
            <Input value={street} maxLength={200} autoComplete="off" onChange={(e) => setStreet(e.target.value)} required />
          </LabeledBox>
          <div className="flex gap-2">
            <LabeledBox label={t("hm.prop.city")} className="flex-1">
              <Input value={city} maxLength={80} onChange={(e) => setCity(e.target.value)} required />
            </LabeledBox>
            <LabeledBox label={t("hm.prop.zip")} error={zip.trim().length === 5 && !zipOk ? t("hm.prop.badZip") : null} className="w-32">
              <Input inputMode="numeric" maxLength={5} value={zip} onChange={(e) => setZip(e.target.value)} required />
            </LabeledBox>
          </div>
        </>
      )}
      {!property && <p className="text-xs text-muted-foreground">{t("hm.prop.addHint")}</p>}
      {proofGoes && <p role="status" className="rounded-xl bg-muted px-3 py-2 text-xs">{t("hm.prop.newProof")}</p>}
      <div className="flex gap-2">
        {onCancel && (
          <Button type="button" size="sm" variant="outline" onClick={onCancel}>
            {t("hm.cancel")}
          </Button>
        )}
        <Button type="submit" size="sm" disabled={m.isPending}>
          {m.isPending ? t("hm.saving") : property ? t("hm.save") : t("hm.prop.addButton")}
        </Button>
      </div>
    </form>
  );
}
