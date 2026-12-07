import { useState } from "react";
import { confirmConsequential } from "@/lib/toastPolicy";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Ban, Loader2, ShieldCheck, ShieldAlert } from "lucide-react";
import { HelprSpinner } from "@/components/ui/HelprSpinner";
import { formatShortDate } from "@/lib/format";
import {
  Dialog,
  DialogPrimaryAction,
  DialogDestructiveAction,
  DialogSecondaryAction,
  DialogContent,
  DialogFooter,
  DialogHero,
} from "@/components/ui/dialog";
import { useInstantQuery } from "@/hooks/useInstantQuery";
import SectionBoundary from "@/components/SectionBoundary";
import { toneBadgeClasses, toneTextClasses } from "@/components/admin/tones";
import { cn } from "@/lib/utils";
import { report } from "@/lib/errorLogger";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { AdminViewShell, AdminCard } from "@/components/admin/AdminViewShell";
import { NESTED_EMPTY_SURFACE } from "@/components/admin/adminEmptyState";
import { fetchSeedUserIds, withoutTestRows } from "@/components/admin/seedRows";
import { userFacingError } from "@/lib/userFacingError";
import { functionInvokeError, unwrap } from "@/lib/supabaseResult";
import { bySoonestRestrictionEnd, restrictionEndsLabel } from "@/components/admin/banNoticeCopy";

/**
 * Ban Review — the human half of EVERY consequence ladder.
 *
 * The message scanner's third strike used to permanently ban the account from
 * the OFFENDER'S OWN CLIENT, with nobody ever looking at it. It now records the
 * case as `user_violations.action_taken = 'pending_ban_review'` and applies a
 * REVERSIBLE 7-day restriction. As of 20260829010000 all three ladders behave
 * that way and feed this one queue — off-platform contact
 * (`off_platform`), cancelling on a committed Helpr (`cancel_with_helper`) and
 * reliability strikes (`job_denial`). 20260831183302 added the fourth and last
 * one, reported no-shows (`no_show`), which until then still wrote an automatic
 * permanent ban on the second report. The queue filters on `action_taken` alone and derives its
 * evidence from each case's own `violation_type`, so a new ladder feeding it
 * needs nothing here except a label below. This view is where a person reads
 * the actual evidence and decides: confirm the permanent ban, or dismiss it
 * and lift the restriction. Both decisions go through the admin-user-actions edge function,
 * which re-checks the caller is an admin server-side and writes an
 * admin_audit_log row — a client write would put us back where we started.
 */

/**
 * What to CALL the evidence, per ladder. Getting this wrong is not cosmetic:
 * an admin deciding a ban reads "3 flagged messages" and goes looking for
 * messages that do not exist. Every violation_type that can reach
 * `pending_ban_review` needs an entry; the fallback is deliberately vague
 * rather than wrong.
 *
 * off_platform is "flagged", not "blocked" (docs/OPEN.md queue #1 residual,
 * 2026-09-15): the count mixes messages the scanner REFUSED to send (nothing
 * saved) with messages that WERE saved and hidden from the recipient — an
 * admin reading "blocked" and looking for refused sends would miss the
 * hidden ones. Matches the SQL notice text (message_violation_ladder).
 */
const caseNoun = (violationType: string, count: number): string => {
  const nouns: Record<string, [string, string]> = {
    off_platform: ["flagged message", "flagged messages"],
    cancel_with_helper: ["cancellation", "cancellations"],
    job_denial: ["reliability strike", "reliability strikes"],
    // Added with 20260831183302, which moved the no-show ladder off its own
    // auto-permanent-ban and onto this queue. Without the entry an admin would
    // read "2 violations" for a case whose evidence is two no-show reports.
    no_show: ["no-show report", "no-show reports"],
  };
  const pair = nouns[violationType] ?? ["violation", "violations"];
  return count === 1 ? pair[0] : pair[1];
};

