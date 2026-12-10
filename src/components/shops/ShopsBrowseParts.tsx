/**
 * Shops Browse's own pieces (fix queue 12-03, Q2-03), kept out of ShopsHomeView so it stays one screen's wiring.
 *
 * - ShopsBrowseEmpty (SHO-003, SHO-017): the three empty answers. Nothing anywhere says what Shops is and offers "Open
 *   a free shop" (the floating pill steps aside, as NoShopYet does); a category with nothing in it names the category;
 *   a search names the words. The filtered ones offer "Show all shops", never "open a shop".
 * - HowShopsWorks (SHO-018): three short lines over the cards, hidden for good per member with "Got it".
 * - browseParamsFrom / browseParamsWith (SHO-013): the search and category live in the URL, so Back from a shop finds
 *   them (and the loaded pages, which stay in the query cache under the same key).
 *
 * Guard: src/test/fixQueue1203/q2-03.test.tsx.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Store } from "lucide-react";
import { BrowseEmptyState } from "@/components/ui/BrowseEmptyState";
import { BrowseEndCard } from "@/components/sections/BrowseEndCard";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import { Button } from "@/components/ui/button";
import { safeStorage } from "@/lib/safeStorage";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/**
 * V-441: the end of the Shops list. "That's everything for now." under one or two cards read as a dead feature; it says
 * Shops are new and offers somewhere to go: open a free shop (only without one) or Declutter's secondhand listings.
 */
export function ShopsBrowseEnd({ hasShop }: { hasShop: boolean }) {
  const { t } = useLanguage();
  return (
    <BrowseEndCard
      title={t("shb.end.title")}
      footnote={
        <span className="flex flex-wrap items-center justify-center gap-2" data-shops-browse-end="">
          {!hasShop && (
            <Button asChild size="sm" className="rounded-full">
              <Link to="/shops/mine">{t("shb.end.open")}</Link>
            </Button>
          )}
          <Button asChild size="sm" variant="outline" className="rounded-full">
            <Link to="/declutter">{t("shb.end.declutter")}</Link>
          </Button>
        </span>
      }
    />
  );
}

/** The search words and category group Browse opens with, from `?q=` and `?group=`. */
export function browseParamsFrom(params: URLSearchParams): { q: string; group: string | null } {
  return { q: params.get("q") ?? "", group: params.get("group") || null };
}

/** `params` with Browse's words and group set (or dropped); every other param (the tab) is kept. */
export function browseParamsWith(params: URLSearchParams, q: string, group: string | null): URLSearchParams {
  const next = new URLSearchParams(params);
  if (q) next.set("q", q);
  else next.delete("q");
  if (group) next.set("group", group);
  else next.delete("group");
  return next;
}

export function ShopsBrowseEmpty({ searched, groupLabel, hasShop, onShowAll }: {
  /** The words the server searched ("" for none). */
  searched: string;
  /** The picked category group's name, or null for every shop. */
  groupLabel: string | null;
  /** The member has a shop, or we don't know yet: no "Open a free shop" (their floating "+ Add an item" stays). */
  hasShop: boolean;
  onShowAll: () => void;
}) {
  const { t } = useLanguage();
  const showAll = (
    <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onShowAll}>
      {t("shb.showAll")}
    </Button>
  );
  if (searched) {
    return (
      <BrowseEmptyState
        icon={Store}
        title={groupLabel ? t("shb.noMatchQIn", { q: searched, group: groupLabel }) : t("shb.noMatchQ", { q: searched })}
        body={t("shb.noMatchBody")}
        action={showAll}
      />
    );
  }
  if (groupLabel) {
    return <BrowseEmptyState icon={Store} title={t("shb.noGroup", { group: groupLabel })} body={t("shb.noGroupBody")} action={showAll} />;
  }
  return (
    <BrowseEmptyState
      icon={Store}
      title={t("shb.emptyTitle")}
      body={hasShop ? t("shb.emptyBodyHasShop") : t("shb.emptyBody")}
      action={hasShop ? undefined : (
        <>
          {/* Its own "Open a free shop" is here: the floating pill steps aside (NoShopYet's rule). */}
          <HideSectionCreateFab />
          <Button asChild variant="primary" size="lg" className="rounded-full px-8">
            <Link to="/shops/mine">{t("shb.openFreeShop")}</Link>
          </Button>
        </>
      )}
    />
  );
}

/** Per member, so a shared phone shows it to each person once. */
export const howShopsWorksKey = (userId: string | null | undefined) => `helpr_shops_how_hidden_${userId ?? "guest"}`;

export function HowShopsWorks({ userId, hasShop }: { userId: string | null | undefined; hasShop: boolean }) {
  const { t } = useLanguage();
  const key = howShopsWorksKey(userId);
  // Read on every render, so the member's own answer counts even when their id arrives after the first paint.
  const [hiddenNow, setHidden] = useState(false);
  if (hiddenNow || safeStorage.getItem(key) === "1") return null;
  const hide = () => {
    safeStorage.setItem(key, "1");
    setHidden(true);
  };
  return (
    <section className="liquid-glass p-card text-ds-13" aria-labelledby="how-shops-works" data-testid="how-shops-works">
      <div className="flex items-start justify-between gap-3">
        <h2 id="how-shops-works" className="text-ds-16 font-semibold">{t("shb.how.title")}</h2>
        <Button type="button" variant="link" size="sm" className="-mt-2 shrink-0 px-1 text-ds-13 font-semibold" aria-label={t("shb.how.hideAria")} onClick={hide}>
          {t("shb.how.hide")}
        </Button>
      </div>
      <ul className="mt-1 space-y-1 text-muted-foreground">
        <li>{t("shb.how.line1")}</li>
        <li>{t("shb.how.line2")}</li>
        <li>{t("shb.how.line3")}</li>
      </ul>
      {!hasShop && (
        <Link to="/shops/mine" className="mt-2 inline-flex min-h-11 items-center font-semibold text-primary">
          {t("shb.how.business")}
        </Link>
      )}
    </section>
  );
}
