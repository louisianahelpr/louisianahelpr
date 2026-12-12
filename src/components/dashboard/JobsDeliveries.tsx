/**
 * OWN-6 (owner, Dec 11: "Yes, show in both"): the open deliveries from Declutter's Deliver tab, as one small group on
 * the Jobs list. The same read (fetchOpenTasks), so the same server rules decide who sees one and the same areas (never
 * an address) are all it can show. A card opens that delivery on the Deliver tab, where it is accepted: there is no
 * second way to take one here, and a delivery is never a `jobs` row (no job count, pin, save or apply).
 *
 * Loaded by JobsDeliveriesSlot after the job list is on screen. It draws nothing while it loads, when there is none and
 * when the read fails or is refused: Jobs never waits for it and never shows its error.
 */
import { Link } from "react-router-dom";
import { ChevronRight, Truck } from "lucide-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FallbackImg } from "@/components/declutter/FallbackImg";
import { JOB_CARD_MEDIA_ROW, JOB_CARD_ROW_FRAME, JOB_ROW_CHEVRON, JOB_ROW_MEDIA } from "@/components/job/cardGeometry";
import { photoPublicUrl } from "@/lib/declutter/api";
import { formatPrice } from "@/lib/declutter/distance";
import { firstDeliveryPay } from "@/lib/declutter/firstDeliveryPay";
import { fetchOpenTasks, type OpenTask } from "@/lib/helprTasks/api";
import { useDeliverFirstPayFee } from "@/lib/helprTasks/deliverFirstPay";
import { deliveriesForJobs, type JobsBoardFilters } from "@/lib/helprTasks/jobsBoard";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang, useLanguage } from "@/lib/i18n/language";

/** The jobs stay the list's subject: this many deliveries, then a link to the rest on the Deliver tab. */
const JOBS_DELIVERIES_SHOWN = 3;
const DELIVER_TAB = "/declutter?tab=deliver";

const sizeWord = (size: OpenTask["size"]) =>
  size === "xl" ? wordInLang("jh.dlv.sizeXl", "Needs a truck and two people")
    : size === "large" ? wordInLang("jh.dlv.sizeLarge", "Needs a truck")
      : wordInLang("jh.dlv.sizeSmall", "Fits in a car");

/** FTUD-114: "Pick up by Sun · 7 mi", the pickup deadline's day in Central time and the trip's miles, before a tap. */
export function pickupByLine(latestPickupAt: string, tripMiles: number): string {
  const day = new Date(latestPickupAt).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", timeZone: "America/Chicago" });
  return wordInLang("jh.dlv.by", `Pick up by ${day} · ${tripMiles} mi`, { day, mi: tripMiles });
}

export interface JobsDeliveriesProps {
  userId: string;
  where: { lat: number; lng: number } | null;
  filters: JobsBoardFilters;
  /** When the job list was last read: a pull to refresh reads the deliveries again too. */
  refreshKey?: number;
}

export default function JobsDeliveries({ userId, where, filters, refreshKey }: JobsDeliveriesProps) {
  useLanguage();
  // Under "helpr-tasks", so taking or giving back a delivery anywhere re-reads this group (invalidateTasks).
  const open = useQuery({
    queryKey: ["helpr-tasks", "open", "jobs", userId, where?.lat ?? null, where?.lng ?? null, refreshKey ?? 0],
    queryFn: () => fetchOpenTasks(where),
    placeholderData: keepPreviousData,
    meta: { persist: false },
  });
  const { feeCents, feeKnown } = useDeliverFirstPayFee();
  const tasks = open.isError ? [] : deliveriesForJobs(open.data ?? [], filters);
  if (tasks.length === 0) return null;
  return (
    <section aria-labelledby="jobs-deliveries-title" data-jobs-deliveries="" className="pb-4 pt-2">
      <h2 id="jobs-deliveries-title" className="text-ds-15 font-semibold">{wordInLang("jh.dlv.title", "Deliveries you can take")}</h2>
      <ul>
        {tasks.slice(0, JOBS_DELIVERIES_SHOWN).map((t) => (
          <li key={t.task_id}>
            <Link to={`${DELIVER_TAB}&task=${t.task_id}`} data-jobs-delivery="" className={`${JOB_CARD_ROW_FRAME} block transition-colors lg:hover:bg-muted/50`}>
              <span className={`${JOB_CARD_MEDIA_ROW} gap-3 py-2.5`}>
                <span className={`${JOB_ROW_MEDIA} flex items-center justify-center bg-muted text-muted-foreground`}>
                  <Truck aria-hidden className="h-5 w-5" />
                  {t.photo_path && <FallbackImg src={photoPublicUrl(t.photo_path)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-ds-12 font-semibold text-primary">{wordInLang("jh.dlv.kind", "Delivery")}</span>
                  <span className="block truncate text-ds-15 font-semibold">{t.title}</span>
                  <span className="block text-ds-12 text-muted-foreground">
                    {wordInLang("jh.dlv.route", `${t.pickup_area} to ${t.dropoff_area}`, { from: t.pickup_area, to: t.dropoff_area })}
                    {" · "}{sizeWord(t.size)}
                  </span>
                  <span className="block text-ds-12 text-muted-foreground" data-jobs-delivery-by="">{pickupByLine(t.latest_pickup_at, t.trip_miles)}</span>
                </span>
                {/* The Deliver card's own figure: what this Helpr takes home, not shown until the setup fee is known. */}
                {feeKnown && (
                  <span className="shrink-0 text-ds-15 font-bold tabular-nums" data-jobs-delivery-pay="">
                    <span className="sr-only">{wordInLang("jh.dlv.pay", "Your pay")} </span>
                    {formatPrice(firstDeliveryPay(t.take_home_cents, feeCents).cents)}
                  </span>
                )}
                <span className={JOB_ROW_CHEVRON}><ChevronRight aria-hidden className="h-4 w-4" /></span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {tasks.length > JOBS_DELIVERIES_SHOWN && (
        <Link to={DELIVER_TAB} data-jobs-deliveries-all="" className="inline-flex min-h-11 items-center text-ds-13 font-semibold link-standard">
          {wordInLang("jh.dlv.seeAll", `See all ${tasks.length} deliveries`, { n: tasks.length })}
        </Link>
      )}
    </section>
  );
}
