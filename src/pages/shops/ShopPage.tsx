import { Suspense } from "react";
import ShopPageLoading, { ShopPageChecking, ShopPageReads } from "@/components/shops/ShopPageLoading";
import { lazyWithPreload } from "@/lib/lazyWithPreload";
import { useFeatureStatus } from "@/hooks/useFeature";
import { ShopsCheckFailed } from "@/components/shops/shopsUi";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

// SHO-156: each view is its own chunk, so a signed-out visitor never downloads the ordering and checkout code.
// The reads start beside it (ShopPageReads), and for a member while the switch answer is still on its way.
const MemberChunk = lazyWithPreload(() => import("@/components/shops/ShopView"));
const PublicChunk = lazyWithPreload(() => import("@/components/shops/PublicShopView"));
const preloadMember = () => MemberChunk.preload();

function ShopView() {
  return (
    <>
      <ShopPageReads view="member" />
      <Suspense fallback={<ShopPageLoading />}><MemberChunk /></Suspense>
    </>
  );
}

function PublicShopView() {
  return (
    <>
      <ShopPageReads view="public" />
      <Suspense fallback={<ShopPageLoading />}><PublicChunk /></Suspense>
    </>
  );
}

/**
 * /shops/:id is open to anyone with the link (SH2b, owner 2026-10-19). A
 * member with the 'shops' switch gets the full page (follow, order, owner
 * tools); everyone else, signed out included, gets the public page
 * (shops_public_shop), which asks them to sign in to order or message.
 * Nothing paints until the switch answer is in (settled is immediate when
 * signed out), so a member never sees the public page flash first.
 * The member view follows the LAST SUCCESSFUL answer: a background refetch
 * that errors does not swap a member's page for the public one mid-visit;
 * only a successful "off" does (lead re-review #3). Every read behind
 * ShopView is gated on the server, so a stale "on" shows nothing it shouldn't.
 */
export default function ShopPage() {
  const { settled, lastAnswer } = useFeatureStatus("shops");
  // SHO-006: a member whose switch read failed (no answer yet) gets Try again, not the public page's "opens soon".
  const { failed, tryAgain } = useFeatureStatus("shops");
  // SHO-014: the title is the shop page's own word ("Tienda" in Español), as PublicShopView says it.
  const { t } = useLanguage();
  if (lastAnswer === true) return <ShopView />;
  if (failed && lastAnswer === null) return <ShopsCheckFailed title={t("shb.pub.shop")} backTo="/" sectionRoot={false} onRetry={tryAgain} />;
  if (settled) return <PublicShopView />;
  return <ShopPageChecking preloadMember={preloadMember} />;
}
