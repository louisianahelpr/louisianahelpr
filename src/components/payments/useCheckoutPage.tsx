/**
 * Opens whichever payment page the server answered with (src/lib/payments/checkoutPage.ts): Stripe's hosted page
 * through openExternalUrl (the app's in-app browser sheet; a navigation on the web), or, on the website, Stripe's
 * Embedded Checkout inside our own sheet. Render `sheet` once in the component; call `open(page, onClose)` where the
 * code called openExternalUrl(url, onClose) before.
 *
 * `onClose` keeps openExternalUrl's meaning: "the buyer is back, refetch", never "paid" (the webhook is the only
 * source of truth). `hostedInstead` (optional) asks the server for Stripe's hosted page: used at once when the sheet's
 * code cannot be downloaded, and by the sheet's own button when Stripe's form cannot load.
 *
 * A completed embedded payment does not close the sheet: Stripe sends the tab to the session's return_url, the same
 * page the hosted flow lands on.
 */
import { lazy, Suspense, useCallback, useRef, useState, type ReactNode } from "react";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { usePageRestored } from "@/hooks/usePageRestored";
import { loadModule } from "@/lib/loadModule";
import { CheckoutRefusedError, type CheckoutPage, type OpenCheckoutPage } from "@/lib/payments/checkoutPage";
import { report } from "@/lib/errorLogger";
import { wordInLang } from "@/lib/i18n/inLang";
import { toast } from "sonner";

// Lazy: Stripe.js and React Stripe load only when an embedded page opens (vite.config.ts names the chunk "stripe";
// scripts/check-deferred-vendors.mjs keeps it off every page's boot).
const EmbeddedCheckoutSheet = lazy(() => import("./EmbeddedCheckoutSheet"));
const loadSheet = () => loadModule(() => import("./EmbeddedCheckoutSheet"));

type EmbeddedPage = Extract<CheckoutPage, { kind: "embedded" }>;

async function openHosted(page: CheckoutPage, onClose?: () => void): Promise<void> {
  if (page.kind !== "hosted") throw new Error("asked for a hosted payment page and got an embedded one");
  await openExternalUrl(page.url, onClose);
}

export function useCheckoutPage(): { open: OpenCheckoutPage; sheet: ReactNode } {
  const [embedded, setEmbedded] = useState<{ page: EmbeddedPage; onClose?: () => void; hostedInstead?: () => Promise<CheckoutPage> } | null>(null);
  const leftForStripe = useRef(false);
  const open = useCallback<OpenCheckoutPage>(async (page, onClose, hostedInstead) => {
    if (page.kind === "hosted") {
      await openExternalUrl(page.url, onClose);
      return;
    }
    // The chunk is fetched BEFORE the sheet mounts, so a failed download (offline, a deploy replaced the chunk) rejects
    // here, into the caller's own catch (its error toast, Pay pressable again), instead of throwing inside Suspense.
    // null: a stale chunk's recovery reload is already on its way (loadModule), so nothing opens.
    try {
      if (!(await loadSheet())) return;
    } catch (err) {
      if (!hostedInstead) throw err;
      report(err, { tags: { area: "embedded_checkout", fallback: "hosted" } });
      await openHosted(await hostedInstead(), onClose);
      return;
    }
    setEmbedded({ page, onClose, hostedInstead });
  }, []);
  const close = () => {
    leftForStripe.current = false;
    setEmbedded(null);
    embedded?.onClose?.();
  };
  // Back from Stripe's page restored this one with the unusable sheet still up (see openStripesPage).
  usePageRestored(() => { if (leftForStripe.current) close(); });
  /** True once the tab is on its way to Stripe's page. */
  const openStripesPage = async ({ hostedInstead, onClose }: NonNullable<typeof embedded>): Promise<boolean> => {
    if (!hostedInstead) return false;
    try {
      // The sheet stays up while the tab leaves: closing it steps history back (useCloseOnBack), which would cancel
      // the navigation it raced.
      await openHosted(await hostedInstead(), onClose);
      leftForStripe.current = true;
      return true;
    } catch (err) {
      report(err, { tags: { area: "embedded_checkout", fallback: "hosted" } });
      toast.error(err instanceof CheckoutRefusedError ? err.message : wordInLang("dck.ec.hostedFail", "We couldn't open Stripe's page. Try again."));
      return false;
    }
  };
  const sheet = embedded ? (
    <Suspense fallback={null}>
      <EmbeddedCheckoutSheet
        clientSecret={embedded.page.clientSecret}
        publishableKey={embedded.page.publishableKey}
        onUseHosted={embedded.hostedInstead ? () => openStripesPage(embedded) : undefined}
        onClose={close}
      />
    </Suspense>
  ) : null;
  return { open, sheet };
}
