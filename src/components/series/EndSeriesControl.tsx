import { useState } from "react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { queryKeys } from "@/lib/queryKeys";
import { hapticError } from "@/lib/haptics";
import { userFacingError } from "@/lib/userFacingError";
import { endSentence } from "@/lib/utils";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { formatJobDate } from "@/lib/dateUtils";
import { louisianaToday } from "@/lib/declutter/moveDates";

const END_GENERIC =
  "No new visits will be booked or charged. Visits already booked stay on the calendar, and each can still be cancelled from its own card. This can't be undone.";

/**
 * JOB-533 (audit 1216): the poster's End series confirm, naming the visits already paid and booked (the series'
 * child jobs end_recurring_series counts as booked_visits_remaining: accepted or in progress, today or later), so a
 * poster isn't surprised that money already spent stays spent. `null` (not read yet, or the read failed) keeps the
 * general sentence.
 */
export function endSeriesDescription(
  bookedDates: readonly string[] | null,
): string {
  if (bookedDates === null) return END_GENERIC;
  const n = bookedDates.length;
  if (n === 0)
    return "No new visits will be booked or charged. This can't be undone.";
  const shown = bookedDates.slice(0, 4).map(formatJobDate).join(" · ");
  const list = n > 4 ? `${shown} · ${n - 4} more` : shown;
  return n === 1
    ? `No new visits will be booked or charged. 1 visit is already paid and stays booked (${list}). Cancel it from its own card if you don't want it. This can't be undone.`
    : `No new visits will be booked or charged. ${n} visits are already paid and stay booked (${list}). Cancel any of them from its own card if you don't want them. This can't be undone.`;
}

/**
 * "End series" — the way out of a recurring series for BOTH parties: the
 * poster and the standing Helpr (end_recurring_series checks the caller is one
 * of the two). It works at every status of the parent, including after visit
 * one is completed, which is when poster_cancel_job no longer applies.
 *
 * Ending stops new visits: charge-recurring-visits funds no new visit of a
 * series with `series_ended_on` set, and the DB refuses one. Visits already created are funded and booked; each keeps
 * its own cancel path on its own card.
 */
