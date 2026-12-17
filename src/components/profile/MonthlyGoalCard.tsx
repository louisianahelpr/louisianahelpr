import { useState, useEffect, useCallback } from "react";
import { Target, Flame, Pencil, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { hapticSuccess, hapticLight } from "@/lib/haptics";
import { formatPrice, formatPriceFloor } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { formatCents } from "@/components/profile/earningsTab/earningsTabHelpers";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { safeStorage } from "@/lib/safeStorage";
import "@/lib/i18n/enMoneyPages";
import { safeStorage } from "@/lib/safeStorage";

interface MonthlyGoalCardProps {
  /** All completed jobs with their date and net payout */
  completedJobs: Array<{ created_at: string; netPayout: number }>;
  /** FTU-1358: the Earned card's own figure for this month (dollars). When given, the goal measures it, in cents. */
  thisMonthDollars?: number;
  /** JOB-353: the goal is this member's, not the device's (two accounts on one phone each keep their own). */
  userId?: string;
}

/** FTU-1358: the member's LOCAL calendar month ("YYYY-MM"), the same month the Earned card's Month range covers.
 *  It was `toISOString().slice(0, 7)`, a UTC month, so the evening of the last day read as next month. */
const localMonthKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

// The one and only monthly-earnings-goal control. /analytics used to render a
// second, independent editor over this same key: first with a different key
// (underscore vs colon), so a goal set on one screen silently didn't show on
// the other; then with the key matched but the progress computed off GROSS
// budget, so the same goal reported two different completion percentages. The
// duplicate is gone — the goal is set here, next to the take-home dollars it
// is measured against.
const LEGACY_GOAL_KEY = "helpr:earnings_goal";
/**
 * JOB-353: the goal lives in safeStorage (mirrored to durable Preferences: WebKit evicts localStorage on iOS) under
 * the member's own key. The old global key is adopted once by the first member who opens the card, then removed, so it
 * never shows on a second account.
 */
const goalKey = (userId: string | undefined) => (userId ? `helpr_earnings_goal_${userId}` : LEGACY_GOAL_KEY);

function readGoal(userId: string | undefined): number | null {
  try {
    const key = goalKey(userId);
    let stored = safeStorage.getItem(key);
    if (stored == null && userId) {
      const legacy = safeStorage.getItem(LEGACY_GOAL_KEY);
      if (legacy != null) {
        safeStorage.setItem(key, legacy);
        safeStorage.removeItem(LEGACY_GOAL_KEY);
        stored = legacy;
      }
    }
    const n = stored ? Number(stored) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/**
 * FTU-1381: the goal is per ACCOUNT on this device (`helpr:earnings_goal:<user id>`), so a second account on the same
 * phone never sees the first one's goal. A goal saved under the old shared key is adopted once by the first account
 * that opens the card, and the shared key is removed.
 */
export function goalKey(userId: string | null | undefined): string {
  return userId ? `${GOAL_KEY}:${userId}` : GOAL_KEY;
}

export function readGoal(userId: string | null | undefined): number | null {
  try {
    const own = safeStorage.getItem(goalKey(userId));
    if (own) return Number(own);
    if (!userId) return null;
    const legacy = safeStorage.getItem(GOAL_KEY);
    if (!legacy) return null;
    safeStorage.setItem(goalKey(userId), legacy);
    safeStorage.removeItem(GOAL_KEY);
    return Number(legacy);
  } catch {
    return null;
  }
}

function getMonthlyEarnings(
  jobs: Array<{ created_at: string; netPayout: number }>
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const job of jobs) {
    const key = localMonthKey(new Date(job.created_at)); // "YYYY-MM", local
    map[key] = (map[key] ?? 0) + job.netPayout;
  }
  return map;
}

function countStreak(monthlyMap: Record<string, number>): number {
  const now = new Date();
  let streak = 0;
  let y = now.getFullYear();
  let m = now.getMonth(); // 0-indexed

  // Walk backwards month by month up to 24 months.
  // Current month counts if it has any earnings.
  // A month with $0 that comes after we already have a streak breaks it.
  for (let i = 0; i < 24; i++) {
    const key = `${y}-${String(m + 1).padStart(2, "0")}`;
    const earned = (monthlyMap[key] ?? 0) > 0;

    if (earned) {
      streak++;
    } else if (streak > 0) {
      break; // streak broken by a gap
    } else if (i > 0) {
      break; // prior month had $0 and no streak yet — stop
    }
    // i === 0 and no earnings: keep going (don't break on current month)

    m--;
    if (m < 0) {
      m = 11;
      y--;
    }
  }
  return streak;
}

export function MonthlyGoalCard({ completedJobs, thisMonthDollars, userId }: MonthlyGoalCardProps) {
  const [goal, setGoal] = useState<number | null>(() => readGoal(userId));
  // A different member signed in on the same screen reads their own goal.
  useEffect(() => { setGoal(readGoal(userId)); }, [userId]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [celebrated, setCelebrated] = useState(false);
  const { lang, t } = useLanguage(); // FTU-1369: the card in the member's language.

  const thisMonthKey = localMonthKey(new Date());
  const monthlyMap = getMonthlyEarnings(completedJobs);
  if (thisMonthDollars !== undefined) monthlyMap[thisMonthKey] = thisMonthDollars;
  const thisMonthEarnings = monthlyMap[thisMonthKey] ?? 0;
  // FTU-1358: the earned figure in cents, like the rest of Money ($45.60, not $45).
  const earnedShown = (n: number) => formatCents(Math.round(n * 100));
  const streak = countStreak(monthlyMap);
  const progress =
    goal != null && goal > 0
      ? Math.min((thisMonthEarnings / goal) * 100, 100)
      : 0;
  const hitGoal = goal != null && goal > 0 && thisMonthEarnings >= goal;

  // One-time celebration the first time the goal is hit this session —
  // actually fires now (the flag used to be set with no toast behind it).
  useEffect(() => {
    if (hitGoal && !celebrated && goal != null) {
      setCelebrated(true);
      hapticSuccess();
      toast.success(t("mny.x.gHit", { amount: `$${formatPriceFloor(thisMonthEarnings)}` }));
    }
  }, [hitGoal, celebrated, goal, thisMonthEarnings, t]);

  const saveGoal = useCallback(() => {
    const val = parseFloat(draft);
    if (isNaN(val) || val <= 0) {
      toast.error(t("mny.x.gBad"));
      return;
    }
    setGoal(val);
    try {
      safeStorage.setItem(goalKey(userId), String(val));
    } catch { /* best-effort */ }
    hapticLight();
    setEditing(false);
  }, [draft, t, userId]);

  const monthName = new Date().toLocaleDateString(lang === "es" ? "es-US" : "en-US", { month: "long" });

  return (
    /* SAME SURFACE as its neighbours (owner: "August background should match
       the others"). This card sat in a column with the projection card and the
       Wallet card — both `rounded-2xl liquid-glass p-card` — while it wore a flat
       parchment-tint box with a 1px border and tighter padding, so one card in
       a stack of three read as a different kind of thing.

       The GOAL-HIT state keeps its sage wash: that is a real state change worth
       colouring, and it now paints over the shared glass rather than replacing
       it, so the celebration is a tint on the card instead of a different card.
       `undefined` rather than a background when the goal is not hit — otherwise
       an inline value would override liquid-glass and put the odd one out
       straight back. */
    <div
      className="rounded-2xl liquid-glass p-card space-y-3"
      style={
        hitGoal
          ? {
              background: "hsl(var(--sage) / 0.08)",
              border: "1px solid hsl(var(--sage) / 0.25)",
            }
          : undefined
      }
    >
      {/* Header row */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{ background: "hsl(var(--sage) / 0.12)" }}
          >
            <Target className="w-4 h-4" style={{ color: "hsl(var(--sage))" }} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2
                className="font-display font-bold leading-tight text-ds-17"
                style={{ color: "hsl(var(--ink-deep))" }}
              >
                {monthName}
              </h2>
              {streak >= 2 && (
                <span
                  className="flex items-center gap-0.5 text-ds-11 font-medium px-1.5 py-0.5 rounded-full not-italic"
                  style={{
                    background: "hsl(var(--heritage-gold) / 0.12)",
                    color: "hsl(var(--heritage-gold))",
                  }}
                >
                  <Flame className="w-3 h-3" /> {t("mny.x.gStreak", { n: streak })}
                </span>
              )}
            </div>
          </div>
        </div>
        {!editing && (
          <button
            onClick={() => {
              setDraft(goal != null ? String(goal) : "");
              setEditing(true);
            }}
            className="p-1 rounded-full"
            style={{ color: "hsl(var(--olivewood) / 0.8)" }}
            aria-label={t("mny.x.gEdit")}
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Editing state */}
      {editing ? (
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ds-13 text-muted-foreground">
              $
            </span>
            <Input
              type="number"
              min="1"
              step="50"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveGoal();
                if (e.key === "Escape") setEditing(false);
              }}
              autoFocus
              aria-label={t("mny.x.gInput")}
              className="w-full pl-6"
            />
          </div>
          <button
            onClick={saveGoal}
            className="p-1.5 rounded-full bg-foreground/5 hover:bg-foreground/10"
            aria-label={t("mny.x.gSave")}
          >
            <Check className="w-4 h-4" style={{ color: "hsl(var(--sage))" }} />
          </button>
          <button
            onClick={() => setEditing(false)}
            className="p-1.5 ctl-exit bg-foreground/5 hover:bg-foreground/10"
            aria-label={t("mny.ps.cancel")}
          >
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>
      ) : goal != null ? (
        /* Progress state */
        <div className="space-y-2">
          {/* Earnings vs goal */}
          <div className="flex items-baseline justify-between">
            <span
              className="text-ds-20 font-bold"
              style={{
                color: hitGoal
                  ? "hsl(var(--sage))"
                  : "hsl(var(--ink-deep))",
              }}
            >
              {thisMonthDollars === undefined ? <>{formatCents(Math.floor(thisMonthEarnings * 100 + 1e-6))}</> : earnedShown(thisMonthEarnings)}
            </span>
            <span className="text-ds-12 text-muted-foreground">
              {/* The GOAL keeps ordinary rounding — it is a target the helpr
                  typed, not money owed to them. Only the earned figure floors. */}
              {t("mny.x.gOf", { amount: `$${formatPrice(goal)}` })}
            </span>
          </div>

          {/* Progress bar */}
          <div
            className="h-2 rounded-full overflow-hidden"
            style={{ background: "hsl(var(--olivewood) / 0.1)" }}
          >
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{
                width: `${progress}%`,
                background: hitGoal
                  ? "hsl(var(--sage))"
                  : "hsl(var(--heritage-gold))",
              }}
            />
          </div>

          <p className="text-ds-11 text-muted-foreground">
            {hitGoal
              /* "over" is surplus TAKE-HOME, so it floors like the headline.
                 "to go" is the distance left to earn — not a payout — and
                 keeps ordinary rounding. */
              ? wordInLang("mny.x.gOver", `Goal reached! ${formatCents(Math.floor((thisMonthEarnings - goal) * 100 + 1e-6))} over`, { amount: formatCents(Math.floor((thisMonthEarnings - goal) * 100 + 1e-6)) })
              : wordInLang("mny.x.gToGo", `${formatCents(Math.round((goal - thisMonthEarnings) * 100))} to go`, { amount: formatCents(Math.round((goal - thisMonthEarnings) * 100)) })}
          </p>
        </div>
      ) : (
        /* No goal set yet */
        <Button
          variant="primary"
          size="sm"
          className="w-full"
          onClick={() => {
            setDraft("");
            setEditing(true);
          }}
        >
          <Target className="w-3.5 h-3.5 mr-1.5" /> {t("mny.x.gSet")}
        </Button>
      )}
    </div>
  );
}
