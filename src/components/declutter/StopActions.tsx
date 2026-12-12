/** "Picked up" / "Left at the door" for one stop of My route (the list and the map's current stop). */
import { useNow } from "@/hooks/useNow";
import { useId, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { RouteStop } from "@/lib/helprTasks/api";
import { fetchTaskView, reportPickupNoShow, uploadTaskPhoto } from "@/lib/helprTasks/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { currentPosition } from "@/lib/declutter/position";
import { useTaskSteps } from "./useTaskSteps";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { PhotoPickButton } from "@/components/ui/PhotoPickButton";
import { HelprCantFinish } from "./DeliveryCantFinish";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";

// FTU-0836: the stop's words come from enDeclSell (ddv.stop.*, Spanish in esDeclSell), and times read in Central
// time like every other order time (orderWhen), not the device's zone.

/** helpr_task_picked_up's window (20261030012018): from 30 minutes before the booked pickup. */
const PICKUP_OPENS_MIN_BEFORE = 30;
/** helpr_task_pickup_no_show's: from 15 minutes after the booked pickup. */
const SELLER_AWAY_MIN_AFTER = 15;

/** When "Picked up" opens for a booked pickup, or null if it is open now. */
function pickupOpensAt(slotStart: string | null | undefined, now = Date.now()): string | null {
  if (!slotStart) return null;
  const opens = new Date(slotStart).getTime() - PICKUP_OPENS_MIN_BEFORE * 60_000;
  return now < opens ? new Date(opens).toISOString() : null;
}

/** "You can mark it picked up from Sat, Oct 31, 8:30 AM, or once the seller taps Handed over." */
function PickupWindowNote({ opensAt }: { opensAt: string }) {
  return (
    <p className="text-ds-13 text-muted-foreground" data-pickup-opens="">
      {t("ddv.stop.opensAt", { when: orderWhen(opensAt) })}
    </p>
  );
}

/**
 * "The seller wasn't there" (helpr_task_pickup_no_show): from 15 minutes after the booked pickup, a photo of the
 * door taken at the pickup address, asked in the app. Shared by the delivery card and My route's pickup stop
 * (audit 1c #4: the route stop never offered it).
 */
function SellerAwayStep({ taskId, userId, slotStart, label, onReported, shop = false }: {
  taskId: string;
  userId: string;
  slotStart: string | null;
  label?: string;
  /** SHO-288: a shop delivery's pickup is a shop, so the words say "the shop". */
  shop?: boolean;
  onReported: (msg: string) => void;
}) {
  const id = useId();
  const now = useNow();
  const [file, setFile] = useState<File | null>(null);
  // FTUD-117: a second "Take a photo" sat right under "Picked up"; this one now waits behind a quiet link.
  const [asked, setAsked] = useState(false);
  const uploaded = useRef<{ file: File; path: string } | null>(null);
  const report = useMutation({
    mutationFn: async (f: File) => {
      // Location first (a refusal uploads nothing), then the photo once per file.
      const where = await currentPosition();
      if (uploaded.current?.file !== f) uploaded.current = { file: f, path: await uploadTaskPhoto(userId, taskId, f) };
      await reportPickupNoShow(taskId, uploaded.current.path, where);
    },
    onSettled: () => setFile(null),
    onSuccess: () => onReported(t("ddv.stop.reported")),
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (!slotStart) return null;
  const awayFrom = new Date(slotStart).getTime() + SELLER_AWAY_MIN_AFTER * 60_000;
  if (now < awayFrom) {
    // FTU-1289: once the pickup is near, say what to do if nobody answers, before the report itself opens.
    if (now < new Date(slotStart).getTime() - PICKUP_OPENS_MIN_BEFORE * 60_000) return null;
    return <p className="text-ds-13 text-muted-foreground" data-seller-away-wait="">{t("ddv.stop.awayWait", { when: orderWhen(new Date(awayFrom).toISOString()) })}</p>;
  }
  if (!asked) {
    return (
      <Button type="button" variant="link" size="sm" className="px-0 text-ds-13 font-semibold underline decoration-current text-[color:inherit]"
        onClick={() => setAsked(true)} data-seller-away-link="">
        {t(shop ? "ddv.stop.awayLinkShop" : "ddv.stop.awayLink")}{label ? <span className="sr-only"> ({label})</span> : null}
      </Button>
    );
  }
  return (
    <>
      <p className="text-ds-13 text-muted-foreground" data-seller-away-porch="">{t("ddv.stop.awayPorch")}</p>
      <label htmlFor={`${id}-away`} className="block text-ds-11 font-medium">
        {t(shop ? "ddv.stop.awayLabelShop" : "ddv.stop.awayLabel")}{label ? <span className="sr-only"> ({label})</span> : null}
      </label>
      <PhotoPickButton id={`${id}-away`} disabled={report.isPending} onPick={setFile} />
      <ConfirmSheet open={file !== null} title={t(shop ? "ddv.stop.awayQShop" : "ddv.stop.awayQ")} confirmLabel={t("ddv.stop.reportIt")} pending={report.isPending}
        onConfirm={() => { if (file) report.mutate(file); }} onClose={() => setFile(null)} testId="delivery-seller-away">
        {t("ddv.stop.awayBody")}
      </ConfirmSheet>
    </>
  );
}

/** What the Helpr does at a stop: the "Picked up" photo, or the drop-off photo and "Left at the door". */
export function StopActions({ stop, userId }: { stop: RouteStop; userId: string }) {
  useLanguage();
  const [dropPhoto, setDropPhoto] = useState<File | null>(null);
  // BUY-40: "Picked up" fired the moment a photo was chosen. Like the drop-off, the photo is picked (shown, can be
  // retaken), then sent with its own button.
  const [pickPhoto, setPickPhoto] = useState<File | null>(null);
  // BUY-36: reported as can't finish: the drop-off waits (the server refuses it: delivery_on_hold), except the one retry.
  const view = useQuery({ queryKey: ["helpr-tasks", "view", stop.task_id], queryFn: () => fetchTaskView(stop.task_id), enabled: stop.kind === "pickup" || stop.status === "picked_up", meta: { persist: false } });
  // DEC-196: handed over to this Helpr, Picked up goes through with location off (the server logs "no location").
  const handedOver = !!stop.handed_over_at || !!view.data?.handed_over_at;
  const { pickedUp, delivered, done } = useTaskSteps(stop.task_id, userId, () => setDropPhoto(null), handedOver);
  const id = useId();
  const now = useNow();
  const onHold = !!view.data?.stuck_stage && view.data.stuck_stage !== "retrying";
  if (stop.kind === "pickup") {
    // Audit 1c #1: Picked up opens 30 minutes before the pickup, or at once after the seller's "Handed over". Only a server
    // that says "not handed over" (null) can close the button; before that migration the server's own refusal answers.
    const opensAt = stop.handed_over_at ? null : pickupOpensAt(stop.slot_start, now);
    return (
      <div className="space-y-1">
        <label htmlFor={`${id}-pick`} className="block text-ds-13 font-semibold">{t("ddv.stop.pickLabel")}<span className="sr-only"> ({t("ddv.stop.which", { title: stop.title, n: stop.seq })})</span></label>
        {opensAt && <PickupWindowNote opensAt={opensAt} />}
        <PhotoPickButton id={`${id}-pick`} picked={pickPhoto} disabled={pickedUp.isPending || (opensAt !== null && stop.handed_over_at === null)} onPick={setPickPhoto} />
        {/* FTU-1289: the same pattern as the drop-off: the button is always there, on once a photo is picked. */}
        <Button type="button" variant="primary" size="sm" className="text-ds-13 font-semibold" disabled={pickedUp.isPending || !pickPhoto} onClick={() => { if (pickPhoto) pickedUp.mutate(pickPhoto); }}>
          {t("ddv.stop.pickedUp")}
        </Button>
        {/* SHO-288: the route stop has no source kind; the task view (enabled above for pickups, shared with the task card's
            cache) says whether it is a shop. */}
        <SellerAwayStep taskId={stop.task_id} userId={userId} slotStart={stop.slot_start} label={t("ddv.stop.which", { title: stop.title, n: stop.seq })} onReported={done} shop={view.data?.source_kind === "shop_delivery"} />
      </div>
    );
  }
  // FTU-1264: a "Take back" stop (helpr_my_route kind 'return') is the can't-finish return, never a drop-off photo.
  if (stop.kind === "return") return <HelprCantFinish taskId={stop.task_id} userId={userId} />;
  if (stop.status !== "picked_up") return <p className="text-ds-13 text-muted-foreground">{t("ddv.stop.pickFirst")}</p>;
  if (onHold) return <HelprCantFinish taskId={stop.task_id} userId={userId} />;
  return (
    <div className="space-y-2">
      {/* Deep audit #41: on a route every stop had the same label; the hidden words tell a screen reader which stop. */}
      <label htmlFor={`${id}-drop`} className="block text-ds-13 font-semibold">{t("ddv.stop.dropLabel")}<span className="sr-only"> ({t("ddv.stop.which", { title: stop.title, n: stop.seq })})</span></label>
      <PhotoPickButton id={`${id}-drop`} picked={dropPhoto} onPick={setDropPhoto} />
      <Button type="button" variant="primary" size="sm" className="text-ds-13 font-semibold" disabled={delivered.isPending || !dropPhoto} onClick={() => delivered.mutate(dropPhoto)}>
        {t("ddv.stop.leftAtDoor")}
      </Button>
      <HelprCantFinish taskId={stop.task_id} userId={userId} />
    </div>
  );
}
