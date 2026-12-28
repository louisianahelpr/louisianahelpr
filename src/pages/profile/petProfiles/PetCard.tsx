import { wordInLang } from "@/lib/i18n/inLang";
import { Button } from "@/components/ui/button";
import { ListRow } from "@/components/ui/ListRow";
import {
  ChevronDown,
  Stethoscope, AlertTriangle, Phone,
  UtensilsCrossed, Fingerprint,
} from "lucide-react";
import type { PetProfile } from "./types";
import { speciesEmoji, speciesWord } from "./petProfilesHelpers";

interface PetCardProps {
  pet: PetProfile;
  isExpanded: boolean;
  onToggle: () => void;
  onEdit: (pet: PetProfile) => void;
  onRequestDelete: (pet: PetProfile) => void;
  deletePending: boolean;
}

export function PetCard({
  pet,
  isExpanded,
  onToggle,
  onEdit,
  onRequestDelete,
  deletePending,
}: PetCardProps) {
  return (
    <div
      className="rounded-ds-lg liquid-glass overflow-hidden"
    >
      {/* Header row */}
      <ListRow
        variant="flush"
        className="py-3"
        aria-expanded={isExpanded}
        onClick={onToggle}
      >
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center text-xl shrink-0"
          style={{ background: "hsl(var(--bark) / 0.10)" }}
        >
          {speciesEmoji(pet.species)}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-ds-14 font-semibold text-foreground leading-tight">{pet.name}</p>
          <p className="text-ds-11 text-muted-foreground truncate">
            {speciesWord(pet.species)}
            {pet.breed ? ` · ${pet.breed}` : ""}
            {pet.age_years != null ? wordInLang("jt.pets.yr", ` · ${pet.age_years}yr`, { n: pet.age_years }) : ""}
          </p>
        </div>
        <ChevronDown
          className={`w-4 h-4 text-muted-foreground/60 shrink-0 transition-transform ${isExpanded ? "rotate-180" : ""}`}
        />
      </ListRow>

      {/* Expanded detail */}
      {isExpanded && (
        <div
          className="border-t px-4 py-3 space-y-3"
          style={{ borderColor: "hsl(var(--olivewood) / 0.10)" }}
        >
          {/* PRO-19 (audit 12-27): the weight and markings a member saved, as the desktop detail shows them. */}
          {(pet.weight_lbs != null || pet.color_markings) && (
            <p className="text-ds-13 text-foreground leading-snug" data-pet-looks="">
              {[pet.weight_lbs != null ? wordInLang("jt.pets.lbsOnly", `${pet.weight_lbs} lbs`, { n: pet.weight_lbs }) : null, pet.color_markings].filter(Boolean).join(" · ")}
            </p>
          )}

          {/* Trust signals */}
          <div className="flex flex-wrap gap-2">
            {pet.microchip_id && (
              <span className="inline-flex items-center gap-1 text-ds-10 font-semibold px-2 py-0.5 rounded-full" style={{ background: "hsl(var(--sage) / 0.12)", color: "hsl(var(--sage-ink))" }}>
                <Fingerprint className="w-3 h-3" /> {wordInLang("jt.pets.microchipped", "Microchipped")}
              </span>
            )}
            {pet.vet_name && (
              <span className="inline-flex items-center gap-1 text-ds-10 font-semibold px-2 py-0.5 rounded-full" style={{ background: "hsl(var(--bark) / 0.10)", color: "hsl(var(--bark))" }}>
                <Stethoscope className="w-3 h-3" /> {wordInLang("jt.pets.vetOnFile", "Vet on file")}
              </span>
            )}
            {pet.emergency_contact && (
              <span className="inline-flex items-center gap-1 text-ds-10 font-semibold px-2 py-0.5 rounded-full" style={{ background: "hsl(var(--burnt-sienna) / 0.10)", color: "hsl(var(--burnt-sienna))" }}>
                <Phone className="w-3 h-3" /> {wordInLang("jt.pets.emergencyContact", "Emergency contact")}
              </span>
            )}
          </div>

          {/* Medical notes */}
          {pet.medical_notes && (
            <div>
              <p className="text-ds-10 font-semibold text-muted-foreground uppercase tracking-wide mb-0.5 flex items-center gap-1">
                <Stethoscope className="w-3 h-3" /> {wordInLang("jt.pets.medicalNotes", "Medical notes")}
              </p>
              <p className="text-ds-13 text-foreground leading-snug">{pet.medical_notes}</p>
            </div>
          )}

          {/* Behavioral notes */}
          {pet.behavioral_notes && (
            <div>
              <p className="text-ds-10 font-semibold text-muted-foreground uppercase tracking-wide mb-0.5 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> {wordInLang("jt.pets.behavior", "Behavior")}
              </p>
              <p className="text-ds-13 text-foreground leading-snug">{pet.behavioral_notes}</p>
            </div>
          )}

          {/* Feeding schedule */}
          {pet.feeding_schedule && (
            <div>
              <p className="text-ds-10 font-semibold text-muted-foreground uppercase tracking-wide mb-0.5 flex items-center gap-1">
                <UtensilsCrossed className="w-3 h-3" /> {wordInLang("jt.pets.feeding", "Feeding")}
              </p>
              <p className="text-ds-13 text-foreground leading-snug">{pet.feeding_schedule}</p>
            </div>
          )}

          {/* Vet info */}
          {(pet.vet_name || pet.vet_phone) && (
            <div>
              <p className="text-ds-10 font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">
                {wordInLang("jt.pets.vet", "Vet")}
              </p>
              <p className="text-ds-13 text-foreground leading-snug">
                {[pet.vet_name, pet.vet_phone].filter(Boolean).join(" · ")}
              </p>
            </div>
          )}

          {/* FTU-0643: the phone card shows the microchip number too, as the desktop detail does. */}
          {pet.microchip_id && (
            <div>
              <p className="text-ds-10 font-semibold text-muted-foreground uppercase tracking-wide mb-0.5 flex items-center gap-1">
                <Fingerprint className="w-3 h-3" /> {wordInLang("jt.pets.microchipId", "Microchip ID")}
              </p>
              <p className="text-ds-13 text-foreground leading-snug">{pet.microchip_id}</p>
            </div>
          )}

          {/* Emergency contact */}
          {pet.emergency_contact && (
            <div>
              <p className="text-ds-10 font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">
                {wordInLang("jt.pets.emergencyContact", "Emergency contact")}
              </p>
              <p className="text-ds-13 text-foreground leading-snug">{pet.emergency_contact}</p>
            </div>
          )}


          {/* Actions */}
          <div className="flex gap-2 pt-1">
            <Button
              size="sm"
              variant="outline"
              className="flex-1"
              onClick={() => onEdit(pet)}
            >
              {wordInLang("jt.pets.edit", "Edit")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-destructive-ink border-destructive/30 hover:bg-destructive/5"
              disabled={deletePending}
              onClick={() => onRequestDelete(pet)}
            >
              {wordInLang("jt.pets.remove2", "Remove")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
