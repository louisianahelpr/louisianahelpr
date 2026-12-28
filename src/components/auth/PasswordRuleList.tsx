// The password rule, shown under a new-password field from the start, listing only the parts not met yet (owner 11-30).
//
// F021 (owner UI audit 11-09; the lead's call, superseding the 10-25 removal, the owner may override): Sign up
// showed the rules only after a failed Continue. The follow-up gave Reset password the same up-front list, so the
// two screens that set a password say the rule the same way. The list runs from PASSWORD_RULES (the real check);
// passwordProblem() still names what is missing after a submit.
//
// Audit 11-30 High #2: every row shown is unmet, so a row carries a plain dot, never a check mark (a faint check read
// as "done" beside the red "still needs" line). The block keeps the height of the full list (an invisible sizer in the
// same grid cell, its words drawn by CSS so they are not page text), so the form below does not move as rules leave.

import { Check } from "lucide-react";
import { PASSWORD_MIN_LENGTH, passwordRules, passwordRuleWords, unmetPasswordRules } from "@/pages/auth/signup/signupHelpers";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enScreens"; // registers the screen words t() reads here

const ROW = "inline-flex items-center gap-1.5 text-ds-13";
const DOT = <span className="h-1 w-1 shrink-0 rounded-full bg-current" aria-hidden data-rule-dot="" />;

/** `refused`: the server just said no to this very password, so "long enough" must not sit under its reason (HSU-01). */
export function PasswordRuleList({ password, refused = false }: { password: string; refused?: boolean }) {
  const { t } = useLanguage();
  const hint = t("signup.passwordHint", { n: PASSWORD_MIN_LENGTH });
  // Owner 11-30: "Only show the password requirements if they are not met." Before typing every rule shows (none is
  // met); each one leaves the list the moment it is met, and once all are met the list is gone. The polite live
  // region stays mounted so a screen reader hears the rules still left, and hears when none are.
  const rules = passwordRules();
  const unmet = unmetPasswordRules(password);
  return (
    <div data-password-rules-block="">
    {/* V-068: a heading and one rule per line. Invisible, not gone, once every rule is met, so the form does not move. */}
    <p aria-hidden className={`mb-1 text-ds-13 font-medium text-foreground${unmet.length > 0 ? "" : " invisible"}`} data-password-rules-heading="">{t("pw.needsHeading")}</p>
    <div className="grid">
      {/* The sizer: every rule, invisible, so the cell is always as tall as the full list at this width and language. */}
      <div aria-hidden className="invisible col-start-1 row-start-1 flex flex-col gap-y-1" data-password-rules-sizer="">
        {rules.map((r) => (
          <span key={r.needKey} className={`${ROW} after:content-[attr(data-w)]`} data-w={passwordRuleWords(r)}>{DOT}</span>
        ))}
      </div>
      {/* Walk 12-1 #102: once every rule is met, the reserved space shows the one "meets every rule" line (with a check,
          in the primary colour, as Reset password's "Passwords match"), not a blank hole above the strength meter. */}
      <div data-password-rules="" aria-live="polite" className="col-start-1 row-start-1">
        {/* F219 (audit 11-10): the rules were written twice, a sentence and this checklist; the sentence stays as the
            list's label for a screen reader and the checklist is the one visible copy. */}
        {unmet.length > 0 ? (
          <ul className="flex flex-col gap-y-1" aria-label={hint}>
            {unmet.map((r) => (
              // Design audit 11-17 #30: 13px (was 11). Audit 11-30 #2: a dot, not a check (the row is unmet).
              <li key={r.needKey} data-rule-met="false" className={`${ROW} text-muted-foreground`}>
                {DOT}
                <span>{passwordRuleWords(r)}</span>
                <span className="sr-only">{t("signup.ruleNotMet")}</span>
              </li>
            ))}
          </ul>
        ) : refused ? null : (
          <p data-password-rules-all-met="" className={ROW} style={{ color: "hsl(var(--primary))" }}>
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>{t("signup.passwordRulesAllMet")}</span>
          </p>
        )}
      </div>
    </div>
    </div>
  );
}
