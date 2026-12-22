import { AlertTriangle, Shield, CheckCircle2 } from "lucide-react";
import { Link } from "react-router-dom";
import { ErrorState } from "@/components/ui/ErrorState";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { formatShortDate, formatTimestamp } from "@/lib/format";
import { useQuery } from "@tanstack/react-query";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { declutterReopensOn, fetchMyActiveStrikeEnds } from "@/lib/declutter/strikes";
import { noShowSupportSubject } from "@/lib/supportSubject";
import { strikeNoteForMember } from "@/components/profile/strikeNote";
import { StrikeReasons } from "@/components/declutter/DeclutterTabHeads";
import { ApplicationsPausedRow } from "@/components/profile/ApplicationsPausedRow";

type Violation = {
  id: string;
  violation_type: string;
  description: string | null;
  action_taken: string;
  created_at: string | null;
  job_id: string | null;
};

interface WarningsTabProps {
  violations: Violation[];
  loading: boolean;
  onBack: () => void;
  /** FTU-0590 / FTU-1390 (Q3-03): the violations read failed. The error shows under the title, in place of the
   *  hero, never beside a "Good standing" that the page can't know. */
  loadFailed?: boolean;
  onRetry?: () => void;
}

// JOB-411 (audit 12-03): each violation type is read on its OWN ladder (accountStanding.ts): the Helpr's late cancels
// on RELIABILITY_LADDER_RUNGS (4 rungs), the poster's cancels on CANCELLATION_LADDER_RUNGS (3), no-shows on their 2-rung
// ladder. Each rung is an i18n key (acct.rung*) that accountStanding.ts returns, so Spanish readers get Spanish.
import { useMyFinalWarningUntil } from "@/hooks/useMyFinalWarningUntil";
import { accountStanding } from "@/components/profile/accountStanding";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import "@/lib/i18n/enAccount";
import { getLang, t, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";

/** JOB-420: a no-show with its job: the card asks for the Helpr's side and carries the job into the support case. */
const noShowJob = (v: Violation): string | null => (v.violation_type === "no_show" ? v.job_id : null);

/** JOB-411: the ladder's name in the hero, and the history pill, per violation type. Unknown types fall back. */
const LADDER_NAME: Readonly<Record<string, MsgKey>> = {
  job_denial: "acct.ladderLateCancel",
  cancel_with_helper: "acct.ladderPosterCancel",
  no_show: "acct.ladderNoShow",
  off_platform: "acct.ladderOffApp",
};
const TYPE_PILL: Readonly<Record<string, MsgKey>> = {
  job_denial: "acct.pillLateCancel",
  cancel_with_helper: "acct.pillPosterCancel",
  no_show: "acct.pillNoShow",
  off_platform: "acct.pillOffApp",
  // FTU-1631 / FTU-0589 (Q3-03): the rest of the types the server writes, in plain words.
  admin_warning: "acct.pillOurTeam",
  admin_action: "acct.pillOurTeam",
  low_ratings: "acct.pillLowRatings",
};

/** FTU-0589 / FTU-1631 / FTU-1391 (Q3-03): each action the server writes, in plain words (never "None" or "Temp ban"). */
const ACTION_LABEL: Readonly<Record<string, MsgKey>> = {
  none: "acct.actRecorded",
  warning: "acct.actWarning",
  final_warning: "acct.actFinalWarning",
  temp_ban: "acct.actSuspended",
  temporary_ban: "acct.actSuspended",
  suspension: "acct.actSuspended",
  pending_ban_review: "acct.actUnderReview",
  permanent_ban: "acct.actBanned",
  review_dismissed: "acct.actDismissed",
  forgiven_elite_shield: "acct.actForgiven",
};

/** A warning's action in plain words; an unknown one in sentence case ("final_warning" -> "Final warning"), never ALL CAPS (Q2001). */
function actionLabel(action: string): string {
  if (ACTION_LABEL[action]) return t(ACTION_LABEL[action]);
  const words = action.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A type the map doesn't know, in sentence case, never a raw database word with underscores. */
function typeLabel(type: string): string {
  if (TYPE_PILL[type]) return t(TYPE_PILL[type]);
  const words = type.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * FTU-1631 / FTU-0589 (Q3-03): what the member reads under a row. An admin strike is stored as
 * "[<reason slug>] <note> (bypass: previous strike forgiven)"; only the note is for the member. A low-ratings flag's
 * stored text is a note to our team, so the member reads a plain sentence instead.
 */
export function memberNote(v: Pick<Violation, "violation_type" | "description">): string | null {
  if (v.violation_type === "low_ratings") return t("acct.lowRatingsBody");
  return strikeNoteForMember(v.description);
}

export function WarningsTab({ violations, loading: violationsLoading, onBack, loadFailed = false, onRetry }: WarningsTabProps) {
  useLanguage();
  // Deep audit 1122 #136: the account's standing page reads Declutter's strikes too (the same rows Declutter's
  // "You have N of 3 strikes" counts), so it never says "No warnings or violations on record" to a member at 1 of 3.
  const { user, profile } = useCurrentUser();
  const declutterEnds = useQuery({
    queryKey: ["declutter", "strikes", user?.id ?? "", "ends"],
    queryFn: () => fetchMyActiveStrikeEnds(user!.id),
    enabled: !!user?.id,
  });
  const declutterStrikeEnds = declutterEnds.data ?? [];
  const loading = violationsLoading || (!!user?.id && declutterEnds.isPending);
  // JOB-411: the hero reads the rung each ladder recorded (the newest row of each type) and the profile's ban_status,
  // the same field StrikeBanner reads, so the page and the banner can no longer disagree. A row the ladder writes as
  // 'none' (the Helpr's 1st late cancel) is a recorded strike; 'temp_ban' and 'pending_ban_review' (the top rung of
  // every ladder, a 7-day restriction while an admin decides) are the suspended rungs.
  const standing = accountStanding(violations, profile);
  // FTU-1652: a final warning ends 90 days after the newest strike; the server names the day.
  const finalUntil = useMyFinalWarningUntil(user?.id, standing.kind === "final");
  const segments = standing.kind === "strike" || standing.kind === "suspended" ? Math.max(standing.of, 1) : 3;
  const filled = standing.kind === "strike" || standing.kind === "suspended" ? standing.n : standing.kind === "banned" ? 3 : 0;
  const ladderName = (type: string) => (LADDER_NAME[type] ? t(LADDER_NAME[type]) : typeLabel(type));
  const standingBody = (s: { type: string; nowKey: MsgKey | null; nextKey: MsgKey | null }) =>
    [
      s.nowKey ? t("acct.standingNow", { ladder: ladderName(s.type), rung: t(s.nowKey) }) : "",
      s.nextKey ? t("acct.standingNext", { rung: t(s.nextKey) }) : "",
    ].filter(Boolean).join(" ");

  return (
    <ProfileTabBody>
      <ProfileTabHeader
        title={t("acct.warningsTitle")}
        onBack={onBack}
      />

      {loadFailed ? (
        <ErrorState
          variant="inline"
          title={t("acct.loadErrorTitle")}
          body={t("acct.loadErrorBody")}
          onRetry={onRetry}
          retryLabel={t("acct.tryAgain")}
        />
      ) : loading ? (
        // Content-shaped skeleton: hero card (status overview) + a few
        // history rows so the page has visual anchor weight while the
        // violation fetch resolves. Matches the eventual layout below
        // (hero w/ rounded-2xl + history list w/ rounded-ds-md rows).
        <>
          <div className="rounded-2xl liquid-glass border-2 border-[hsl(var(--olivewood)/0.10)] p-6 text-center space-y-3">
            <Skeleton className="w-14 h-14 rounded-full mx-auto" />
            <Skeleton className="h-3 w-20 mx-auto" />
            <Skeleton className="h-7 w-44 mx-auto" />
            <Skeleton className="h-3.5 w-64 mx-auto" />
          </div>
          <div className="space-y-2 pt-2">
            <Skeleton className="h-3 w-16" />
            {[0, 1].map((i) => (
              <div key={i} className="rounded-ds-md liquid-glass p-card space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Skeleton className="h-5 w-20 rounded-full" />
                    <Skeleton className="h-5 w-24 rounded-full" />
                  </div>
                  <Skeleton className="h-3 w-20" />
                </div>
                <Skeleton className="h-3.5 w-3/4" />
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          {/* Status overview */}
          {(() => {
            const renderHero = (
              icon: typeof Shield,
              tone: "destructive" | "orange" | "amber" | "primary",
              title: string,
              body: string,
              showProgress: boolean,
            ) => {
              const palette = {
                destructive: { ring: "border-destructive/40", icon: "text-destructive-ink", title: "hsl(var(--destructive))", fill: "bg-destructive" },
                /* Titles are darkened from L45% to L34/32%: at 45% the amber
                   "Strike N of 3" headline measured 2.63:1 on the card, under the 3:1
                   AA bar for large bold text. The hue is unchanged. */
                orange: { ring: "border-warning/30", icon: "text-warning", title: "hsl(25 90% 34%)", fill: "bg-warning" },
                amber: { ring: "border-warning/30", icon: "text-warning", title: "hsl(38 92% 32%)", fill: "bg-warning" },
                primary: { ring: "border-primary/30", icon: "text-primary", title: "hsl(var(--primary))", fill: "bg-primary" },
              }[tone];
              const Icon = icon;
              return (
                <div className={`rounded-2xl liquid-glass border-2 ${palette.ring} p-6 text-center space-y-3`}>
                  <div className={`w-14 h-14 rounded-full bg-card mx-auto flex items-center justify-center`}>
                    <Icon className={`w-7 h-7 ${palette.icon}`} />
                  </div>
                  <h2 className="font-display font-bold leading-tight text-headline-hero" style={{ color: palette.title, letterSpacing: "-0.02em" }}>
                    {title}
                  </h2>
                  <p className="font-sans max-w-sm mx-auto text-ds-14" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                    {body}
                  </p>
                  {showProgress && (
                    <div className="pt-1 space-y-1.5" role="img" aria-label={segments === 3 ? t("acct.strikesOf3Label", { n: filled }) : t("acct.strikesOfMLabel", { n: filled, m: segments })}>
                      <div className="flex items-center justify-center gap-1.5">
                        {Array.from({ length: segments }, (_, i) => (
                          <span
                            key={i}
                            className={`h-2 w-10 rounded-full transition-colors ${
                              /* V-419: an empty segment is an outlined pill, not a bare gray bar that reads as a loading skeleton. */
                              i < filled ? `${palette.fill} border border-transparent` : "bg-transparent border border-[hsl(var(--olivewood)/0.45)]"
                            }`}
                          />
                        ))}
                      </div>
                      {/* Design audit area 09 L13: a 13px sentence-case line (was 11px "0 OF 3 STRIKES" in capitals). */}
                      <p className="text-ds-13 font-semibold" data-strikes-line="" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                        {segments === 3 ? t("acct.strikesOf3", { n: filled }) : t("acct.strikesOfM", { n: filled, m: segments })}
                      </p>
                    </div>
                  )}
                </div>
              );
            };
            if (standing.kind === "banned") return renderHero(Shield, "destructive", t("acct.banned"), t("acct.bannedBody"), true);
            // The rungs come from accountStanding (keys tied to reliabilityLadder.ts), not from here: three surfaces
            // used to hand-type a ladder, and "five strikes is a ban" shipped for weeks after the RPC moved.
            // `nowKey` is the rung the account is ON; `nextKey` is what the one after it costs.
            // FTU-1630 (Q3-03 review 4): a one-rung ladder (a ban from our team) is not a strike, so no "1 of 1" meter.
            if (standing.kind === "suspended") return renderHero(AlertTriangle, "orange", t("acct.suspended"), standing.type ? standingBody(standing) : "", standing.of > 1);
            // FTU-0587 (Q3-03 review): ban_status final_warning reads "Final warning", as StrikeBanner does.
            if (standing.kind === "final") return renderHero(AlertTriangle, "amber", t("acct.actFinalWarning"), finalUntil ? `${t("acct.finalBody")} ${t("acct.finalUntil", { when: formatShortDate(finalUntil, getLang() === "es" ? "es-US" : "en-US") })}` : t("acct.finalBody"), false);
            if (standing.kind === "strike") return renderHero(
              AlertTriangle, "amber",
              standing.finalWarning ? t("acct.actFinalWarning")
                : standing.type === "no_show" && standing.n === 1 ? t("acct.noShowReported") : t("acct.strikeNOfM", { n: standing.n, m: standing.of }),
              standingBody(standing),
              true,
            );
            // Design audit area 09 L13: no trailing "Keep it up." (it sat alone on its own line).
            // FTU-1391 (Q3-03): no "0 of 3 strikes" meter for a member in good standing.
            // FTU-0587 (Q3-03 review 2): a row no ladder counts (low ratings, a dismissed or forgiven case) still shows
            // below, so "No warnings or violations on record" is only for an empty history.
            return renderHero(CheckCircle2, "primary", declutterStrikeEnds.length >= 3 ? t("acct.goodDeclutterPaused") : t("acct.good"), violations.length > 0 && declutterStrikeEnds.length === 0 ? t("acct.goodBodyHasHistory")
              : declutterStrikeEnds.length > 0 ? t("acct.goodBodyDeclutter") : t("acct.goodBody"), false);
          })()}

          {/* FTU-1389 (Q3-03): a strike or a suspension has a way to ask a person. */}
          {/* FTUD-51: Declutter strikes alone show it too. */}
          {(violations.length > 0 || standing.kind !== "good" || declutterStrikeEnds.length > 0) && (
            <p data-warnings-appeal="" className="font-sans text-ds-14 text-center" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {t("acct.appeal")}{" "}
              <Link to="/profile?tab=support&topic=other" className="underline underline-offset-2 font-semibold" style={{ color: "hsl(var(--bark))" }}>
                {t("acct.appealLink")}
              </Link>
            </p>
          )}
          {/* FTU-0610 / FTU-1391 (Q3-03): what earns a strike, and where the rules are. */}
          <p data-warnings-what-counts="" className="font-sans text-ds-13 leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {t("acct.whatCounts")}{" "}
            <Link to="/rules" className="underline underline-offset-2 font-semibold" style={{ color: "hsl(var(--bark))" }}>
              {t("acct.rulesLink")}
            </Link>
          </p>
          {/* FTU-1391 (Q3-03 review): how long a strike stays. Every account ladder counts all its rows with no date
              window (apply_job_denial_consequence, apply_cancellation_violation_consequence, report_helper_no_show,
              the off-app scan, admin-user-actions); a row goes only when our team reverses it or the account is deleted. */}
          <p data-warnings-expiry="" className="font-sans text-ds-13 leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {t("acct.strikesNoExpiry")}
          </p>

          {/* FTU-1658 (Q3-36): an admin's "Restrict applications", with its end, before anyone tries to apply. */}
          <ApplicationsPausedRow userId={user?.id} />

          {/* Deep audit 1122 #136: Declutter's own 3 strikes, on their own row (a separate ladder from the account's). */}
          {declutterStrikeEnds.length > 0 && (
            <div className="rounded-ds-md liquid-glass p-card space-y-1" data-declutter-strikes={declutterStrikeEnds.length}>
              <p className="font-sans font-semibold text-ds-14" style={{ color: "hsl(var(--ink-deep))" }}>
                {declutterStrikeEnds.length > 3 ? t("acct.declutterStrikesMany", { n: declutterStrikeEnds.length }) : t("acct.declutterStrikes", { n: declutterStrikeEnds.length })}
              </p>
              {/* DEC-507: each strike's reason and the day it goes away, the same list Declutter shows. */}
              {user?.id && <StrikeReasons userId={user.id} />}
              <p className="font-sans leading-relaxed text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                {/* DEC-506 (Q4-34): at 3 or more, the day Declutter opens again, not the next strike's day. */}
                {declutterStrikeEnds.length >= 3
                  ? t("acct.declutterOpensOn", { day: formatShortDate(declutterReopensOn(declutterStrikeEnds) ?? declutterStrikeEnds[0]) })
                  : t("acct.declutterStrikeEnds", { day: formatShortDate(declutterStrikeEnds[0]) })}
              </p>
              <Link to="/declutter?tab=selling" data-declutter-strikes-link="" className="inline-block font-sans text-ds-13 font-semibold underline underline-offset-2" style={{ color: "hsl(var(--bark))" }}>
                {t("acct.declutterSeeThem")}
              </Link>
            </div>
          )}

          {/* Violation history — only when there's actual history. With
              zero violations the "Good standing" status hero above already
              renders the same CheckCircle2 "no warnings, keep it up"
              message, so a second all-clear EmptyState here was a duplicate
              card; we skip the whole History block in that case. */}
          {violations.length > 0 && (
            <div className="space-y-2 pt-2">
              {violations.map((v) => (
                <div key={v.id} className="rounded-ds-md liquid-glass p-card space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-ds-11 font-semibold shrink-0 ${
                        /* `text-warning` (L53%) on a 10% tint measured 2.94:1 at 10px bold.
                           The darker same-hue value clears AA; --warning stays as-is because
                           it is correct for fills and icons, which have no text bar. */
                        v.action_taken === "permanent_ban" ? "bg-destructive/10 text-destructive-ink"
                        : v.action_taken === "review_dismissed" ? "bg-muted text-muted-foreground"
                        : "bg-warning/10 text-[hsl(33_35%_32%)] dark:text-[hsl(33_50%_78%)]"
                      }`}>
                        {actionLabel(v.action_taken)}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-ds-10 font-medium bg-[hsl(var(--burnt-sienna)/0.1)] text-[hsl(var(--burnt-sienna))] shrink-0">
                        {typeLabel(v.violation_type)}
                      </span>
                    </div>
                    <span className="font-sans whitespace-nowrap shrink-0 text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                      {v.created_at ? formatTimestamp(v.created_at) : "—"}
                    </span>
                  </div>
                  {/* FTU-0588: a way to say it was wrong, on the card itself. */}
                  <Link
                    to={`/support?topic=message&subject=${encodeURIComponent(noShowJob(v) ? noShowSupportSubject(noShowJob(v)!) : t("acct.disputeSubject", { date: v.created_at ? formatShortDate(v.created_at) : "", type: typeLabel(v.violation_type) }))}`}
                    data-warning-dispute=""
                    className="inline-block font-sans text-ds-13 font-semibold underline underline-offset-2"
                    style={{ color: "hsl(var(--bark))" }}
                  >
                    {t(noShowJob(v) ? "acct.noShowTell" : "acct.disputeLink")}
                  </Link>
                  {noShowJob(v) && <p className="font-sans text-ds-13 text-muted-foreground">{t("acct.noShowTellSub")}</p>}
                  {memberNote(v) && (
                    <p className="font-sans leading-relaxed text-ds-13" style={{ color: "hsl(var(--ink-deep))" }}>
                      {memberNote(v)}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </ProfileTabBody>
  );
}
