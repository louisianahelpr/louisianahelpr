import { useNavigate } from "react-router-dom";
import AppPage from "@/components/AppPage";
import { SettingsGroup } from "@/components/profile/profileLanding/SettingsSection";
import { JOBS_SETTINGS_GROUPS } from "@/components/profile/profileLanding/jobsSettingsGroups";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useFeature } from "@/hooks/useFeature";
import "@/lib/i18n/enJobsSettings";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import { wrappedSeasonLabel } from "@/lib/format";
import { useCurrentUser } from "@/hooks/useCurrentUser";

type AutoTipFields = { auto_tip_mode?: string | null; auto_tip_value?: number | null; auto_release_on_complete?: boolean | null };

/**
 * JOB-393: the "After a job" row says what is set ("Auto-tip 15% · Instant release off"), read from the own profile
 * already cached (no new read, so the page still paints whole). Unknown profile: the row's plain line.
 */
export function autoTipRowDesc(p: AutoTipFields | null | undefined, t: (k: MsgKey, v?: Record<string, string | number>) => string): string | null {
  if (!p || p.auto_tip_mode == null) return null;
  const v = Number(p.auto_tip_value);
  const tip = p.auto_tip_mode === "percent" && Number.isFinite(v) && v > 0 ? t("jset.auto-tip.onPercent", { n: v })
    : p.auto_tip_mode === "fixed" && Number.isFinite(v) && v > 0 ? t("jset.auto-tip.onFixed", { amount: Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}` })
    : t("jset.auto-tip.off");
  return `${tip} · ${t(p.auto_release_on_complete ? "jset.auto-tip.releaseOn" : "jset.auto-tip.releaseOff")}`;
}

/** The group heads' keys, in JOBS_SETTINGS_GROUPS order. */
const GROUP_KEYS: MsgKey[] = ["jset.group.both", "jset.group.post", "jset.group.work"];

/** /jobs/settings: the Jobs section's own settings (see jobsSettingsGroups.tsx). */
export default function JobsSettings() {
  // Audit 12-1 High #9: every head, row title and row line reads the member's language (enJobsSettings, by row key).
  const { t } = useLanguage();
  usePageTitle(t("jset.pageTitle"));
  const navigate = useNavigate();
  // Instant book is off for everyone (owner 11-01, switch 'instant_book'): no row for its settings.
  const instantBookOn = useFeature("instant_book");
  // FTU-0629: the Wrapped row says the screen's own title for this season (TAB_TITLES.wrapped), in the member's language.
  const season = wrappedSeasonLabel();
  const wrappedLabel = t(season.isYearEnd ? "jset.wrapped.label" : "jset.wrapped.labelSoFar", { year: season.year });
  const { profile } = useCurrentUser();
  const autoTipDesc = autoTipRowDesc(profile as AutoTipFields | null, t);
  const groups = JOBS_SETTINGS_GROUPS.map((g, gi) => ({
    title: t(GROUP_KEYS[gi]),
    items: g.items.filter((i) => instantBookOn || i.key !== "instant-book").map((i) => ({ ...i, label: i.key === "wrapped" ? wrappedLabel : t(`jset.${i.key}.label` as MsgKey), desc: (i.key === "auto-tip" && autoTipDesc) || t(`jset.${i.key}.desc` as MsgKey) })),
  }));
  return (
    <AppPage title={t("jobs.settings")} backTo="/jobs?tab=posted">
      {/* V-152 (audit 12-25): the page column, as Settings, Declutter settings and Legal ("it should all be wide", owner
          2026-10-21, pageColumn.ts). The 768px cap from 11-21 (L35) left it pushed to the left beside them. */}
      <div className="space-y-4 pb-6" data-testid="jobs-settings">
        {/* FTU-0628: the page said nothing about what it is for. */}
        <p className="text-ds-14 text-muted-foreground" data-jobs-settings-intro="">{t("jset.intro")}</p>
        {groups.map((group) => (
          <SettingsGroup key={group.title} group={group} onSelect={(item) => item.href && navigate(item.href)} />
        ))}
      </div>
    </AppPage>
  );
}
