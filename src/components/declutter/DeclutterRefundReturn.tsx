/**
 * Declutter returns (migration 20261030071818_declutter_returns.sql): the way a full-refund item goes back to the seller, inside the
 * refund panel (DeclutterRefundRequest.tsx) and nowhere else (src/test/declutterReturns.test.ts). Owner 2026-10-29:
 * only the two free ways, no paid Helpr trip. Every rule is the server's; this only shows them and sends choices.
 */
import { lazy, Suspense, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuthReady } from "@/hooks/useAuthReady";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hapticLight } from "@/lib/haptics";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { useExactAddressPoint } from "./useExactAddressPoint";
import { meetupMapUrl } from "@/lib/declutter/meetup";
import { currentPosition } from "@/lib/declutter/position";
import type { RefundRequestView } from "@/lib/declutter/refundRequests";
import {
  returnDayChoices,
  returnDayWords,
  returnDroppedOff,
  setReturnAddress,
  uploadReturnPhoto,
  type ReturnWay,
} from "@/lib/declutter/refundReturns";
import { NativeSelect } from "@/components/ui/select";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { t } from "@/lib/i18n/language";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { ReturnDropPhotoSheet } from "./DeclutterReturnDropSheet";

const ConfirmPickupSpot = lazy(() => import("./ConfirmPickupSpot").then((m) => ({ default: m.ConfirmPickupSpot })));
import "@/lib/i18n/enDeclPanels";
import "@/lib/i18n/enDeclRefund";

const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-15";

/**
 * "the seller" at the start of a sentence. Audit BUY-32: the panels were handed an already capitalised `who`, so the
 * middle of a sentence read "Bring the item back to The seller's pickup address". `who` stays as it reads mid-sentence;
 * only a sentence's first word goes through this.
 */
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** DEC-253: today's Louisiana date (YYYY-MM-DD), the calendar the seller's return day is picked in. */
export const louisianaToday = (now: Date = new Date()) => returnDayChoices(now)[0] ?? "";

// FTU-0832: Central (orderWhen), like the rest of the order card.
const at = orderWhen;

/** The seller's pick, kept in the answer form until "Send answer". */
export interface ReturnPick {
  way: ReturnWay;
  day: string;
  /** A collect time from a datetime-local box ("2026-10-30T15:00"), or "". */
  local: string;
}

export function emptyReturnPick(canDropOff = true): ReturnPick {
  return { way: canDropOff ? "drop_off" : "collect", day: returnDayChoices()[0] ?? "", local: "" };
}

/** What the RPC takes: a drop-off sends its day; a collect sends its time. Null when the pick isn't complete. */
export function returnPickArgs(p: ReturnPick): { day: string | null; atIso: string | null } | null {
  if (p.way === "drop_off") return p.day ? { day: p.day, atIso: null } : null;
  const t = p.local ? new Date(p.local) : null;
  return t && !Number.isNaN(t.getTime()) && !collectOutOfRange(p.local) ? { day: null, atIso: t.toISOString() } : null;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const localInput = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
/** DEC-272: the collect time is from now to 7 days out, as local datetime-local strings. */
export function collectWindow(now: Date = new Date()): { min: string; max: string } {
  return { min: localInput(now), max: localInput(new Date(now.getTime() + 7 * 86_400_000)) };
}
export function collectOutOfRange(local: string, now: Date = new Date()): boolean {
  if (!local) return false;
  const w = collectWindow(now);
  return local < w.min || local > w.max;
}

/** The seller picks how the item comes back (shown under "Refund in full"). */
export function DeclutterReturnWayPicker({ id, who, canDropOff, value, onChange }: {
  id: string;
  who: string;
  /** BUY-23: off on a meeting-spot, delivered or shipped sale: the seller's address stays private there. */
  canDropOff: boolean;
  value: ReturnPick;
  onChange: (p: ReturnPick) => void;
}) {
  const days = returnDayChoices();
  return (
    <fieldset className="space-y-2" data-return-way="">
      <legend className="text-ds-11 font-medium">{t(canDropOff ? "drt.legendBoth" : "drt.legendOne")}</legend>
      {/* The app's one "pick one" list (D2-15), not browser radios. */}
      <RadioCardList
        label={t("drt.how")}
        required
        options={[
          ...(canDropOff ? [{ value: "drop_off", label: t("drt.bringsBack", { who: cap(who) }), sub: t("drt.bringsSub") }] : []),
          { value: "collect", label: t("drt.illPick"), sub: t("drt.illPickSub", { who }) },
        ]}
        value={value.way}
        onChange={(w, via) => { if (via === "click") hapticLight(); onChange({ ...value, way: w as ReturnWay }); }}
      />
      {value.way === "drop_off" ? (
        <div>
          <label htmlFor={`${id}-day`} className="block text-ds-11 font-medium">{t("drt.fromDay")}</label>
          <NativeSelect id={`${id}-day`} value={value.day} onChange={(e) => onChange({ ...value, day: e.target.value })}>
            {days.map((d) => <option key={d} value={d}>{returnDayWords(d)}</option>)}
          </NativeSelect>
        </div>
      ) : (
        <div>
          <label htmlFor={`${id}-at`} className="block text-ds-11 font-medium">{t("drt.whenCome")}</label>
          <Input id={`${id}-at`} type="datetime-local" className={`${input} min-w-0`} value={value.local} {...collectWindow()} onChange={(e) => onChange({ ...value, local: e.target.value })} />
          {collectOutOfRange(value.local) && <p className="text-ds-12 text-destructive-ink" role="alert" data-collect-range="">{t("drt.pickInWeek")}</p>}
        </div>
      )}
    </fieldset>
  );
}

function useRefreshRefund(orderId: string) {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ["declutter", "refund-request", orderId] });
}

