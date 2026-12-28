/**
 * Fix queue 1203 Q4-80: pieces of the Manage listing sheet (DeclutterManageListing.tsx), kept here so that file stays
 * under the component size limit.
 *   DEC-364: a paused listing's one main action, "Put back on sale", right under its summary.
 *   DEC-379 / FTU-1194: Pause asks first, in the bulk bar's words (it closes buyers' open offers).
 *   DEC-355: "How much each evening" (Off/5/10/15/20%), and turning drops on for a listing posted with them off or whose
 *            lowest price is its price: it first asks for a lowest price under the price, then turns drops on.
 *   DEC-350: the start "free after N days" counts from, with days paused left out (as declutter_auto_free_due does).
 */
import { cleanAmount } from "@/lib/moneyInput";
import { BumpKeepsRunning } from "./BumpRow";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { Input } from "@/components/ui/input";
import { SheetFooter, SheetPrimaryAction, SheetSecondaryAction } from "@/components/ui/sheet";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { DROP_PCT_CHOICES } from "@/lib/declutter/priceDrop";
import { fetchItemInMySale, fetchMyShopSale, fetchPausedSeconds, setDropPct, setListingDrops, setListingPrice, type DeclutterItem } from "@/lib/declutter/api";
import { SELLER_DEFAULTS, fetchSellerDefaults, floorFromPct } from "@/lib/declutter/sellerDefaults";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice } from "@/lib/declutter/distance";
import { centsToDollars, dollarsToCents } from "@/lib/declutter/money";
import "@/lib/i18n/enListingParts";
import { getLang, t } from "@/lib/i18n/language";

/** DEC-364: the paused listing's primary, with what it does. */
export function PutBackOnSale({ onClick, pending }: { onClick: () => void; pending: boolean }) {
  return (
    <div className="space-y-1.5" data-manage-put-back="">
      <Button type="button" className="w-full rounded-full" onClick={onClick} disabled={pending}>
        {pending ? t("lp.m.relisting") : t("lp.m.relist")}
      </Button>
      <p className="px-1 text-ds-13 text-muted-foreground">{t("lp.m.backLine")}</p>
    </div>
  );
}

/** DEC-379: the same ask as the bulk bar's Pause. */
export function PauseConfirm({ itemId, open, pending, onConfirm, onClose }: { itemId: string; open: boolean; pending: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <ConfirmSheet open={open} title={t("lp.m.pauseTitle")} confirmLabel={t("lp.m.pauseGo")} pending={pending}
      onConfirm={onConfirm} onClose={onClose} plain pair testId="manage-pause">
      {t("lp.m.pauseWords")}
      <BumpKeepsRunning itemId={itemId} enabled={open} />
    </ConfirmSheet>
  );
}

/**
 * DEC-355: choosing a drop step. Off turns drops off; a percent sets the step and turns drops on. When the lowest price
 * is not under the price (posted with drops off saves lowest = price), nothing could drop, so it asks for a lowest price
 * first, prefilled from the seller's default lowest-price share, and saves it with the price unchanged.
 */
