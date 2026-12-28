import { fetchMyItemPrivate } from "@/lib/declutter/api";

/**
 * A listing's private row for a screen that cannot go on without it (editing the listing, its offer rules). The seller's
 * own item with no saved pickup answers with no row since 20261228060557; read as data, the edit form would wait for it
 * forever, so here "no row" is the error it always was.
 */
export async function itemPrivateRow(itemId: string) {
  const row = await fetchMyItemPrivate(itemId);
  if (!row) throw new Error("item_not_found");
  return row;
}
