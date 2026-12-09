import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { wordInLang } from "@/lib/i18n/inLang";
import { strikeNoteForMember } from "@/components/profile/strikeNote";

/**
 * FTU-1632 (fix queue 1203 Q3-39): the commonest lockouts write NO user_bans row: the ladders' 'suspend' / 'review'
 * rungs (apply_consequence_ladder), the 3rd formal strike (admin_apply_account_action 'suspension') and the 7-day
 * restriction while a ban is reviewed ('pending_ban_review'). Those members read a generic sentence and no reason, and
 * ProtectedRoute bounces them away from /profile?tab=warnings, so no screen said why. The member's own
 * user_violations rows are readable to them ("Users can view their own violations", 20260311015019), so this screen
 * reads the newest three: the newest one's note is the reason, and all three are the "What happened" list.
 */
export type BanViolation = {
  violation_type: string;
  description: string | null;
  action_taken: string;
  created_at: string | null;
};

export function useBanViolations(userId: string | undefined) {
  return useQuery({
    queryKey: ["accountBanViolations", userId],
    enabled: Boolean(userId),
    staleTime: 60_000,
    queryFn: async (): Promise<BanViolation[]> =>
      unwrap(
        await supabase
          .from("user_violations")
          .select("violation_type, description, action_taken, created_at")
          .eq("user_id", userId as string)
          .order("created_at", { ascending: false })
          .limit(3),
      ) ?? [],
  });
}

/** What the member may read for one row. A low-ratings flag's stored text is a note to our team, never shown. */
export function violationNote(v: BanViolation): string | null {
  if (v.violation_type === "low_ratings") return null;
  return strikeNoteForMember(v.description);
}

/** The newest row is a ban review still waiting on our team (the top rung of every ladder). */
export function isPendingBanReview(rows: readonly BanViolation[] | undefined): boolean {
  return rows?.[0]?.action_taken === "pending_ban_review";
}

/** The subline while a ban review is open: never "you'll regain access", since it can end in a permanent ban. */
export function pendingReviewLine(until: string | null): string {
  return until
    ? wordInLang("fd.banHist.reviewBy", "Our team is reviewing your account and will decide by {date}. This can end in a permanent ban. If you think this is a mistake, contact support now.", { date: until }).replace("{date}", until)
    : wordInLang("fd.banHist.reviewNoDate", "Our team is reviewing your account. This can end in a permanent ban. If you think this is a mistake, contact support now.");
}

/** The "What happened" list: each of the last three rows that carries words for the member, with its date. */
export function BanHistoryList({ rows, lang }: { rows: readonly BanViolation[]; lang: string }) {
  const items = rows
    .map((v) => ({ note: violationNote(v), at: v.created_at }))
    .filter((i): i is { note: string; at: string | null } => !!i.note);
  if (items.length < 2) return null;
  return (
    <div className="rounded-2xl p-4 text-left" style={{ background: "hsl(var(--olivewood) / 0.05)", border: "1px solid hsl(var(--olivewood) / 0.12)" }} data-ban-history="">
      <p className="text-ds-11 font-sans uppercase tracking-[0.18em] mb-1" style={{ color: "hsl(var(--burnt-sienna))" }}>
        {wordInLang("fd.banHist.title", "What happened")}
      </p>
      <ul className="space-y-1.5">
        {items.map((i, n) => (
          <li key={n} className="text-ds-13 font-sans" style={{ color: "hsl(var(--ink-deep))" }}>
            {i.at && <span className="text-muted-foreground">{new Date(i.at).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { month: "short", day: "numeric" })}: </span>}
            {i.note}
          </li>
        ))}
      </ul>
    </div>
  );
}