export function useDropChoice(item: DeclutterItem, floorCents: number | null, stopped: boolean) {
  const qc = useQueryClient();
  const [askPct, setAskPct] = useState<number | null>(null);
  const defaults = useQuery({ queryKey: ["declutter", "seller-defaults", item.seller_id], queryFn: () => fetchSellerDefaults(item.seller_id), enabled: askPct !== null });
  const price = item.current_price_cents;
  const run = useMutation({
    mutationFn: async ({ pct, floor }: { pct: number; floor: number | null }) => {
      if (pct === 0) return setListingDrops(item.id, false);
      if (floor !== null) await setListingPrice(item.id, price, floor);
      await setDropPct(item.id, pct);
      return setListingDrops(item.id, true);
    },
    onSuccess: (_d, v) => {
      toast(v.pct === 0 ? t("lp.m.tDropsOff", { price: formatPrice(price) }) : t("lp.m.tDropPct", { pct: v.pct }));
      setAskPct(null);
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const choose = (pct: number) => {
    if (pct === 0) { if (!stopped) run.mutate({ pct: 0, floor: null }); setAskPct(null); return; }
    if (floorCents === null || floorCents >= price) { setAskPct(pct); return; }
    run.mutate({ pct, floor: null });
  };
  const floorPct = defaults.data?.floorPct ?? SELLER_DEFAULTS.floorPct;
  const floorAsk = askPct === null ? null : (
    <FloorAsk key={`${askPct}-${floorPct}`} priceCents={price} prefill={floorFromPct(centsToDollars(price), floorPct)} pending={run.isPending}
      onCancel={() => setAskPct(null)} onSave={(floor) => run.mutate({ pct: askPct, floor })} />
  );
  // A $1 listing has no lowest price under it, so it cannot drop.
  return { choose, floorAsk, askPct, pending: run.isPending, canDrop: price >= 200 };
}

function FloorAsk({ priceCents, prefill, pending, onCancel, onSave }: {
  priceCents: number; prefill: string; pending: boolean; onCancel: () => void; onSave: (floorCents: number) => void;
}) {
  const [floor, setFloor] = useState(prefill);
  const cents = dollarsToCents(floor);
  const ok = cents !== null && cents >= 100 && cents < priceCents;
  return (
    <div className="space-y-2 pt-2" data-manage-floor-ask="">
      <label htmlFor="manage-drop-floor" className="block text-ds-13 text-foreground">{t("lp.m.floorAsk", { price: formatPrice(priceCents) })}</label>
      <div className="relative">
        <span className="pointer-events-none absolute left-4 top-1/2 z-[1] -translate-y-1/2 text-ds-15 font-semibold text-[hsl(var(--burnt-sienna))]" aria-hidden>$</span>
        <Input look="card" id="manage-drop-floor" inputMode="decimal" value={floor} onChange={(e) => setFloor(cleanAmount(e.target.value))}
          className="pl-8 font-semibold text-[hsl(var(--burnt-sienna))]" />
      </div>
      {!ok && floor !== "" && <p role="alert" className="text-ds-13 text-[hsl(var(--alert,4_71%_41%))]">{t("lp.m.pFloor")}</p>}
      <SheetFooter>
        <SheetSecondaryAction type="button" onClick={onCancel} disabled={pending}>{t("lp.m.back")}</SheetSecondaryAction>
        <SheetPrimaryAction type="button" onClick={() => ok && onSave(cents)} disabled={pending || !ok}>{t("lp.m.floorSave")}</SheetPrimaryAction>
      </SheetFooter>
    </div>
  );
}

/** DEC-355: the "How much each evening" chips under the drops switch. */
export function DropPctChips({ value, disabled, onChoose }: { value: number; disabled: boolean; onChoose: (pct: number) => void }) {
  return (
    <div className="space-y-2" role="radiogroup" aria-label={t("lp.ld.howMuch")} data-manage-drop-pct="">
      <p className="text-ds-14 font-semibold text-foreground">{t("lp.ld.howMuch")}</p>
      <div className="flex flex-wrap gap-2">
        {[0, ...DROP_PCT_CHOICES].map((p) => (
          <ChoicePill key={p} selected={value === p} disabled={disabled} className="px-3" data-chip-compact="" onClick={() => onChoose(p)}>
            {p === 0 ? t("lp.m.dropOff") : `${p}%`}
          </ChoicePill>
        ))}
      </div>
    </div>
  );
}

/**
 * DEC-350: when the listing's "free after N days" clock started, as the evening sweep counts it: live_at (else
 * created_at) moved later by the time it spent paused. While the paused time is loading, or can't be read, live_at.
 */
export function useOnSaleSince(item: Pick<DeclutterItem, "id" | "live_at" | "created_at">, enabled: boolean): string | null {
  const paused = useQuery({ queryKey: ["declutter", "paused-seconds", item.id], queryFn: () => fetchPausedSeconds(item.id), enabled });
  return onSaleSince(item.live_at ?? item.created_at, paused.data ?? 0);
}

export function onSaleSince(startedAt: string | null, pausedSeconds: number): string | null {
  if (!startedAt) return null;
  const t0 = Date.parse(startedAt);
  return Number.isFinite(t0) ? new Date(t0 + pausedSeconds * 1000).toISOString() : startedAt;
}

/**
 * DEC-369: the seller's running shop sale, when this listing is in it. Lowering the price is refused while it runs
 * (sale_running) and a higher price takes the listing out of the sale for good, so the price editor says so up front.
 */
export function ShopSaleNote({ item, enabled }: { item: DeclutterItem; enabled: boolean }) {
  const sale = useQuery({ queryKey: ["declutter", "my-shop-sale", item.seller_id], queryFn: () => fetchMyShopSale(item.seller_id), enabled });
  const running = sale.data && sale.data.status === "on" ? sale.data : null;
  const inSale = useQuery({
    queryKey: ["declutter", "in-my-sale", running?.id, item.id],
    queryFn: () => fetchItemInMySale(running!.id, item.id),
    enabled: !!running,
  });
  if (!running || !inSale.data) return null;
  const when = new Date(running.ends_at).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", month: "short", day: "numeric" });
  return (
    <p className="rounded-[14px] bg-muted/60 px-3 py-2 text-ds-13 text-muted-foreground" data-price-sale-note="">
      {t("lp.m.inSaleNote", { pct: running.percent_off, when })}
    </p>
  );
}

export const MANAGE_GROUP = "divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-card";

/** F336: one headed group of Manage listing rows; hidden when none of its rows render. */
export function ManageGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-1.5 [&:not(:has(li))]:hidden" data-manage-group={title}>
      <h3 className="px-1 text-ds-13 font-semibold text-muted-foreground">{title}</h3>
      <ul className={MANAGE_GROUP}>{children}</ul>
    </section>
  );
}

/** One Manage listing row's title and line (moved from DeclutterManageListing.tsx to keep it under 600 lines). */
export function RowText({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <span className="flex-1 min-w-0">
      <span id={id} className="block text-ds-15 font-semibold">{title}</span>
      <span className="block text-ds-13 text-muted-foreground">{children}</span>
    </span>
  );
}
