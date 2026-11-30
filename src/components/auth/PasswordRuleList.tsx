// The password rule, shown under a new-password field from the start, listing only the parts not met yet (owner 11-30).
//
// F021 (owner UI audit 11-09; the lead's call, superseding the 10-25 removal, the owner may override): Sign up
// showed the rules only after a failed Continue. The follow-up gave Reset password the same up-front list, so the
// two screens that set a password say the rule the same way. The list runs from PASSWORD_RULES (the real check);
// passwordProblem() still names what is missing after a submit.

import { Check } from "lucide-react";
import { PASSWORD_MIN_LENGTH, PASSWORD_RULES } from "@/pages/auth/signup/signupHelpers";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enScreens"; // registers the screen words t() reads here

export function PasswordRuleList({ password }: { password: string }) {
  const { t } = useLanguage();
  const hint = t("signup.passwordHint", { n: PASSWORD_MIN_LENGTH });
  // Owner 11-30: "Only show the password requirements if they are not met." Before typing every rule shows (none is
  // met); each one leaves the list the moment it is met, and once all are met the list is gone. The polite live
  // region stays mounted so a screen reader hears the rules still left, and hears when none are.
  const unmet = PASSWORD_RULES.filter((r) => !r.test(password));
  return (
    <div data-password-rules="" aria-live="polite" className={unmet.length > 0 ? "space-y-1" : "sr-only"}>
      {/* F219 (audit 11-10): the rules were written twice, a sentence and this checklist; the sentence stays as the
          list's label for a screen reader and the checklist is the one visible copy. */}
      {unmet.length > 0 ? (
        <ul className="flex flex-wrap gap-x-3 gap-y-1" aria-label={hint}>
          {unmet.map((r) => (
            // Design audit 11-17 #30: 13px (was 11) and a faint check beside each rule still needed.
            <li key={r.needKey} data-rule-met="false" className="inline-flex items-center gap-1 text-ds-13 text-muted-foreground">
              <Check className="w-3.5 h-3.5 text-border" aria-hidden />
              <span>{t(r.needKey, { n: PASSWORD_MIN_LENGTH })}</span>
              <span className="sr-only">{t("signup.ruleNotMet")}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p data-password-rules-all-met="">{t("signup.passwordRulesAllMet")}</p>
      )}
    </div>
  );
}
