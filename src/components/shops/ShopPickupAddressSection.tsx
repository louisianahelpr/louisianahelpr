/**
 * The shop's private pickup address (Shops M1b part 2, migration
 * 20261018210400_shops_pickup_address). Orders are pickup only, so a shop
 * needs one before it can take an order (the server refuses an order without
 * it: pickup_address_missing). It is never on the shop page: only the owner
 * reads it here, and a buyer sees it once the shop accepts their order. Sales
 * tax on a pickup is worked out at this address (tax memo Q3).
 *
 * Saves on its own, outside the shop form (like the items below it).
 *
 * Helpr delivery (slice 3): right after a save, the server looks the address up and keeps the point a Helpr goes to
 * (savePickupPoint; private, never returned). The address is saved either way; a failed lookup only means Helpr
 * delivery waits until the next save, and the shop is told so.
 */
import { useEffect, useState, type FormEvent } from "react";
import { useReportUnsaved } from "./unsavedSections";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { fetchMyPickupAddress, fetchMyPickupAddressProblem, isLouisianaZip5, saveMyPickupAddress, type PickupAddress } from "@/lib/shops/pickupAddress";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { checkPickupTax, savePickupPoint } from "@/lib/shops/delivery";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/enShopEdit";
import { useSavedNote } from "./useSavedNote";

const KEY = ["shops", "my-pickup-address"] as const;
const PROBLEM_KEY = ["shops", "my-pickup-address-problem"] as const;

