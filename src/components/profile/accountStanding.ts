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
 * `rungKeys` runs parallel to `actions`: the words the hero shows. `restates` (also parallel) are the keys whose English
 * is the reliabilityLadder.ts constant `english`, word for word (null for the no-show and team ladders, which have no
 * bullet-list constant). FTU-1391 / FTU-1630 (Q3-03 review): a rung whose constant reads like an admin note ("written
 * warning recorded, admins notified", "admin reviews for a permanent ban") shows a plain key instead; q1-23.test.tsx
 * pins which plain key stands in for which restated one. `finalIdx` is the rung that puts ban_status at final_warning.
 */
type Ladder = {
  actions: readonly string[];
  rungKeys: readonly MsgKey[];
  restates: readonly MsgKey[] | null;
  english: readonly string[] | null;
  finalIdx: number;
};

/** The poster's cancel ladder (apply_cancellation_violation_consequence) and the off-app messaging ladder share a shape. */
const THREE_RUNG: Ladder = {
  actions: ["warning", "final_warning", "pending_ban_review"],
  rungKeys: ["acct.rungPosterCancel1b", "acct.rungPosterCancel2", "acct.rungTopPause"],
  restates: ["acct.rungPosterCancel1", "acct.rungPosterCancel2", "acct.rungPosterCancel3"],
  english: CANCELLATION_LADDER_RUNGS,
  finalIdx: 1,
};

export const STANDING_LADDERS: Readonly<Record<string, Ladder>> = {
  // apply_job_denial_consequence: p_rungs ['none', 'warning', 'temp_ban', 'pending_ban_review'].
  job_denial: {
    actions: ["none", "warning", "temp_ban", "pending_ban_review"],
    rungKeys: ["acct.rungJobDenial1", "acct.rungJobDenial2", "acct.rungJobDenial3", "acct.rungTopPause"],
    restates: ["acct.rungJobDenial1", "acct.rungJobDenial2", "acct.rungJobDenial3", "acct.rungJobDenial4"],
    english: RELIABILITY_LADDER_RUNGS,
    finalIdx: 1,
  },
  cancel_with_helper: THREE_RUNG,
  off_platform: THREE_RUNG,
  // report_helper_no_show: p_rungs ['warning', 'pending_ban_review']. The 2nd rung takes a report from a different
  // poster (GUARD 3b counts distinct reporters), and its key says so. FTU-0391: Helpr support reviews it, as the job screens say.
  no_show: { actions: ["warning", "pending_ban_review"], rungKeys: ["acct.rungNoShow1", "acct.rungNoShow2Support"], restates: null, english: null, finalIdx: 0 },
  // FTU-0587 (Q3-03 review): a strike from our team (admin_apply_ban writes admin_warning rows 'warning',
  // 'final_warning', 'suspension'; admin-user-actions' STRIKE_RULE: the 1st is a warning, the 2nd a final warning, the
  // 3rd suspends the account for 7 days). It used to fall back to the poster's cancel ladder, whose top rung is a review.
  admin_warning: {
    actions: ["warning", "final_warning", "suspension"],
    rungKeys: ["acct.rungPosterCancel1b", "acct.rungPosterCancel2", "acct.rungJobDenial3"],
    restates: null,
    english: null,
    finalIdx: 1,
  },
  // FTU-1630 (Q3-03 review 3): a ban from BanDialog (admin_apply_account_action 'temporary' writes admin_action
  // 'temp_ban'). It used to fall back to the poster's cancel ladder and land on its top rung, so a 30 or 90 day ban
  // that had already ended read "Strike 3 of 3 ... 7-day pause while we decide". It is one rung, read only while the
  // profile is suspended; once the ban is over the row shows in the history and not on the ladder.
  admin_action: { actions: ["temp_ban"], rungKeys: ["acct.rungAdminSuspension"], restates: null, english: null, finalIdx: 0 },
};
/** Ladders whose rows count only while the profile says the account is suspended (a ban that ended is history). */
const ONLY_WHILE_SUSPENDED = new Set(["admin_action"]);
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
  /** FTU-0587 (Q3-03 review): ban_status final_warning with no strike row to read (an admin warning that recorded none). */
  | { kind: "final" }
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
      /** FTU-0587: ban_status says final warning though no row reached that rung, so the hero is titled "Final warning". */
      finalWarning?: boolean;
    };

type Placed = { type: string; idx: number; ladder: Ladder; at: number };

export function accountStanding(violations: readonly StandingViolation[], profile: StandingProfile, nowMs = Date.now()): Standing {
  const status = profile?.ban_status ?? null;
  // FTU-1630 (Q3-03): with a profile to read, only ban_status says banned, so a lifted ban no longer reads "Account
  // banned" from its old row. Without one (not loaded), a permanent_ban row still does.
  if (profile ? status === "permanently_banned" : violations.some((v) => v.action_taken === "permanent_ban")) return { kind: "banned" };

  // Suspended: the profile says so (as the banner does); otherwise, with no profile to read, a suspension row.
  const suspendedNow = profile
    ? status === "temp_banned" && !!profile.auto_suspended_until && Date.parse(profile.auto_suspended_until) > nowMs
    : violations.some((v) => SUSPENDED_ACTIONS.has(v.action_taken));

  // The newest row of each type is the rung the server put the account on.
  const newest = new Map<string, StandingViolation>();
  for (const v of violations) {
    if (NOT_A_STRIKE.has(v.action_taken) || NOT_A_LADDER.has(v.violation_type) || v.action_taken === "permanent_ban") continue;
    if (!suspendedNow && ONLY_WHILE_SUSPENDED.has(v.violation_type)) continue;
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

  const describe = (p: Placed, kind: "strike" | "suspended"): Extract<Standing, { kind: "strike" | "suspended" }> => ({
    kind,
    type: p.type,
    n: p.idx + 1,
    of: p.ladder.actions.length,
    nowKey: p.ladder.rungKeys[p.idx] ?? null,
    nextKey: p.ladder.rungKeys[p.idx + 1] ?? null,
  });

  const suspensionRows = placed.filter((p) => SUSPENDED_ACTIONS.has(p.ladder.actions[p.idx] ?? ""));
  if (suspendedNow) {
    const why = [...suspensionRows].sort((a, b) => b.at - a.at)[0] ?? [...placed].sort((a, b) => b.at - a.at)[0];
    return why ? describe(why, "suspended") : { kind: "suspended", type: "", n: 0, of: 0, nowKey: null, nextKey: null };
  }

  // FTU-0587 / FTU-1630 (Q3-03 review): an admin "Warning" sets ban_status final_warning (StrikeBanner: "Final warning")
  // while its row says 'warning', the 1st rung. The profile wins, as it does for a suspension: the newest row's ladder
  // is read on its final-warning rung, and with no row at all the page still says final warning.
  if (status === "final_warning" && !placed.some((p) => p.idx >= p.ladder.finalIdx)) {
    const newestRow = [...placed].sort((a, b) => b.at - a.at)[0];
    if (!newestRow) return { kind: "final" };
    return { ...describe({ ...newestRow, idx: newestRow.ladder.finalIdx }, "strike"), finalWarning: true };
  }

  if (placed.length === 0) return { kind: "good" };
  // The ladder closest to its top rung leads; on a tie, the newest.
  const lead = [...placed].sort((a, b) => (a.ladder.actions.length - a.idx) - (b.ladder.actions.length - b.idx) || b.at - a.at)[0];
  return describe(lead, "strike");
}
