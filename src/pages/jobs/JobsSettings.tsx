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
import { afterAJobRowDesc, type AfterAJobFields } from "./afterAJobRowDesc";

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
  // JOB-393: the "After a job" row states the saved tip and approval settings, from the cached own profile.
  const { profile } = useCurrentUser();
  const afterAJob = afterAJobRowDesc(profile as AfterAJobFields | null, t);
  const groups = JOBS_SETTINGS_GROUPS.map((g, gi) => ({
    title: t(GROUP_KEYS[gi]),
    items: g.items.filter((i) => instantBookOn || i.key !== "instant-book").map((i) => ({ ...i, label: i.key === "wrapped" ? wrappedLabel : t(`jset.${i.key}.label` as MsgKey), desc: i.key === "auto-tip" ? afterAJob : t(`jset.${i.key}.desc` as MsgKey) })),
  }));
  return (
    <AppPage title={t("jobs.settings")} backTo="/jobs?tab=posted">
      {/* Audit 11-21 (L35): at 1920 each row ran about 1600px with its chevron at the far right. A 768px reading column
          (max-w-3xl, as /search), left-aligned under the title. */}
      <div className="space-y-4 pb-6 max-w-3xl" data-testid="jobs-settings">
        {/* FTU-0628: the page said nothing about what it is for. */}
        <p className="text-ds-14 text-muted-foreground" data-jobs-settings-intro="">{t("jset.intro")}</p>
        {groups.map((group) => (
          <SettingsGroup key={group.title} group={group} onSelect={(item) => item.href && navigate(item.href)} />
        ))}
      </div>
    </AppPage>
  );
}
