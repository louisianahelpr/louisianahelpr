/**
 * Declutter "Add a Helpr" (owner 2026-10-16; docs/specs/declutter-add-a-helpr.md).
 * On the buyer's paid order: one tap books a Helpr to move the item to their
 * place (GROW-5, "Need help moving it?"), put it together, hang it on the wall
 * or set it up there. Each choice opens Post a
 * Job pre-filled; the buyer sets the price and pays like any job, and the job
 * is linked back here. Behind the hidden switch 'declutter_add_helpr'; the
 * server refuses anyone it is off for (20261017073146).
 */
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { useFeature } from "@/hooks/useFeature";
import { useAgeGate } from "@/hooks/useAgeGate";
import { fetchSetupHelpr, isBookedSetupJob, setupKindsFor } from "@/lib/declutter/setupHelpr";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { ErrorState } from "@/components/ui/ErrorState";
import { t, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclDeliver";

/** DEC-538: a booked job is already paid for, so "Open" read like nothing happened; each status says where it stands. */
const BOOKED_WORDS: Record<string, MsgKey> = {
  open: "ddw.add.st.waiting", accepted: "ddw.add.st.booked", in_progress: "ddw.add.st.working", completed: "ddw.add.st.done",
  pending_approval: "ddw.add.st.check", revision_requested: "ddw.add.st.redo", disputed: "ddw.add.st.problem",
  cancelled: "ddw.add.st.cancelled",
};

export function AddHelprPanel({ orderId, bookedOnly = false, handedOver = false }: {
  orderId: string;
  /** BUY-22: the buyer has the item, so "Move it to my place" no longer fits; set-up choices stay. */
  handedOver?: boolean;
  /** BUY-31: the item is going back or on hold, so no new offer; a Helpr already booked still shows. */
  bookedOnly?: boolean;
}) {
  const on = useFeature("declutter_add_helpr");
  useLanguage();
  // Under 18 cannot post a job (Q1586(c)): the choices grey out and say why.
  const { underAge, explain, gatedProps } = useAgeGate();
  const info = useQuery({
    queryKey: ["declutter", "setup-helpr", orderId],
    queryFn: () => fetchSetupHelpr(orderId),
    enabled: on,
  });
  if (!on) return null;
  // item_not_found = the offer's window closed (30 days after the handover) or
  // the order was refunded with no job booked: nothing to offer, so nothing shows (money review #5).
  if (info.isError && (info.error as { message?: string })?.message === "item_not_found") return null;
  if (info.isError) {
    return <ErrorState variant="inline" title={t("ddw.add.loadErr")} body={declutterErrorMessage(info.error)} onRetry={() => void info.refetch()} />;
  }
  if (!info.data) return null;
  const booked = info.data.jobs.filter(isBookedSetupJob);
  // Only the choices these items can need (audit #27: "Put it together" on a mug); none and nothing booked = no panel.
  const kinds = setupKindsFor(info.data.item_details, info.data.handover).filter((k) => !(handedOver && k === "move"));
  if (booked.length === 0 && (bookedOnly || kinds.length === 0)) return null;
  return (
    <section className="space-y-2 rounded-xl border border-border p-3" aria-label={t("ddw.add.aria")}>
      {!bookedOnly && <h3 className="text-ds-13 font-semibold">{kinds.includes("move") ? t("ddw.add.move") : t("ddw.add.hand")}</h3>}
      {booked.length > 0 && (
        <ul className="space-y-1 text-ds-13">
          {booked.map((j) => (
            <li key={j.job_id}>
              <Link to={`/jobs/${j.job_id}`} className="font-medium underline underline-offset-2">{j.title}</Link>
              {" · "}{BOOKED_WORDS[j.status] ? t(BOOKED_WORDS[j.status]) : t("ddw.add.posted")}
            </li>
          ))}
        </ul>
      )}
      {/* DEC-526 (fix queue 12-03 Q4-54): a refunded order still lists the job booked for it (declutter_setup_helpr
          answers with the jobs and nothing to offer), and says the job is not called off with the sale. */}
      {booked.length > 0 && info.data.status === "refunded" && <p className="text-ds-13 text-muted-foreground" data-helpr-still-booked="">{t("ddw.add.stillBooked")}</p>}
      {/* DEC-520: a booked "Move it to my place" job sends a Helpr to the seller's for the buyer; the job itself never
          carries the seller's address (open jobs are shown to every Helpr), so the buyer passes it and the code on. */}
      {!handedOver && info.data.status !== "refunded" && booked.some((j) => j.category === "moving") && (
        <p className="text-ds-13 text-muted-foreground" data-move-share-code="">{t("ddw.add.shareCode")}</p>
      )}
      {kinds.length > 0 && !bookedOnly && (
        <>
        <p className="text-ds-13 text-muted-foreground">
          {kinds.includes("move")
            ? t("ddw.add.moveBody2")
            : t("ddw.add.handBody2")}
        </p>
        {/* FTUD-100: "Move it to my place" is not the flat $5/$50 Helpr delivery (picked only at checkout); it says so. */}
        {kinds.includes("move") && <p className="text-ds-13 text-muted-foreground" data-move-not-delivery="">{t("ddw.add.notDelivery")}</p>}
        <div className="flex flex-wrap gap-2">
          {kinds.map((k) => (
            // FTU-0994 / FTU-1167: the shared outline Button, not a hand-made pill.
            <Button key={k} asChild variant="outline" size="wrapSm" className="rounded-full" data-add-helpr-choice={k}>
              <Link
                to={`/post-job?declutterOrder=${encodeURIComponent(orderId)}&help=${k}`}
                {...gatedProps("post")}
                onClick={(e) => { if (underAge) { e.preventDefault(); explain("post"); } }}
              >
                {t(`ddw.add.k.${k}`)}
              </Link>
            </Button>
          ))}
        </div>
        </>
      )}
    </section>
  );
}
