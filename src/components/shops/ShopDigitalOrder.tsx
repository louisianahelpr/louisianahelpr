/**
 * A digital download on an order card (owner 11-08; migrations 20261108182917 + 20261108185110).
 * Buyer: one Download button per file (a fresh 10-minute link per tap, from shop-digital), for as long as the account
 * exists; and, in the 72 hours after buying, "Report a problem with the file" (broken or not as described only).
 * Shop: what it gets and when (72 hours after the sale unless the buyer reports a problem).
 * SHO-255 review: once the buyer reported a problem with the file, the shop can tell its side (ShopProblemSide) and the
 * buyer can take the report back (BuyerProblemNotice), as on every other Shops order. One notice per side.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeRadio } from "@/components/ui/NativeRadio";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { digitalPayoutAt, formatCents, setupFeeChargedCents, SHOP_SERVICE_FEE_INCLUDED, type ShopOrder } from "@/lib/shops/orders";
import {
  digitalDownloadUrl,
  digitalReportHoursLeft,
  fetchOrderDigitalFiles,
  fileSizeLabel,
  openDigitalDownload,
  reportDigitalProblem,
} from "@/lib/shops/digitalFiles";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { shopWords } from "@/lib/shops/shopWords";
import { fetchHandover } from "@/lib/shops/handoverBatch";
import { BuyerProblemNotice, ShopProblemSide } from "@/components/shops/ShopProblemSides";
import "@/lib/i18n/enShopOrders";
import { getLang, useLanguage } from "@/lib/i18n/language";

export default function ShopDigitalOrder({ order, side }: { order: ShopOrder; side: "buyer" | "shop" }) {
  const { t } = useLanguage();
  const paid = !!order.captured_at && (order.status === "accepted" || order.status === "handed_over");
  if (side === "shop") return <ShopSide order={order} />;
  return (
    <div className="space-y-2" data-testid="shop-digital-order">
      <p className="text-ds-11 text-muted-foreground">
        {/* SHO-365 (fix queue 12-15): the download card reads in the member's language. */}
        {t("sho.dl.price", { amount: formatCents(order.items_cents) })}
        {order.tax_cents > 0 ? t("sho.dl.plusTax", { amount: formatCents(order.tax_cents) }) : ""}
        {setupFeeChargedCents(order) > 0 ? t("sho.dl.plusSetup", { amount: formatCents(setupFeeChargedCents(order)) }) : ""}.
        {` ${shopWords(SHOP_SERVICE_FEE_INCLUDED)}`}
      </p>
      {order.status === "expired" && order.close_reason === "amount_mismatch" ? (
        // SHO-362: a different billing address on the card page stopped the purchase; say why and offer it again.
        <div className="space-y-1" data-testid="shop-digital-order-mismatch">
          <p className="text-ds-13">{t("sho.dl.mismatch")}</p>
          {order.shop_id && order.shop_order_lines[0]?.item_id ? (
            <Link to={`/shops/${order.shop_id}?buy=${order.shop_order_lines[0].item_id}`} className="text-ds-13 font-semibold underline underline-offset-2">
              {t("sho.dl.buyAgain")}
            </Link>
          ) : null}
        </div>
      ) : null}
      {paid ? <BuyerFiles order={order} /> : order.status === "accepted" ? (
        // SHO-361: paid, but the capture isn't recorded yet; the list re-reads until the Download button can show.
        <p className="text-ds-13 text-muted-foreground" role="status" data-testid="shop-digital-order-finishing">{t("sho.dl.finishing")}</p>
      ) : null}
    </div>
  );
}

/** SHO-354: the order's handover row (problem_at is set once the buyer reports a problem with the file). */
function useDigitalHandover(order: ShopOrder) {
  return useQuery({
    queryKey: ["shops", "handover", order.id],
    queryFn: () => fetchHandover(order.id),
    enabled: order.status === "accepted",
  });
}

/** SHO-255 review: refresh the queries that draw a download's card (its handover row and the side's order list). */
function useRefreshDigital(order: ShopOrder, side: "buyer" | "shop") {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["shops", "handover", order.id] });
    void qc.invalidateQueries({ queryKey: ["shops", side === "shop" ? "shop-orders" : "my-orders"] });
  };
}

/** "Sat, Dec 6 at 3:10 PM", Louisiana time, in the member's language. */
function payoutWhen(capturedAt: string): string {
  const at = digitalPayoutAt(capturedAt);
  const es = getLang() === "es";
  const locale = es ? "es-US" : "en-US";
  const day = at.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" });
  const time = at.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
  return es ? `${day} a las ${time}` : `${day} at ${time}`;
}

