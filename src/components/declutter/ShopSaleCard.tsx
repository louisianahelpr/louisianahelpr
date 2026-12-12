/**
 * Declutter top 5 #4 (owner 11-19): the shop-wide sale on Selling. With none set: one line and "Start a sale", which
 * opens a sheet (10 to 30% off, now or tomorrow, 2 to 14 days). With one set or running: what it is, until when, and
 * End / Cancel. The server lowers each live listing's price to its sale price and puts it back at the end
 * (20261120014036), so this card only starts and ends it.
 *
 * Post-merge check 11-20 (~/.lh-shots/declutter-top5-1120): #7 End / Cancel ask first in the in-app sheet (they ran in
 * one tap); #13 while its read is on the way the card holds its place (SHOP_TOOL_MIN, the same floor as the card), so
 * it never pops in and moves what is below.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Tag } from "lucide-react";
import { fetchMyShopSale } from "@/lib/declutter/api";
import { SHOP_SALE_PERCENTS, endShopSale, fetchShopSalePreview, fetchShopSaleReach, saleEnd, startShopSale } from "@/lib/declutter/sellerTools";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import "@/lib/i18n/enDeclTop5";
import { getLang, t } from "@/lib/i18n/language";

const DAY_CHOICES = [2, 3, 7, 14] as const;

/** The Shop sale and Away cards' floor, shared by their bones so neither pops in (11-20 #13). */
export const SHOP_TOOL_MIN = "min-h-[172px] sm:min-h-[136px]";

/** The place a shop tool card holds while its read is on the way. */
export function ShopToolBones({ name }: { name: string }) {
  return <div className={`${SHOP_TOOL_MIN} animate-pulse rounded-[20px] bg-muted/60`} data-shop-tool-bones={name} aria-hidden />;
}

/** "Sun, Nov 23" in the member's language. */
function saleDay(iso: string | Date): string {
  return new Date(iso).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", month: "short", day: "numeric" });
}

/**
 * DEC-353: `onlyIfSet` is true when nothing priced is live (away mode paused it all, or every priced listing sold or is
 * reserved). Then the card shows only for a sale that is on or scheduled, so the seller can still see and end it.
 */
