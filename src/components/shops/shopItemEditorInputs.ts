/**
 * ShopItemEditor's input readers (split out of ShopItemEditor.tsx for componentSizeRatchet, train 1112-i): the price in
 * cents, a whole-number box, the dollars label, and which field a server refusal is about (S041).
 */
import { useState, type Dispatch, type SetStateAction } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { priceBoxText, type ShopItem, type ShopItemKind } from "@/lib/shops/items";

export const cents = (s: string) => Math.round(Number(s.replace(/[$,\s]/g, "")) * 100);
/**
 * A whole number typed in a box, or the server's refusal code when the box is
 * empty or not a number (lh-silent-failure review should-fix 2: an empty box
 * must never quietly become 0, which publishes as "same day" or "sold out").
 */
export function wholeNumber(s: string, code: string): number {
  const t = s.trim();
  if (!/^\d+$/.test(t)) throw new Error(code);
  return Number(t);
}
export const dollars = (c: number) => `$${(c / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

/** The field a refusal is about, by its code as a whole word in the message (S041: lead time and stock too). */
export type ItemField = "title" | "price" | "lead" | "stock" | "description";
const FIELD_OF_CODE: Record<string, ItemField> = {
  invalid_title: "title", invalid_price: "price", invalid_lead_time: "lead", invalid_stock: "stock",
  // SHO-111: an order moved the count since the form opened; said under the stock box.
  stock_changed: "stock",
};
export function itemFieldOfError(err: unknown): ItemField | null {
  const msg = String((err as { message?: unknown } | null)?.message ?? "");
  // SHO-152: the contact-detail refusal (check_violation 23514, reject_contact_leak_in_shop_item: "... in the title." /
  // "... in the description.") shows under the field it names, not as a bottom toast.
  if (/contact details in Shops\./.test(msg) || / under Social pages instead\.$/.test(msg.trim())) {
    const where = / in the (title|description)\. /.exec(msg)?.[1];
    if (where === "title" || where === "description") return where;
  }
  for (const [code, field] of Object.entries(FIELD_OF_CODE)) {
    if (new RegExp(`(^|[^a-z_])${code}($|[^a-z_])`).test(msg)) return field;
  }
  return null;
}

/** The item form's boxes, as typed (moved here from ShopItemEditor.tsx 2026-12-03, size ratchet). */
export interface Draft {
  kind: ShopItemKind;
  subtype: string;
  title: string;
  description: string;
  price: string;
  lead: string;
  readyNow: boolean;
  stock: string;
}

export const fromItem = (i: ShopItem | null): Draft => ({
  kind: i?.kind ?? "made",
  subtype: i?.subtype ?? "crafts",
  title: i?.title ?? "",
  description: i?.description ?? "",
  price: i ? priceBoxText(i.price_cents) : "",
  lead: i ? String(i.lead_time_days) : "1",
  readyNow: i?.stock_count != null,
  stock: i?.stock_count != null ? String(i.stock_count) : "",
});

/**
 * SHO-111 (fix queue 12-03 Q2-01): the stock count the item form loaded. Every save sends it (p_expected_stock), so
 * the server keeps a count an order moved since then and refuses a changed one. After a save, `reseed` starts the
 * form's count again from the refetched items list (call it once that refetch is done).
 */
export function useLoadedStock(item: ShopItem | null, setD: Dispatch<SetStateAction<Draft>>) {
  const qc = useQueryClient();
  const [loaded, setLoaded] = useState<number | null>(item?.stock_count ?? null);
  // SHO-046: `sent` is the form a full save just sent. Unchanged since, it becomes the saved copy as the server keeps
  // it ($5 back as 5.00), so a saved item never counts as unsaved.
  const reseed = (sent?: Draft) => {
    const fresh = qc.getQueriesData<ShopItem[]>({ queryKey: ["shops", "items"] })
      .flatMap(([, list]) => list ?? []).find((i) => i.id === item?.id);
    if (!fresh) return;
    setLoaded(fresh.stock_count);
    setD((x) => (sent && JSON.stringify(x) === JSON.stringify(sent)
      ? fromItem(fresh)
      : { ...x, readyNow: fresh.stock_count != null, stock: fresh.stock_count != null ? String(fresh.stock_count) : "" }));
  };
  return { loaded, reseed };
}
