import { Navigate, useLocation } from "react-router-dom";
import { ShopsGate } from "@/components/shops/shopsUi";
import { FullProfileGate } from "@/components/FullProfileGate";
import { useLanguage } from "@/lib/i18n/language";
import { shopTabUrl } from "@/lib/shops/shopTabUrl";
import "@/lib/i18n/enShopsBrowse";

/**
 * SHO-250: /shops/dashboard was a second copy of the Shops section's Shop tab, without the section's tabs and with a
 * back arrow to Browse. It is the old address of that tab now: notices, emails and Home to-dos keep linking here, and
 * their ?talk=, ?status=, ?about= and #place are kept. "Opens soon" shows first unless the 'shops' switch is on
 * (ShopsGate, Q2005) or (SHO-004, L91) the member has an open order; the full profile is asked past it (FTU-0886).
 */
export default function ShopDashboardPage() {
  const { t } = useLanguage();
  const { search, hash } = useLocation();
  return (
    <ShopsGate title={t("shb.dash.pageTitle")} backTo="/shops" allowOpenOrders>
      <FullProfileGate>
        <Navigate to={shopTabUrl(search, hash)} replace />
      </FullProfileGate>
    </ShopsGate>
  );
}
