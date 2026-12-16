/**
 * The Shop tab's header (See my shop / Share my shop) and footer (Licensed & Insured), in their own module so
 * /shops/dashboard (ShopDashboardPage, where Home to-dos, notices and the shop page's button land) shows the same
 * screen as /shops?tab=shop without loading Browse (SHO-099).
 */
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, ExternalLink, Share2, ShieldCheck } from "lucide-react";
import { SectionActionPill } from "@/components/ui/SectionActionPill";
import { fetchShop } from "@/lib/shops/api";
import { shareShop } from "@/lib/shops/publicShop";
import { categoryLabel, useShopCategories } from "./shopsUi";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/** See my shop + Share my shop, on top of the Shop tab. */
// SHO-043: the ONE share helper (publicShop.shareShop): without Web Share it copies the link and SAYS so (shareNative's
// visible confirmation), with the shop's name and what it is. Its page read is the setup card's, so no extra request.
export function MyShopActions({ shopId }: { shopId: string }) {
  const { t } = useLanguage();
  const shop = useQuery({ queryKey: ["shops", "page", shopId], queryFn: () => fetchShop(shopId) });
  const categories = useShopCategories();
  const share = () => {
    const s = shop.data;
    void shareShop({ id: shopId, name: s?.name || t("shb.shareTitle"), category_label: s && categories.data ? categoryLabel(categories.data, s.category) : null, area_label: s?.area_label ?? null });
  };
  return (
    <div className="flex gap-2" data-testid="my-shop-actions">
      <SectionActionPill asChild variant="outline" className="flex-1">
        <Link to={`/shops/${shopId}`}>
          <ExternalLink className="w-4 h-4" aria-hidden /> {t("shb.seeMyShop")}
        </Link>
      </SectionActionPill>
      <SectionActionPill className="flex-1" onClick={share}>
        <Share2 className="w-4 h-4" aria-hidden /> {t("shb.shareMyShop")}
      </SectionActionPill>
    </div>
  );
}

/** Shop settings (the last row under the dashboard's "Shop settings" head): Licensed & Insured moved here from the Profile list (owner, 2026-10-19); same route. */
export function ShopSettings() {
  const { t } = useLanguage();
  return (
    <section className="flex flex-col gap-2" aria-label={t("shb.settings")}>
      {/* Area 07 M5/M4: no head of its own; it sits under the dashboard's one "Shop settings" head (ShopSectionHead). */}
      <div className="liquid-glass overflow-hidden">
        <Link to="/profile?tab=credentials" className="btn-press flex items-center gap-3 px-4 py-3" data-testid="shop-licensed-insured">
          <span className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <ShieldCheck className="w-[18px] h-[18px]" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-ds-15 font-semibold">{t("shb.licensed")}</span>
            <span className="block text-ds-13 text-muted-foreground">{t("shb.licensedSub")}</span>
          </span>
          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden />
        </Link>
      </div>
    </section>
  );
}
