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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { fetchCustomOrders } from "@/lib/shops/orders";
import { CUSTOM_REQUEST_MAX, sendCustomRequest } from "@/lib/shops/customRequests";
import { addRequestPhotos } from "@/lib/shops/requestPhotos";
import { louisianaToday } from "@/lib/shops/preorders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { ShopRequestPhotoPicker } from "./ShopRequestPhotos";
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
  const qc = useQueryClient();
  const [text, setText] = useState("");
  // SHO-342: a refusal (contact details, 3 open requests) shows under the text the buyer has to change, not in a toast.
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // S2-021 (Shops audit 2): an optional "Need it by" date (the server took one, the form never sent it). The shop sees
  // "Wanted by", and an unanswered request ends on that day.
  const [needBy, setNeedBy] = useState("");
  const bounds = wantedDateBounds();
  // SHO-327: up to 3 photos, held on the device until the request exists. The ones that didn't go stay for a retry:
  // the request itself is already with the shop, so a failed photo never reads as a failed request.
  const [photos, setPhotos] = useState<File[]>([]);
  const [unsent, setUnsent] = useState<{ requestId: string; files: File[] } | null>(null);
  // SHO-420: at the Shops strike limit the server refuses a request (shop_strikes_blocked); say so up front instead.
  const struck = useShopsPausedForMe();
  const send = useMutation({
    mutationFn: async () => {
      const requestId = await sendCustomRequest(shopId, text, needBy || null);
      return { requestId, files: await addRequestPhotos(requestId, photos) };
    },
    onSuccess: (left) => {
      setUnsent(left.files.length > 0 ? left : null);
      setPhotos([]);
      setSent(true);
      setText("");
      setNeedBy("");
      setError(null);
      // SHO-337: the confirmation links to My orders, so the request list is read fresh there.
      void qc.invalidateQueries({ queryKey: ["shops", "custom-requests"] });
    },
    onError: (err) => setError(shopsErrorMessage(err)),
  });
  const retryPhotos = useMutation({
    mutationFn: async (left: { requestId: string; files: File[] }) => ({ ...left, files: await addRequestPhotos(left.requestId, left.files) }),
    onSuccess: (left) => {
      setUnsent(left.files.length > 0 ? left : null);
      void qc.invalidateQueries({ queryKey: ["shops", "custom-requests"] });
    },
    onError: (err) => setError(shopsErrorMessage(err)),
  });
  // Off, not loaded, or unreadable: nothing to offer (the shop's page stands without it).
  if (!mode.data || mode.data === "off") return null;
  const trimmed = text.trim();
  // SHO-337: a date outside tomorrow to 180 days (typed, or a stale value) says why Send is greyed out.
  const needByOut = needBy !== "" && (needBy < bounds.min || needBy > bounds.max);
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
          {unsent && (
            <div className="space-y-2" data-testid="shop-custom-request-photos-unsent">
              <p className="text-ds-13 text-destructive-ink">
                {unsent.files.length === 1 ? t("shb.sp.cr.photosFailed1") : t("shb.sp.cr.photosFailed", { n: unsent.files.length })}
              </p>
              <Button type="button" variant="outline" disabled={retryPhotos.isPending} onClick={() => retryPhotos.mutate(unsent)}>
                {retryPhotos.isPending ? t("shb.sp.cr.photosRetrying") : t("shb.sp.cr.photosRetry")}
              </Button>
            </div>
          )}
          <Button type="button" variant="outline" disabled={retryPhotos.isPending} onClick={() => { setUnsent(null); setSent(false); }}>{t("shb.sp.cr.again")}</Button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-ds-13 text-muted-foreground">
            {/* Half up front is hidden while deposit_not_ready is on (shops audit 11-08 #1): every request is paid in full. */}
            {t("shb.sp.cr.intro")}
          </p>
          {/* SHO-342: each label, field and hint is its own group. */}
          <div className="space-y-1.5">
            <Label htmlFor="shop-custom-request-text">{t("shb.sp.cr.label")}</Label>
            <Textarea
              id="shop-custom-request-text"
              value={text}
              maxLength={CUSTOM_REQUEST_MAX}
              onChange={(e) => { setText(e.target.value); setError(null); }}
              placeholder={t("shb.sp.cr.placeholder")}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "shop-custom-request-error" : undefined}
            />
            <p className="text-ds-11 text-muted-foreground">{t("shb.sp.cr.count", { n: text.length, max: CUSTOM_REQUEST_MAX })}</p>
            {error && (
              <p id="shop-custom-request-error" role="alert" className="text-ds-11 text-destructive-ink">{error}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="shop-custom-request-need-by">{t("shb.sp.cr.needBy")}</Label>
            <div className="flex items-center gap-2">
              <DatePickerField id="shop-custom-request-need-by" className="min-w-0 flex-1" value={needBy} min={bounds.min} max={bounds.max} openAt={bounds.min}
                onChange={setNeedBy} placeholder={t("shb.sp.cr.needByPick")}
                aria-describedby="shop-custom-request-need-by-hint" aria-invalid={needByOut || undefined} />
              {/* SHO-190: DatePickerField can't clear a picked day, and this one is optional. */}
              {needBy !== "" && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setNeedBy("")} data-testid="shop-custom-request-clear-date">{t("shb.sp.cr.needByClear")}</Button>
              )}
            </div>
            <p id="shop-custom-request-need-by-hint" className={needByOut ? "text-ds-11 text-destructive-ink" : "text-ds-11 text-muted-foreground"}>
              {needByOut ? t("shb.sp.cr.needByRange") : t("shb.sp.cr.needByHint")}
            </p>
          </div>
          <ShopRequestPhotoPicker photos={photos} setPhotos={setPhotos} busy={send.isPending} />
          <Button type="button" className="btn-grad-primary w-full" disabled={!trimmed || send.isPending || needByOut} onClick={() => send.mutate()}>
            {send.isPending ? t("shb.sp.cr.sending") : t("shb.sp.cr.send")}
          </Button>
        </div>
      )}
    </ShopCard>
  );
}
