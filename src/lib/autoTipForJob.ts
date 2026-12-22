/**
 * JOB-363 (Jobs deep audit 12-03): does the poster's automatic tip cover this job, and for how much?
 *
 * auto-tip-charge charges a candidate of auto_tip_candidates (newest 20261222200102) within the hour after a job is
 * completed. A tip asked by hand on top of it was a second, final charge. The tip surfaces (CompletionPrompts' tip
 * step, ReviewForm's 5-star prompt) ask this instead of offering a manual tip.
 *
 * The amount mirrors resolve_auto_tip (20260811190000): fixed = the value; percent = the budget times the percent,
 * rounded to whole dollars, capped when a cap is set. resolve_auto_tip is service_role only since 20261005054927, so
 * the poster's OWN profile row is read (auto_tip_mode / value / cap / enabled_at).
 */
export type AutoTipProfile = {
  auto_tip_mode?: string | null;
  auto_tip_value?: number | null;
  auto_tip_cap?: number | null;
  auto_tip_enabled_at?: string | null;
};

/** The automatic tip for a job of this budget, in dollars; 0 when automatic tipping is off. */
export function autoTipDollars(p: AutoTipProfile | null | undefined, budget: number | null | undefined): number {
  if (!p || !p.auto_tip_enabled_at) return 0;
  const value = Number(p.auto_tip_value ?? 0);
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (p.auto_tip_mode === "fixed") return value;
  if (p.auto_tip_mode === "percent") {
    const b = Number(budget ?? 0);
    if (!Number.isFinite(b) || b <= 0) return 0;
    const pct = Math.round((b * value) / 100);
    const cap = p.auto_tip_cap == null ? Infinity : Number(p.auto_tip_cap);
    return Math.min(pct, cap);
  }
  return 0;
}

/**
 * JOB-392: the automatic tip EACH Helpr gets on this job. On a crew the setting is read on one member's part of the
 * budget, and a maximum (it is per job) is shared across the crew, as auto_tip_candidates does (20261222200102).
 */
export function autoTipDollarsEach(p: AutoTipProfile | null | undefined, budget: number | null | undefined, crew: number): number {
  if (crew <= 1) return autoTipDollars(p, budget);
  const each = autoTipDollars(p, Math.floor((Number(budget ?? 0) * 100) / crew + 1e-6) / 100);
  const cap = p?.auto_tip_mode === "percent" && p.auto_tip_cap != null ? Math.floor((Number(p.auto_tip_cap) * 100) / crew + 1e-6) / 100 : Infinity;
  return Math.min(each, cap);
}

/** auto_tip_candidates' window: a job is offered for 336 hours (14 days) after it was completed. */
const AUTO_TIP_WINDOW_MS = 336 * 60 * 60 * 1000;

/** A tip the bank took back or we refunded was still this poster's answer: never ask them twice (JOB-379). */
const TIPPED: ReadonlySet<string> = new Set(["paid", "disputed", "refunded"]);

export type PosterTipRow = { source: string | null; payment_status: string | null };

/**
 * What a tip surface should do for (job, member), from the poster's own tips rows for that pair and their profile:
 *   'tipped'  a paid tip (any source), one a bank took back or we refunded, or an automatic tip being charged now (a pending auto row): ask nothing;
 *   'auto'    automatic tipping covers this job and nothing has run yet: say so, ask nothing;
 *   'ask'     otherwise (an automatic tip that ended without charging, a 'failed' auto row, asks by hand again).
 */
export function posterTipState(
  rows: readonly PosterTipRow[],
  profile: AutoTipProfile | null | undefined,
  job: { budget: number | null; completed_at: string | null },
  now: number = Date.now(),
  crew = 1,
): "tipped" | "auto" | "ask" {
  if (rows.some((r) => TIPPED.has(r.payment_status ?? "") || (r.source === "auto" && r.payment_status === "pending"))) return "tipped";
  if (rows.some((r) => r.source === "auto")) return "ask";
  if (!profile || !profile.auto_tip_mode || profile.auto_tip_mode === "off" || !profile.auto_tip_enabled_at) return "ask";
  const enabledAt = Date.parse(profile.auto_tip_enabled_at);
  // A job approved this moment may still read completed_at null: it completes now.
  const completedAt = job.completed_at ? Date.parse(job.completed_at) : now;
  if (!Number.isFinite(enabledAt) || !Number.isFinite(completedAt)) return "ask";
  if (completedAt < enabledAt || now - completedAt >= AUTO_TIP_WINDOW_MS) return "ask";
  return autoTipDollarsEach(profile, job.budget, crew) > 0 ? "auto" : "ask";
}
