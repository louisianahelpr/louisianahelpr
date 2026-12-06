import { useEffect } from "react";
import { spentRows } from "@/lib/posterSpend";
import { usePosterSpendData } from "./usePosterSpendData";

/**
 * FTU-1371: decides, once, whether You > Money opens on Spent: a member with nothing earned but at least one Spent
 * row opens where their money is. Reads the Spent half's own query and key (the Held tile already loaded it, so no
 * new request). Renders nothing; reports `true` (open on Spent) or `false` once the read answers, nothing on a
 * failed read.
 */
export function OpenOnSpent({ userId, earnedAny, onDecide }: { userId: string; earnedAny: boolean; onDecide: (spent: boolean) => void }) {
  const { data, isError } = usePosterSpendData(userId);
  useEffect(() => {
    if (!data || isError) return;
    onDecide(!earnedAny && spentRows(data.jobs, data.refunds, data.gifts, data.tips, data.blockFees).length > 0);
  }, [data, isError, earnedAny, onDecide]);
  return null;
}
