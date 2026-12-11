import { fetchMyItems, fetchUnansweredQuestions } from "@/lib/declutter/api";
import { fetchMyTrades } from "@/lib/declutter/trades";
import { fetchBundleRequests } from "@/lib/declutter/bundleRequest";

/**
 * DEC-465: one row of the badge read's 'seller_asks' section (my_badge_reads, migration 20261211190000): what a buyer
 * asked this seller that still waits on them. `due` is the answer-by (a question has none); `count` is a bundle's items.
 */
export interface SellerAskRow {
  kind: "question" | "trade" | "bundle";
  id: string;
  item_id: string | null;
  title: string | null;
  due: string | null;
  count: number | null;
}

/**
 * The OLD calls behind that section, made only when the badge read could not answer it (not deployed, failed, or the
 * section came back null): the listings, the unanswered questions on live or paused ones, the open trade offers and
 * the open bundle requests, the same reads Selling's own tab makes. Same rows as the section.
 */
export async function fetchSellerAsksOld(uid: string): Promise<SellerAskRow[]> {
  const [mine, trades, bundles] = await Promise.all([fetchMyItems(uid), fetchMyTrades("seller", uid), fetchBundleRequests("seller", uid)]);
  const askable = (mine ?? []).filter((i) => i.status === "live" || i.status === "paused");
  const titles = new Map(askable.map((i) => [i.id, i.title]));
  const questions = askable.length ? await fetchUnansweredQuestions(askable.map((i) => i.id)) : [];
  const out: SellerAskRow[] = [];
  for (const q of questions) if (titles.has(q.item_id)) out.push({ kind: "question", id: q.id, item_id: q.item_id, title: titles.get(q.item_id) ?? null, due: null, count: null });
  for (const t of trades) if (t.status === "open") out.push({ kind: "trade", id: t.id, item_id: t.item?.id ?? null, title: t.item?.title ?? null, due: t.respond_by, count: null });
  for (const b of bundles ?? []) out.push({ kind: "bundle", id: b.id, item_id: null, title: null, due: b.respond_by, count: b.items.length });
  return out;
}
