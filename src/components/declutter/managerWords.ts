/**
 * FTU-0849 (fix queue 1203 Q4-56): the manager cards' words in the member's language. managerMode.ts keeps its English
 * shareWords / splitWords for the tests that compare them; the screens read these,
 * which say the same thing through t() (dsl.mgr.* in enDeclSell.ts, Spanish in esDeclSell.ts).
 */
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import type { ManagerGrant, ManagerPart } from "@/lib/declutter/managerMode";

/** The parts' names (the screens word "list" for whose drafts they are, dsl.mgr.partSendDrafts*). */
export const MANAGER_PART_WORDS: Record<ManagerPart, () => string> = {
  list: () => t("dsl.mgr.partSendDrafts"),
  prices: () => t("dsl.mgr.part.prices"),
  offers: () => t("dsl.mgr.part.offers"),
  messages: () => t("dsl.mgr.part.messages"),
  pickups: () => t("dsl.mgr.part.pickups"),
};

const dollars = (c: number) => (c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2));

/** "20% of each sale" / "$5 per item sold": shareWords, in the member's language. */
export function shareLine(g: Pick<ManagerGrant, "share_type" | "share_pct" | "share_cents">): string {
  if (g.share_type === "percent") return t("dsl.mgr.sharePct", { pct: g.share_pct ?? 0 });
  return t("dsl.mgr.shareFlat", { dollars: dollars(g.share_cents ?? 0) });
}

/** "$40 sale · $8 to Dana · $32 to you": splitWords, in the member's language. */
export function splitLine(itemsCents: number, managerCents: number, managerName: string): string {
  const d = (c: number) => `$${dollars(c)}`;
  return t("dsl.mgr.split", { sale: d(itemsCents), manager: d(managerCents), name: managerName, rest: d(itemsCents - managerCents) });
}
