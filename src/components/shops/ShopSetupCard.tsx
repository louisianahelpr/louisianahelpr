/**
 * SHO-038 (deep audit 12-03): a new shop could list items and look open without a pickup address, and every buyer
 * was then refused at Pay (pickup_address_missing) while the owner was never told. The only place that said so sat
 * low on Edit my shop, below Close my shop.
 *
 * The owner's "Finish setting up your shop" card, at the top of their shop page and the Shop tab. Each row ticks
 * itself: the pickup address (read with the section's own query, so a save there updates it; left off for a shop of
 * at-home services that already takes orders without one, SHO-353), a logo and a cover,
 * and a first live item (only for a shop that sells items). The card goes away once every row is done. It shows
 * nothing while a read is loading or failed: a wrong "add your address" is worse than no card.
 */
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { fetchShop } from "@/lib/shops/api";
import { fetchShopItems } from "@/lib/shops/items";
import { fetchMyPickupAddress } from "@/lib/shops/pickupAddress";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enShopsBrowse";
import { ListRow } from "@/components/ui/ListRow";

/** Where "Add your first item" goes: the item editor's anchor on the owner's shop page. */
const ADD_ITEM_PATH = "/shops/mine#add-item";

interface Step {
  key: "pickup" | "photos" | "item";
  label: MsgKey;
  hint?: MsgKey;
  to: string;
  done: boolean;
}

export default function ShopSetupCard({ shopId }: { shopId: string }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const shop = useQuery({ queryKey: ["shops", "page", shopId], queryFn: () => fetchShop(shopId) });
  const sells = !!shop.data?.mine && !!shop.data.offers_selling;
  const pickup = useQuery({ queryKey: ["shops", "my-pickup-address"], queryFn: fetchMyPickupAddress, enabled: !!shop.data?.mine });
  const items = useQuery({ queryKey: ["shops", "items", shopId], queryFn: () => fetchShopItems(shopId), enabled: sells });

  if (!shop.data?.mine || !pickup.isSuccess || (sells && !items.isSuccess)) return null;
  const photos = shop.data.photos;
  const pickupStep: Step = { key: "pickup", label: "shb.setup.pickup", hint: "shb.setup.pickupHint", to: "/shops/mine#pickup", done: !!pickup.data };
  // SHO-353: a shop whose live items are all done at the buyer's place takes orders with no pickup address
  // (takes_orders, from shop_takes_orders), so the card does not ask for one or say buyers can't order.
  const steps: Step[] = [
    ...(pickup.data || shop.data.takes_orders !== true ? [pickupStep] : []),
    {
      key: "photos", label: "shb.setup.photos", to: "/shops/mine#photos",
      done: photos.some((p) => p.kind === "logo") && photos.some((p) => p.kind === "cover"),
    },
  ];
  if (sells) steps.push({ key: "item", label: "shb.setup.item", to: ADD_ITEM_PATH, done: (items.data ?? []).some((i) => i.status === "live") });
  if (steps.every((s) => s.done)) return null;

  return (
    <section className="liquid-glass p-card" aria-labelledby="shop-setup-heading" data-testid="shop-setup-card">
      <h2 id="shop-setup-heading" className="text-ds-16 font-semibold">{t("shb.setup.title")}</h2>
      <ul className="mt-2 divide-y divide-border">
        {steps.map((s) => (
          <li key={s.key} data-testid={`shop-setup-${s.key}`} data-done={s.done ? "true" : "false"}>
            {s.done ? (
              <p className="flex min-h-11 items-center gap-2 py-2 text-ds-13 text-muted-foreground">
                <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                <span>{t(s.label)}</span>
                <span className="sr-only">{t("shb.setup.done")}</span>
              </p>
            ) : (
              <ListRow variant="flush" className="btn-press min-h-11 items-start gap-2 px-0 py-2.5" onClick={() => navigate(s.to)}>
                <span className="flex h-5 w-4 shrink-0 items-center justify-center" aria-hidden><span className="h-2 w-2 rounded-full" style={{ backgroundColor: "hsl(var(--alert-ink))" }} /></span>
                <span className="min-w-0">
                  <span className="block text-ds-13 font-medium text-primary">{t(s.label)}</span>
                  {s.hint && <span className="block text-ds-13 text-muted-foreground">{t(s.hint)}</span>}
                </span>
              </ListRow>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
