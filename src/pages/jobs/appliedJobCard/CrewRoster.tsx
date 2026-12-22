import { useQuery } from "@tanstack/react-query";
import { UserAvatar } from "@/components/UserAvatar";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { unwrap } from "@/lib/supabaseResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { queryKeys } from "@/lib/queryKeys";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";

type CrewMate = { is_me: boolean; first_name: string | null; avatar_url: string | null };

/**
 * FTU-0540: who else is on the crew, for a member who accepted their spot: first names and photos of the members who
 * accepted theirs (get_crew_roster). No contact, pay or step. Keyed under ["activity"], like the member's own spot
 * (useCrewSlot), so a teammate joining or leaving refreshes it. Hidden until somebody else has accepted.
 */
export function CrewRoster({ jobId, userId }: { jobId: string; userId: string }) {
  const { data, isError, error } = useQuery({
    queryKey: [...queryKeys.activity.all, "crewRoster", jobId, userId] as const,
    queryFn: async () => {
      const result = await supabase.rpc("get_crew_roster", { p_job_id: jobId });
      if (isMissingRpcNamed(result.error, "get_crew_roster")) return [];
      return (unwrap(result) ?? []) as CrewMate[];
    },
  });
  if (isError) report(error, { tags: { source: "CrewRoster.get_crew_roster" } });
  if (!data?.some((m) => !m.is_me)) return null;
  return (
    <ul data-crew-roster="" aria-label={wordInLang("jw.crewRoster", "Your crew")} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1">
      {data.map((m, i) => {
        const name = m.first_name ?? wordInLang("jw.crewRosterNoName", "A Helpr");
        return (
          <li key={i} className="flex min-w-0 items-center gap-1.5 text-ds-13 text-foreground">
            <UserAvatar userId={`${jobId}:${i}`} name={name} src={m.avatar_url} pixelSize={24} className="h-6 w-6" />
            <span className="truncate">{m.is_me ? wordInLang("jw.crewRosterYou", "You") : name}</span>
          </li>
        );
      })}
    </ul>
  );
}
