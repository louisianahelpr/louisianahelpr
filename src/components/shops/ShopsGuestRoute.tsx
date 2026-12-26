/**
 * SHO-001 (owner 12-03 #2 C): /shops for a signed-out visitor. Guest browsing is the aim; until it is built, a guest
 * gets a friendly page with sign-up and sign-in (never the "Log in to see Shops." wall), so a shared Shops link always
 * lands somewhere. While Shops is not open to everyone the page says ordering opens soon (PublicShopGuestSoon, the
 * shared shop page's words). A member reaches /shops through ProtectedRoute exactly as before, and a guest on an
 * order link (?tab=orders or ?tab=shop) still signs in first. Loaded lazily from App.tsx (useAuthReady pulls the
 * Supabase client, which the shell never loads), like DeclutterGuestRoute.
 */
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Store } from "lucide-react";
import AppPage from "@/components/AppPage";
import ProtectedRoute from "@/components/ProtectedRoute";
import { Button } from "@/components/ui/button";
import { useAuthReady } from "@/hooks/useAuthReady";
import { usePageMeta } from "@/hooks/usePageMeta";
import { NOINDEX_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { useOpenToEveryoneAnswer } from "@/components/landing/useSectionsOpen";
import { useLanguage } from "@/lib/i18n/language";
import { PublicShopGuestSoon } from "./PublicShopGuestSoon";
import "@/lib/i18n/enShopsBrowse";

/** The tabs a guest reaches only from an order link: those still ask them to sign in. */
const ORDER_TABS = ["orders", "shop"];
const BACK = encodeURIComponent("/shops");

function ShopsGuestLanding() {
  const { t } = useLanguage();
  // Fails closed: no answer yet, or a failed read, reads "not open", so a guest is never promised ordering early.
  const open = !!useOpenToEveryoneAnswer(true)?.has("shops");
  // The same noindex head the server answers /shops with before JavaScript (publicPageMeta.mjs, vercel.json).
  usePageMeta(NOINDEX_PAGE_META["/shops"]);
  return (
    <AppPage title={t("nav.shops")} backTo="/">
      <section className="mx-auto w-full max-w-xl space-y-4 rounded-2xl border border-border bg-card p-6 text-center" data-shops-guest="">
        <Store className="mx-auto h-10 w-10 text-primary" aria-hidden />
        <h2 className="text-ds-20 font-semibold">{t("shb.guest.title")}</h2>
        <p className="text-ds-15 text-muted-foreground">{t(open ? "shb.guest.body" : "shb.guest.bodySoon")}</p>
        {open ? (
          <div className="space-y-1">
            <Button asChild className="btn-grad-primary w-full rounded-full sm:w-auto sm:px-8">
              <Link to={`/signup?redirect=${BACK}`}>{t("shb.guest.signUp")}</Link>
            </Button>
            <p className="text-ds-13 text-muted-foreground">
              {t("shb.pub.member")}{" "}
              <Link className="link-standard inline-flex min-h-11 items-center px-1 font-semibold" to={`/login?redirect=${BACK}`}>
                {t("shb.pub.signIn")}
              </Link>
            </p>
          </div>
        ) : (
          <PublicShopGuestSoon back={BACK} />
        )}
      </section>
    </AppPage>
  );
}

/** `fallback`: the route's page-shaped frame, so ProtectedRoute's wait draws the same one as the route's Suspense. */
export default function ShopsGuestOrMember({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  const { user, isReady } = useAuthReady();
  const [params] = useSearchParams();
  if (!isReady || user || ORDER_TABS.includes(params.get("tab") ?? "")) {
    return <ProtectedRoute fallback={fallback}>{children}</ProtectedRoute>;
  }
  return <ShopsGuestLanding />;
}
