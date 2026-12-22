/**
 * The reports queue's half for a reported shop or shop item (Shops H2, 20261105182210). `reported_id` is a shops or
 * shop_items id, never a person: the name or title, owner, status and test flag are read through
 * shops_admin_reported (members and admins can't read the shop tables directly).
 */
import type { ReportedShop } from "@/lib/shops/reports";
import { report } from "@/lib/errorLogger";

// Q1947 (20261105225245): shop_talk_message, a message in a shop chat.
// SHO-336 (20261221208030): shop_custom_request, what a buyer asked for or the shop's price note on it.
const SHOP_REPORTS: readonly string[] = ["shop", "shop_item", "shop_talk_message", "shop_custom_request"];
/** A report about a shop, one of its items, a message in a shop chat, or a custom request. */
export const isShopReport = (t: string) => SHOP_REPORTS.includes(t);

/** Shops and items by id. A failed read is reported and yields an empty map (each row then reads "… unavailable"). */
export async function hydrateReportedShops(rows: { reported_type: string; reported_id: string }[]): Promise<{
  shops: Map<string, ReportedShop>;
  failed: boolean;
}> {
  const ids = [...new Set(rows.filter((r) => isShopReport(r.reported_type)).map((r) => r.reported_id))];
  const shops = new Map<string, ReportedShop>();
  if (ids.length === 0) return { shops, failed: false };
  try {
    const { fetchReportedShops } = await import("@/lib/shops/reports");
    for (const s of await fetchReportedShops(ids)) shops.set(s.kind === "shop_custom_request" ? `${s.reported_id}:${s.status}` : s.reported_id, s);
    return { shops, failed: false };
  } catch (err) {
    // Never blank the queue over a name read: reported, and the rows say the name is unavailable.
    report(err, { severity: "warning", tags: { source: "AdminReports.hydrateShops" } });
    return { shops, failed: true };
  }
}

/** SHO-336: the row behind one report. A custom request has two writers; the report is about the one who did not file it. */
export function reportedShopFor(r: { reported_type: string; reported_id: string; reporter_id: string | null }, shops: Map<string, ReportedShop>): ReportedShop | undefined {
  if (r.reported_type !== "shop_custom_request") return shops.get(r.reported_id);
  const buyer = shops.get(`${r.reported_id}:buyer`);
  return buyer && buyer.owner_id === r.reporter_id ? shops.get(`${r.reported_id}:shop`) : buyer;
}

/** What the card calls it. */
export function shopSubject(type: string, s: ReportedShop | undefined, failed: boolean): string {
  if (type === "shop_talk_message") {
    // The chat's shop, and which side wrote the message (the writer is the report's person).
    if (s) return `Message from ${s.status === "shop" ? "the shop" : "a shopper"} in "${s.label}"`;
    return failed ? "Shop message unavailable" : "Deleted shop message";
  }
  if (type === "shop_custom_request") {
    if (s) return s.status === "shop" ? `Price note from "${s.label}"` : `Custom request to "${s.label}"`;
    return failed ? "Custom request unavailable" : "Deleted custom request";
  }
  const noun = type === "shop_item" ? "Shop item" : "Shop";
  if (s) return `${noun} "${s.label}"`;
  return failed ? `${noun} unavailable` : `Deleted ${noun.toLowerCase()}`;
}

/** Still up, so the card offers the take-down: a shop not hidden, an item live or waiting. */
export function shopCanComeDown(s: ReportedShop | undefined): boolean {
  // A chat message or a custom request has nothing to take down here: the admin acts on the person who wrote it (the queue's person actions).
  if (!s || s.kind === "shop_talk_message" || s.kind === "shop_custom_request") return false;
  return s.kind === "shop" ? !s.shop_hidden : ["live", "pending_review"].includes(s.status);
}
