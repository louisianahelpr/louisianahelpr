/**
 * CMP-5 (lead decision 2026-10-30): Selling's "drop the price?" nudge, the twin of the notice the server sweep sends
 * once per listing per 14 days. A listing live 14+ days, priced, with no price drop planned and not test data is due
 * (src/lib/declutter/priceNudge.ts). Polish audit 11-27 #11: ONE line above the list, not a line on every row ("9
 * haven't sold in 2 weeks. Drop prices"); its button opens Manage at Change price (about 15% off filled in) for the
 * first due listing, then the next once that one is dropped. The notice's link (`?tab=selling&manage=<id>&drop=1`)
 * opens the same sheet.
 */
import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import type { DeclutterItem } from "@/lib/declutter/api";
import { dropOutlook, type DropState } from "@/lib/declutter/browseFilters";
import { PRICE_NUDGE_FIRST, priceNudgeDue, readPriceNudgeLink } from "@/lib/declutter/priceNudge";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclTop5";
import { sellingHomeQuery } from "@/lib/declutter/sellingHomeQuery";

/** The listings the nudge is for, in list order. "Drops on" is a drop the nightly sweep has planned (the screen's own
 *  rule, dropOutlook): with no drop planned the price stays where it is, and the nudge is the way down.
 *  DEC-354: nothing until the drop plans are in (every old listing looked due while they loaded). `serverIds` is the
 *  Selling home's todo.price_drop_ids (20261209190000): the server leaves out a listing in a running shop sale or at
 *  its lowest price (the lowest price is private to that read), so when it is given only those listings count. */
export function priceNudgeItems(items: DeclutterItem[], dropStates: Map<string, DropState> | undefined, serverIds?: readonly string[] | null): DeclutterItem[] {
  if (!dropStates) return [];
  return items.filter((item) => (!serverIds || serverIds.includes(item.id)) && priceNudgeDue(item, dropOutlook(item, dropStates.get(item.id)).planned));
}

export function PriceNudgeSummary({ due, onOpen, hidden = false }: { due: DeclutterItem[]; onOpen: (itemId: string) => void; hidden?: boolean }) {
  // FTU-0867 / FTU-1204: hidden while the To do card says the same thing (its "drops" row opens the same sheet).
  if (hidden || due.length === 0) return null;
  return (
    // Q2638 (audit 1102c R13): a neutral hint, not the warning ink.
    <p className="text-ds-13 text-muted-foreground" data-price-nudge={due.length}>
      {due.length === 1 ? t("dt5.nudge.one") : t("dt5.nudge.many", { n: due.length })}{" "}
      <InlineTextButton className="font-semibold underline underline-offset-2" onClick={() => onOpen(due[0].id)}>
        {due.length === 1 ? t("dt5.nudge.drop1") : t("dt5.nudge.dropN")}
      </InlineTextButton>
    </p>
  );
}

/** Opens the notice's `?manage=<id>&drop=1` once the seller's listings are in, then takes the params off the address. */
export function usePriceNudgeLink(items: DeclutterItem[] | undefined, open: (itemId: string) => void): void {
  const [params, setParams] = useSearchParams();
  const itemId = readPriceNudgeLink(params);
  useEffect(() => {
    if (!itemId || !items) return;
    const item = items.find((i) => i.id === itemId);
    if (item?.status === "live") open(itemId);
    // DEC-354: a listing Away mode paused is only paused; one that sold, was reserved or came down since says so.
    else toast(t(item?.status === "paused" ? "dt5.nudge.paused" : "dt5.nudge.gone"));
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.delete("manage");
      next.delete("drop");
      return next;
    }, { replace: true });
    // `open` is a stable setter pair from the caller; the link and the list are the triggers.
  }, [itemId, items]);
}

/**
 * FTU-0867 / FTU-1204: Selling's To do "drops" row sets `?manage=first&drop=1`; once the listings and their drop plans
 * are in, this opens Manage at Change price for the first listing the nudge is for, then takes the params off.
 * `due` is undefined while it is still being worked out.
 */
export function usePriceNudgeFirst(due: DeclutterItem[] | undefined, open: (itemId: string) => void): void {
  const [params, setParams] = useSearchParams();
  const first = params.get("drop") === "1" && params.get("manage") === PRICE_NUDGE_FIRST;
  const firstId = due?.[0]?.id;
  useEffect(() => {
    if (!first || !due) return;
    if (firstId) open(firstId);
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.delete("manage");
      next.delete("drop");
      return next;
    }, { replace: true });
    // `open` is a stable setter pair from the caller; the link and the list are the triggers.
  }, [first, due, firstId]);
}

/**
 * FTU-0867 / FTU-1204, Selling's two nudge rules (moved out of DeclutterHomeView.tsx for the component size ratchet,
 * land #5149): the To do "drops" row (manage=first) opens the first listing the nudge is for, once the listings and
 * their drop plans are in; and on Selling's whole tab (no status chip) the To do card carries the nudge, so the
 * summary line hides (true then).
 */
export function useSellingNudge(
  items: DeclutterItem[] | undefined,
  drops: { data?: Map<string, DropState>; isPending: boolean },
  liveCount: number,
  open: (itemId: string) => void,
): { onWholeTab: boolean; ids: readonly string[] | null } {
  // DEC-354: the server's list of listings it counts (shop sale and lowest price left out); null when the read failed
  // or the server is older (the screen's own rule then). The same read and key as the To do card, so no extra request.
  const home = useQuery({ ...sellingHomeQuery, enabled: liveCount > 0 });
  // While it loads nothing is counted ([]), so the summary never names a listing the server will leave out.
  const ids = home.isPending ? [] : (home.data?.todo.price_drop_ids ?? null);
  const settled = liveCount === 0 || (!drops.isPending && !home.isPending);
  usePriceNudgeFirst(items && settled ? priceNudgeItems(items, drops.data ?? new Map(), liveCount === 0 ? null : ids) : undefined, open);
  const [params] = useSearchParams();
  return { onWholeTab: !params.get("status"), ids };
}
