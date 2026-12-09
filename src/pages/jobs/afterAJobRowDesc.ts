import type { MsgKey } from "@/lib/i18n/en";
import { formatPriceExact } from "@/lib/format";

/** The own-profile fields the "After a job" row reads (already in the cached current-user profile, no new read). */
export type AfterAJobFields = {
  auto_tip_mode?: string | null;
  auto_tip_value?: number | null;
  auto_release_on_complete?: boolean | null;
};

type Translate = (key: MsgKey, vars?: Record<string, string | number>) => string;

/**
 * JOB-393 (fix queue 12-03 Q3-06): the Jobs settings "After a job" row said the same line for everyone, so a poster
 * could not tell from it whether an automatic tip was on, how much, or whether finished jobs are approved for them.
 * With the profile in hand the line states the saved settings; before it arrives it keeps the general line.
 */
export function afterAJobRowDesc(profile: AfterAJobFields | null | undefined, t: Translate): string {
  if (!profile) return t("jset.auto-tip.desc");
  const value = profile.auto_tip_value;
  const tip =
    profile.auto_tip_mode === "percent" && value != null
      ? t("jset.auto-tip.tipPercent", { n: value })
      : profile.auto_tip_mode === "fixed" && value != null
        ? t("jset.auto-tip.tipFixed", { n: formatPriceExact(value) })
        : t("jset.auto-tip.tipOff");
  const release = profile.auto_release_on_complete ? t("jset.auto-tip.approveOn") : t("jset.auto-tip.approveOff");
  return `${tip}. ${release}.`;
}
