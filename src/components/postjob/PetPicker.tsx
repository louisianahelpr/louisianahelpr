import { ListRow } from "@/components/ui/ListRow";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { useState } from "react";
import { PawPrint, Plus, Check } from "lucide-react";

import { fetchPetProfiles, petProfilesQueryKey } from "@/pages/profile/petProfiles/petProfilesQuery";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { report } from "@/lib/errorLogger";
import { hapticLight } from "@/lib/haptics";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import "@/lib/i18n/enPostJob";
import { t } from "@/lib/i18n/language";

/**
 * "Which pet is this for?" — the START of the pet-care flow, which did not
 * exist.
 *
 * A poster could build a full pet profile (feeding schedule, medications, vet,
 * emergency contact, behaviour) and then had no way to hand any of it to the
 * sitter: nothing on Post a Job referenced `pet_profiles`, so the information
 * either got retyped into the free-text requirements box or never reached the
 * person holding the leash (owner: "whats the point of adding a pet if it
 * doesnt allow them to attach that info for a pet posting").
 *
 * Attaching a pet writes `job_pets`, and the assigned helper reads the care
 * sheet through `get_job_pets` — see migration 20260823160000.
 *
 * SHOWN ONLY ON A PET-CARE JOB. It is a category-specific question, and asking
 * "which pet?" on a furniture-assembly post is noise.
 *
 * A poster with NO pets still sees it, unlike the saved-helpr picker which
 * self-hides — because here the empty state is the useful part: this is the
 * moment somebody realises they can put their dog's details in once instead of
 * writing them out every time.
 */
type PetLite = {
  id: string;
  name: string;
  species: string;
  breed: string | null;
  photo_url: string | null;
};

export function PetPicker({
  selectedIds,
  onToggle,
}: {
  selectedIds: string[];
  onToggle: (petId: string) => void;
}) {
  const { user } = useCurrentUser();
  const navigate = useNavigate();
  // FTU-0290 (audit 12-03): "Add a pet" leaves Post a job for the pets page, and the draft keeps the words but not
  // the photos or the step. Say so before leaving, so nobody loses their photos by surprise.
  const [leaveOpen, setLeaveOpen] = useState(false);

  // Same key and query as the pets page (VN-53): its save/delete
  // invalidation refreshes this list, and the default staleTime refetches on
  // mount, so a pet added a moment ago on /profile?tab=pets is here. Owner
  // filter explicit (`owner_id` = auth user id, as PetProfiles writes it), not
  // left to RLS. Sorted by name for picking; the shared cache stays in the
  // pets page's created_at order.
  const { data: ownPets, isError, error } = useQuery({
    queryKey: petProfilesQueryKey(user?.id),
    enabled: !!user,
    queryFn: () => fetchPetProfiles(user!.id),
  });
  const pets: PetLite[] | undefined = ownPets
    ? [...ownPets].sort((a, b) => a.name.localeCompare(b.name))
    : undefined;

  if (isError) report(error, { tags: { source: "PetPicker.pet_profiles" } });

  // Audit 11-21 (P4): a guest's query never runs (enabled: !!user), so "Loading your pets…" never ended, and
  // "Add a pet" went to /profile?tab=pets, a login wall that pulled the guest out of the post.
  if (!user) {
    return (
      <div className="space-y-1" data-testid="pet-picker-guest">
        <p className="text-ds-13 font-medium" style={{ color: "hsl(var(--ink-deep))" }}>Which pet is this for?</p>
        <p className="font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          You can add your pet&rsquo;s details after you sign up, and send them to your Helpr.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-ds-13 font-medium" style={{ color: "hsl(var(--ink-deep))" }}>
          Which pet is this for?
        </p>
        <Link
          to="/profile?tab=pets"
          onClick={(e) => { e.preventDefault(); setLeaveOpen(true); }}
          className="text-ds-13 font-medium inline-flex min-h-11 items-center gap-1 px-1 btn-press"
          style={{ color: "hsl(var(--bark))" }}
        >
          <Plus className="w-3.5 h-3.5" aria-hidden /> Add a pet
        </Link>
      </div>
      <BrandConfirmDialog
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        title={t("postJob.pet.leaveTitle")}
        description={t("postJob.pet.leaveBody")}
        primaryLabel={t("postJob.pet.leaveGo")}
        onPrimary={() => { setLeaveOpen(false); navigate("/profile?tab=pets"); }}
        secondaryLabel={t("postJob.pet.leaveStay")}
      />

      {isError ? (
        <p className="font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          We couldn&rsquo;t load your pets. You can still post, and add their details in the description.
        </p>
      ) : !pets ? (
        <p className="font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          Loading your pets…
        </p>
      ) : pets.length === 0 ? (
        <p className="font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          You haven&rsquo;t added a pet yet. Adding one lets you send their feeding
          schedule, vet and any medications straight to the Helpr — once, instead
          of typing it out on every post.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {pets.map((p) => {
              const on = selectedIds.includes(p.id);
              return (
                <ListRow variant="flush"
                  key={p.id}
                  aria-pressed={on}
                  onClick={() => { hapticLight(); onToggle(p.id); }}
                  className="w-auto flex items-center gap-2.5 px-3 py-2.5 rounded-ds-md squircle border text-left btn-press transition-all duration-200 min-h-11"
                  style={
                    on
                      ? {
                          background: "hsl(var(--bark) / 0.10)",
                          borderColor: "hsl(var(--bark) / 0.45)",
                        }
                      : {
                          background: "hsl(var(--background) / 0.7)",
                          borderColor: "hsl(var(--border) / 0.6)",
                        }
                  }
                >
                  {p.photo_url ? (
                    <img
                      src={p.photo_url}
                      alt=""
                      aria-hidden
                      className="w-8 h-8 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <span
                      className="w-8 h-8 rounded-full shrink-0 inline-flex items-center justify-center"
                      style={{ background: "hsl(var(--petcare-ink) / 0.12)" }}
                      aria-hidden
                    >
                      <PawPrint className="w-4 h-4" style={{ color: "hsl(var(--petcare-ink))" }} />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span title={p.name} className="block text-ds-13 font-semibold text-foreground truncate">
                      {p.name}
                    </span>
                    <span
                      title={[p.breed, p.species].filter(Boolean).join(" · ")}
                      className="block font-sans text-ds-11 truncate"
                      style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                    >
                      {[p.breed, p.species].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {on && (
                    <Check
                      className="w-4 h-4 shrink-0"
                      style={{ color: "hsl(var(--bark))" }}
                      aria-hidden
                    />
                  )}
                </ListRow>
              );
            })}
          </div>
          <p className="font-sans text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            The Helpr you pick sees their feeding schedule, medications, vet and
            emergency contact once the job is theirs — nobody else does.
          </p>
        </>
      )}
    </div>
  );
}
