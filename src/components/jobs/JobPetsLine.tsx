import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { unwrap } from "@/lib/supabaseResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { queryKeys } from "@/lib/queryKeys";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enJobCard";

/**
 * FTU-0361: which pets a pet care job is about, for someone deciding whether to apply ("2 dogs (Lab, 70 lb; Beagle,
 * 25 lb) · 1 cat"). Species, breed and weight only (get_job_pet_summary); names, vet and care notes stay with
 * JobPetCareSheet, for the hired Helpr. One read, one wording, for the browse sheet and the job page.
 */
export type JobPetSummary = { species: string; breed: string | null; weight_lbs: number | null };

const SPECIES = ["dog", "cat", "bird", "rabbit", "reptile"] as const;
const known = (species: string) => SPECIES.find((s) => s === species) ?? "other";

export function petsSummaryText(pets: JobPetSummary[]): string {
  const kinds = [...SPECIES, "other" as const]
    .map((kind) => ({ kind, pets: pets.filter((p) => known(p.species) === kind) }))
    .filter((k) => k.pets.length > 0);
  return kinds
    .map(({ kind, pets: same }) => {
      const count = `${same.length} ${t(same.length === 1 ? `jobCard.pet.${kind}` : `jobCard.pets.${kind}`)}`;
      const details = same
        .map((p) => [p.breed?.trim(), p.weight_lbs ? t("jobCard.petWeight", { n: Number(p.weight_lbs) }) : null].filter(Boolean).join(", "))
        .filter(Boolean);
      return details.length ? `${count} (${details.join("; ")})` : count;
    })
    .join(" · ");
}

/** The line's words, or null while loading, for a job with no pets, and for anyone signed out. */
export function useJobPetsText(job: { id: string; category: string }, signedIn: boolean): string | null {
  const { data, isError, error } = useQuery({
    queryKey: queryKeys.jobs.petSummary(job.id),
    enabled: signedIn && job.category === "pet_care",
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const result = await supabase.rpc("get_job_pet_summary", { p_job_id: job.id });
      if (isMissingRpcNamed(result.error, "get_job_pet_summary")) return [];
      return (unwrap(result) ?? []) as JobPetSummary[];
    },
  });
  // Extra detail on a page that is complete without it: a failed read says nothing rather than an error state.
  if (isError) report(error, { tags: { source: "JobPetsLine.get_job_pet_summary" } });
  return data?.length ? petsSummaryText(data) : null;
}

/** `children` draws the words in the surface's own row; nothing is drawn without pets. */
export function JobPetsLine({ job, signedIn, children }: {
  job: { id: string; category: string };
  signedIn: boolean;
  children: (text: string) => ReactNode;
}) {
  const text = useJobPetsText(job, signedIn);
  return text ? <>{children(text)}</> : null;
}
