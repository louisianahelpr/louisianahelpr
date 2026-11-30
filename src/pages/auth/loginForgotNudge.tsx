import { Link } from "react-router-dom";
import { useLanguage } from "@/lib/i18n/language";

/**
 * F259g (audit 11-10): after a wrong email or password the reset offer sits on its own line under the words, not a
 * second small "Forgot password?" squeezed between the error and the one on the Password row.
 * Audit 11-30 Medium #12: it is a 14px green "Reset your password" link (a red-outlined button read as a second error),
 * with a 44px tap row, shown only for a wrong email or password (Login.tsx).
 */
export const LoginForgotNudge = ({ state }: { state: unknown }) => {
  const { t } = useLanguage();
  return (
    <Link
      to="/forgot-password"
      state={state}
      data-login-forgot-nudge=""
      className="basis-full inline-flex items-center min-h-11 text-ds-14 font-semibold underline underline-offset-4"
      style={{ color: "hsl(var(--bark))" }}
    >
      {t("login.forgotNudge")}
    </Link>
  );
};
