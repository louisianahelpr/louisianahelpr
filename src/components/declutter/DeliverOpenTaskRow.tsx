/**
 * The Deliver tab's open-delivery card (OpenTaskRow) and the pickup time kept across the ID check (FTU-0754), split out
 * of DeclutterDeliveryViews to keep it under the component size threshold.
 */
import { Button } from "@/components/ui/button";
import { useCallback, useEffect, useState } from "react";
import { RouteSuggestions } from "./RouteSuggestions";
import { FallbackImg } from "./FallbackImg";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { categoryIcon } from "@/lib/declutter/categoryIcons";
import { useDeliverPayoutOffer } from "./DeliverPayoutPrompt";
import { TaskPickupTime } from "./DeclutterPickupWindows";
import { invalidateTasks } from "./useTaskSteps";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { offerPushAfterAction } from "@/hooks/useNotificationPermissionPrompt";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice } from "@/lib/declutter/distance";
import { photoPublicUrl } from "@/lib/declutter/api";
import { squarePhotoUrl, THUMB_PHOTO_PX } from "@/lib/declutter/photoSizes";
import { t as tl, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclDeliver";
import "@/lib/i18n/enDeliverId";
import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";
import { identityView, useMyIdentityProfile } from "@/lib/identityCheck";
import { useDeliverFirstPayFee } from "@/lib/helprTasks/deliverFirstPay";
import { firstDeliveryPay } from "@/lib/declutter/firstDeliveryPay";
import { acceptTask, idSheetOpened, type OpenTask, type TaskSize } from "@/lib/helprTasks/api";

const SIZE_KEYS = { small: "ddw.size.small", large: "ddw.size.large", xl: "ddw.size.xl" } as const;

/** FTU-0990: the size words in the member's language (read at render, so a language switch re-reads them). */
export function sizeWords(size: TaskSize): string {
  return tl(SIZE_KEYS[size]);
}

const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * One open delivery a Helpr can take (board 50, spec §9.14): what it is, the
 * pickup -> drop-off route as AREAS only, what is being carried, the take-home
 * after the Helpr fee, then a pickup time inside the seller's times and
 * "Accept delivery". Every figure is the task row's (helpr_tasks_open_near).
 */
export function OpenTaskRow({ t, blocked = false }: { t: OpenTask; blocked?: boolean }) {
  const qc = useQueryClient();
  useLanguage();
  const { user } = useCurrentUser();
  // Q2416 (owner 2026-10-27): taking a delivery needs no payout account; right after it, a Helpr
  // without one is asked to set it up, the same prompt as a hired Helpr (pay held until then).
  // FTU-1271: the prompt is the Deliver tab's (DeliverPayoutPromptHost), so it outlives this row.
  const hiredPayout = useDeliverPayoutOffer();
  // The seller's pickup times as day + time chips (TaskPickupTime, 20261028232930).
  // FTU-0754: a time picked before the ID sheet comes back after it (the web leaves for Stripe and reloads).
  const [restored] = useState(() => readPendingPick(t.task_id));
  const [chosen, setChosen] = useState<string | null>(restored);
  // FTU-1272: the chips fold behind one button, and their reads start only when it is opened.
  const [picking, setPicking] = useState(restored !== null);
  const [showWay, setShowWay] = useState(false);
  const [showPayRules, setShowPayRules] = useState(false);
  const [taken, setTaken] = useState(false);
  // DEC-200: the first delivery payout loses the one-time setup fee; no figure until that is known (QuotePriceStepper).
  const { feeCents, feeKnown } = useDeliverFirstPayFee();
  const pay = firstDeliveryPay(t.take_home_cents, feeCents);
  const take = useMutation({
    mutationFn: (iso: string) => acceptTask(t.task_id, iso),
    onSuccess: () => {
      // Audit 1c D3-8: the task is no longer open, so its pickup-times read would answer task_not_found (a 500).
      setTaken(true);
      qc.removeQueries({ queryKey: ["helpr-tasks", "task-pickup-windows", t.task_id] });
      toast.success(tl("ddw.open.accepted"), {
        // FTU-1273: the next step (the pickup photo) is on the route, so See it goes there.
        action: { label: tl("ddw.open.seeIt"), onClick: () => (document.querySelector("[data-your-route]") ?? document.querySelector("[data-your-deliveries]"))?.scrollIntoView({ block: "start" }) },
      });
      setChosen(null);
      // FTU-0754: a time kept from before the ID check is spent once the delivery is taken.
      clearPendingPick();
      invalidateTasks(qc);
      if (user?.id) void hiredPayout.offer(user.id);
      // FTU-1270: a web Helpr hears about pickup-time changes, chat and a "didn't come" report.
      offerPushAfterAction("delivery");
    },
    onError: (err, iso) => {
      // FTU-0754 / FTU-0975 / FTU-1295: the ID sheet is open and explains it; no red toast on top of it.
      if (idSheetOpened(err)) {
        savePendingPick(t.task_id, iso);
        return;
      }
      // FTU-1001: "Add your truck under Your vehicle" carries a way to that form.
      const e = err as { designedCode?: unknown; message?: unknown } | null;
      const code = typeof e?.designedCode === "string" && e.designedCode ? e.designedCode : typeof e?.message === "string" ? e.message.trim() : "";
      toast.error(declutterErrorMessage(err), code === "vehicle_too_small"
        ? { action: { label: tl("ddw.q518.toVehicle"), onClick: () => document.getElementById("your-vehicle")?.scrollIntoView({ block: "start" }) } }
        : undefined);
    },
  });
  // OWN-6: a delivery tapped on the Jobs list (?task=) opens on its own card here.
  const fromJobs = useCallback((el: HTMLLIElement | null) => {
    if (el && new URLSearchParams(window.location.search).get("task") === t.task_id) el.scrollIntoView?.({ block: "start" });
  }, [t.task_id]);
  const miles = (n: number) => (n === 1 ? tl("ddw.open.mile") : tl("ddw.open.miles", { n }));
  // FTUD-119: a card whose pickup deadline has passed can't be booked; it says so on the card, with no time button.
  // (helpr_tasks_open_near keeps a task until open_until, and does not check the seller's times.)
  const pastDeadline = Date.parse(t.latest_pickup_at) <= Date.now();
  return (
    <li ref={fromJobs} className="scroll-mt-24 rounded-2xl border border-border bg-card p-4 space-y-4">
      <div className="flex items-start gap-3">
        {/* FTU-0979: the item's photo, so a Helpr can judge the size and the trip before taking it (as the route's stop card). */}
        {/* No photo (a shop delivery, a removed item) or a failed one: the tinted placeholder shows, never a blank box (DA-15). */}
        <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg" data-open-task-thumb="">
          <PhotoPlaceholder icon={categoryIcon(null)} seed="delivery" className="absolute inset-0 h-full w-full" iconClassName="h-5 w-5" />
          {t.photo_path && <FallbackImg src={squarePhotoUrl(photoPublicUrl(t.photo_path), THUMB_PHOTO_PX) ?? photoPublicUrl(t.photo_path)} retrySrc={photoPublicUrl(t.photo_path)} width={THUMB_PHOTO_PX} height={THUMB_PHOTO_PX} alt={t.title} className="absolute inset-0 h-full w-full object-cover" loading="lazy" data-open-task-photo="" />}
        </div>
        <div className="min-w-0 space-y-1">
          {/* FTU-1298: every card under "Deliveries you can take" is a Helpr delivery; only a shop's says where it's from. */}
          {t.source_kind === "shop_delivery" && <p className="text-ds-12 font-semibold text-primary" data-open-task-source="">{tl("ddv.q319.shopOrder")}</p>}
          <p className="text-ds-17 font-bold leading-snug line-clamp-2" title={t.title}>{t.title}</p>
          <p className="text-ds-13 text-muted-foreground">{tl("ddw.open.by", { when: when(t.latest_pickup_at) })}</p>
          {/* FTUD-345: the size sits under the title (one line), not as its own "What you're carrying" block. */}
          <p className="text-ds-13 text-muted-foreground" data-open-task-size="">{sizeWords(t.size)}</p>
        </div>
      </div>
      <ol className="space-y-3" aria-label={tl("ddw.open.route")}>
        <li className="relative flex gap-3">
          <span aria-hidden className="mt-1 h-3 w-3 shrink-0 rounded-full border-2 border-primary" />
          <span aria-hidden className="absolute left-[5px] top-5 h-[calc(100%+0.25rem)] w-0.5 bg-border" />
          <div className="min-w-0">
            <p className="text-ds-15 font-semibold">{tl("ddw.open.pickIn", { area: t.pickup_area })}</p>
            <p className="text-ds-13 text-muted-foreground">
              {/* SHO-288: a Helpr going to a bakery is looking for a shop, not "the seller". */}
              {t.source_kind === "shop_delivery" ? tl("ddv.shop.from") : tl("ddw.open.fromSeller")}{t.miles_to_pickup !== null ? ` · ${tl("ddw.open.fromYou", { miles: miles(t.miles_to_pickup) })}` : ""}
            </p>
          </div>
        </li>
        <li className="flex gap-3">
          <span aria-hidden className="mt-1 h-3 w-3 shrink-0 rounded-full bg-primary" />
          <div className="min-w-0">
            <p className="text-ds-15 font-semibold">{tl("ddw.open.dropNear", { area: t.dropoff_area })}</p>
            <p className="text-ds-13 text-muted-foreground">{tl("ddw.open.toBuyer", { miles: miles(t.trip_miles) })}</p>
          </div>
        </li>
      </ol>
      <div className="rounded-xl bg-[hsl(var(--burnt-sienna)/0.08)] p-3 space-y-1">
        {/* Owner 11-01 (lead): no "You take home" label, the figure alone; a screen reader hears "Your pay". */}
        <p className="flex items-baseline justify-end gap-3" data-delivery-take-home="">
          <span className="sr-only">{tl("ddw.open.yourPay")}</span>
          {feeKnown && <span className="text-ds-22 font-bold tabular-nums text-[hsl(var(--burnt-sienna))]">{formatPrice(pay.cents)}</span>}
        </p>
        {feeKnown && pay.feeTaken && (
          <p className="text-ds-12 text-muted-foreground" data-delivery-setup-fee="">{tl("ddv.q118.feeOpen", { fee: formatPrice(feeCents) })}</p>
        )}
        {/* FTUD-345: the payment rules fold behind "How payment works", so the card stays short. */}
        <Button type="button" variant="link" size="sm" className="px-0 text-ds-12 font-semibold underline decoration-current text-[color:inherit]"
          aria-expanded={showPayRules} onClick={() => setShowPayRules((v) => !v)} data-open-task-pay-rules="">
          {tl("ddw.open.howPay")}
        </Button>
        {showPayRules && <p className="text-ds-12 text-muted-foreground">{tl("ddw.open.paidWhen")}</p>}
      </div>
      <p className="text-ds-12 text-muted-foreground">{tl("ddw.addresses")}</p>
      {/* FTU-0754: the "you're verified" note waits on the ID status itself, read only on the card with a kept time. */}
      {restored !== null && <RestoredPickNote />}
      {pastDeadline ? (
        <p className="text-ds-13 font-semibold text-muted-foreground" data-no-pickup-left="">{tl("ddw.open.noTimesLeft")}</p>
      ) : picking ? (
        <div className="space-y-2">
          <p className="block text-ds-13 font-semibold">{tl("ddw.open.pickupTime")}</p>
          {/* DEC-222: Accept opens the one-time ID sheet for a member not verified yet; say so before they tap it. */}
          <IdOnceNote />
          {/* FTU-1272: Accept shows only where a time can be picked (none under "Can't be booked"). */}
          <TaskPickupTime taskId={t.task_id} by={when(t.latest_pickup_at)} value={chosen} onPick={setChosen} enabled={!taken} actions={<>
            <Button type="button" variant="primary" size="md" className="w-full sm:w-auto" disabled={blocked || take.isPending || !chosen}
              onClick={() => { if (chosen) take.mutate(chosen); }}>
              {tl("ddw.open.accept")}
            </Button>
            {!chosen && <p className="text-ds-12 text-muted-foreground" data-pick-time-first="">{tl("ddv.q4.pickFirst")}</p>}
          </>} />
        </div>
      ) : (
        <Button type="button" variant="outline" size="md" className="w-full sm:w-auto" disabled={blocked} onClick={() => setPicking(true)} data-choose-pickup-time="">
          {tl("ddv.q4.chooseTime")}
        </Button>
      )}
      {/* "On your way" (owner 2026-10-27): other open deliveries that add little to this one. */}
      <Button type="button" variant="link" size="sm" className="px-0 text-ds-13 font-semibold underline decoration-current text-[color:inherit]" aria-expanded={showWay} onClick={() => setShowWay((v) => !v)}>
        {showWay ? tl("ddw.open.hideWays") : tl("ddw.open.ways")}
      </Button>
      {showWay && <RouteSuggestions withTaskId={t.task_id} />}
      {hiredPayout.dialog}
    </li>
  );
}

/**
 * FTU-0754: the pickup time a Helpr picked when taking a delivery opened the ID sheet. On the web Stripe's page
 * reloads the app, so it is kept for this tab only (sessionStorage) and put back on that delivery's card.
 */
const PENDING_PICK_KEY = "lh-deliver-pending-pick";

function savePendingPick(taskId: string, iso: string): void {
  try {
    sessionStorage.setItem(PENDING_PICK_KEY, JSON.stringify({ taskId, iso }));
  } catch {
    // Storage off (private mode): the Helpr picks the time again, as before.
  }
}

function readPendingPick(taskId: string): string | null {
  try {
    const raw = sessionStorage.getItem(PENDING_PICK_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { taskId?: unknown; iso?: unknown };
    return v.taskId === taskId && typeof v.iso === "string" ? v.iso : null;
  } catch {
    // Unreadable entry: no time to put back.
    return null;
  }
}

function clearPendingPick(): void {
  try {
    sessionStorage.removeItem(PENDING_PICK_KEY);
  } catch {
    // Storage off: nothing was kept.
  }
}

/**
 * FTU-0754: back from the ID sheet with a time still kept. Says "You're verified" only when the identity status read
 * (useMyIdentityProfile, the profile's idv_status the ID sheet itself reads) says verified; then the kept time is
 * spent. Anything else (closed the sheet, still checking, unreadable) keeps the time and says nothing.
 */
function RestoredPickNote() {
  const me = useMyIdentityProfile();
  const verified = !!me && identityView(me.idv_status) === "verified";
  useEffect(() => {
    if (!verified) return;
    clearPendingPick();
    toast(tl("ddv.q4.verifiedTap"));
  }, [verified]);
  return null;
}

/**
 * DEC-222: while a Helpr is picking a pickup time, a member who has not verified their ID yet is told that Accept
 * starts the one-time Stripe ID check (owner rule: a delivery Helpr verifies ID when taking a delivery), while the
 * identity_check switch is on. Read only on the one card being booked; says nothing until the status is read, and nothing to a verified member.
 */
function IdOnceNote() {
  // Only while the identity_check switch is on: with it off, Accept asks for no ID (FTU-0754, deliverIdStep.ts).
  if (!useIdentityCheckOnStore()) return null;
  return <IdOnceNoteRead />;
}

function IdOnceNoteRead() {
  const me = useMyIdentityProfile();
  if (!me || identityView(me.idv_status) === "verified") return null;
  return <p className="text-ds-12 text-muted-foreground" data-id-once-note="">{tl("ddv.idOnceNote")}</p>;
}
