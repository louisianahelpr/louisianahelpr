import { Check, Languages } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LANGS, ensureLangLoaded, useLanguage, type Lang } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";

/**
 * English / Español switch (Spanish language option, 2026-10-29). ONE shared
 * control for Settings, Log in, Sign up and the landing page. Each language's
 * name is written in that language, so a Spanish speaker finds "Español" while
 * the screen is still in English. The choice is remembered on this device.
 *
 * F410d (audit 11-10): the chosen language wears a check mark, and a switch
 * confirms with a toast in the NEW language once its words have loaded, so
 * nobody taps twice wondering whether the first tap took.
 */
const NAME: Record<Lang, MsgKey> = { en: "lang.english", es: "lang.spanish" };

/**
 * V-329 (fix queue 1203): in Settings the choice is two pills, "English" | "Español", at normal tap size with the
 * chosen one filled (the small "文A English · Español" line read as plain text there). Everywhere else keeps the
 * small line.
 */
export function LanguageToggle({ className = "", variant = "line" }: { className?: string; variant?: "line" | "pills" }) {
  const { lang, setLang, t } = useLanguage();
  const pick = (l: Lang) => {
    if (l === lang) return;
    setLang(l);
    void ensureLangLoaded().then(() => toast(t("lang.saved")));
  };
  if (variant === "pills") {
    return (
      <div role="group" aria-label={t("lang.label")} data-testid="language-toggle" data-language-pills="" className={`inline-flex shrink-0 items-center gap-1.5 ${className}`}>
        {LANGS.map((l) => (
          <Button
            key={l}
            type="button"
            variant={lang === l ? "primary" : "outline"}
            size="sm"
            lang={l}
            aria-pressed={lang === l}
            data-account-setting data-language-pill={l}
            onClick={() => pick(l)}
            className="rounded-full px-3.5 text-ds-13 tracking-normal"
          >
            {lang === l ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden data-lang-check="" /> : null}
            {t(NAME[l])}
          </Button>
        ))}
      </div>
    );
  }
  return (
    <div role="group" aria-label={t("lang.label")} data-testid="language-toggle" className={`inline-flex items-center gap-1 text-ds-13 font-sans ${className}`}>
      <Languages className="h-4 w-4 shrink-0" aria-hidden style={{ color: "hsl(var(--olivewood) / 0.8)" }} />
      {LANGS.map((l, i) => (
        <span key={l} className="inline-flex items-center">
          {i > 0 && <span aria-hidden className="px-1">·</span>}
          <Button
            type="button"
            variant="link"
            size="sm"
            lang={l}
            aria-pressed={lang === l}
            // A signed-in member's pick is saved to profiles.language (saveLanguage.ts): an account setting, so the
            // press sweep gates it like any other (press-every-control 43584967592: 6 GATE MISSes on this button).
            data-account-setting
            onClick={() => pick(l)}
            className="px-1.5 text-ds-13 tracking-normal"
            style={{ color: lang === l ? "hsl(var(--bark))" : "hsl(var(--olivewood) / 0.8)", fontWeight: lang === l ? 700 : 500 }}
          >
            {lang === l && <Check className="h-3.5 w-3.5 mr-0.5 shrink-0" aria-hidden data-lang-check="" />}
            {t(NAME[l])}
          </Button>
        </span>
      ))}
    </div>
  );
}
