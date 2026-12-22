import { Button } from "@/components/ui/button";
import "@/lib/i18n/enMessages";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import { shopsErrorMessage } from "@/lib/shops/errors";
import type { useMyShopTalks } from "@/lib/shops/useMyShopTalks";

/** SHO-400: "Show older chats" under a list with another page; the words change if that page didn't load. */
export function OlderShopTalks({ talks }: { talks: ReturnType<typeof useMyShopTalks> }) {
  useLanguage();
  if (!talks.hasNextPage) return null;
  return (
    <div className="space-y-1 pt-2">
      <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={talks.isFetchingNextPage}
        onClick={() => void talks.fetchNextPage()} data-shop-talks-older="">
        {talks.isFetchingNextPage ? tr("msg.shop.loading") : tr("msg.shop.older")}
      </Button>
      {talks.isFetchNextPageError && <p role="alert" className="text-ds-13 text-destructive-ink">{shopsErrorMessage(talks.error)}</p>}
    </div>
  );
}
