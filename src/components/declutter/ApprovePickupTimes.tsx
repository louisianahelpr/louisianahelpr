/**
 * Pickup times on the two "approve a listing someone wrote for you" cards (fix queue 12-03, DEC-519): Waiting for
 * your approval (a hired Helpr, ListedForYouCard) and Waiting for your OK (a manager, ManagerWaitingForOk).
 *
 * Approve publishes as the seller, and declutter_publish_item refuses a seller with no pickup times
 * (pickup_windows_required). The person who hires a Helpr to list for her has usually never listed, so every Approve
 * failed with only a toast and no way to fix it. Now, when she has none saved, the card shows the same start the one
 * Sell screen uses (FirstSalePickup: every day 5:00-8:00 PM, shown with Change, never hidden) and Approve saves it
 * first with the setup screen's own saveSellerSetup.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { fetchMyPickupWindows, type PickupWindow } from "@/lib/declutter/api";
import { saveSellerSetup } from "@/lib/declutter/sellerSetupSave";
import { FIRST_SALE_WINDOWS, PickupTimesEditor, PickupTimesQuickChoice, daysAndHours, pickupWindowsProblem } from "./DeclutterPickupTimes";
import "@/lib/i18n/enSellForm";
import "@/lib/i18n/enListForSeller";
import { t } from "@/lib/i18n/language";

export interface ApprovePickupTimes {
  /** The saved times are read; Approve waits for it so saved times are never overwritten. */
  ready: boolean;
  /** No times saved: the row shows and Approve saves them first. */
  needed: boolean;
  /** What stops Approve in the times (none ticked, end before start). */
  problem: string | null;
  windows: PickupWindow[];
  setWindows: (f: (ws: PickupWindow[]) => PickupWindow[]) => void;
  /** Saves the shown times when none were saved. A no-op otherwise. */
  saveIfNeeded: () => Promise<void>;
}

export function useApprovePickupTimes(userId: string | undefined): ApprovePickupTimes {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["declutter", "windows", userId], queryFn: () => fetchMyPickupWindows(userId!), enabled: !!userId });
  const [windows, setWindowsState] = useState<PickupWindow[]>(FIRST_SALE_WINDOWS);
  const needed = q.isFetched && !q.isError && (q.data ?? []).length === 0;
  const started = useRef(false);
  useEffect(() => {
    if (!needed || started.current) return;
    started.current = true;
    setWindowsState(FIRST_SALE_WINDOWS);
  }, [needed]);
  return {
    ready: !!userId && q.isFetched,
    needed,
    problem: needed ? pickupWindowsProblem(windows) : null,
    windows,
    setWindows: (f) => setWindowsState((ws) => f(ws)),
    saveIfNeeded: async () => {
      if (!userId || !needed) return;
      await saveSellerSetup({
        userId, needs: { pickup: false, times: true, defaults: false }, address: "", area: "",
        locate: async () => { throw new Error("setup_area"); }, windows, savedWindows: [], qc,
      });
    },
  };
}

/** The "Buyers can come: every day 5-8 PM · Change" row. Nothing when times are already saved. */
export function ApprovePickupTimesRow({ p, id }: { p: ApprovePickupTimes; id: string }) {
  const [changing, setChanging] = useState(false);
  const [picked, setPicked] = useState(false);
  if (!p.needed) return null;
  return (
    <div className="mt-3 space-y-2 rounded-2xl bg-muted/50 p-3" data-approve-pickup-times={id}>
      <p className="text-ds-13 text-muted-foreground">{t("lfs.ap.timesWhy")}</p>
      {/* FTUD-86: asked as a choice, the same three as the Sell screen. */}
      <PickupTimesQuickChoice windows={p.windows} picked={picked} onPick={(ws) => { setPicked(true); p.setWindows(() => ws); }} />
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1 text-ds-14 text-foreground">
          <span className="font-semibold">{t("sf.fs.times")}</span> <span data-approve-times-line="">{daysAndHours(p.windows)}</span>
        </p>
        <InlineTextButton className="text-ds-14 font-semibold text-[hsl(var(--sage-ink))]" aria-expanded={changing} data-approve-times-change=""
          onClick={() => setChanging((c) => !c)}>
          {changing ? t("sf.fs.done") : t("sf.fs.change")}
        </InlineTextButton>
      </div>
      {changing && <PickupTimesEditor windows={p.windows} setWindows={p.setWindows} />}
      {p.problem && <p role="alert" className="text-ds-13 font-medium text-destructive-ink">{p.problem}</p>}
    </div>
  );
}