interface ViolationRow {
  id: string;
  user_id: string;
  description: string | null;
  action_taken: string;
  violation_type: string;
  created_at: string;
  /** FTU-1633: on the open case only, when its restriction first ran out (set by the sweep). */
  review_due_at?: string | null;
}

interface ReviewCase {
  /** The pending_ban_review row that opened the case. */
  id: string;
  user_id: string;
  created_at: string;
  full_name: string | null;
  email: string | null;
  /** The kind of case this is — 'off_platform', 'cancel_with_helper', … */
  violation_type: string;
  /** Every violation of THIS case's kind on file for the user, newest first. */
  history: ViolationRow[];
  /** FTU-1633: profiles.auto_suspended_until, when the 7-day restriction lifts. */
  restriction_ends_at: string | null;
  /** Q233: resolved client-side; user_violations carries no such column. */
  is_seed?: boolean;
}

const BanReviewInner = () => {
  const qc = useQueryClient();
  const queryKey = ["admin-ban-review"];
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<ReviewCase | null>(null);
  const [dismissTarget, setDismissTarget] = useState<ReviewCase | null>(null);
  const [note, setNote] = useState("");

  const { data: cases, isInitialLoading, isError, refetch } = useInstantQuery<ReviewCase[]>({
    key: queryKey,
    fallback: [],
    fetcher: async () => {
      const result = await supabase
        .from("user_violations")
        .select("id, user_id, description, action_taken, violation_type, created_at, review_due_at")
        .eq("action_taken", "pending_ban_review")
        .order("created_at", { ascending: true });

      // Throw (unwrap) rather than return []: a swallowed read error rendered
      // "No accounts awaiting review", which is the same screen as a genuinely
      // empty queue — an outage read as an all-clear on the surface that
      // decides whether someone stays banned. No "not deployed yet" branch
      // either (Q2086): user_violations has been on prod
      // for months, so a missing table or column here is a real failure, and
      // the old message test ("does not exist") also swallowed a dropped column.
      const pending = (unwrap(result) ?? []) as ViolationRow[];
      if (pending.length === 0) return [];

      // One open case per user — a user with two flagged rows is still one
      // decision, so collapse to the oldest and show the rest as history.
      const userIds = [...new Set(pending.map((r) => r.user_id))];

      // user_violations.user_id has no FK to profiles, so the name has to be a
      // second read (same shape as AdminExceptionQueue). Don't drop the error:
      // silently rendering "Unnamed user" on every row of a BAN queue looks
      // like data rather than a failed lookup.
      const nameById = new Map<string, { full_name: string | null; email: string | null; auto_suspended_until: string | null }>();
      const { data: profs, error: profsError } = await supabase
        .from("profiles")
        .select("user_id, full_name, email, auto_suspended_until")
        .in("user_id", userIds);
      if (profsError) report(profsError, { severity: "warning", tags: { source: "AdminBanReview.hydrateNames" } });
      (profs ?? []).forEach((p) =>
        nameById.set(p.user_id, { full_name: p.full_name ?? null, email: p.email ?? null, auto_suspended_until: p.auto_suspended_until ?? null }),
      );
      const seedIds = await fetchSeedUserIds(userIds);

      // The evidence: every violation these users have on file of any KIND
      // that can open a case. This used to be hardcoded to 'off_platform',
      // which was fine while the message scanner was the only ladder feeding
      // the queue — a cancellation case (20260826040000) landed here with an
      // empty evidence list and a "0 flagged messages" badge.
      const caseTypes = [...new Set(pending.map((r) => r.violation_type))];
      const { data: hist, error: histError } = await supabase
        .from("user_violations")
        .select("id, user_id, description, action_taken, violation_type, created_at")
        .in("user_id", userIds)
        .in("violation_type", caseTypes)
        .order("created_at", { ascending: false });
      if (histError) report(histError, { severity: "warning", tags: { source: "AdminBanReview.history" } });
      // Keyed by user AND type: one user can have an open case of each kind,
      // and a cancellation case must not quote flagged messages as evidence.
      const historyByUser = new Map<string, ViolationRow[]>();
      ((hist ?? []) as ViolationRow[]).forEach((h) => {
        const key = `${h.user_id}::${h.violation_type}`;
        const list = historyByUser.get(key) ?? [];
        list.push(h);
        historyByUser.set(key, list);
      });

      const seen = new Set<string>();
      const collapsed: ReviewCase[] = [];
      for (const r of pending) {
        if (seen.has(r.user_id)) continue;
        seen.add(r.user_id);
        collapsed.push({
          id: r.id,
          user_id: r.user_id,
          created_at: r.created_at,
          full_name: nameById.get(r.user_id)?.full_name ?? null,
          email: nameById.get(r.user_id)?.email ?? null,
          // FTU-1633: once the restriction first runs out the sweep holds it
          // a day at a time, so the ORIGINAL end (review_due_at, recorded by
          // the sweep) is what the decision is due by; before that, the live end.
          restriction_ends_at: r.review_due_at ?? nameById.get(r.user_id)?.auto_suspended_until ?? null,
          violation_type: r.violation_type,
          history: historyByUser.get(`${r.user_id}::${r.violation_type}`) ?? [],
          is_seed: seedIds.has(r.user_id),
        });
      }
      // FTU-1633: the case whose restriction lifts first is decided first.
      return withoutTestRows(collapsed).sort(bySoonestRestrictionEnd);
    },
  });

  const decide = async (row: ReviewCase, confirming: boolean) => {
    setBusy(row.id);
    try {
      const { error } = await supabase.functions.invoke("admin-user-actions", {
        body: {
          action: confirming ? "confirm_message_ban" : "dismiss_message_ban_review",
          userId: row.user_id,
          violationId: row.id,
          note: note.trim(),
        },
      });
      if (error) throw await functionInvokeError(error);
      confirmConsequential(confirming ? "Account permanently banned." : "Restriction lifted.");
      qc.invalidateQueries({ queryKey });
      setConfirmTarget(null);
      setDismissTarget(null);
      setNote("");
    } catch (err) {
      toast.error(userFacingError(err, "Couldn't record that decision — try again."));
    } finally {
      setBusy(null);
    }
  };

  if (isInitialLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <HelprSpinner size={24} />
      </div>
    );
  }

  return (
    <AdminViewShell>
      <AdminCard
        title="Pending ban reviews"
        subtitle="Accounts our automatic rules paused: flagged messages, late cancellations, dropped jobs or no-show reports. Each is restricted for 7 days; nothing is permanent until you decide."
        action={
          cases.length > 0 ? (
            <span className={cn("inline-flex items-center justify-center rounded-full text-ds-11 font-bold px-2.5 py-1 min-w-[1.75rem]", toneBadgeClasses.warning)}>
              {cases.length}
            </span>
          ) : undefined
        }
      >
        {isError ? (
          <ErrorState
            surfaceStyle={NESTED_EMPTY_SURFACE}
            variant="inline"
            title="We couldn't load the ban review queue."
            body="Tap Try again. Nobody's case has been decided — this list is read straight from their violations."
            onRetry={() => refetch()}
          />
        ) : cases.length === 0 ? (
          <EmptyState
            surfaceStyle={NESTED_EMPTY_SURFACE}
            variant="inline"
            icon={ShieldCheck}
            title="No accounts awaiting review"
            body="Nothing is waiting on a ban decision right now."
          />
        ) : (
          <div className="space-y-3">
            {cases.map((c) => (
              <div key={c.id} className="rounded-ds-md border border-border/60 bg-background/40 p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <div className={cn("w-10 h-10 shrink-0 rounded-full bg-warning/10 flex items-center justify-center", toneTextClasses.warning)}>
                    <ShieldAlert className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-ds-13 text-foreground truncate">
                        {c.full_name || "Unnamed user"}
                      </p>
                      
                      <span className={cn("inline-flex items-center rounded-full text-ds-10 font-semibold px-2 py-0.5", toneBadgeClasses.warning)}>
                        {c.history.length} {caseNoun(c.violation_type, c.history.length)}
                      </span>
                    </div>
                    <p className="text-ds-11 text-muted-foreground truncate">{c.email}</p>
                    {restrictionEndsLabel(c.restriction_ends_at) && (
                      <p className={cn("text-ds-11 font-medium", toneTextClasses.warning)}>{restrictionEndsLabel(c.restriction_ends_at)}</p>
                    )}
                  </div>
                  <p className="text-ds-11 text-muted-foreground shrink-0">
                    {formatShortDate(c.created_at)}
                  </p>
                </div>

                {/* The evidence — what they actually tried to send. */}
                <ul className="space-y-1.5">
                  {c.history.slice(0, 5).map((h) => (
                    <li key={h.id} className="rounded-ds-sm border border-border/40 bg-card/60 px-3 py-2">
                      <p className="text-ds-11 text-foreground break-words">{h.description || "No detail recorded"}</p>
                      <p className="text-ds-10 text-muted-foreground mt-0.5">{formatShortDate(h.created_at)}</p>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === c.id}
                    onClick={() => {
                      setDismissTarget(c);
                      setNote("");
                    }}
                  >
                    {busy === c.id ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <ShieldCheck className="w-4 h-4 mr-1" />}
                    Dismiss &amp; Lift
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busy === c.id}
                    onClick={() => {
                      setConfirmTarget(c);
                      setNote("");
                    }}
                  >
                    <Ban className="w-4 h-4 mr-1" />
                    Confirm Permanent Ban
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </AdminCard>

      <Dialog open={!!confirmTarget} onOpenChange={(o) => !o && setConfirmTarget(null)}>
        <DialogContent role="alertdialog">
          {/* DialogHero renders its title ONLY (the 2026-07-25 "one main
              title" decision), so the consequence sentence is its own line. */}
          <DialogHero title="Confirm permanent ban" />
          <p className="text-ds-13 text-muted-foreground">
            {confirmTarget?.full_name || "This user"} will be permanently banned and lose access to Helpr.
          </p>
          <label htmlFor="ban-review-member-reason" className="block text-ds-13 font-medium text-foreground">
            Reason they&rsquo;ll read (shown on their account screen)
          </label>
          <Textarea
            id="ban-review-member-reason"
            placeholder="e.g. You asked for payment off the app three times after a warning."
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
          />
          <DialogFooter>
            <DialogSecondaryAction>Cancel</DialogSecondaryAction>
            <DialogDestructiveAction
              onClick={() => {
                if (confirmTarget) decide(confirmTarget, true);
              }}
            >
              Ban Permanently
            </DialogDestructiveAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!dismissTarget} onOpenChange={(o) => !o && setDismissTarget(null)}>
        <DialogContent role="alertdialog">
          <DialogHero title="Dismiss review" />
          <p className="text-ds-13 text-muted-foreground">
            {dismissTarget?.full_name || "This user"}&rsquo;s 7-day restriction will be lifted and the case closed. Their violation history stays on file.
          </p>
          <Textarea
            aria-label="Dismissal note"
            placeholder="e.g. Scanner caught a street address, not contact info — false positive"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
          />
          <DialogFooter>
            <DialogSecondaryAction>Cancel</DialogSecondaryAction>
            <DialogPrimaryAction
              onClick={() => {
                if (dismissTarget) decide(dismissTarget, false);
              }}
            >
              Dismiss &amp; Lift
            </DialogPrimaryAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminViewShell>
  );
};

const AdminBanReview = () => (
  <SectionBoundary label="ban review">
    <BanReviewInner />
  </SectionBoundary>
);

export default AdminBanReview;
