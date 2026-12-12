import type { DeclutterItem } from "@/lib/declutter/api";
import { t } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclPanels";

const WAY_ORDER = ["porch", "meetup", "seller_delivery", "delivery"] as const;

/** FTU-1212: the ways the seller ticked, in checkout's order and words ("Porch pickup", "Meet at a safe spot"). */
export function handoverWays(item: DeclutterItem, read?: readonly string[] | null): string[] {
  const have = item.handovers ?? read;
  const ways = WAY_ORDER.filter((w) => have?.includes(w));
  if (ways.length) return ways.map((w) => t(`ho.title.${w}` as MsgKey));
  return item.porch_ok !== false ? [t("ho.title.porch")] : [];
}
