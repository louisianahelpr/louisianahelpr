/**
 * "Ask for it" (owner 11-01, Mockup 3): the asker picks the pickup day and time from the giver's saved pickup times
 * WHEN THEY ASK. Day chips (the next 7 days), then that day's hour chips, then what happens, then one button that
 * names the time. The times are the ones the server checks (declutter_request_free_at, 20261101174857,
 * declutter_seller_slot_open): the giver's pickup places' hours when they have places, else their usual times.
 * Loaded only when the button is pressed (the item page stays light, B67).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction } from "@/components/ui/sheet";
import { ErrorState } from "@/components/ui/ErrorState";
import { Button } from "@/components/ui/button";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useCloseOnBack } from "@/hooks/useCloseOnBack";
import { useNavigate } from "react-router-dom";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { fetchWatching, noteFreeNoTimes, requestFreeAt, type DeclutterItem } from "@/lib/declutter/api";
import { toastWatching } from "./declutterLightActions";
import { useWatchToggle } from "./useWatchToggle";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { fetchFreeAskWeekdays, fetchItemPickupWindows } from "@/lib/declutter/handover";
import { pickupDays, type SellerWindow } from "@/lib/declutter/pickupSlots";
import { pickupTimeLabel } from "@/lib/declutter/freePickupTime";
import { fetchItemPickupPlaces } from "@/lib/declutter/porchPlaces";
import { Chip } from "./DeclutterFilterPanel";
import { focusSheetItself } from "./focusSheetItself";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enFreeAsk";

const ZONE = "America/Chicago";

/** "Today 3 PM" / "Tomorrow 9 AM" / "Sat, Dec 6, 9 AM": the one pickup-time style (DEC-405), shared with the item page. */
function askTimeLabel(iso: string): string {
  return pickupTimeLabel(iso, (time) => tr("fask.todayAt", { time }), (time) => tr("fask.tomorrowAt", { time }));
}

/** Is this slot today / tomorrow (Central)? The day chip then reads "Today" / "Tomorrow" (FTU-1332). */
function dayWord(iso: string, nowMs = Date.now()): "today" | "tomorrow" | null {
  const day = (x: Date) => new Intl.DateTimeFormat("en-US", { timeZone: ZONE, year: "numeric", month: "numeric", day: "numeric" }).format(x);
  if (day(new Date(iso)) === day(new Date(nowMs))) return "today";
  return day(new Date(iso)) === day(new Date(nowMs + 86_400_000)) ? "tomorrow" : null;
}

/** DEC-396: the giver needs time to pick, so no slot closer than this is offered (the server refuses them too). */
const MIN_LEAD_MS = 2 * 3_600_000;