export default function ShopPickupAddressSection({ lockedNote = null }: { lockedNote?: string | null }) {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const current = useQuery({ queryKey: KEY, queryFn: fetchMyPickupAddress });
  // Q2146: Stripe refused this address for sales tax, so buyers cannot order until it is fixed. A failed read shows
  // nothing extra (the address form still works); the owner also got a notice when it happened.
  const refused = useQuery({ queryKey: PROBLEM_KEY, queryFn: fetchMyPickupAddressProblem });
  const [line1, setLine1] = useState("");
  const [line2, setLine2] = useState("");
  const [city, setCity] = useState("");
  const [zip, setZip] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (loaded || current.isLoading || current.isError) return;
    const a = current.data;
    if (a) {
      setLine1(a.line1);
      setLine2(a.line2 ?? "");
      setCity(a.city);
      setZip(a.postal_code);
    }
    setLoaded(true);
  }, [current.data, current.isLoading, current.isError, loaded]);

  // S2-041: an unsaved address is named before the main save leaves the page. SHO-039: compared trimmed, as the
  // server keeps it (it btrims each part), so a trailing space from autocomplete never reads as unsaved.
  const saved = current.data;
  useReportUnsaved(t("sed.pk.title"), loaded && (
    line1.trim() !== (saved?.line1 ?? "").trim() || line2.trim() !== (saved?.line2 ?? "").trim()
    || city.trim() !== (saved?.city ?? "").trim() || zip.trim() !== (saved?.postal_code ?? "").trim()
  ));
  // SHO-039: a success toast never shows (toastPolicy), so the section says it saved under its own button.
  const [savedNote, showSaved] = useSavedNote();
  const save = useMutation({
    mutationFn: async () => {
      const sent = { line1: line1.trim(), line2: line2.trim(), city: city.trim(), postal_code: zip.trim() };
      await saveMyPickupAddress(sent);
      return sent;
    },
    onSuccess: async (sent) => {
      // SHO-039: the form holds what was saved (trimmed).
      setLine1(sent.line1);
      setLine2(sent.line2);
      setCity(sent.city);
      setZip(sent.postal_code);
      qc.setQueryData<PickupAddress | null>(KEY, (old) => ({ state: old?.state ?? "LA", ...sent, line2: sent.line2 || null }));
      showSaved(t("shb.pickup.saved"));
      void qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: PROBLEM_KEY });
      try {
        await savePickupPoint();
      } catch (err) {
        // The address is saved; only the Helpr pickup point is missing (Helpr delivery stays off until it is found).
        toast.error(t("sed.pk.mapFailed", { reason: shopsErrorMessage(err) }));
      }
      // SHO-076: Stripe checks the address for sales tax now, not at the next buyer's order. Accepted: the red note
      // goes and the section says so; refused: the note stays (or shows). A failed check says nothing (the next order
      // checks it, as before).
      try {
        const ok = await checkPickupTax();
        if (ok === "limit") showSaved(t("sed.pk.taxLater"));
        else if (ok) showSaved(t("sed.pk.taxOk"));
      } catch {
        /* the order still checks it */
      }
      void qc.invalidateQueries({ queryKey: PROBLEM_KEY });
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (line1.trim().length < 3 || city.trim().length < 2) {
      setProblem(shopsErrorMessage("invalid_pickup_address"));
      return;
    }
    if (!isLouisianaZip5(zip.trim())) {
      setProblem(shopsErrorMessage("pickup_address_not_in_louisiana"));
      return;
    }
    setProblem(null);
    save.mutate();
  };

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4" aria-labelledby="shop-pickup-heading" data-testid="shop-pickup-address">
      <div className="space-y-1">
        <h2 id="shop-pickup-heading" className="text-base font-semibold">{t("sed.pk.title")}</h2>
        <p className="text-ds-13 text-muted-foreground">
          {t("sed.pk.help")}
        </p>
      </div>
      {current.isError ? (
        <ErrorState variant="inline" title={t("sed.pk.loadFailed")} body={shopsErrorMessage(current.error)} onRetry={() => void current.refetch()} />
      ) : current.isLoading ? (
        <div className="space-y-2" role="status" aria-label={t("sed.pk.loading")}>
          <Skeleton className="h-10 w-full rounded-xl" />
          <Skeleton className="h-10 w-full rounded-xl" />
        </div>
      ) : (
        <form className="space-y-3" onSubmit={onSubmit} noValidate>
          {!current.data && (
            <p className="text-ds-13 font-medium">{t("sed.pk.addFirst")}</p>
          )}
          {current.data && refused.data && (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-ds-13 text-destructive-ink" role="alert" data-testid="pickup-address-refused">
              {t("sed.pk.taxRefused")}
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="pickup-line1">{t("sed.pk.street")}</Label>
            <Input id="pickup-line1" autoComplete="address-line1" value={line1} maxLength={120} onChange={(e) => setLine1(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pickup-line2">{t("sed.pk.line2")}</Label>
            <Input id="pickup-line2" autoComplete="address-line2" value={line2} maxLength={120} onChange={(e) => setLine2(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_8rem]">
            <div className="space-y-1.5 min-w-0">
              <Label htmlFor="pickup-city">{t("sed.pk.city")}</Label>
              <Input id="pickup-city" autoComplete="address-level2" value={city} maxLength={60} onChange={(e) => setCity(e.target.value)} required />
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label htmlFor="pickup-zip">{t("sed.pk.zip")}</Label>
              <Input id="pickup-zip" autoComplete="postal-code" inputMode="numeric" value={zip} maxLength={5} onChange={(e) => setZip(e.target.value)} required />
            </div>
          </div>
          <p className="text-ds-11 text-muted-foreground">{t("sed.pk.state")}</p>
          {/* SHO-075: changing a saved address tells the buyers who can see it (20261216191900). */}
          {current.data && <p className="text-ds-11 text-muted-foreground" data-testid="shop-pickup-buyers-told">{t("sed.pk.buyersTold")}</p>}
          {problem && <p className="text-ds-13 text-destructive-ink" role="alert">{problem}</p>}
          <Button type="submit" className="w-full" variant="outline" disabled={save.isPending || !!lockedNote}>
            {save.isPending ? t("sed.saving") : current.data ? t("sed.pk.save") : t("sed.pk.add")}
          </Button>
          {lockedNote && <p className="text-ds-11 text-muted-foreground" data-testid="shop-pickup-locked">{lockedNote}</p>}
          {savedNote && <p role="status" className="text-ds-13 text-muted-foreground" data-testid="shop-pickup-saved">{savedNote}</p>}
        </form>
      )}
    </section>
  );
}
