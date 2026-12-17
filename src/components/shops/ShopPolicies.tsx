/**
 * SH12 (lead 2026-10-19): an Etsy-style "Shop policies" card on the shop page,
 * for members and for anyone with the link. One short line per rule, in the
 * order sheet's own words (shopPolicyLines -> cancelPolicyText, ORDER_HOLD_TEXT).
 * Only for a shop that sells. Sits near the end of the page with the FAQs, so
 * arriving on its own moves nothing above it.
 */
import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarX2, CreditCard, FileDown, Hourglass } from "lucide-react";
import { ErrorState } from "@/components/ui/ErrorState";
import { fetchShopPolicies, shopPolicyLines } from "@/lib/shops/faqs";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { ShopCard } from "./ShopProfile";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

export default function ShopPolicies({ shopId }: { shopId: string }) {
  // One heading id per instance (A0-L1): the error card and the list never share a literal.
  const headId = useId();
  // SHO-511: the card reads in the member's language.
  const { t } = useLanguage();
  const policies = useQuery({ queryKey: ["shops", "policies", shopId], queryFn: () => fetchShopPolicies(shopId) });
  if (policies.isError && !policies.data) {
    return (
      <ShopCard id={headId} title={t("shb.sp.policies")}>
        <ErrorState variant="inline" title={t("shb.sp.policiesFailed")} body={shopsErrorMessage(policies.error)} onRetry={() => void policies.refetch()} />
      </ShopCard>
    );
  }
  if (!policies.data) return null;
  return (
    <ShopCard id={headId} title={t("shb.sp.policies")}>
      <ul className="space-y-2">
        {shopPolicyLines(policies.data).map((l) => (
          <li key={l.key} className="flex gap-2.5 text-ds-13" data-testid={`shop-policy-${l.key}`}>
            {l.key === "cancel" ? <CalendarX2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              : l.key === "preorder" ? <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              : l.key === "download" ? <FileDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              : <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
            <p className="min-w-0"><span className="font-semibold">{l.label}:</span> <span className="text-muted-foreground">{l.text}</span></p>
          </li>
        ))}
      </ul>
    </ShopCard>
  );
}
