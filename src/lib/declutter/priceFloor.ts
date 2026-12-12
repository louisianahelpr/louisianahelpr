import { dollarsToCents } from "@/lib/declutter/money";

/**
 * FTUD-128: "Lowest you'll take" is optional. Left blank, the lowest price saved is the price itself, which is how a
 * listing with no price drops and no automatic counters is stored (20261211004000). Typed, it is that amount.
 */
export function priceEditorFloorCents(floor: string, priceCents: number | null): number | null {
  return floor.trim() === "" ? priceCents : dollarsToCents(floor);
}
