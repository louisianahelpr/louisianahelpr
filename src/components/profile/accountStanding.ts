/**
 * JOB-411 (audit 12-03): where the account sits, read the way the server wrote it.
 *
 * WarningsTab counted only 'warning'/'final_warning' rows and described every ladder with the poster's cancel ladder.
 * The Helpr's late-cancel ladder (apply_job_denial_consequence) writes 'none', 'warning', 'temp_ban',
 * 'pending_ban_review': after two late cancels StrikeBanner said "Final warning" while this page said "Strike 1 of 3,
 * written warning". Now each violation type has its own ladder (the action strings its RPC passes as p_rungs, and an
 * i18n key per rung), the rung shown is the one the newest row of that type recorded, and the suspended / banned state
 * follows profiles.ban_status, the same field the banner reads. The rungs are i18n keys so a Spanish reader gets Spanish;
 * `english` keeps each key's English text tied to the reliabilityLadder.ts constant it restates (q1-23.test.tsx).
 */
import type { MsgKey } from "@/lib/i18n/en";
import { CANCELLATION_LADDER_RUNGS, RELIABILITY_LADDER_RUNGS } from "@/lib/reliabilityLadder";

type StandingViolation = { violation_type: string; action_taken: string; created_at: string | null };
type StandingProfile = { ban_status?: string | null; auto_suspended_until?: string | null } | null | undefined;

/**
 * `rungKeys` runs parallel to `actions`. `english` is the reliabilityLadder.ts constant the keys restate (null for the
 * no-show ladder, whose one statement there is the sentence NO_SHOW_LADDER_SENTENCE).
 */
type Ladder = { actions: readonly string[]; rungKeys: readonly MsgKey[]; english: readonly string[] | null };

/** The poster's cancel ladder (apply_cancellation_violation_consequence) and the off-app messaging ladder share a shape. */
const THREE_RUNG: Ladder = {
  actions: ["warning", "final_warning", "pending_ban_review"],
  rungKeys: ["acct.rungPosterCancel1", "acct.rungPosterCancel2", "acct.rungPosterCancel3"],
  english: CANCELLATION_LADDER_RUNGS,
};

export const STANDING_LADDERS: Readonly<Record<string, Ladder>> = {
  // apply_job_denial_consequence: p_rungs ['none', 'warning', 'temp_ban', 'pending_ban_review'].
  job_denial: {
    actions: ["none", "warning", "temp_ban", "pending_ban_review"],
    rungKeys: ["acct.rungJobDenial1", "acct.rungJobDenial2", "acct.rungJobDenial3", "acct.rungJobDenial4"],
    english: RELIABILITY_LADDER_RUNGS,
  },
  cancel_with_helper: THREE_RUNG,
  off_platform: THREE_RUNG,
  // report_helper_no_show: p_rungs ['warning', 'pending_ban_review']. The 2nd rung takes a report from a different
  // poster (GUARD 3b counts distinct reporters), and its key says so.
  no_show: { actions: ["warning", "pending_ban_review"], rungKeys: ["acct.rungNoShow1", "acct.rungNoShow2"], english: null },
};
const LADDERS = STANDING_LADDERS;

/** Rows no ladder counts: an Elite member's forgiven strike, and a case our team closed with no action (FTU-1631). */
const NOT_A_STRIKE = new Set(["forgiven_elite_shield", "review_dismissed"]);
/** FTU-0589 (fix queue 12-3 Q3-03): the rating auto-flag writes a 'warning' row for low ratings; it is a note for
 *  our team to look, not a strike on any ladder, so it never reads "Strike 1 of 3". */
const NOT_A_LADDER = new Set(["low_ratings"]);
const SUSPENDED_ACTIONS = new Set(["temp_ban", "pending_ban_review", "suspension", "temporary_ban"]);

type Standing =
  | { kind: "banned" }
  | { kind: "good" }
  | {
      kind: "strike" | "suspended";
      /** The violation type the hero describes (job_denial, cancel_with_helper, no_show, off_platform, or a legacy type). */
      type: string;
      /** 1-based rung on that ladder, and the ladder's length. */
      n: number;
      of: number;
      /** The i18n key of the rung the account is on (null only for a suspension with no row to read). */
      nowKey: MsgKey | null;
      /** What the next one costs; null on the top rung. */
      nextKey: MsgKey | null;
    };

type Placed = { type: string; idx: number; ladder: Ladder; at: number };

export function accountStanding(violations: readonly StandingViolation[], profile: StandingProfile, nowMs = Date.now()): Standing {
  const status = profile?.ban_status ?? null;
  // FTU-1630 (Q3-03): with a profile to read, only ban_status says banned, so a lifted ban no longer reads "Account
  // banned" from its old row. Without one (not loaded), a permanent_ban row still does.
  if (profile ? status === "permanently_banned" : violations.some((v) => v.action_taken === "permanent_ban")) return { kind: "banned" };

  // The newest row of each type is the rung the server put the account on.
  const newest = new Map<string, StandingViolation>();
  for (const v of violations) {
    if (NOT_A_STRIKE.has(v.action_taken) || NOT_A_LADDER.has(v.violation_type) || v.action_taken === "permanent_ban") continue;
    const prev = newest.get(v.violation_type);
    if (!prev || (v.created_at ?? "") > (prev.created_at ?? "")) newest.set(v.violation_type, v);
  }
  const placed: Placed[] = [];
  for (const [type, v] of newest) {
    const ladder = LADDERS[type] ?? THREE_RUNG;
    const idx = ladder.actions.indexOf(v.action_taken);
    const at = Date.parse(v.created_at ?? "") || 0;
    if (idx >= 0) placed.push({ type, idx, ladder, at });
    // A legacy spelling of a suspension (or a type this file does not know) sits on the top rung.
    else if (SUSPENDED_ACTIONS.has(v.action_taken)) placed.push({ type, idx: ladder.actions.length - 1, ladder, at });
  }

  const describe = (p: Placed, kind: "strike" | "suspended"): Standing => ({
    kind,
    type: p.type,
    n: p.idx + 1,
    of: p.ladder.actions.length,
    nowKey: p.ladder.rungKeys[p.idx] ?? null,
    nextKey: p.ladder.rungKeys[p.idx + 1] ?? null,
  });

  // Suspended: the profile says so (as the banner does); otherwise, with no profile to read, a suspension row.
  const suspendedNow = profile
    ? status === "temp_banned" && !!profile.auto_suspended_until && Date.parse(profile.auto_suspended_until) > nowMs
    : violations.some((v) => SUSPENDED_ACTIONS.has(v.action_taken));
  const suspensionRows = placed.filter((p) => SUSPENDED_ACTIONS.has(p.ladder.actions[p.idx] ?? ""));
  if (suspendedNow) {
    const why = [...suspensionRows].sort((a, b) => b.at - a.at)[0] ?? [...placed].sort((a, b) => b.at - a.at)[0];
    return why ? describe(why, "suspended") : { kind: "suspended", type: "", n: 0, of: 0, nowKey: null, nextKey: null };
  }

  if (placed.length === 0) return { kind: "good" };
  // The ladder closest to its top rung leads; on a tie, the newest.
  const lead = [...placed].sort((a, b) => (a.ladder.actions.length - a.idx) - (b.ladder.actions.length - b.idx) || b.at - a.at)[0];
  return describe(lead, "strike");
}
