/**
 * My listings' haul-away row actions, "Put back on sale" and "Finish booking" (split out of DeclutterHomeView.tsx, a
 * god component, on 2026-12-03 so it could shrink).
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { finishBookingIds, haulAwayPostJobPath } from "@/lib/declutter/haulAwayLink";
import type { HaulAwayRow } from "@/lib/declutter/haulAwayParam";
import { loadModule, untilReload } from "@/lib/loadModule";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";
import { releaseHaulJob } from "./releaseHaulJob";

/** The haul-away server calls load with My listings' first haul-away read, never on another route's path (Q178). */
export const haulLib = () => loadModule(() => import("@/lib/declutter/haulAway"));

export function useHaulRowActions(rows?: readonly HaulAwayRow[]) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const putBack = useMutation({
    mutationFn: async (row: HaulAwayRow) => {
      const lib = (await haulLib()) ?? (await untilReload());
      await releaseHaulJob(row, lib);
      return lib.cancelHaulAway(row.item_id);
    },
    onSuccess: (status) => {
      toast(status === "live" ? t("decl.sl.backOnSale") : t("decl.sl.haulCancelled"));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const finishBooking = useMutation({
    // The job's items are read BEFORE the release: its link is ON DELETE SET NULL, so after it they no longer share it.
    mutationFn: async (row: HaulAwayRow) => {
      const ids = finishBookingIds(row, rows);
      await releaseHaulJob(row, (await haulLib()) ?? (await untilReload()));
      return ids;
    },
    onSuccess: (ids) => navigate(haulAwayPostJobPath(ids)),
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  return { putBack, finishBooking };
}
