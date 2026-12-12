/**
 * Declutter settings' "Meetup times" (lead's product call on the LEAD-PLACE-TIMES review, 2026-10-31): pickup places
 * govern porch, door and Helpr pickup, each with its own days and hours; the seller's usual times stay ONLY for
 * meetups, so they are named that, and shown only when the seller offers a safe meetup (their listing defaults).
 * The same times declutter_set_pickup_windows saves (it replaces the whole set, for every listing). Restored from
 * the Pickup times card d0b832e1e5 removed.
 *
 * A3-64 (audit 7, 11-01): beside "Meet spots" (each with its own times) the card read "Meetup times · 2 pickup times",
 * so a seller couldn't tell which times a buyer sees. These times apply to the police safe spots (and an own spot with no
 * times of its own; DeclutterTradeViews' spotHours), so the card says that, and its line lists the hours themselves.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CardDisclosureHeader } from "@/components/ui/CardDisclosureHeader";
import { ErrorState } from "@/components/ui/ErrorState";
import { fetchMyPickupWindows, setPickupWindows, type PickupWindow } from "@/lib/declutter/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { fetchSellerDefaults } from "@/lib/declutter/sellerDefaults";
import { FIRST_SALE_WINDOWS, PickupTimesEditor, pickupWindowsProblem } from "./DeclutterPickupTimes";
import { weekHoursLine } from "@/lib/declutter/pickupSlots";
import { t } from "@/lib/i18n/language";
import { MY_PORCH_PLACES_KEY, fetchMyPorchPlaces } from "@/lib/declutter/porchPlaces";
import { useReportUnsaved } from "./settingsUnsaved";
import "@/lib/i18n/enDeclSell";

// FTU-0865: the same start as the one-item screen and Set up selling (every day 5-8 PM).
const START: PickupWindow[] = FIRST_SALE_WINDOWS;
const toWindows = (rows: { weekday: number; starts_local: string; ends_local: string }[]) =>
  rows.map((r) => ({ weekday: r.weekday, starts: r.starts_local.slice(0, 5), ends: r.ends_local.slice(0, 5) }));

export function MeetupTimesCard({ userId }: { userId: string }) {
  const qc = useQueryClient();
  // The same key the Listing defaults card reads, so ticking Safe meeting spot and saving shows this card.
  const defaults = useQuery({ queryKey: ["declutter", "seller-defaults", userId], queryFn: () => fetchSellerDefaults(userId) });
  const saved = useQuery({ queryKey: ["declutter", "windows", userId], queryFn: () => fetchMyPickupWindows(userId) });
  const [open, setOpen] = useState(false);
  const [windows, setWindows] = useState<PickupWindow[]>(START);
  const save = useMutation({
    mutationFn: () => setPickupWindows(windows),
    onSuccess: () => {
      toast(t("dsl.mt.saved"));
      void qc.invalidateQueries({ queryKey: ["declutter", "windows"] });
      setOpen(false);
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  // FTUD-186: with no pickup place saved, porch pickup uses these same times (SellPorchPlaces' usual hours), so it says so.
  const places = useQuery({ queryKey: MY_PORCH_PLACES_KEY, queryFn: fetchMyPorchPlaces });
  const porchToo = Array.isArray(places.data) && places.data.length === 0;
  // FTUD-187: changed times not yet saved hold the page's Back.
  const savedWindows = saved.data?.length ? toWindows(saved.data) : START;
  useReportUnsaved("meetup-times", open && JSON.stringify(windows) !== JSON.stringify(savedWindows));
  if (!defaults.data?.handovers.includes("meetup")) return null;
  if (saved.isError) return <ErrorState variant="inline" title={t("dsl.mt.loadFailed")} body={declutterErrorMessage(saved.error)} onRetry={() => void saved.refetch()} />;
  const rows = saved.data ?? [];
  const problem = pickupWindowsProblem(windows);
  const toggle = () => {
    if (!open) setWindows(rows.length ? toWindows(rows) : START);
    setOpen((o) => !o);
  };
  return (
    <section className="rounded-2xl border border-border bg-card" aria-label={t("dsl.mt.title")} data-meetup-times-card="">
      <CardDisclosureHeader icon={Clock} title={t("dsl.mt.title")} open={open} onToggle={toggle} disabled={saved.isLoading}
        summary={saved.isLoading ? t("dsl.mt.loading") : rows.length ? weekHoursLine(toWindows(rows)) : t("dsl.mt.none")} />
      {porchToo && <p className="border-t border-border px-4 py-3 text-ds-13 text-foreground" data-meetup-times-porch-too="">{t("dsl.mt.porchToo")}</p>}
      {open && (
        <div className="space-y-3 border-t border-border px-4 py-3">
          <p className="text-ds-11 text-muted-foreground">{t("dsl.mt.help")}</p>
          <PickupTimesEditor windows={windows} setWindows={setWindows} />
          <div className="flex justify-end">
            <Button type="button" size="sm" disabled={save.isPending || !!problem} onClick={() => save.mutate()}>
              {save.isPending ? t("dsl.mt.saving") : t("dsl.mt.save")}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