export default function FreeAskSheet({ item, giverFirstName, open, onClose, change = false }: {
  item: DeclutterItem; giverFirstName: string; open: boolean; onClose: () => void;
  /** Audit 11-10 F359c: the asker moves the time of their open ask. declutter_request_free_at on an item already asked
   *  for returns that same ask and sets its pickup_at (20261101174857; the 20261102011547 trigger re-arms the giver's
   *  reminder), so the same sheet and call serve. */
  change?: boolean;
}) {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const webDesktop = useIsWebDesktop();
  // The same reads (and cache keys) as the item page's pickup block.
  const places = useQuery({ queryKey: ["declutter", "item-pickup-places", item.id], queryFn: () => fetchItemPickupPlaces(item.id), enabled: open });
  // "not_deployed" (an older server) reads as no places: the usual times then.
  const placeList = Array.isArray(places.data) ? places.data : [];
  const hasPlaces = placeList.length > 0;
  // DEC-412: the usual times and weekdays are read at the same time as the places (one round trip, not two in a row);
  // which of them the sheet uses is decided once the places are in.
  const usual = useQuery({
    queryKey: ["declutter", "item-pickup-windows", item.id],
    queryFn: () => fetchItemPickupWindows(item.id),
    enabled: open,
  });
  // DEC-386: with no places, only the weekdays the giver's pick can book (a porch-only item books on porch days only;
  // declutter_request_free_at refuses the rest). Null from an older server keeps every day.
  const bookable = useQuery({
    queryKey: ["declutter", "free-ask-weekdays", item.id],
    queryFn: () => fetchFreeAskWeekdays(item.id),
    enabled: open,
  });
  const okDays = bookable.data ?? null;
  const windows: SellerWindow[] | null = hasPlaces
    ? placeList.flatMap((p) => p.windows ?? [])
    : usual.data && bookable.isSuccess ? usual.data.filter((w) => !okDays || okDays.includes(w.weekday)) : null;
  // The next 7 days; on-the-hour starts keep the chips few (the server takes any 30-minute start inside the hours).
  const days = useMemo(() => {
    if (!windows) return [];
    const now = Date.now();
    return pickupDays(windows, now + MIN_LEAD_MS, now + 7 * 86_400_000)
      .map((d) => ({ ...d, slots: d.slots.filter((s) => new Date(s.iso).getUTCMinutes() === 0) }))
      .filter((d) => d.slots.length > 0);
  }, [windows]);
  const [dayPick, setDayPick] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const day = days.find((d) => d.ymd === dayPick) ?? days[0] ?? null;
  const where = hasPlaces ? [...new Set(placeList.map((p) => p.area))].join(t("fask.or")) : item.area_label;
  const ask = useMutation({
    mutationFn: (iso: string) => requestFreeAt(item.id, iso),
    onSuccess: () => {
      toast(change ? t("fask.changed") : t("fask.asked", { name: giverFirstName }));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
      onClose();
    },
    onError: (err) => {
      toast.error(declutterErrorMessage(err));
      // DEC-404: a refused time (pickup_time_unavailable) is not offered again: drop the pick and read the times again.
      setSlot(null);
      for (const k of ["item-pickup-places", "item-pickup-windows", "free-ask-weekdays"]) void qc.invalidateQueries({ queryKey: ["declutter", k, item.id] });
    },
  });
  const loading = places.isLoading || (!hasPlaces && places.isSuccess && (usual.isLoading || bookable.isLoading));
  const failed = places.isError ? places.error : hasPlaces ? null : usual.isError ? usual.error : bookable.isError ? bookable.error : null;
  const onOpenChange = (o: boolean) => { if (!o && !ask.isPending) onClose(); };
  // FTU-0714: with no times this week, the main action is the item's own heart (the same watchlist read, key and write
  // as the item page), so the asker can come back to it.
  const { user } = useCurrentUser();
  const navigate = useNavigate();
  const watching = useQuery({ queryKey: ["declutter", "watching", user?.id], queryFn: () => fetchWatching(user!.id), enabled: open && !!user });
  const saved = watching.data?.has(item.id) ?? false;
  const toggleWatch = useWatchToggle(user?.id, () => toastWatching(navigate));
  const noTimes = !failed && !loading && (days.length === 0 || !day);
  // DEC-394 step 2: the giver hears (once a day per item, server-checked) that someone wanted it while they had no times.
  const told = useRef(false);
  useEffect(() => {
    if (!open || !noTimes || windows === null || change || !user || told.current) return;
    told.current = true;
    void noteFreeNoTimes(item.id);
  }, [open, noTimes, windows, change, user, item.id]);
  // DEC-394: close the sheet, then bring the item page's public questions box into view and focus it (askSeller in
  // DeclutterItemView). After the sheet's own focus return, so the box keeps the focus.
  const askAQuestion = () => {
    onClose();
    setTimeout(() => {
      const box = document.getElementById("declutter-question");
      box?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      box?.focus({ preventScroll: true });
    }, 0);
  };
  // C2 (flow audit 11-23): phone Back / swipe-back closes this overlay, not the Declutter item page.
  useCloseOnBack(open, () => onOpenChange(false));
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        floor={!webDesktop}
        className={`bg-premium-page max-h-[90dvh] overflow-y-auto ${webDesktop ? "sm:max-w-[480px]" : ""}`}
        onOpenAutoFocus={focusSheetItself}
        data-free-ask-sheet=""
      >
        <SheetHero title={change ? t("fask.changeTitle") : t("fask.title")} />
        <p className="text-ds-13 text-muted-foreground [overflow-wrap:anywhere]">
          {item.title} · <span className="font-semibold text-[hsl(var(--burnt-sienna))]">{t("fask.free")}</span>
        </p>
        <section className="mt-4 space-y-2" aria-labelledby="free-ask-when">
          <h2 id="free-ask-when" className="text-base font-semibold">{t("fask.when")}</h2>
          <p className="text-ds-13 text-muted-foreground">{giverFirstName === tr("free.theGiver") ? t("fask.fromGiver", { where }) : t("fask.fromName", { name: giverFirstName, where })}</p>
          {failed ? (
            <ErrorState variant="inline" title={t("fask.loadFailed")} body={declutterErrorMessage(failed)}
              onRetry={() => { void places.refetch(); void usual.refetch(); void bookable.refetch(); }} />
          ) : loading ? (
            <p className="text-ds-13 text-muted-foreground" role="status">{t("fask.loading")}</p>
          ) : days.length === 0 || !day ? (
            <>
              <p className="text-ds-13 text-muted-foreground" data-free-ask-no-times="">
                {t("fask.noTimes", { name: giverFirstName })}
              </p>
              {/* DEC-394: not a dead end. The item page's questions box (the same one "Ask the seller" opens). */}
              <Button type="button" variant="outline" size="wrapSm" className="rounded-full" data-free-ask-question="" onClick={askAQuestion}>
                {giverFirstName === tr("free.theGiver") ? t("fask.askQuestionGiver") : t("fask.askQuestion", { name: giverFirstName })}
              </Button>
            </>
          ) : (
            <>
              <div className="flex flex-wrap gap-2" role="group" aria-label={t("fask.dayAria")}>
                {days.map((d) => (
                  <Chip key={d.ymd} on={d.ymd === day.ymd} onClick={() => { setDayPick(d.ymd); setSlot(null); }}>
                    {dayWord(d.slots[0].iso) === "today" ? t("fask.today") : dayWord(d.slots[0].iso) === "tomorrow" ? t("fask.tomorrow") : d.label}
                  </Chip>
                ))}
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label={t("fask.timeAria", { day: day.label })}>
                {day.slots.map((s) => (
                  <Chip key={s.iso} on={s.iso === slot} onClick={() => setSlot(s.iso)}>{s.label.replace(":00", "")}</Chip>
                ))}
              </div>
            </>
          )}
        </section>
        {/* FTU-0714: with no time to pick, the booking note has nothing to say. */}
        {!noTimes && (
        <p className="mt-4 rounded-xl px-3 py-2 text-ds-14 text-foreground" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }} data-sheet-note="">
          {/* Owner mockup 11-01: the pick books this time (declutter_pick_free_request); owner 2026-11-20: for everyone,
              no ID check first. */}
          {t("fask.noteLead", { name: giverFirstName })}
          {slot ? <strong>{askTimeLabel(slot)}</strong> : t("fask.theTimeYouPick")}{t("fask.noteTail")}
          {/* FTU-1301: what happens if the giver doesn't pick in time; the 30-day rule is the line under the button. */}
          {" "}{t("fask.noteIfNot", { name: giverFirstName })}
        </p>
        )}
        <SheetFooter className="mt-4">
          {noTimes && !change && user ? (
            <SheetPrimaryAction data-free-ask-save="" onClick={() => { toggleWatch.mutate({ id: item.id, on: true }); onClose(); }} disabled={saved || toggleWatch.isPending}>
              {saved ? t("fask.savedIt") : t("fask.saveIt")}
            </SheetPrimaryAction>
          ) : (
            <SheetPrimaryAction onClick={() => slot && ask.mutate(slot)} disabled={!slot || ask.isPending}>
              {slot ? t(change ? "fask.changeTo" : "fask.askAt", { time: askTimeLabel(slot) }) : change ? t("fask.pickNew") : t("fask.pickToAsk")}
            </SheetPrimaryAction>
          )}
        </SheetFooter>
        <p className="mt-2 text-center text-ds-13 text-muted-foreground">{t("fask.upTo3")}</p>
      </SheetContent>
    </Sheet>
  );
}
