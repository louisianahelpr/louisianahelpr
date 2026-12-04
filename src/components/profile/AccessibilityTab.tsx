import { wordInLang } from "@/lib/i18n/inLang";
import { BIGGER_TEXT_LABEL, BIGGER_TEXT_SUB } from "@/components/profile/biggerTextWords";
import { useDarkMode } from "@/hooks/useDarkMode";
import type { Theme } from "@/hooks/useDarkMode";
import { Sun, Moon, Monitor, Type } from "lucide-react";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/SegmentedControl";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { Switch } from "@/components/ui/switch";
import "@/lib/i18n/enAccount";
import { t, useLanguage } from "@/lib/i18n/language";

/** "Match phone": the same words Settings' Color mode row uses for `system` (design audit area 09 L8, was "Auto" here
 *  and "Match my phone" in Settings). Built at render so it follows the reader's language. */
const colorModes = (): SegmentedOption<Theme>[] => [
  { value: "light", label: t("acct.light"), icon: <Sun className="w-4 h-4" /> },
  { value: "system", label: t("acct.matchPhone"), icon: <Monitor className="w-4 h-4" /> },
  { value: "dark", label: t("acct.dark"), icon: <Moon className="w-4 h-4" /> },
];

interface AccessibilityTabProps {
  seniorMode: boolean;
  onToggleSeniorMode?: (enabled: boolean) => void;
  onBack: () => void;
}

export function AccessibilityTab({ seniorMode, onToggleSeniorMode, onBack }: AccessibilityTabProps) {
  const { theme, setTheme } = useDarkMode();
  useLanguage();

  return (
    <ProfileTabBody>
      {/* "Color and text" (design audit area 09 L8): what the screen holds, and what Settings' row opens. */}
      <ProfileTabHeader title={t("acct.colorTextTitle")} onBack={onBack} />

      <div className="rounded-ds-lg liquid-glass overflow-hidden px-4 py-3 flex flex-col gap-2">
        <p className="text-ds-12 font-semibold text-foreground leading-tight">{t("acct.colorMode")}</p>
        {/* The app's shared segmented control. This was the outlier of four:
            a flat 12% bark tint at 0px radius, its type classes on an inner
            <span> so the button itself reported the browser default — three
            ways of being different from the identical control on Analytics and
            Earnings. Nothing about "which colour mode" justified its own
            language. */}
        <SegmentedControl
          ariaLabel={t("acct.colorMode")}
          iconPosition="top"
          layout="grid"
          gridClassName="grid-cols-3"
          options={colorModes()}
          value={theme}
          onChange={setTheme}
        />
      </div>

      {onToggleSeniorMode && (
        <div className="rounded-ds-lg liquid-glass overflow-hidden">
          {/* The whole row still toggles (the label is the Switch's), and the switch is the shared one: its 44px hit
              area, haptic and track colours (Q2709, 11-05; it was a hand-made role=switch). */}
          <label
            htmlFor="a11y-bigger-text"
            className="glass-press w-full flex cursor-pointer items-center justify-between gap-4 pl-4 pr-3.5 py-3 ctl-tint transition-colors text-left"
          >
            <span className="flex items-center gap-3.5 min-w-0">
              <span className="shrink-0">
                <span
                  className="w-10 h-10 rounded-ds-md flex items-center justify-center"
                  style={{
                    background: "hsl(var(--stormy-sky) / 0.12)",
                    color: "hsl(var(--stormy-sky))",
                  }}
                >
                  <Type className="w-5 h-5" />
                </span>
              </span>
              <span className="block min-w-0">
                {/* One name for the one setting (audit #34): Settings calls it the same. */}
                <p className="text-ds-13 font-semibold text-foreground leading-tight">{wordInLang("acct.bigger", BIGGER_TEXT_LABEL)}</p>
                <p className="text-ds-11 text-muted-foreground mt-0.5">{wordInLang("acct.biggerSub", BIGGER_TEXT_SUB)}</p>
              </span>
            </span>
            {/* V-330 (fix queue 1203): the switch says On or Off in words too. */}
            <span className="flex shrink-0 items-center gap-2">
              <span data-a11y-switch-state="" aria-hidden className="text-ds-12 font-semibold text-muted-foreground">{seniorMode ? t("acct.switchOn") : t("acct.switchOff")}</span>
              <Switch id="a11y-bigger-text" checked={seniorMode} onCheckedChange={onToggleSeniorMode} aria-label={wordInLang("acct.bigger", BIGGER_TEXT_LABEL)} />
            </span>
          </label>
        </div>
      )}
    </ProfileTabBody>
  );
}
