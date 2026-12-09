/**
 * SHO-274 (12-03): under the buyer's pickup address, when the shop is open to pick up. Before the shop marks the
 * order ready, the ready date's weekday ("Open Fri 9 AM to 5 PM"); once it is ready, today's hours ("Open today ...")
 * when the shop opens today. A shop with no hours listed says to message it (the Message button is on the card).
 */
import { useQuery } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import { parseLocalDate } from "@/lib/dateUtils";
import { fmtTime } from "@/lib/shops/hours";
import { louisianaNow } from "@/lib/shops/louisianaClock";
import { fetchShopHoursForOrder } from "@/lib/shops/pickupAddress";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopOrders";

type Slot = { weekday: number; opens: string; closes: string };

export function pickupHoursLine(
  hours: readonly Slot[],
  readyDate: string,
  ready: boolean,
  t: (key: "sho.hoursRange" | "sho.openOn" | "sho.openToday" | "sho.noHours", vars?: Record<string, string>) => string,
  now: Date = new Date(),
): string | null {
  if (hours.length === 0) return t("sho.noHours");
  const range = (slots: readonly Slot[]) => slots.map((h) => t("sho.hoursRange", { opens: fmtTime(h.opens), closes: fmtTime(h.closes) })).join(", ");
  const today = hours.filter((h) => h.weekday === louisianaNow(now).weekday);
  if (ready && today.length > 0) return t("sho.openToday", { hours: range(today) });
  const date = parseLocalDate(readyDate);
  const onDay = hours.filter((h) => h.weekday === date.getDay());
  if (onDay.length === 0) return null;
  return t("sho.openOn", { day: date.toLocaleDateString(undefined, { weekday: "short" }), hours: range(onDay) });
}

export default function ShopOrderPickupHours({ shopId, readyDate, ready }: { shopId: string; readyDate: string; ready: boolean }) {
  const q = useQuery({
    queryKey: ["shops", "order-shop-hours", shopId],
    queryFn: () => fetchShopHoursForOrder(shopId),
    staleTime: 10 * 60_000,
  });
  const { t } = useLanguage();
  if (!q.data) return null;
  const line = pickupHoursLine(q.data, readyDate, ready, t);
  if (!line) return null;
  return (
    <p className="flex items-start gap-2 px-3 text-ds-13" data-testid="shop-order-pickup-hours">
      <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
    </p>
  );
}
