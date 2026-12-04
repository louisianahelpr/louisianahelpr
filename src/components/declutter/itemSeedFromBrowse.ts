import type { QueryClient } from "@tanstack/react-query";
import type { DeclutterItem, DeclutterPhoto } from "@/lib/declutter/api";

// Moved out of DeclutterItemView.tsx unchanged (god-component ratchet, 2026-12-03).

/** The columns every item read returns (ITEM_COLUMNS in src/lib/declutter/myReads.ts): a cached row without them is not used. */
const SEED_KEYS = ["id", "seller_id", "status", "title", "category", "condition_stars", "delivery_size", "price_cents", "current_price_cents", "area_lat", "area_lng"] as const;
/**
 * DEC-061 (fix queue 1203 Q4-17): a card tap from Browse already holds this row in ["declutter","live"] (the same
 * ITEM_COLUMNS read), so the page paints from it while the fresh read runs, instead of a full skeleton.
 */
export function seedItemFromBrowse(qc: QueryClient, itemId: string): DeclutterItem | undefined {
  const rows = qc.getQueryData<unknown>(["declutter", "live"]);
  if (!Array.isArray(rows)) return undefined;
  const row = rows.find((r): r is DeclutterItem => !!r && typeof r === "object" && (r as { id?: unknown }).id === itemId);
  if (!row || !SEED_KEYS.every((k) => k in row)) return undefined;
  return row;
}
/** DEC-061: Browse's photo read (["declutter","photos","<ids>"]) holds every photo of the items it asked for. */
export function seedPhotosFromBrowse(qc: QueryClient, itemId: string): DeclutterPhoto[] | undefined {
  for (const [key, data] of qc.getQueriesData<unknown>({ queryKey: ["declutter", "photos"] })) {
    const ids = typeof key[2] === "string" ? key[2].split(",") : [];
    if (!ids.includes(itemId) || !Array.isArray(data)) continue;
    return (data as DeclutterPhoto[]).filter((p) => p && p.item_id === itemId && typeof p.storage_path === "string");
  }
  return undefined;
}
