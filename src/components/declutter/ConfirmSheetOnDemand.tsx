/**
 * The shared ConfirmSheet (DeclutterConfirmSheet.tsx), its code fetched when it is needed (Q178, 12-22): statically it
 * put the sheet, the dialog primitives and their scroll lock (~14 KB gz) in front of the item page's and the Selling
 * tab's first draw, for a question nobody has asked yet. Screens those two routes draw first import it from here.
 *
 * The chunk is fetched once the page has settled, or on the first open. After its first open the sheet stays mounted,
 * so closing it animates and hands focus back as before.
 * Guard: src/test/confirmSheetOnDemand.test.tsx.
 */
import { lazy, Suspense, useEffect, useState, type ComponentProps } from "react";
import { backgroundImport } from "@/lib/chunkReload";
import { loadModule, untilReload } from "@/lib/loadModule";
import { whenPageSettled } from "@/lib/pageSettled";
import type { ConfirmSheet as Sheet } from "./DeclutterConfirmSheet";

const LazyConfirmSheet = lazy(() => loadModule(() => import("./DeclutterConfirmSheet")).then((m) => (m ? { default: m.ConfirmSheet } : untilReload())));

let warmed = false;
/** One page-settle watch for the whole page, not one per sheet. */
function warmOnce() {
  if (warmed) return;
  warmed = true;
  // A failed warm-up is quiet: the first open fetches it again, with the shared recovery.
  whenPageSettled(() => { backgroundImport(() => import("./DeclutterConfirmSheet"), "declutter-confirm-sheet").catch(() => {}); });
}

export function ConfirmSheet(props: ComponentProps<typeof Sheet>) {
  const [used, setUsed] = useState(props.open);
  if (props.open && !used) setUsed(true);
  useEffect(warmOnce, []);
  if (!used) return null;
  return <Suspense fallback={null}><LazyConfirmSheet {...props} /></Suspense>;
}
