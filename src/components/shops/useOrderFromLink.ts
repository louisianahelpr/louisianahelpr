/**
 * SHO-488 (final Shops audit 12-21): a Shops notice names one order and links it, /shops/orders?order=<id> (the buyer)
 * or /shops/dashboard?order=<id> (the shop). It used to land on the bare list, with the order anywhere in it.
 *
 * Once the list is ready this opens the order's status group (when the list has groups), drops `?order=` in the same
 * step, then brings the card into view, moves focus to it and rings it for 2 seconds (the same mark a job link leaves).
 * An order that is not in the list (gone, or another account's) says so instead of leaving the reader to look for it.
 */
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ensureLangLoaded, t } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

const RING_MS = 2000;

/** Scrolls to the order's card and marks it. False while the card is not drawn yet. */
function showCard(orderId: string): boolean {
  const el = Array.from(document.querySelectorAll<HTMLElement>("[data-order-id]")).find((c) => c.dataset.orderId === orderId);
  if (!el) return false;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.setAttribute("data-deep-linked", "");
  window.setTimeout(() => el.removeAttribute("data-deep-linked"), RING_MS);
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
  return true;
}

export function useOrderFromLink<T extends { id: string }>({ rows, ready, settled, groupOf }: {
  /** The list as loaded. */
  rows: readonly T[] | undefined;
  /** The cards are drawn (past the page's loading gate, no error). */
  ready: boolean;
  /** No read is running, so an order missing now is really missing (a cached list can be older than the notice). */
  settled: boolean;
  /** The order's `?status=` group; null where the list has no status row. */
  groupOf: ((row: T) => string) | null;
}): void {
  const [params, setParams] = useSearchParams();
  const linked = params.get("order");
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    if (!linked || !ready) return;
    const row = (rows ?? []).find((r) => r.id === linked);
    if (!row && !settled) return;
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.delete("order");
        if (row && groupOf) p.set("status", groupOf(row));
        return p;
      },
      { replace: true },
    );
    if (row) setTarget(row.id);
    // Wait for the Spanish words when Spanish is on; the bare toast is the one that shows (toast.success is silent).
    else void ensureLangLoaded().then(() => toast(t("shb.ord.notHere")));
  }, [linked, ready, settled, rows, setParams]);

  // After the address changed and the group drew, so the card is where it will stay.
  useEffect(() => {
    if (target && !linked && showCard(target)) setTarget(null);
  });
}
