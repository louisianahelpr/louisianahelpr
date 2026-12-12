/**
 * "Your vehicle" on Deliver (moved out of DeclutterDeliveryViews.tsx, audit DD D1, so that file stays under the
 * 600-line limit). Behaviour unchanged.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { PhotoPickButton } from "@/components/ui/PhotoPickButton";
import { ErrorState } from "@/components/ui/ErrorState";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { DELIVERY_PRICE_CENTS, helprTakeHomeCents } from "@/lib/declutter/delivery";
import { formatPrice } from "@/lib/declutter/formatPrice";
import { fetchMyVehicle, saveVehicle, uploadVehiclePhoto } from "@/lib/helprTasks/api";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";


/**
 * Row 41: "I have a car" (every delivery needs one, owner 2026-10-28, Q2452), "I have a truck"
 * (+ "I can bring a second person") with a vehicle photo. A truck is a car.
 */
export function VehicleForm({ userId }: { userId: string }) {
  // Audit 11-30 #41: every line in the member's language (enDeclSell ddv.v.*).
  const { t } = useLanguage();
  const qc = useQueryClient();
  const vehicle = useQuery({ queryKey: ["helpr-tasks", "vehicle", userId], queryFn: () => fetchMyVehicle(userId) });
  const [car, setCar] = useState<boolean | null>(null);
  const [truck, setTruck] = useState<boolean | null>(null);
  const [second, setSecond] = useState<boolean | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const hasTruck = truck ?? vehicle.data?.has_truck ?? false;
  const hasCar = hasTruck || (car ?? vehicle.data?.has_car ?? false);
  const twoPeople = hasTruck && (second ?? vehicle.data?.second_person ?? false);
  // Q2584 (Auditor 1, audit 1102a): Save was a live primary with nothing ticked or changed, while Declutter settings
  // greys its Save until something changes. It is pressable only when what is shown differs from what is saved.
  const savedTruck = vehicle.data?.has_truck ?? false;
  const savedCar = savedTruck || (vehicle.data?.has_car ?? false);
  const savedTwo = savedTruck && (vehicle.data?.second_person ?? false);
  const changed = hasCar !== savedCar || hasTruck !== savedTruck || twoPeople !== savedTwo || photo !== null;
  const needsTruckPhoto = hasTruck && !photo && !vehicle.data?.photo_path;
  // F129 (UI audit 11-09): a greyed Save said nothing about why. Nothing ticked yet, or a truck with no photo, says so.
  const saveHint = vehicle.isLoading ? null : !hasCar && !savedCar ? t("ddv.v.hintTick") : needsTruckPhoto ? t("ddv.v.hintPhoto") : null;
  const save = useMutation({
    mutationFn: async () => {
      const path = hasTruck ? (photo ? await uploadVehiclePhoto(userId, photo) : vehicle.data?.photo_path ?? null) : null;
      await saveVehicle(hasCar, hasTruck, twoPeople, path);
    },
    onSuccess: () => {
      setPhoto(null);
      void qc.invalidateQueries({ queryKey: ["helpr-tasks"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (vehicle.isError) {
    return <ErrorState variant="inline" title={t("ddv.v.loadErr")} body={declutterErrorMessage(vehicle.error)} onRetry={() => void vehicle.refetch()} />;
  }
  const photoId = `helpr-vehicle-photo-${userId}`;
  return (
    <section id="your-vehicle" className="scroll-mt-20 rounded-2xl border border-border bg-card p-4 space-y-2" aria-label={t("ddv.v.title")}>
      <h2 className="text-base font-semibold">{t("ddv.v.title")}</h2>
      {/* Deep audit #38: say what THIS Helpr can take, never "need a truck" to someone whose truck is saved. */}
      <p className="text-ds-13 text-muted-foreground" data-vehicle-reach="">
        {hasTruck && twoPeople
          ? t("ddv.v.reachAll")
          : hasTruck
            ? t("ddv.v.reachTruck")
            : t("ddv.v.reachNone")}
      </p>
      {/* The shared Checkbox (lead 2026-10-28: the raw box rendered as an empty square); the label is the 44px tap target. */}
      <div className="flex items-center gap-3 min-h-11">
        <Checkbox id={`helpr-car-${userId}`} checked={hasCar} disabled={hasTruck} aria-describedby={hasTruck ? `helpr-car-why-${userId}` : undefined} onCheckedChange={(v) => { save.reset(); setCar(v === true); }} />
        <label htmlFor={`helpr-car-${userId}`} className="flex min-h-11 flex-1 items-center text-ds-13">{t("ddv.v.car")}</label>
      </div>
      {/* FTU-1277 (fix queue 12-03 Q3-43): the car box is ticked and locked while the truck is ticked; this says why. */}
      {hasTruck && <p id={`helpr-car-why-${userId}`} className="-mt-1 pl-8 text-ds-13 text-muted-foreground" data-vehicle-truck-is-car="">{t("ddv.v.truckIsCar")}</p>}
      <div className="flex items-center gap-3 min-h-11">
        <Checkbox id={`helpr-truck-${userId}`} checked={hasTruck} onCheckedChange={(v) => { save.reset(); setTruck(v === true); }} />
        <label htmlFor={`helpr-truck-${userId}`} className="flex min-h-11 flex-1 items-center text-ds-13">{t("ddv.v.truck")}</label>
      </div>
      {hasTruck && (
        <>
          <div className="flex items-center gap-3 min-h-11">
            <Checkbox id={`helpr-second-${userId}`} checked={twoPeople} onCheckedChange={(v) => { save.reset(); setSecond(v === true); }} />
            <label htmlFor={`helpr-second-${userId}`} className="flex min-h-11 flex-1 items-center text-ds-13">{t("ddv.v.second", { pay: formatPrice(helprTakeHomeCents(DELIVERY_PRICE_CENTS.xl)) })}</label>
          </div>
          <label htmlFor={photoId} className="block text-ds-11 font-medium">
            {vehicle.data?.photo_path ? t("ddv.v.photoSaved") : t("ddv.v.photo")}
          </label>
          {/* FTU-1277: why the photo, and who sees it (the helpr-tasks bucket: the Helpr's own vehicle folder, and admins). */}
          <p className="text-ds-13 text-muted-foreground" data-vehicle-photo-why="">{t("ddv.v.photoWhy")}</p>
          <PhotoPickButton id={photoId} picked={photo} onPick={setPhoto} />
        </>
      )}
      <Button type="button" variant="primary" size="sm" className="text-ds-13 font-semibold"
        aria-describedby={saveHint ? `helpr-vehicle-hint-${userId}` : undefined}
        disabled={save.isPending || vehicle.isLoading || !changed || needsTruckPhoto} onClick={() => save.mutate()}>
        {save.isPending ? t("ddv.v.saving") : t("ddv.v.save")}
      </Button>
      {saveHint && <p id={`helpr-vehicle-hint-${userId}`} className="text-ds-13 text-muted-foreground" data-vehicle-save-hint="">{saveHint}</p>}
      {/* Audit 1c D3-8: a plain success toast renders nothing (toastPolicy), so "Saved." never showed. */}
      {save.isSuccess && <p className="text-ds-13 font-medium" role="status">{t("ddv.v.saved")}</p>}
    </section>
  );
}
