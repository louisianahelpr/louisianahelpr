/**
 * FTU-1266: loads the guest Deliver explainer (GuestDeliverIntro) for DeclutterGuestHome, from its own tiny chunk.
 *
 * A dynamic import's preload list lives in the file that holds the import (src/boot/declutterRoute.ts says the same).
 * GuestDeliverIntro's list (the Deliver explainer, its pay rules and words, about 1.6 KB raw) sat in DeclutterGuestHome,
 * which DeclutterPage imports statically, so every member's Selling first screen downloaded it (land #5221, 12-09: the
 * /declutter?tab=selling critical-path budget went red at 512 KB gzip of 487 + 5%). Here only a guest who opened a
 * "Deliver for pay" link fetches it, one network round later. Its one static import, loadModule, is boot code, so the
 * first hop's list is this file alone.
 */
import { loadModule, untilReload } from "@/lib/loadModule";

export const loadGuestDeliverIntro = () =>
  loadModule(() => import("./GuestDeliverIntro")).then((m) => (m ? { default: m.GuestDeliverIntro } : untilReload()));
