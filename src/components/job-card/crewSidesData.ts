import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { queryKeys } from "@/lib/queryKeys";
import { unwrap } from "@/lib/supabaseResult";
import { formatName } from "@/lib/utils";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * What everyone on the crew reads when the poster reports ONE member's part: rpc_report_crew_member_problem
 * (20261228154153) stores exactly this line as the dispute's reason, and keeps the name and the poster's words on
 * crew_dispute_sides, which only that member, the poster and our team can read.
 */
export const CREW_REPORT_REASON = "A problem was reported with one person's part of this job.";

/** A dispute's stored reason as the reader sees it: the crew line in their language, anyone's own words as written. */
export function disputeReasonShown(reason: string | null | undefined): string | null {
  if (!reason) return null;
  return reason === CREW_REPORT_REASON ? wordInLang("jw.crewReportReason", CREW_REPORT_REASON) : reason;
}

export interface CrewSide {
  helper_id: string | null;
  /** The poster's words, on the member the report is about. */
  report_words: string | null;
  answer: string | null;
  /** The poster's photos about that member (20261229040221). Empty until the column is live. */
  report_photos: string[];
  name: string;
}

/** The rows of the job's latest dispute the reader may see: all of them for the poster and an admin, a member's own. */
export async function fetchCrewSides(jobId: string): Promise<CrewSide[]> {
  const latest = unwrap(
    await supabase.from("disputes").select("id").eq("job_id", jobId).order("created_at", { ascending: false }).limit(1),
  ) as { id: string }[] | null;
  const disputeId = latest?.[0]?.id;
  if (!disputeId) return [];
  const withPhotos = await supabase.from("crew_dispute_sides").select("helper_id, report_words, answer, report_photos").eq("dispute_id", disputeId).order("created_at", { ascending: true });
  // The photos' column is not deployed yet: they are still on the dispute itself.
  const res = withPhotos.error?.code === "42703"
    ? await supabase.from("crew_dispute_sides").select("helper_id, report_words, answer").eq("dispute_id", disputeId).order("created_at", { ascending: true })
    : withPhotos;
  // Not deployed yet: the report still reads as one person's part, with nothing under it.
  if (res.error?.code === "PGRST205" || res.error?.code === "42P01") return [];
  const rows = (unwrap(res) ?? []) as (Omit<CrewSide, "name" | "report_photos"> & { report_photos?: string[] })[];
  const ids = [...new Set(rows.map((r) => r.helper_id).filter((id): id is string => !!id))];
  const people = ids.length ? (unwrap(await supabase.rpc("get_safe_profiles", { user_ids: ids })) as { user_id: string; full_name: string | null }[] | null) ?? [] : [];
  const names = new Map(people.map((p) => [p.user_id, formatName(p.full_name, "Helpr")]));
  return rows.map((r) => ({ ...r, report_photos: r.report_photos ?? [], name: (r.helper_id && names.get(r.helper_id)) || "Helpr" }));
}

/** A case's photos with the ones about one crew member, each once: for whoever may read that member's row. */
export function withReportPhotos(onDispute: string[], sides: CrewSide[] | undefined): string[] {
  return [...new Set([...onDispute, ...(sides ?? []).flatMap((s) => s.report_photos)])];
}

/** The same photos for the dispute sheet, which draws CrewReportSides beside them: that one says when these rows didn't load. */
export async function crewReportPhotos(jobId: string): Promise<string[]> {
  try {
    return withReportPhotos([], await fetchCrewSides(jobId));
  } catch (err) {
    report(err, { tags: { source: "crewSidesData.crewReportPhotos" }, context: { jobId } });
    return [];
  }
}

export function useCrewSides(jobId: string, enabled: boolean) {
  return useQuery({
    queryKey: [...queryKeys.activity.all, "crewSides", jobId],
    enabled: enabled && !!jobId,
    staleTime: 30_000,
    queryFn: () => fetchCrewSides(jobId),
  });
}