/** The buyer, while the item is coming back: what to do for the way the seller picked. */
export function DeclutterReturnBuyer({ v, who }: { v: RefundRequestView; who: string }) {
  const r = v.request;
  const { user } = useAuthReady();
  const refresh = useRefreshRefund(v.order_id);
  const [address, setAddress] = useState("");
  // FTU-0818: the drop-off photo waits in a preview sheet until the buyer sends it.
  const [shot, setShot] = useState<File | null>(null);
  const place = useExactAddressPoint("address_not_found");
  const drop = useMutation({
    mutationFn: async (file: File) => {
      if (!r || !user) throw new Error("not_authenticated");
      const where = await currentPosition();
      const path = await uploadReturnPhoto(user.id, v.order_id, file);
      return returnDroppedOff(r.id, path, where);
    },
    onSuccess: () => { setShot(null); toast(t("drt.droppedToast", { who: cap(who) })); refresh(); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const addr = useMutation({
    mutationFn: async () => {
      if (!r) throw new Error("refund_not_found");
      // No distance check reads this point; it is only the seller's map link, so a refund never waits on the house.
      const g = await place.locate(address, { allowApproximate: true });
      await setReturnAddress(r.id, address.trim(), { lat: g.lat, lng: g.lng });
      return { approximate: g.approximate === true };
    },
    onSuccess: ({ approximate }) => {
      toast(approximate
        ? t("drt.savedApprox", { who: cap(who) })
        : t("drt.saved", { who: cap(who) }));
      setAddress("");
      refresh();
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (!r || r.status !== "returning" || !r.return_way) return null;
  if (r.return_way === "drop_off") {
    if (r.return_dropped_off_at) {
      return <p className="text-ds-13" data-return-dropped="">{t("drt.youDropped", { when: at(r.return_dropped_off_at), who })}</p>;
    }
    const fileId = `dcl-return-${v.order_id}`;
    // DEC-253: declutter_return_dropped_off refuses a photo before the seller's day (before_return_day), so the button
    // waits for that Louisiana date instead of opening the camera, asking for location and uploading first.
    const early = !!r.return_day && r.return_day > louisianaToday();
    return (
      <div className="space-y-2" data-return-drop-off="">
        <p className="text-ds-13">{r.return_day ? t("drt.bringToDay", { who, day: returnDayWords(r.return_day) }) : t("drt.bringTo", { who })}</p>
        {r.drop_off_address && <p className="text-ds-13" data-return-drop-address="">{t("drt.address")} <span className="font-medium">{r.drop_off_address}</span></p>}
        {early
          ? <p className="text-ds-12 text-muted-foreground" data-return-drop-from="">{t("drt.dropFrom", { day: returnDayWords(r.return_day as string), who })}</p>
          : <p className="text-ds-12 text-muted-foreground" data-return-drop-where="">{t("drt.dropWhere", { who })}</p>}
        <label htmlFor={fileId} className="sr-only">{t("drt.photoLabel")}</label>
        <HiddenFileInput id={fileId} accept="image/*" capture="environment" tabIndex={-1} disabled={drop.isPending || early}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) setShot(f); e.target.value = ""; }} />
        <Button type="button" variant="primary" size="sm" className="text-ds-13 font-semibold" disabled={drop.isPending || early} onClick={() => document.getElementById(fileId)?.click()}>
          {drop.isPending ? t("drt.saving") : t("drt.takePhoto")}
        </Button>
        <ReturnDropPhotoSheet file={shot} who={who} pending={drop.isPending}
          onSend={(f) => drop.mutate(f)} onRetake={() => document.getElementById(fileId)?.click()} onClose={() => setShot(null)} />
      </div>
    );
  }
  const addrId = `dcl-return-addr-${v.order_id}`;
  return (
    <div className="space-y-2" data-return-collect="">
      <p className="text-ds-13">{r.return_at ? t("drt.willComeAt", { who: cap(who), when: at(r.return_at) }) : t("drt.willCome", { who: cap(who) })}</p>
      {r.return_address ? (
        <p className="text-ds-13">{t("drt.pickupAddr")} <span className="font-medium">{r.return_address}</span></p>
      ) : (
        <>
          <label htmlFor={addrId} className="block text-ds-11 font-medium">{t("drt.wherePick")}</label>
          <Input id={addrId} className={input} autoComplete="street-address" maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} />
          {/* DEC-254: a dark Send the address says why. */}
          {address.trim().length < 5 && <p className="text-ds-12 text-muted-foreground" data-return-addr-why="">{t("drr.fullAddress")}</p>}
          <Button type="button" variant="primary" size="sm" className="text-ds-13 font-semibold" disabled={addr.isPending || address.trim().length < 5} onClick={() => addr.mutate()}>
            {addr.isPending ? t("drt.saving") : t("drt.sendAddr")}
          </Button>
        </>
      )}
    </div>
  );
}

/** The seller, while the item is coming back: the way, the buyer's address for a collect, the drop-off. */
export function DeclutterReturnSellerInfo({ v, who }: { v: RefundRequestView; who: string }) {
  const r = v.request;
  if (!r || r.status !== "returning" || !r.return_way) return null;
  if (r.return_way === "drop_off") {
    return r.return_dropped_off_at
      ? <p className="text-ds-13" data-return-dropped="">{t("drt.sellerDropped", { who: cap(who), when: at(r.return_dropped_off_at) })}</p>
      : (
        <>
          <p className="text-ds-13" data-return-drop-off="">{r.return_day ? t("drt.sellerBringsDay", { who: cap(who), day: returnDayWords(r.return_day) }) : t("drt.sellerBrings", { who: cap(who) })}</p>
          {/* FTU-0850: a spot never confirmed can't be checked against the buyer's return photo. */}
          <Suspense fallback={null}><ConfirmPickupSpot orderId={v.order_id} quiet returning /></Suspense>
        </>
      );
  }
  return (
    <div className="space-y-1" data-return-collect="">
      <p className="text-ds-13">{r.return_at ? t("drt.youPickAt", { when: at(r.return_at) }) : t("drt.youPick")}</p>
      {r.return_address && r.return_lat != null && r.return_lng != null ? (
        <p className="text-ds-13">
          {t("drt.at")} <span className="font-medium">{r.return_address}</span>.{" "}
          <a className="underline" href={meetupMapUrl({ spot_lat: r.return_lat, spot_lng: r.return_lng, spot_name: r.return_address })} target="_blank" rel="noreferrer">
            {t("drt.directions")}
          </a>
        </p>
      ) : (
        <p className="text-ds-12 text-muted-foreground">{t("drt.waitAddr", { who })}</p>
      )}
    </div>
  );
}

/** The seller's optional photo with "I got it back". */
export function DeclutterReturnPhotoPick({ orderId, file, onFile }: { orderId: string; file: File | null; onFile: (f: File | null) => void }) {
  const fileId = `dcl-return-back-${orderId}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={fileId} className="sr-only">{t("drt.backPhotoLabel")}</label>
      <HiddenFileInput id={fileId} accept="image/*" capture="environment" tabIndex={-1}
        onChange={(e) => { onFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
      <Button type="button" variant="outline" size="sm" className="text-ds-13 font-semibold" onClick={() => document.getElementById(fileId)?.click()}>
        {file ? t("drt.retake") : t("drt.addPhotoOpt")}
      </Button>
      {file && <span className="text-ds-12 text-muted-foreground">{t("drt.photoReady")}</span>}
    </div>
  );
}

/** Upload the seller's optional photo (null when none). */
export async function sellerReturnPhotoPath(userId: string | undefined, orderId: string, file: File | null): Promise<string | null> {
  if (!file) return null;
  if (!userId) throw new Error("not_authenticated");
  return uploadReturnPhoto(userId, orderId, file);
}
