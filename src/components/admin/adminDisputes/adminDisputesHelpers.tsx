import { Clock, AlertTriangle, Flame } from "lucide-react";
import { cn } from "@/lib/utils";
import { toneTextClasses } from "@/components/admin/tones";

// SLA badge — green/amber/red based on time since the dispute was filed.
// Past 5 days the customer can chargeback through their card issuer
// bypassing our resolution flow, so we surface that as a hot warning.
export const slaBadge = (disputedAt: string | null) => {
  if (!disputedAt) return null;
  const hours = (Date.now() - new Date(disputedAt).getTime()) / 3600_000;
  if (hours > 120) {
    return (
      /* Solid destructive fill, not a 15% tint. `text-destructive-ink` on
         `bg-destructive/15` measured 4.34:1 (axe, /admin?view=disputes, all
         four breakpoints) — under the 4.5:1 AA floor, and 10px bold is NOT
         "large text", so no exemption applies. Inverting to the solid pair
         clears AA by a wide margin and, on the highest-urgency badge in the
         console, reads as the alarm it is rather than as another pink pill. */
      <span className="inline-flex items-center gap-1 text-ds-10 px-2 py-0.5 rounded-full bg-destructive text-destructive-foreground font-bold uppercase tracking-wide">
        <Flame className="w-3 h-3" /> {Math.floor(hours / 24)} days old, decide soon
      </span>
    );
  }
  if (hours > 48) {
    return (
      <span className={cn("inline-flex items-center gap-1 text-ds-10 px-2 py-0.5 rounded-full bg-warning/15 font-semibold uppercase tracking-wide", toneTextClasses.warning)}>
        <AlertTriangle className="w-3 h-3" /> Stale · {Math.floor(hours / 24)}d
      </span>
    );
  }
  if (hours > 24) {
    return (
      <span className={cn("inline-flex items-center gap-1 text-ds-10 px-2 py-0.5 rounded-full bg-warning/10 font-medium uppercase tracking-wide", toneTextClasses.warning)}>
        <Clock className="w-3 h-3" /> {Math.floor(hours)}h
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-ds-10 px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium uppercase tracking-wide">
      <Clock className="w-3 h-3" /> Fresh · {Math.floor(hours)}h
    </span>
  );
};

// Categorise the dispute reason into rough buckets driven by the
// keywords each helpr / poster types when filing. Cheap heuristic —
// it's better than nothing for triaging the queue but should be
// replaced with a structured `dispute_category` column long-term.
export const categoriseReason = (reason: string | null | undefined): string => {
  const r = (reason || "").toLowerCase();
  if (!r) return "other";
  if (/no[-\s]?show|didn'?t show|didnt show|never arrived/.test(r)) return "no_show";
  if (/quality|incomplete|sloppy|poor|bad job|not done/.test(r)) return "quality";
  if (/payment|charge|refund|money|paid/.test(r)) return "payment";
  if (/damage|broke|broken|stained|ruined/.test(r)) return "damage";
  if (/abusive|harass|rude|threat|safety/.test(r)) return "behaviour";
  if (/late|delay|arrived/.test(r)) return "timing";
  return "other";
};

export const CATEGORY_LABELS: Record<string, string> = {
  no_show: "No-show",
  quality: "Work quality",
  payment: "Payment",
  damage: "Damage",
  behaviour: "Behaviour",
  timing: "Timing",
  other: "Other",
};
