/**
 * The Deliver tab's list of open deliveries. Split out of DeclutterDeliveryViews (at its size limit) for FTU-1283: a
 * "New delivery near you" notice links /declutter?view=deliver&task=<id>; when that delivery is not in the list any
 * more, say so instead of leaving the Helpr to hunt for it.
 */
import { useSearchParams } from "react-router-dom";
import { OpenTaskRow } from "./DeliverOpenTaskRow";
import { t as tl, useLanguage } from "@/lib/i18n/language";
import type { OpenTask } from "@/lib/helprTasks/api";
import "@/lib/i18n/enDeclSell";

export function DeliverOpenList({ list, blocked }: { list: OpenTask[]; blocked: boolean }) {
  useLanguage();
  const named = useSearchParams()[0].get("task");
  const gone = !!named && !list.some((t) => t.task_id === named);
  return (
    <>
      {gone && <p className="text-sm font-semibold" role="status" data-open-task-gone="">{tl("ddv.q5141.taskGone")}</p>}
      <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3" data-open-list="">{list.map((t) => <OpenTaskRow key={t.task_id} t={t} blocked={blocked} named={t.task_id === named} />)}</ul>
    </>
  );
}
