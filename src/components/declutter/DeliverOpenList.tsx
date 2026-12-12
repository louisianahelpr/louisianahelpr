/**
 * The Deliver tab's list of open deliveries. Split out of DeclutterDeliveryViews (at its size limit) for FTU-1283: a
 * "New delivery near you" notice links /declutter?view=deliver&task=<id>; when that delivery is not in the list any
 * more, say so instead of leaving the Helpr to hunt for it.
 */
import { useEffect, useState } from "react";
import { useInRouterContext, useSearchParams } from "react-router-dom";
import { OpenTaskRow } from "./DeliverOpenTaskRow";
import { t as tl, useLanguage } from "@/lib/i18n/language";
import type { OpenTask } from "@/lib/helprTasks/api";
import "@/lib/i18n/enDeclSell";

/** helpr_tasks_open_near returns at most this many rows, so a full list can be missing a delivery that is still open. */
const OPEN_LIST_CAP = 50;

type Props = { list: OpenTask[]; blocked: boolean };

function ListBody({ list, blocked, named, shown }: Props & { named: string | null; shown: boolean }) {
  useLanguage();
  const gone = !!named && !shown && !list.some((t) => t.task_id === named) && list.length < OPEN_LIST_CAP;
  return (
    <>
      {gone && <p className="text-sm font-semibold" role="status" data-open-task-gone="">{tl("ddv.q5141.taskGone")}</p>}
      <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3" data-open-list="">
        {list.map((t) => <OpenTaskRow key={`${t.task_id}:${t.task_id === named}`} t={t} blocked={blocked} named={t.task_id === named} />)}
      </ul>
    </>
  );
}

/** Reads ?task= once, keeps it in state (so the card stays opened), then drops it from the URL once the card has shown. */
function WithParam(p: Props) {
  const [params, setParams] = useSearchParams();
  const fromUrl = params.get("task");
  const [named, setNamed] = useState<string | null>(fromUrl);
  const [shown, setShown] = useState(false);
  useEffect(() => { if (fromUrl) { setNamed(fromUrl); setShown(false); } }, [fromUrl]);
  const inList = !!named && p.list.some((t) => t.task_id === named);
  useEffect(() => {
    if (!inList) return;
    setShown(true);
    if (params.get("task")) {
      const next = new URLSearchParams(params);
      next.delete("task");
      setParams(next, { replace: true });
    }
  }, [inList, params, setParams]);
  return <ListBody {...p} named={named} shown={shown && !inList} />;
}

export function DeliverOpenList(p: Props) {
  return useInRouterContext() ? <WithParam {...p} /> : <ListBody {...p} named={null} shown={false} />;
}
