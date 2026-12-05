/**
 * Social pages (owner 12-03, slice L2): the shop page's "Find us on" row, below the about text, on the signed-in
 * ShopView and the signed-out PublicShopView alike (ShopAboutCard in ShopProfile). 20 px icons in 44 px tap targets,
 * in the order Instagram, Facebook, TikTok; only the filled links show and the row is gone when none are set.
 * Never the word "Follow" (the shop's in-app Follow button already uses it). No website (owner Q3 no).
 *
 * Web: a plain link in a new tab with rel="noopener noreferrer nofollow ugc" (member-written links: no referrer, no
 * search credit). The native app opens the same link in the in-app browser sheet (openExternalUrl), so the member
 * is never thrown out of the app into Safari.
 */
import type { MouseEvent } from "react";
import { SHOP_LINK_KINDS, safeShopLinkHref, type ShopLinkKind, type ShopLinks } from "@/lib/shops/links";
import { isNativePlatform } from "@/lib/nativeInit";
import { report } from "@/lib/errorLogger";
import { loadModule, untilReload } from "@/lib/loadModule";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enShopsBrowse";
import { SOCIAL_ICON } from "./socialIcons";

const NAME: Record<ShopLinkKind, MsgKey> = {
  instagram: "shb.social.instagram",
  facebook: "shb.social.facebook",
  tiktok: "shb.social.tiktok",
};

/** The links a shop page shows, in order; empty when there are none (or the read carried none). */
function shownShopLinks(links: Partial<ShopLinks> | null | undefined): { kind: ShopLinkKind; href: string }[] {
  return SHOP_LINK_KINDS.flatMap((kind) => {
    const href = safeShopLinkHref(kind, links?.[kind]);
    return href ? [{ kind, href }] : [];
  });
}

const externalUrlModule = () => loadModule(() => import("@/lib/openExternalUrl"));

function openInApp(e: MouseEvent<HTMLAnchorElement>, href: string) {
  if (!isNativePlatform) return;
  e.preventDefault();
  // A sheet that fails to open leaves the member on the shop page; it is reported, never swallowed.
  // The import alone in its loader, the call on its result (dynamicImportThenDoesNoWork).
  void externalUrlModule()
    .then((m) => m ?? untilReload())
    .then((m) => m.openExternalUrl(href))
    .catch((err) => report(err, { severity: "warning", tags: { source: "ShopSocialRow.openInApp" } }));
}

export function ShopSocialRow({ links }: { links: Partial<ShopLinks> | null | undefined }) {
  const { t } = useLanguage();
  const shown = shownShopLinks(links);
  if (shown.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-1 gap-y-1" data-testid="shop-social-row">
      <p className="mr-1 text-ds-13 text-muted-foreground">{t("shb.social.findUs")}</p>
      <ul className="flex items-center">
        {shown.map(({ kind, href }) => {
          const Icon = SOCIAL_ICON[kind];
          return (
            <li key={kind}>
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer nofollow ugc"
                aria-label={t(NAME[kind])}
                data-social={kind}
                className="ctl-tint inline-flex h-11 w-11 items-center justify-center rounded-full text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={(e) => openInApp(e, href)}
              >
                <Icon className="h-5 w-5" />
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
