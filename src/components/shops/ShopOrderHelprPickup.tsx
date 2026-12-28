/**
 * The shop's side of a Helpr delivery on its order card: who picks it up and when, and "didn't come" once that time is
 * past. Taken out of ShopOrderCard.tsx unchanged (12-28), so the card stays under the file size limit.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { fetchOrderHelprTask, reportHelprNoShow } from "@/lib/shops/delivery";
import { fetchTaskView } from "@/lib/helprTasks/api";
import { fetchHelprNoShowReport } from "@/lib/declutter/noHelpr";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { shopLocale } from "@/lib/shops/shopLocale";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopOrders";

/** The server's "didn't come" opens 15 minutes after the booked pickup time (shop_report_helpr_no_show: too_early). */
const NO_SHOW_AFTER_MS = 15 * 60_000;
// SSH-11: in the app's language and Louisiana time, not the phone's.
const pickupWhen = (iso: string) =>
  new Date(iso).toLocaleString(shopLocale(), { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * The shop's view of the Helpr pickup (lead 11-07): who is booked and when (shops_order_helpr_task, 20261107164311,
 * then helpr_task_view as the task's pickup contact), and the "didn't come" button only from 15 minutes after the
 * booked time, while it is still booked, not handed over and no problem holds the order. Before that the server
 * answered too_early to a button that showed all along.
 */
export function HelprPickup({ orderId }: { orderId: string }) {
  const task = useQuery({ queryKey: ["shops", "order-helpr-task", orderId], queryFn: () => fetchOrderHelprTask(orderId) });
  const taskId = task.data ?? null;
  const view = useQuery({
    queryKey: ["helpr-tasks", "view", taskId],
    queryFn: () => fetchTaskView(taskId as string),
    enabled: !!taskId,
    meta: { persist: false },
  });
  const report = useQuery({
    queryKey: ["helpr-tasks", "no-show", taskId],
    queryFn: () => fetchHelprNoShowReport(taskId as string),
    enabled: !!taskId,
    meta: { persist: false },
  });
  const slot = view.data?.status === "accepted" ? view.data.pickup_slot_start : null;
  const opensAt = slot ? new Date(slot).getTime() + NO_SHOW_AFTER_MS : null;
  // The button appears on its own when the time comes, without a reload.
  const [now, setNow] = useState(() => Date.now());
  const { t } = useLanguage();
  useEffect(() => {
    if (opensAt === null || opensAt <= now) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(opensAt - now + 500, 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [opensAt, now]);
  if (task.isError || view.isError) {
    return (
      <p className="text-ds-13">
        {t("sho.helprTimeFailed")}{" "}
        <InlineTextButton className="underline" onClick={() => { void task.refetch(); if (taskId) void view.refetch(); }}>{t("sho.tryAgain")}</InlineTextButton>
      </p>
    );
  }
  const v = view.data;
  if (!taskId || !v) return null;
  // SHO-279: once the shop reported the Helpr, the card says where it stands (not the link again).
  if (report.data) {
    const who = v.helpr_first_name ?? t("sho.yourHelpr");
    return (
      <p role="status" className="text-ds-13" data-testid="shop-helpr-no-show-told">
        {report.data.answered_at
          ? t("sho.nh.answered", { who })
          : report.data.settled_at
            ? t("sho.nh.noAnswer", { who })
            : t("sho.nh.told", { who, when: pickupWhen(report.data.answer_by) })}
      </p>
    );
  }
  if (v.status === "open") return <p className="text-ds-13" data-testid="shop-helpr-pickup">{t("sho.noHelprYet")}</p>;
  if (!slot) return null;
  const canReport = opensAt !== null && now >= opensAt && !v.problem_open && !v.handed_over_at;
  return (
    <>
      <p className="text-ds-13" data-testid="shop-helpr-pickup">{t("sho.helprPicksUp", { name: v.helpr_first_name ?? t("sho.yourHelpr"), when: pickupWhen(slot) })}</p>
      {canReport && <HelprNoShowButton orderId={orderId} taskId={taskId} />}
    </>
  );
}

/**
 * The shop says the booked Helpr didn't come (shop_report_helpr_no_show, 20261106211136). Shown by HelprPickup from
 * 15 minutes after the booked pickup time; the server still checks the time and the booking and answers in words.
 * Two taps: the first asks, the second sends.
 */
function HelprNoShowButton({ orderId, taskId }: { orderId: string; taskId: string }) {
  const [asking, setAsking] = useState(false);
  const { t } = useLanguage();
  const qc = useQueryClient();
  const report = useMutation({
    mutationFn: () => reportHelprNoShow(orderId),
    onSuccess: () => {
      setAsking(false);
      toast(t("sho.noShowSent"));
      // SHO-279: the card re-reads the task and the report, so the link goes and where it stands shows.
      void qc.invalidateQueries({ queryKey: ["helpr-tasks", "view", taskId] });
      void qc.invalidateQueries({ queryKey: ["helpr-tasks", "no-show", taskId] });
      void qc.invalidateQueries({ queryKey: ["shops", "order-helpr-task", orderId] });
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  if (!asking) {
    return (
      <InlineTextButton onClick={() => setAsking(true)} data-testid="shop-helpr-no-show">
        {t("sho.helprDidntCome")}
      </InlineTextButton>
    );
  }
  return (
    <div className="space-y-2 rounded-xl bg-muted/60 p-3" role="group" aria-label={t("sho.helprDidntCome")}>
      <p className="text-ds-13">{t("sho.noShowAsk")}</p>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" disabled={report.isPending} onClick={() => report.mutate()}>
          {report.isPending ? t("sho.sending") : t("sho.yesTellThem")}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={report.isPending} onClick={() => setAsking(false)}>
          {t("sho.notNow")}
        </Button>
      </div>
    </div>
  );
}
