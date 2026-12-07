import type { OrderManagerShare } from "@/lib/declutter/managerMode";
import type { CartLine } from "@/lib/declutter/api";
import type { FeeOwed } from "@/components/money/payoutProblems";
import { loadModule, untilReload } from "@/lib/loadModule";

/**
 * FTU-0082 / DEC-293 / Q4-31: Home's Declutter sale money still to send, read for useHomeMoney's sales query (the
 * rules are in homeMoney.ts's notes above hasPaidSale). Moved out of homeMoney.ts (land #5157, Q178): Home's
 * money tiles are on /home's first draw, and this read, with its four lazy imports, only runs once the cart is known,
 * so it loads beside that draw instead of riding it. No logic changed: the one line that read hasPaidSale(cart) here is now the caller's argument.
 */
// Each read is made on the loaded module, outside Vite's import().then wrapper (dynamicImportThenDoesNoWork).
const managerModeApi = () => loadModule(() => import("@/lib/declutter/managerMode"));
type HomeSales = { cents: number; count: number; titles: string[]; afterHandoverCents?: number };
// `sellerPaid` is homeMoney.ts's hasPaidSale(cart), passed in: an import of homeMoney here would make this chunk's
// preload list name Home's money chunk and everything it imports.
export async function fetchSalesToSend(uid: string, managerOn: boolean, cart: CartLine[] | null, sellerPaid: boolean): Promise<HomeSales> {
  const [{ fetchMySalePayouts }, { saleStillToSend }, { salesBeforeHandoverNet }, { fetchFeesOwed }] = await Promise.all([
    import("@/lib/declutter/salePayouts"),
    import("@/lib/declutter/payoutWords"),
    import("@/components/profile/earningsTab/salesComing"),
    import("@/components/money/payoutProblems"),
  ]);
  const shareRead: Promise<OrderManagerShare[]> = managerOn && sellerPaid ? managerModeApi().then((m) => (m ? m.fetchOrderManagerShares() : untilReload())) : Promise.resolve([]);
  const [all, shares, owed] = await Promise.all([
    fetchMySalePayouts(uid),
    shareRead.catch((): OrderManagerShare[] => []),
    sellerPaid ? fetchFeesOwed(uid).catch((): FeeOwed[] => []) : Promise.resolve([] as FeeOwed[]),
  ]);
  const rows = all.filter(saleStillToSend);
  const before = cart ? salesBeforeHandoverNet(cart, all, shares, owed) : null;
  const laterCents = before && before.cents > 0 ? before.cents : 0;
  return {
    cents: rows.reduce((n, r) => n + r.amount_cents, 0) + laterCents,
    count: rows.length + (before && laterCents > 0 ? before.count : 0),
    titles: [...rows.flatMap((r) => r.items ?? []), ...(before && laterCents > 0 ? before.titles : [])],
    ...(laterCents > 0 ? { afterHandoverCents: laterCents } : {}),
  };
}
