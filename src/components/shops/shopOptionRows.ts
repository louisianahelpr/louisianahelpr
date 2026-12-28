/**
 * SMA-03 (audit 2026-12-27): what a combination's row starts as when the lists change. Rows were kept by their exact
 * label, so renaming "Large" to "Large 10 oz", or adding a second list, put every row back to the item's lowest price
 * with no count: the $22 size went on sale for $14. Now:
 *   - a renamed choice keeps its row (price, count, on or off);
 *   - a new list copies each old row's price to its combinations; a counted row's count starts at 0 there, because the
 *     same 4 candles can't be 4 of each scent;
 *   - a price that can't be carried starts empty, and Save waits for it.
 * An item with no options yet still starts every row at its own price.
 */
import { combinations } from "@/lib/shops/variants";

export interface RowDraft { price: string; stock: string; active: boolean }
/** One option list as typed. `id` keeps it the same list while its name and choices change. */
export interface ListDraft { id: number; name: string; values: string }

/** The lists and rows as they last stood whole; new rows are worked out from these. */
export interface OptionBase {
  lists: { id: number; choices: string[] }[];
  rows: { values: string[]; row: RowDraft }[];
}

/** "Small, Large ,small" -> ["Small", "Large"]: trimmed, blanks and repeats dropped. */
export function splitChoices(s: string): string[] {
  const out: string[] = [];
  for (const raw of s.split(",")) {
    const v = raw.trim();
    if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out;
}

/** The choice a typed one was before: itself, or the one in its place that is gone (a rename); null for a new one. */
function wasChoice(value: string, now: string[], before: string[]): string | null {
  if (before.includes(value)) return value;
  if (now.length !== before.length) return null;
  const old = before[now.indexOf(value)];
  return old !== undefined && !now.includes(old) ? old : null;
}

export function carriedRow(values: string[], lists: ListDraft[], base: OptionBase, firstPrice: string): RowDraft {
  if (base.rows.length === 0) return { price: firstPrice, stock: "", active: true };
  // A brand-new choice: when every row costs the same it costs that too; else nobody can know, so the shop types it.
  const one = base.rows[0].row.price;
  const empty: RowDraft = { price: base.rows.every((r) => r.row.price.trim() === one.trim()) ? one : "", stock: "", active: true };
  const from: (string | null | undefined)[] = [];
  for (const b of base.lists) {
    const at = lists.findIndex((l) => l.id === b.id);
    // A list that was taken out: any of its choices could be the one kept.
    if (at < 0) from.push(undefined);
    else {
      const old = wasChoice(values[at], splitChoices(lists[at].values), b.choices);
      if (old === null) return empty;
      from.push(old);
    }
  }
  const hits = base.rows.filter((r) => from.every((v, i) => v === undefined || r.values[i] === v)).map((r) => r.row);
  if (hits.length === 0) return empty;
  const price = hits.every((r) => r.price.trim() === hits[0].price.trim()) ? hits[0].price : "";
  const counted = hits.some((r) => r.stock.trim() !== "");
  const spread = lists.some((l) => !base.lists.some((b) => b.id === l.id) && splitChoices(l.values).length > 1);
  return {
    price,
    stock: !counted ? "" : hits.length === 1 && !spread ? hits[0].stock : "0",
    active: hits.some((r) => r.active),
  };
}

/** The base for what comes next, or null while a list is still empty (then the last whole one stands). */
export function optionBase(lists: ListDraft[], rowOf: (values: string[]) => RowDraft): OptionBase | null {
  const choices = lists.map((l) => splitChoices(l.values));
  if (lists.length === 0 || choices.some((c) => c.length === 0)) return null;
  return {
    lists: lists.map((l, i) => ({ id: l.id, choices: choices[i] })),
    rows: combinations(choices).map((values) => ({ values, row: rowOf(values) })),
  };
}
