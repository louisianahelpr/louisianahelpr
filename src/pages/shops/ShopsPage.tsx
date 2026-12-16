import { useSearchParams } from "react-router-dom";
import { ShopsGate } from "@/components/shops/shopsUi";
import ShopsHomeView from "@/components/shops/ShopsHomeView";
import { SectionGateFrame } from "@/components/sections/SectionGateFrame";
import { useLanguage } from "@/lib/i18n/language";
import { usePageMeta } from "@/hooks/usePageMeta";
import { NOINDEX_PAGE_META } from "@/lib/publicPageMeta.mjs";
import "@/lib/i18n/enShopsBrowse";

/** "Opens soon" unless the hidden 'shops' switch is on (ShopsGate, Q2005); while it loads, the settled section header
 * (SectionGateFrame: no back arrow, owner 2026-10-28). */
const OPEN_ORDER_TABS = ["orders", "shop"];

export default function ShopsPage() {
  // SHO-004 (L91): with Shops switched off, the Orders tab (buyer) and the Shop tab (Mark ready, Handed over) still
  // open for a member with an open order; Browse stays "Coming soon".
  const [params] = useSearchParams();
  // SHO-014: "Tiendas" in Español, as the dock says it.
  const { t } = useLanguage();
  // SHO-001: the same noindex head the server answers /shops with before JavaScript (publicPageMeta.mjs).
  usePageMeta(NOINDEX_PAGE_META["/shops"]);
  return (
    <ShopsGate title={t("nav.shops")} skeleton={<SectionGateFrame section="shops" label={t("shb.loading")} />} allowOpenOrders={OPEN_ORDER_TABS.includes(params.get("tab") ?? "")}>
      <ShopsHomeView />
    </ShopsGate>
  );
}