export function EndSeriesControl({
  jobId,
  jobTitle,
  userId,
  mode = "end",
  splitOk = false,
  open: openProp,
  onOpenChange,
  trigger = true,
}: {
  jobId: string;
  jobTitle: string | null;
  userId: string | null | undefined;
  /**
   * "end": the person who posted it ends the series. "leave": a Helpr on it
   * leaves (20260927012806, owner decision 6): the same RPC hands their
   * upcoming dates back to the series and ends nothing for anyone else.
   */
  mode?: "end" | "leave";
  /** The series lets days be split between Helprs (series_split_ok); otherwise nobody else is on it (A2-C42). */
  splitOk?: boolean;
  /** Controlled confirm (A3-44): the job page opens it from its More options list. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** false: no link of its own; the confirm opens from elsewhere (`open`). */
  trigger?: boolean;
}) {
  const [openSelf, setOpenSelf] = useState(false);
  const open = openProp ?? openSelf;
  const setOpen = (next: boolean) => {
    setOpenSelf(next);
    onOpenChange?.(next);
  };
  const [ending, setEnding] = useState(false);
  const queryClient = useQueryClient();
  // JOB-533: read the booked visits when the poster opens the confirm, so it can name them before they end the series.
  const bookedVisits = useQuery({
    queryKey: ["series-booked-visits", jobId],
    enabled: open && mode === "end",
    staleTime: 0,
    queryFn: async () => {
      const data = unwrap(
        await supabase
          .from("jobs")
          .select("date_needed")
          .eq("parent_job_id", jobId)
          .in("status", ["accepted", "in_progress"])
          .gte("date_needed", louisianaToday())
          .order("date_needed"),
      );
      return ((data ?? []) as Array<{ date_needed: string | null }>)
        .map((r) => r.date_needed)
        .filter((d): d is string => !!d);
    },
  });

  const endSeries = async () => {
    setEnding(true);
    try {
      const { data, error } = await supabase.rpc("end_recurring_series", {
        p_job_id: jobId,
      });
      if (error) {
        // PGRST202 = the migration is merged but db-deploy has not finished,
        // so the RPC does not exist for a few minutes. There is no client-side
        // fallback: series_ended_on is never client-writable.
        if (isMissingRpcNamed(error, "end_recurring_series")) {
          throw new Error(
            "Ending a series is briefly unavailable while an update finishes rolling out. Please try again in a few minutes.",
          );
        }
        // Never the error's own message: it is a raw code (lifecycleErrors.ts answers null for one it has no words
        // for, and for every code while its words are still loading).
        throw new Error(
          rpcErrorMessage("end_recurring_series", error) ??
            "Couldn't end the series — please try again",
        );
      }
      const result = (data ?? {}) as {
        action?: string;
        booked_visits_remaining?: number | null;
        released?: string[] | null;
        strike?: boolean | null;
      };
      const booked = result.booked_visits_remaining ?? 0;
      // "No new visits", not "nothing after <end date>": an ended series gets
      // no new visit at all, a gap before the end date included.
      toast(
        result.action === "left"
          ? `You left the series. ${(result.released ?? []).length} upcoming date${(result.released ?? []).length === 1 ? " goes" : "s go"} back to it.${result.strike ? " One started within 24 hours, so it counts as a reliability strike." : ""}`
          : "Series ended. No new visits will be booked or charged.",
        booked > 0
          ? {
              description: `${booked} visit${booked === 1 ? " is" : "s are"} already booked and still on the calendar. Cancel ${booked === 1 ? "it" : "any of them"} from ${booked === 1 ? "its" : "their"} own card.`,
            }
          : undefined,
      );
      setOpen(false);
      if (userId) {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: queryKeys.activity.posted(userId),
          }),
          queryClient.invalidateQueries({
            queryKey: queryKeys.activity.applied(userId),
          }),
          // The job's own page (/jobs/:id, useJobPage) carries Leave series too (A2-C42).
          queryClient.invalidateQueries({
            queryKey: [...queryKeys.jobs.all, "page", jobId],
          }),
        ]);
      }
    } catch (err) {
      hapticError();
      toast.error(
        userFacingError(
          err,
          mode === "leave"
            ? "Couldn't leave the series. Check your connection and try again."
            : "Couldn't end the series. Check your connection and try again.",
        ),
      );
    } finally {
      setEnding(false);
    }
  };

  return (
    <>
      {trigger && (
        <InlineTextButton
          data-end-series
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
          // Q778: nowrap (it measured 44px wide at 375, "End / series" on two
          // lines) and --sienna-ink (raw --burnt-sienna was 4.48:1 in dark at 11px).
          className="shrink-0 text-ds-11 font-semibold underline underline-offset-2 whitespace-nowrap"
          style={{ color: "hsl(var(--sienna-ink))" }}
        >
          {mode === "leave" ? "Leave series" : "End series"}
        </InlineTextButton>
      )}
      <BrandConfirmDialog
        open={open}
        onOpenChange={(next) => {
          if (!ending) setOpen(next);
        }}
        title={
          mode === "leave"
            ? `Leave "${jobTitle ?? "this series"}"?`
            : `End "${jobTitle ?? "this series"}"?`
        }
        description={
          mode === "leave"
            ? `Your upcoming dates that aren't booked yet go back to the series: ${endSentence(splitOk ? "another Helpr on it can pick them up, or the person who posted it can offer them to someone new" : "the person who posted it can offer them to someone new")} Giving up a date that starts within 24 hours counts as a reliability strike. Visits already booked stay yours; cancel one from its own card.`
            : endSeriesDescription(
                bookedVisits.isSuccess ? bookedVisits.data : null,
              )
        }
        primaryLabel={
          ending
            ? mode === "leave"
              ? "Leaving…"
              : "Ending…"
            : mode === "leave"
              ? "Leave series"
              : "End series"
        }
        primaryTone="sienna"
        primaryHaptic="warning"
        primaryDisabled={ending}
        onPrimary={(e) => {
          e.preventDefault();
          void endSeries();
        }}
        secondaryLabel="Cancel"
      />
    </>
  );
}
