import { giftGuides as G } from "@/content/giftGuides";
import { report } from "@/lib/errorLogger";
import { loadModule } from "@/lib/loadModule";
import { dismissHint, seen } from "./GiftHint";

/**
 * FTU-1519: the first tap on an Amazon cart icon says once that it opens Amazon's cart in a new tab (the icon alone can
 * read as our own cart). The toast code loads only on that tap, never on the page's first paint.
 */
const AMAZON_CART_HINT = "amazon-cart";
export const amazonCartTapped = () => {
  if (seen(AMAZON_CART_HINT)) return;
  dismissHint(AMAZON_CART_HINT);
  void loadModule(() => import("@/lib/toast")).then(
    (m) => m?.successToast(G.amazonCartHint),
    (e) => report(e as Error, { tags: { source: "GiftGuideView.amazonCartHint" } }),
  );
};
