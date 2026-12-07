import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { PawPrint, Stethoscope, Utensils, Phone, AlertTriangle, Pill } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { unwrap } from "@/lib/supabaseResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import "@/lib/i18n/enJobLines";
import { t } from "@/lib/i18n/language";

/**
 * The care sheet for the pets on a job — the END of the flow PetPicker starts.
 *
 * Before this, `pet_profiles` was owner-only RLS and nothing joined a pet to a
 * job, so a sitter arrived knowing the address and the time and nothing about
 * the animal: not what it eats, not what it takes, not who its vet is. The
 * poster had filled all of that in; it just had nowhere to go.
 *
 * Reads through `get_job_pets` (migration 20260823160000), which authorises the
 * poster or the ASSIGNED helper and returns care fields only — no owner id, no
 * evacuation registration. An applicant gets `not_authorized`; that is the
 * point, so the query is only mounted once the job is actually somebody's.
 *
 * Self-hiding: a job with no pets attached renders nothing, so this can be
 * mounted on any accepted job without gating on category at the call site.
 */
type JobPet = {
  id: string;
  name: string;
  species: string;
  breed: string | null;
  age_years: number | null;
  weight_lbs: number | null;
  color_markings: string | null;
  photo_url: string | null;
  feeding_schedule: string | null;
  medical_notes: string | null;
  behavioral_notes: string | null;
  vet_name: string | null;
  vet_phone: string | null;
  emergency_contact: string | null;
  microchip_id: string | null;
};

const Line = ({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof PawPrint;
  label: string;
  value: ReactNode;
  tone?: "warn";
}) => (
  <div className="flex items-start gap-2">
    <Icon
      className="w-3.5 h-3.5 shrink-0 mt-0.5"
      style={{ color: tone === "warn" ? "hsl(var(--amber-ink))" : "hsl(var(--petcare-ink))" }}
      aria-hidden
    />
    <p className="text-ds-11 min-w-0" style={{ color: "hsl(var(--ink-deep))" }}>
      <span className="font-semibold">{label}: </span>
      <span style={{ color: "hsl(var(--olivewood))" }}>{value}</span>
    </p>
  </div>
);

/**
 * FTU-0511: a phone number the poster typed (vet, emergency contact) is a tap-to-call link, so a sitter with a sick
 * animal does not have to copy digits. The first run of 7+ digits in the text is the number; the words around it
 * (a name, "after 5 PM") stay as plain text. No number found: the text as typed.
 */
const PHONE_RUN = /\+?\(?\d[\d\s().-]{5,}\d/;
function withCallLink(text: string): ReactNode {
  const m = PHONE_RUN.exec(text);
  const dial = m ? m[0].replace(/[^\d+]/g, "") : "";
  if (!m || dial.replace(/\D/g, "").length < 7) return text;
  return (
    <>
      {text.slice(0, m.index)}
      <a
        href={`tel:${dial}`}
        className="underline underline-offset-2 font-semibold"
        style={{ color: "hsl(var(--petcare-ink))" }}
        aria-label={t("jl.petCall", { phone: m[0] })}
        data-pet-call=""
      >
        {m[0]}
      </a>
      {text.slice(m.index + m[0].length)}
    </>
  );
}

export function JobPetCareSheet({ jobId }: { jobId: string }) {
  const { data: pets, isError, error } = useQuery({
    queryKey: ["job_pets", jobId],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const result = await supabase.rpc("get_job_pets", {
        p_job_id: jobId,
      });
      // PGRST202 = the migration has merged but db-deploy has not finished.
      // Expected for a few minutes on every deploy; render nothing rather than
      // an error state on a card that is otherwise fine.
      if (isMissingRpcNamed(result.error, "get_job_pets")) return [];
      return (unwrap(result) ?? []) as JobPet[];
    },
  });

  if (isError) report(error, { tags: { source: "JobPetCareSheet.get_job_pets" } });
  if (!pets || pets.length === 0) return null;

  return (
    <div
      className="rounded-ds-md p-3 space-y-3"
      style={{
        background: "hsl(var(--petcare-ink) / 0.06)",
        border: "0.5px solid hsl(var(--petcare-ink) / 0.22)",
      }}
    >
      <p
        data-pet-heading=""
        className="font-sans font-semibold inline-flex items-center gap-1.5 text-ds-13"
        style={{ color: "hsl(var(--petcare-ink))" }}
      >
        <PawPrint className="w-3 h-3" />
        {/* JOB-258: "Your charge" read like a card charge in a money app. FTU-0529: a sentence-case heading that says
            whose pet it is, no uppercase eyebrow. */}
        {pets.length === 1 ? t("jl.petCaringOne") : t("jl.petCaringMany", { n: pets.length })}
      </p>

      {pets.map((p) => {
        const meta = [
          p.breed,
          p.species,
          p.age_years != null ? t(p.age_years === 1 ? "jl.petAgeOne" : "jl.petAgeMany", { n: p.age_years }) : null,
          p.weight_lbs != null ? `${p.weight_lbs} lb` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <div key={p.id} className="flex items-start gap-3">
            {p.photo_url ? (
              <img
                src={p.photo_url}
                alt=""
                aria-hidden
                className="w-11 h-11 rounded-ds-md object-cover shrink-0"
              />
            ) : (
              <span
                className="w-11 h-11 rounded-ds-md shrink-0 inline-flex items-center justify-center"
                style={{ background: "hsl(var(--petcare-ink) / 0.12)" }}
                aria-hidden
              >
                <PawPrint className="w-5 h-5" style={{ color: "hsl(var(--petcare-ink))" }} />
              </span>
            )}
            <div className="min-w-0 flex-1 space-y-1.5">
              <p
                className="font-display font-bold leading-tight text-ds-15"
                style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.01em" }}
              >
                {p.name}
                {meta && (
                  <span
                    className="font-sans font-normal ml-2 text-ds-11"
                    style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                  >
                    {meta}
                  </span>
                )}
              </p>
              {/* MEDICAL FIRST. The order here is the order somebody standing in
                  a stranger's kitchen needs it: what could go wrong, what it
                  eats, how it behaves, then who to call. */}
              {p.medical_notes && <Line icon={Pill} label={t("jl.petMedical")} value={p.medical_notes} tone="warn" />}
              {p.feeding_schedule && <Line icon={Utensils} label={t("jl.petFeeding")} value={p.feeding_schedule} />}
              {p.behavioral_notes && <Line icon={AlertTriangle} label={t("jl.petBehavior")} value={p.behavioral_notes} />}
              {(p.vet_name || p.vet_phone) && (
                <Line
                  icon={Stethoscope}
                  label={t("jl.petVet")}
                  value={
                    <>
                      {p.vet_name}
                      {p.vet_name && p.vet_phone ? " · " : null}
                      {p.vet_phone ? withCallLink(p.vet_phone) : null}
                    </>
                  }
                />
              )}
              {p.emergency_contact && (
                <Line icon={Phone} label={t("jl.petEmergency")} value={withCallLink(p.emergency_contact)} />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