function ShopSide({ order }: { order: ShopOrder }) {
  const { t } = useLanguage();
  const handover = useDigitalHandover(order);
  const refresh = useRefreshDigital(order, "shop");
  const h = handover.data ?? null;
  const reported = order.status === "accepted" && !!h?.problem_at;
  return (
    <div className="space-y-2">
      {/* SHO-368: a whole sentence that says when the shop is paid. */}
      <p className="text-ds-11 text-muted-foreground" data-testid="shop-digital-order-shop">
        {order.status === "accepted" && !reported && order.captured_at
          ? t("sho.dl.shopGets", { amount: formatCents(order.items_cents), when: payoutWhen(order.captured_at) })
          : order.status === "handed_over"
            ? t("sho.dl.shopPaid", { amount: formatCents(order.items_cents) })
            : t("sho.dl.shopPrice", { amount: formatCents(order.items_cents) })}
      </p>
      {/* The shop viewing its own order is its seller, so the side's photo goes under the seller's own folder. */}
      {reported && order.seller_id && <ShopProblemSide order={order} h={h} userId={order.seller_id} canAnswer onChanged={refresh} />}
    </div>
  );
}

function BuyerFiles({ order }: { order: ShopOrder }) {
  const { t } = useLanguage();
  const files = useQuery({ queryKey: ["shops", "order-digital-files", order.id], queryFn: () => fetchOrderDigitalFiles(order.id) });
  const open = useMutation({
    // A fresh link each tap (SHO-352): the same tab saves it on the web, the in-app browser sheet opens it in the app.
    mutationFn: async (fileId: string) => openDigitalDownload(await digitalDownloadUrl(fileId)),
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  const hoursLeft = digitalReportHoursLeft(order.captured_at);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<"broken" | "not_as_described">("broken");
  const [note, setNote] = useState("");
  const handover = useDigitalHandover(order);
  const reportedAt = handover.data?.problem_at ?? null;
  // SHO-255 review: a report the buyer took back can't be sent again (20261209091011), so the link stays hidden.
  const withdrawn = !!handover.data?.problem_withdrawn_at;
  // SHO-354: refresh the queries that draw this card (My orders and its handover row), so the link goes away.
  const refresh = useRefreshDigital(order, "buyer");
  const report = useMutation({
    mutationFn: () => reportDigitalProblem(order.id, reason, note),
    onSuccess: () => {
      toast(t("sho.dl.reportedToast"));
      setReporting(false);
      refresh();
    },
    onError: (err) => {
      toast.error(shopsErrorMessage(err));
      if ((err as { message?: unknown })?.message === "already_reported") {
        setReporting(false);
        refresh();
      }
    },
  });

  if (files.isError) {
    return (
      <div role="alert" className="space-y-1">
        <ReportErrorScreen source="ShopDigitalOrder.files" title={t("sho.dl.loadFailed")} />
        <p className="text-ds-13">{t("sho.dl.loadFailed")}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => void files.refetch()}>{t("sho.dl.tryAgain")}</Button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {(files.data ?? []).map((f) => (
          <li key={f.file_id} className="flex flex-wrap items-center gap-2 rounded-xl border border-border px-3 py-2">
            <FileDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-ds-13">{f.file_name}</span>
            <span className="text-ds-11 text-muted-foreground">{fileSizeLabel(f.byte_size)}</span>
            <Button type="button" size="sm" className="btn-grad-primary" disabled={open.isPending} onClick={() => open.mutate(f.file_id)}>
              {t("sho.dl.download")}
            </Button>
          </li>
        ))}
      </ul>
      {order.status === "accepted" && reportedAt && (
        <div data-testid="shop-digital-reported">
          <BuyerProblemNotice order={order} h={handover.data ?? null} onChanged={refresh} />
        </div>
      )}
      {order.status === "accepted" && hoursLeft > 0 && !reporting && !reportedAt && !withdrawn && !handover.isLoading && (
        <InlineTextButton onClick={() => setReporting(true)}>{t("sho.dl.reportLink")}</InlineTextButton>
      )}
      {reporting && !reportedAt && !withdrawn && (
        <div className="space-y-2 rounded-xl border border-border p-3" data-testid="shop-digital-report">
          <fieldset className="space-y-1">
            <legend className="text-ds-13 font-medium">{t("sho.dl.whatsWrong", { n: hoursLeft })}</legend>
            <label className="flex min-h-11 items-center gap-2 text-ds-13">
              <NativeRadio name={`dl-reason-${order.id}`} checked={reason === "broken"} onChange={() => setReason("broken")} />
              {t("sho.dl.broken")}
            </label>
            <label className="flex min-h-11 items-center gap-2 text-ds-13">
              <NativeRadio name={`dl-reason-${order.id}`} checked={reason === "not_as_described"} onChange={() => setReason("not_as_described")} />
              {t("sho.dl.notAsDescribed")}
            </label>
          </fieldset>
          <div className="space-y-1.5">
            <Label htmlFor={`dl-note-${order.id}`}>{t("sho.dl.tellUs")}</Label>
            <Textarea id={`dl-note-${order.id}`} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setReporting(false)}>{t("sho.dl.cancel")}</Button>
            <Button type="button" size="sm" disabled={report.isPending || note.trim().length === 0} onClick={() => report.mutate()}>
              {t("sho.dl.sendReport")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
