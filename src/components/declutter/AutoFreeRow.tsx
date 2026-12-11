/**
 * "If it doesn't sell, make it free after __ days" (OWN-FREE, replacing Q2430's fixed "Free on day 12" switch):
 * Never, 7, 14, 21 or 30 days (src/lib/declutter/autoFree.ts). The evening price-drop sweep makes it free (no fee,
 * as any free listing), and its watchers are told. Shown in Manage listing and on a saved draft's last sell step;
 * a new listing's one screen holds the choice until Post (useSellFlowState). Hidden until migration
 * 20261030030408 is on prod (PGRST202 -> "not_deployed").
 */
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ErrorState } from "@/components/ui/ErrorState";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { fetchAutoFreeDays, setAutoFreeDays } from "@/lib/declutter/api";
import { AUTO_FREE_OPTIONS, autoFreeDaysFrom, autoFreeExplainer, autoFreeSaved, autoFreeValue } from "@/lib/declutter/autoFree";
import { NativeSelect } from "@/components/ui/select";
import { itemPriceLabel } from "@/lib/declutter/distance";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";

/**
 * One row, the label on the left and a native labelled dropdown on the right (LEAD-FREE-AFTER-DROPDOWN, owner
 * 2026-10-31: five chips took two lines), then the line under it. Presentational: the caller owns the value. The one
 * control for this choice: Declutter settings, Manage listing and a saved draft's last sell step all use it.
 */
export function AutoFreeChoice({ days, onChange }: { days: number | null; onChange: (days: number | null) => void }) {
  const id = useId();
  return (
    <div className="space-y-2" data-auto-free={autoFreeValue(days)}>
      <div className="flex items-center justify-between gap-3" data-auto-free-row="">
        <label htmlFor={id} className="min-w-0 flex-1 text-ds-14 font-semibold text-foreground">{t("lp.afLabel")}</label>
        <NativeSelect id={id} value={autoFreeValue(days)} onChange={(e) => onChange(autoFreeDaysFrom(e.target.value))}
          wrapperClassName="w-auto max-w-[65%] shrink-0" className="pl-3 pr-7 text-ds-14">
          {AUTO_FREE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.value === "never" ? t("lp.afNeverOption") : t("lp.afDays", { n: o.value })}</option>)}
        </NativeSelect>
      </div>
      {days === null ? null : <p className="text-ds-13 text-muted-foreground">{autoFreeExplainer(days)}</p>}
      {/* Audit 2 SE2-3: with drops stopped, say that the day count wins (declutter_auto_free_due clears the stop). */}
      {days !== null && <p className="text-ds-13 text-muted-foreground" data-auto-free-wins="">{t("lp.afWins", { n: days })}</p>}
    </div>
  );
}

const DAY_MS = 86_400_000;

/**
 * FTU-1192: whole days the listing has been up, counted from the same start declutter_auto_free_due uses
 * (live_at, else submitted_at, else created_at), or null when it has no start yet.
 */
export function autoFreeAgeDays(startedAt: string | null | undefined, now: number = Date.now()): number | null {
  if (!startedAt) return null;
  const t0 = Date.parse(startedAt);
  return Number.isFinite(t0) ? Math.floor((now - t0) / DAY_MS) : null;
}

/** The listing the row belongs to, so a pick it is already past can be confirmed first (FTU-1192). */
export interface AutoFreeListing { title: string; startedAt: string | null; priceCents: number }

/** The saved choice on a listing that exists (Manage listing, a saved draft's last step). */
export function AutoFreeRow({ itemId, rowClassName, as = "li", listing }: { itemId: string; rowClassName: string; as?: "li" | "div"; listing?: AutoFreeListing }) {
  const [confirmDays, setConfirmDays] = useState<number | null>(null);
  const qc = useQueryClient();
  const key = ["declutter", "auto-free", itemId];
  const state = useQuery({ queryKey: key, queryFn: () => fetchAutoFreeDays(itemId) });
  const pick = useMutation({
    mutationFn: (days: number | null) => setAutoFreeDays(itemId, days),
    onSuccess: (days) => {
      toast(autoFreeSaved(days));
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const Row = as;
  if (state.data === "not_deployed") return null;
  if (state.isError) {
    return <Row className={rowClassName}><ErrorState variant="inline" title={t("lp.loadFailed")} body={declutterErrorMessage(state.error)} onRetry={() => void state.refetch()} /></Row>;
  }
  if (state.isLoading) return <Row className={`${rowClassName} h-[60px] rounded bg-muted/60`} aria-hidden data-row-skeleton="" />;
  const days = pick.isPending ? (pick.variables ?? null) : (state.data ?? null);
  return (
    <Row className={rowClassName}>
      <div className="min-w-0 flex-1">
        <AutoFreeChoice days={days} onChange={(d) => {
          if (pick.isPending || d === days) return;
          // FTU-1192: a listing already up that many days becomes free tonight, so ask before saving.
          const age = autoFreeAgeDays(listing?.startedAt);
          if (d !== null && listing && listing.priceCents > 0 && age !== null && age >= d) { setConfirmDays(d); return; }
          pick.mutate(d);
        }} />
      </div>
      {listing && (
        <ConfirmSheet
          open={confirmDays !== null}
          title={t("lp.afNowTitle", { title: listing.title })}
          confirmLabel={t("lp.afNowConfirm")}
          cancelLabel={t("lp.afNowKeep")}
          destructive
          pair
          testId="auto-free-now-confirm"
          onClose={() => setConfirmDays(null)}
          onConfirm={() => { const d = confirmDays; setConfirmDays(null); if (d !== null) pick.mutate(d); }}
        >
          {t("lp.afNowBody", { age: autoFreeAgeDays(listing.startedAt) ?? 0, price: itemPriceLabel(listing.priceCents) })}
        </ConfirmSheet>
      )}
    </Row>
  );
}
