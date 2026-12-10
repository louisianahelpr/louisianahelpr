/**
 * DEC-534 (fix queue 1203, Q4-49): one line on a job that came from Declutter, on the job page and the posted card.
 *   Setup job:     "From your Declutter purchase: Glass desk. See the order" (the buyer), "For a Declutter purchase:
 *                  Glass desk" (the Helpr; no order link, it is not their order).
 *   Haul-away job: "Hauling away: Oak dresser, Box fan", each title linking its listing for the seller who posted it.
 * Nothing for any other job, while loading, or on a failed read.
 */
import { Fragment } from "react";
import { Link } from "react-router-dom";
import { wordInLang } from "@/lib/i18n/inLang";
import { declutterOrderPath, useDeclutterJobOrigin } from "@/lib/declutter/jobOrigin";

export function DeclutterJobOrigin({ jobId, show = true, className = "" }: { jobId: string; show?: boolean; className?: string }) {
  const q = useDeclutterJobOrigin(jobId, show);
  const o = q.data;
  if (!show || !o || (o.items.length === 0 && !o.orderId)) return null;
  const link = "font-medium text-primary underline underline-offset-2";
  const titles = o.items.map((it, i) => (
    <Fragment key={`${it.id ?? ""}-${i}`}>
      {i > 0 && ", "}
      {it.id && o.kind === "haul_away" ? <Link to={`/declutter/item/${it.id}`} className={link}>{it.title}</Link> : it.title}
    </Fragment>
  ));
  const lead = o.kind === "haul_away"
    ? wordInLang("jw.page.originHaul", "Hauling away:")
    : o.orderId
      ? wordInLang("jw.page.originPurchase", "From your Declutter purchase:")
      : wordInLang("jw.page.originForPurchase", "For a Declutter purchase:");
  return (
    <p data-declutter-job-origin={o.kind} className={`text-ds-14 text-foreground break-words ${className}`}>
      <span className="text-muted-foreground">{lead}</span> {titles}
      {o.orderId && (
        <>
          {o.items.length > 0 && ". "}
          <Link to={declutterOrderPath(o.orderId)} data-declutter-job-order="" className={link}>
            {wordInLang("jw.page.originSeeOrder", "See the order")}
          </Link>
        </>
      )}
    </p>
  );
}
