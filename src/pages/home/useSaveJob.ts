import { useCallback, type Dispatch, type SetStateAction } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import type { User as SupaUser } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { errorToast, successToast } from "@/lib/toast";
import { wordInLang } from "@/lib/i18n/inLang";
import { queryKeys } from "@/lib/queryKeys";
import { hapticLight } from "@/lib/haptics";
import { optimisticSavedIds } from "./optimisticSavedIds";

type UseSaveJobArgs = {
  user: SupaUser | null;
  savedJobIds: Set<string>;
  setSavedJobIds: Dispatch<SetStateAction<Set<string>>>;
  /** FTU-0356: the toast's "See saved" (turns the saved-only feed on and closes the job sheet). */
  onShowSaved?: () => void;
};

// Save / un-save a job. Optimistic: the heart flips the instant the
// user taps, both in local state and in the cached `savedJobs` query,
// so the action feels sub-100ms. On failure we roll the snapshot back
// and surface a small toast — no full refetch on success, because the
// optimistic state is already correct.
export function useSaveJob({ user, savedJobIds, setSavedJobIds, onShowSaved }: UseSaveJobArgs) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const saveJobMutation = useMutation({
    mutationFn: async ({ jobId, saved, userId }: { jobId: string; saved: boolean; userId: string }) => {
      if (saved) {
        // upsert avoids a 23505 unique-violation if the row already exists
        // (e.g. a stale local state desyncs from the server).
        // ignoreDuplicates (ON CONFLICT DO NOTHING): this table has no UPDATE policy, so a plain upsert on an existing row was refused by RLS. Write-contract audit, 2026-09-12.
        const { error } = await supabase
          .from("saved_jobs")
          .upsert({ user_id: userId, job_id: jobId }, { onConflict: "user_id,job_id", ignoreDuplicates: true });
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("saved_jobs")
          .delete()
          .eq("user_id", userId)
          .eq("job_id", jobId);
        if (error) throw error;
      }
    },
    onMutate: async ({ jobId, saved, userId }) => {
      hapticLight();
      // Cancel any in-flight refetch so it can't overwrite our optimistic
      // value after we've applied it.
      await queryClient.cancelQueries({ queryKey: queryKeys.dashboard.savedJobs(userId) });
      const previousSavedJobs = queryClient.getQueryData<string[]>(queryKeys.dashboard.savedJobs(userId));
      const previousLocal = savedJobIds;
      queryClient.setQueryData<string[] | undefined>(queryKeys.dashboard.savedJobs(userId), (prev) =>
        optimisticSavedIds(prev, jobId, saved));
      setSavedJobIds((prev) => {
        const next = new Set(prev);
        if (saved) next.add(jobId); else next.delete(jobId);
        return next;
      });
      return { previousSavedJobs, previousLocal };
    },
    onError: (_err, vars, context) => {
      if (context) {
        queryClient.setQueryData(queryKeys.dashboard.savedJobs(vars.userId), context.previousSavedJobs);
        setSavedJobIds(context.previousLocal);
      }
      // Inline Retry action — the optimistic state is already rolled back,
      // so the heart shows un-saved. Tapping Retry re-runs the same toggle
      // with the same target state the user wanted.
      errorToast("Couldn’t save that job right now", {
        description: "Tap retry to try again.",
        onRetry: () => saveJobMutation.mutate(vars),
      });
    },
    // No onSuccess refetch: optimistic state is correct; a refetch would
    // briefly toggle the heart back and forth as the cache reconciles.
    // FTU-0356 (fix queue 12-03): a save said nothing, so a newcomer never learned where the job went. A save (never an
    // unsave) confirms it and says where the saved list is, with a one-tap way there.
    onSuccess: (_data, vars) => {
      if (!vars.saved) return;
      successToast(wordInLang("home.saved", "Saved"), {
        id: "job-saved",
        description: wordInLang("home.savedWhere", "Find it in Filters › Saved jobs only."),
        action: onShowSaved ? { label: wordInLang("home.seeSaved", "See saved"), onClick: onShowSaved } : undefined,
      });
    },
  });

  const handleToggleSave = useCallback((jobId: string, saved: boolean) => {
    if (!user) { navigate("/login"); return; }
    saveJobMutation.mutate({ jobId, saved, userId: user.id });
  }, [user, navigate, saveJobMutation]);

  return { handleToggleSave };
}
