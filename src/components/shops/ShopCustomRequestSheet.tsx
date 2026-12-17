/**
 * Custom orders (20261106202917): on a shop's page, a member asks the shop for something made to order. Shown only
 * while the shop takes custom orders (shops.custom_orders, the shop's own setting) and never to the owner; the
 * server checks every rule again (shops_send_custom_request). The shop is told and answers with a price.
 */
import ShopMyStrikes from "./ShopMyStrikes";
import { useShopsPausedForMe } from "./ShopEditNotices";
import { useState } from "react";
import { Link } from "react-router-dom";
import { DatePickerField } from "@/components/DatePickerField";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { fetchCustomOrders } from "@/lib/shops/orders";
import { CUSTOM_REQUEST_MAX, sendCustomRequest } from "@/lib/shops/customRequests";
import { louisianaToday } from "@/lib/shops/preorders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { ShopCard } from "./ShopProfile";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/** S2-021: the wanted date's bounds, as the server checks them (tomorrow to 180 days out), in Louisiana's day
 * (shops_send_custom_request's v_today), whatever the device's zone. */
export function wantedDateBounds(now = new Date()): { min: string; max: string } {
  const [y, m, d] = louisianaToday(now.getTime()).split("-").map(Number);
  const at = (days: number) => new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  return { min: at(1), max: at(180) };
}

export default function ShopCustomRequestSheet({ shopId }: { shopId: string }) {
  const mode = useQuery({ queryKey: ["shops", "custom-orders", shopId], queryFn: () => fetchCustomOrders(shopId) });
  // SHO-511: the custom-order card in the member's language.
  const { t } = useLanguage();
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  // S2-021 (Shops audit 2): an optional "Need it by" date (the server took one, the form never sent it). The shop sees
  // "Wanted by", and an unanswered request ends on that day.
  const [needBy, setNeedBy] = useState("");
  const bounds = wantedDateBounds();
  // SHO-420: at the Shops strike limit the server refuses a request (shop_strikes_blocked); say so up front instead.
  const struck = useShopsPausedForMe();
  const send = useMutation({
    mutationFn: () => sendCustomRequest(shopId, text, needBy || null),
    onSuccess: () => {
      setSent(true);
      setText("");
      setNeedBy("");
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  // Off, not loaded, or unreadable: nothing to offer (the shop's page stands without it).
  if (!mode.data || mode.data === "off") return null;
  const trimmed = text.trim();
  return (
    <ShopCard id="shop-custom-request" title={t("shb.sp.cr.title")}>
      {struck ? (
        <ShopMyStrikes />
      ) : sent ? (
        <div className="space-y-2" role="status">
          {/* S2-021: "from there" now links to where the price shows up. */}
          <p className="text-ds-13">
            {t("shb.sp.cr.sentBefore")}{" "}
            <Link to="/shops/orders" className="font-semibold underline underline-offset-2">{t("shb.tab.myOrders")}</Link>{t("shb.sp.cr.sentAfter")}
          </p>
          <Button type="button" variant="outline" onClick={() => setSent(false)}>{t("shb.sp.cr.again")}</Button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-ds-13 text-muted-foreground">
            {/* Half up front is hidden while deposit_not_ready is on (shops audit 11-08 #1): every request is paid in full. */}
            {t("shb.sp.cr.intro")}
          </p>
          <Label htmlFor="shop-custom-request-text">{t("shb.sp.cr.label")}</Label>
          <Textarea
            id="shop-custom-request-text"
            value={text}
            maxLength={CUSTOM_REQUEST_MAX}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("shb.sp.cr.placeholder")}
          />
          <p className="text-ds-11 text-muted-foreground">{t("shb.sp.cr.count", { n: text.length, max: CUSTOM_REQUEST_MAX })}</p>
          <Label htmlFor="shop-custom-request-need-by">{t("shb.sp.cr.needBy")}</Label>
          {/* SHO-190: the same day picker as the order form (days outside the bounds grey out), opening on the first day
              it can be; the optional date can be cleared. */}
          <DatePickerField id="shop-custom-request-need-by" value={needBy} min={bounds.min} max={bounds.max} openAt={bounds.min}
            onChange={setNeedBy} placeholder={t("shb.sp.cr.pickDay")} aria-describedby="shop-custom-request-need-by-hint" />
          {needBy && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setNeedBy("")} data-testid="shop-custom-request-clear-date">
              {t("shb.sp.cr.clearDate")}
            </Button>
          )}
          <p id="shop-custom-request-need-by-hint" className="text-ds-11 text-muted-foreground">
            {t("shb.sp.cr.needByHint")}
          </p>
          <Button type="button" className="btn-grad-primary w-full" disabled={!trimmed || send.isPending || (needBy !== "" && (needBy < bounds.min || needBy > bounds.max))} onClick={() => send.mutate()}>
            {send.isPending ? t("shb.sp.cr.sending") : t("shb.sp.cr.send")}
          </Button>
        </div>
      )}
    </ShopCard>
  );
}
