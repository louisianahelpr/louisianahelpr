/**
 * The shop's own delivery offer (Shops delivery slice 1, migration 20261106180902; owner 11-05 answer 3). Its own
 * file and query so the dashboard keeps one loading gate, as ShopHandoverModePicker does.
 * Free, or a whole-dollar fee from $5 to $150, within 1 to 50 miles of the shop's pin. The server re-checks it.
 *
 * Helpr delivery (slice 3; shops_set_helpr_delivery, 20261106194913): the shop can also let a Helpr deliver, at
 * Declutter's price for the road miles (the buyer pays it). Needs the pickup address found on the map first.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { deliveryFeeProblem, DELIVERY_RADIUS_MAX_MILES, fetchDeliveryOffer, setDeliveryOffer, setHelprDelivery, shopHelprDeliveryWords, type DeliveryOffer } from "@/lib/shops/delivery";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { fetchMyPickupAddress } from "@/lib/shops/pickupAddress";
import { SettingBusy, SettingListBone, ShopSettingSaved, useSettingPick } from "./shopSettingsUi";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

export default function ShopDeliveryPicker({ shopId }: { shopId: string }) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const offer = useQuery({ queryKey: ["shops", "delivery-offer", shopId], queryFn: () => fetchDeliveryOffer(shopId) });
  const [delivers, setDelivers] = useState(false);
  const [fee, setFee] = useState("0");
  const [radius, setRadius] = useState("10");
  // SHO-088: what the owner changed here and has not saved yet. A refetch (the Helpr toggle's save invalidates the same
  // query) re-seeds only the fields left alone, so a picked "I deliver" and a typed price and miles are never wiped.
  const touched = useRef({ delivers: false, fee: false, radius: false });
  useEffect(() => {
    if (!offer.data) return;
    if (!touched.current.delivers) setDelivers(offer.data.delivers);
    if (!touched.current.fee) setFee(String(offer.data.fee_cents / 100));
    if (!touched.current.radius) setRadius(String(offer.data.radius_miles));
  }, [offer.data]);
  const save = useMutation({
    mutationFn: (o: DeliveryOffer) => setDeliveryOffer(o),
    // No success toast (the app-wide toast policy); the shared inline "Saved" line says it (Area 07 M5).
    onSuccess: () => {
      touched.current = { delivers: false, fee: false, radius: false };
      void qc.invalidateQueries({ queryKey: ["shops", "delivery-offer", shopId] });
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });

  // SHO-082: Helpr delivery needs the pickup address (on Edit my shop) found on the map. With none saved, "Offer it"
  // says so with a link instead of sending a call that can only be refused; with one saved that the map lookup
  // missed, the refusal says that instead of "save it first".
  const pickup = useQuery({ queryKey: ["shops", "my-pickup-address"], queryFn: fetchMyPickupAddress });
  // One gate for the section: the offer and the pickup address arrive in one paint.
  const sectionLoading = offer.isLoading || pickup.isLoading;
  const [helprNote, setHelprNote] = useState<"no_address" | "not_on_map" | null>(null);
  const helprServer = offer.data ? (offer.data.helpr_delivery === true ? "on" : "off") : undefined;
  const helprPick = useSettingPick<"on" | "off">(helprServer);
  const helpr = useMutation({
    mutationFn: (on: boolean) => setHelprDelivery(on),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["shops", "delivery-offer", shopId] });
    },
    onError: (err) => {
      helprPick.reset();
      if ((err as { message?: unknown })?.message === "pickup_point_missing") setHelprNote(pickup.data ? "not_on_map" : "no_address");
      else toast.error(shopsErrorMessage(err));
    },
  });
  const pickHelpr = (on: boolean) => {
    if ((on ? "on" : "off") === helprPick.shown || helpr.isPending) return;
    if (on && pickup.isSuccess && pickup.data === null) { setHelprNote("no_address"); return; }
    setHelprNote(null);
    helprPick.pick(on ? "on" : "off");
    helpr.mutate(on);
  };
  // SHO-093: Helpr delivery is on but the address has no map point, so buyers are not offered it until it is found.
  const waitingForMap = offer.data?.helpr_delivery === true && offer.data.helpr_ready === false && helprNote === null;

  const feeCents = Math.round(Number(fee) * 100);
  const miles = Number(radius);
  const feeProblem = fee.trim() === "" || !Number.isFinite(feeCents) ? t("shb.set.priceProblem") : deliveryFeeProblem(feeCents);
  const radiusProblem = Number.isInteger(miles) && miles >= 1 && miles <= DELIVERY_RADIUS_MAX_MILES ? null : t("shb.set.milesProblem", { max: DELIVERY_RADIUS_MAX_MILES });
  const canSave = !save.isPending && feeProblem === null && radiusProblem === null;
  // Area 07 M5: "Pickup only" is a radio card that saves on tap, like every other shop setting (same payload the old
  // Save sent with delivery off: the stored price and miles stay as they were). "I deliver" opens the price and miles;
  // those are typed, so they keep one button, shown only until what is typed matches what is saved.
  const pickDelivers = (on: boolean) => {
    touched.current.delivers = true;
    setDelivers(on);
    if (!on && offer.data?.delivers && !save.isPending) {
      save.mutate({ delivers: false, fee_cents: offer.data.fee_cents, radius_miles: offer.data.radius_miles });
    }
  };
  const unsaved = delivers && (!offer.data?.delivers || feeCents !== offer.data.fee_cents || miles !== offer.data.radius_miles);

  const deliverOptions = [
    { value: "pickup", label: t("shb.set.pickupOnly"), sub: t("shb.set.pickupOnlySub") },
    { value: "deliver", label: t("shb.set.iDeliver"), sub: t("shb.set.iDeliverSub") },
  ];
  const helprOptions = [
    { value: "off", label: t("shb.set.helprOff"), sub: t("shb.set.helprOffSub") },
    { value: "on", label: t("shb.set.helprOn"), sub: t("shb.set.helprOnSub") },
  ];
  const addressLink = <Link to="/shops/mine#pickup" className="link-standard tap-44 font-semibold">{t("shb.set.helprAddressLink")}</Link>;

  return (
    <section className="space-y-2" aria-labelledby="shop-delivery-offer">
      <h3 id="shop-delivery-offer" className="text-ds-13 font-semibold">{t("shb.set.deliveryTitle")}</h3>
      <p className="text-ds-11 text-muted-foreground">{t("shb.set.deliverySub")}</p>
      {sectionLoading ? (
        // SHO-087: the placeholder is the section's own two lists, invisible under one bone.
        <SettingListBone>
          <div className="space-y-3">
            <RadioCardList label={t("shb.set.deliverQ")} options={deliverOptions} value="" onChange={() => {}} />
            <div className="space-y-2 border-t border-border pt-3">
              <p className="text-ds-13 font-semibold">{t("shb.set.helprTitle")}</p>
              <p className="text-ds-11">{t("shb.set.helprSub", shopHelprDeliveryWords())}</p>
              <RadioCardList label={t("shb.set.helprTitle")} options={helprOptions} value="" onChange={() => {}} />
            </div>
          </div>
        </SettingListBone>
      ) : offer.isError ? (
        <ErrorState variant="inline" title={t("shb.set.loadFailed")} body={shopsErrorMessage(offer.error)} onRetry={() => void offer.refetch()} />
      ) : (
        <div className="space-y-3">
          <RadioCardList
            label={t("shb.set.deliverQ")}
            options={deliverOptions}
            value={delivers ? "deliver" : "pickup"}
            onChange={(v) => pickDelivers(v === "deliver")}
          />
          {delivers ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="shop-delivery-price">{t("shb.set.price")}</Label>
                <Input id="shop-delivery-price" inputMode="numeric" value={fee} onChange={(e) => { touched.current.fee = true; setFee(e.target.value); }}
                  aria-invalid={feeProblem !== null} aria-describedby="shop-delivery-price-help" />
                <p id="shop-delivery-price-help" className="text-ds-11 text-muted-foreground">{feeProblem ?? t("shb.set.priceHelp")}</p>
              </div>
              <div className="space-y-1">
                <Label htmlFor="shop-delivery-radius">{t("shb.set.miles")}</Label>
                <Input id="shop-delivery-radius" inputMode="numeric" value={radius} onChange={(e) => { touched.current.radius = true; setRadius(e.target.value); }}
                  aria-invalid={radiusProblem !== null} aria-describedby="shop-delivery-radius-help" />
                <p id="shop-delivery-radius-help" className="text-ds-11 text-muted-foreground">{radiusProblem ?? t("shb.set.milesHelp")}</p>
              </div>
            </div>
          ) : null}
          {unsaved ? (
            <Button type="button" variant="outline" disabled={!canSave} data-testid="shop-delivery-save"
              onClick={() => save.mutate({ delivers: true, fee_cents: feeCents, radius_miles: miles })}>
              {save.isPending ? t("shb.set.saving") : t("shb.set.saveDelivery")}
            </Button>
          ) : null}
          <ShopSettingSaved show={save.isSuccess && !unsaved} />
          <div className="space-y-2 border-t border-border pt-3" data-testid="shop-helpr-delivery">
            <p className="text-ds-13 font-semibold">{t("shb.set.helprTitle")}</p>
            <p className="text-ds-11 text-muted-foreground">{t("shb.set.helprSub", shopHelprDeliveryWords())}</p>
            {helprNote && (
              <p className="text-ds-11" role="note" data-testid="shop-helpr-address-note">
                {t(helprNote === "no_address" ? "shb.set.helprNeedsAddress" : "shb.set.helprNotOnMap")} {addressLink}
              </p>
            )}
            <SettingBusy busy={helpr.isPending}>
              <RadioCardList
                label={t("shb.set.helprTitle")}
                options={helprOptions}
                value={helprPick.shown}
                onChange={(v) => pickHelpr(v === "on")}
              />
            </SettingBusy>
            {waitingForMap && (
              <p className="text-ds-11" role="note" data-testid="shop-helpr-waiting-map">
                {t("shb.set.helprWaitingMap")} {addressLink}
              </p>
            )}
            <ShopSettingSaved show={helpr.isSuccess && helprPick.landed} />
          </div>
        </div>
      )}
    </section>
  );
}