export function ShopSaleCard({ userId, onlyIfSet = false }: { userId: string; onlyIfSet?: boolean }) {
  const qc = useQueryClient();
  const sale = useQuery({ queryKey: ["declutter", "shop-sale", userId], queryFn: () => fetchMyShopSale(userId) });
  const [open, setOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["declutter"] });
  const end = useMutation({
    mutationFn: () => endShopSale(),
    onSuccess: (r) => { toast(r === "cancelled" ? t("dt5.sale.cancelled") : t("dt5.sale.ended")); setEnding(false); refresh(); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  // FTUD-16: a running sale says how many listings it lowered ("20% off 3 listings until Sun"), not "everything".
  const runningId = sale.data?.status === "on" ? sale.data.id : null;
  const reach = useQuery({ queryKey: ["declutter", "shop-sale-reach", runningId ?? ""], queryFn: () => fetchShopSaleReach(runningId as string, userId), enabled: !!runningId });
  if (sale.isPending) return onlyIfSet ? null : <ShopToolBones name="sale" />;
  // DEC-353: a failed read said nothing, so a running sale could not be seen or ended. It says so, with a retry (as Away).
  if (sale.isError) return <ErrorState variant="inline" title={t("dt5.sale.loadFailed")} body={declutterErrorMessage(sale.error)} onRetry={() => void sale.refetch()} />;
  const s = sale.data;
  if (onlyIfSet && !s) return null;
  return (
    <section className={`flex ${SHOP_TOOL_MIN} items-start gap-3 rounded-[20px] border border-border bg-card p-4`} aria-label={t("dt5.sale.title")} data-shop-sale={s?.status ?? "none"}>
      <Tag className="mt-0.5 h-5 w-5 shrink-0 text-[hsl(var(--sienna-ink))]" aria-hidden />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-ds-15 font-semibold">{t("dt5.sale.title")}</p>
        <p className="text-ds-13 text-muted-foreground">
          {!s ? t("dt5.sale.none")
            : s.status === "on" ? shopSaleOnWords(s.percent_off, saleDay(s.ends_at), reach.data ?? null)
              : t("dt5.sale.scheduled", { pct: s.percent_off, from: saleDay(s.starts_at), when: saleDay(s.ends_at) })}
        </p>
        {!s ? (
          <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => setOpen(true)} data-shop-sale-start="">{t("dt5.sale.start")}</Button>
        ) : (
          <Button type="button" size="sm" variant="outline" className="rounded-full" disabled={end.isPending} onClick={() => setEnding(true)} data-shop-sale-end="">
            {s.status === "on" ? t("dt5.sale.end") : t("dt5.sale.cancel")}
          </Button>
        )}
      </div>
      {open && <StartSaleSheet userId={userId} onClose={() => setOpen(false)} onDone={refresh} />}
      {s && (
        <ConfirmSheet pair open={ending} plain title={s.status === "on" ? t("dt5.sale.endTitle") : t("dt5.sale.cancelTitle")}
          confirmLabel={s.status === "on" ? t("dt5.sale.end") : t("dt5.sale.cancel")} cancelLabel={t("dt5.sale.keep")}
          pending={end.isPending} onConfirm={() => end.mutate()} onClose={() => setEnding(false)} testId="declutter-shop-sale-end">
          {s.status === "on" ? t("dt5.sale.endBody") : t("dt5.sale.cancelBody")}
        </ConfirmSheet>
      )}
    </section>
  );
}

/** FTUD-16: the running sale's line, with how many listings it lowered when that is known (else the old words). */
export function shopSaleOnWords(pct: number, when: string, reach: { lowered: number; total: number } | null): string {
  if (!reach) return t("dt5.sale.on", { pct, when });
  return reach.lowered === 1 ? t("dt5.sale.onOne", { pct, when }) : t("dt5.sale.onSome", { pct, n: reach.lowered, when });
}

/** FTUD-16: before Start, what the sale would do now. Null (no line) while the count loads or before it is on prod. */
export function shopSalePreviewWords(preview: { lowered: number; total: number } | null): string | null {
  if (!preview) return null;
  if (preview.lowered === 0) return t("dt5.sale.previewNone");
  if (preview.lowered >= preview.total) return t("dt5.sale.previewAll", { n: preview.lowered });
  return t("dt5.sale.previewSome", { n: preview.lowered, m: preview.total });
}

/** FTU-1193: the started sale's toast, from its reach (null when the read failed: the old plain words). */
export function shopSaleStartedWords(pct: number, reach: { lowered: number; total: number } | null): string {
  if (!reach) return t("dt5.sale.started");
  if (reach.lowered === 0) return t("dt5.sale.startedNone");
  if (reach.lowered >= reach.total) return t("dt5.sale.startedAll", { n: reach.lowered, pct });
  return t("dt5.sale.startedSome", { n: reach.lowered, m: reach.total, pct });
}

function StartSaleSheet({ userId, onClose, onDone }: { userId: string; onClose: () => void; onDone: () => void }) {
  const [pct, setPct] = useState<number>(20);
  const [tomorrow, setTomorrow] = useState(false);
  const [days, setDays] = useState<number>(3);
  const start = useMutation({
    mutationFn: () => {
      const now = new Date();
      const from = tomorrow ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0) : now;
      return startShopSale(pct, from, saleEnd(from, days)); // review 11-19 #5: clamped to 1-14 days
    },
    // FTU-1193: a started sale says how many listings went down; "Your sale is on." alone hid a sale that lowered none.
    onSuccess: async (saleId) => {
      const reach = tomorrow ? null : await fetchShopSaleReach(saleId, userId).catch(() => null); // the read failing keeps the plain words
      toast(tomorrow ? t("dt5.sale.set") : shopSaleStartedWords(pct, reach));
      onDone();
      onClose();
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const from = tomorrow ? new Date(Date.now() + 86_400_000) : new Date();
  // FTUD-16: "This lowers 3 of your 5 listings" before Start (the server's own sum for this percent), and Start is off
  // when it would lower none, so the seller never learns only afterwards that nothing got cheaper.
  const preview = useQuery({ queryKey: ["declutter", "shop-sale-preview", pct], queryFn: () => fetchShopSalePreview(pct) });
  const previewWords = shopSalePreviewWords(preview.data ?? null);
  const lowersNone = preview.data?.lowered === 0;
  return (
    <ConfirmSheet pair open plain title={t("dt5.sale.sheetTitle")} confirmLabel={t("dt5.sale.confirm")} pending={start.isPending}
      confirmDisabled={lowersNone} onConfirm={() => start.mutate()} onClose={onClose} testId="declutter-shop-sale">
      <span className="block space-y-3">
        <span className="block">{t("dt5.sale.sheetBody")}</span>
        {/* FTUD-132: what a running sale locks (20261211004000 refuses a lower price; new listings join; drops wait). */}
        <span className="block text-ds-13 text-muted-foreground" data-shop-sale-locks="">{t("dt5.sale.locks")}</span>
        <span role="group" aria-label={t("dt5.sale.title")} className="flex flex-wrap gap-2">
          {SHOP_SALE_PERCENTS.map((p) => (
            <ToggleChip key={p} pressed={pct === p} onClick={() => setPct(p)} data-shop-sale-pct={p}>{t("dt5.sale.pctOff", { pct: p })}</ToggleChip>
          ))}
        </span>
        {previewWords && (
          <span className={`block text-ds-14 font-semibold ${lowersNone ? "text-destructive-ink" : "text-foreground"}`} role="status" data-shop-sale-preview={preview.data?.lowered ?? ""}>
            {previewWords}
          </span>
        )}
        <span className="block text-ds-13 font-semibold text-foreground">{t("dt5.sale.starts")}</span>
        <span role="group" aria-label={t("dt5.sale.starts")} className="flex flex-wrap gap-2">
          <ToggleChip pressed={!tomorrow} onClick={() => setTomorrow(false)}>{t("dt5.sale.today")}</ToggleChip>
          <ToggleChip pressed={tomorrow} onClick={() => setTomorrow(true)}>{t("dt5.sale.tomorrow")}</ToggleChip>
        </span>
        <span className="block text-ds-13 font-semibold text-foreground">{t("dt5.sale.through")} {saleDay(saleEnd(from, days))}</span>
        <span role="group" aria-label={t("dt5.sale.through")} className="flex flex-wrap gap-2">
          {DAY_CHOICES.map((d) => (
            <ToggleChip key={d} pressed={days === d} onClick={() => setDays(d)} data-shop-sale-days={d}>{t("dt5.sale.days", { n: d })}</ToggleChip>
          ))}
        </span>
      </span>
    </ConfirmSheet>
  );
}
