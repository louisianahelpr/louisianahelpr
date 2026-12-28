import { passwordStrength } from "@/pages/auth/signup/signupHelpers";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * The ONE password strength meter (owner 2026-10-21), shared by Sign up step 1
 * and Reset password so the bar reads the same on both. Colour by rung:
 *   Weak (rungs 1 and 2) -> --alert-ink (the one warning colour);
 *   Almost/Strong -> olive (--bark); the segment count and the label tell them apart.
 * Audit 11-30 #2: rung 3 reads "Almost", never "Good": it is reached only while a rule is still unmet (passwordStrength
 * caps there), so it sat beside the red "still needs" line saying the password was good.
 * Never rust (rust is for money) and never green (not in the palette).
 */
export function strengthColor(score: number): string {
  if (score >= 3) return "hsl(var(--bark))";
  return "hsl(var(--alert-ink))";
}

/** `refused`: the server just said no to this very password, so the meter steps aside: never "Strong" (HSU-01). */
export function PasswordStrengthMeter({ password, refused = false }: { password: string; refused?: boolean }) {
  // Audit 11-30 #2: the empty field keeps the meter's row (an empty slot the same height), so the first keystroke
  // does not push the form down.
  if (!password || refused) return <div className="h-4" aria-hidden data-password-strength-slot="" />;
  const { score, label } = passwordStrength(password);
  const barColor = strengthColor(score);
  return (
    <div className="flex items-center gap-2" data-testid="password-strength">
      <div className="flex gap-1 flex-1">
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className="h-1 flex-1 rounded-full transition-colors"
            style={{ background: i <= score ? barColor : "hsl(var(--olivewood) / 0.15)" }}
          />
        ))}
      </div>
      <span className="text-ds-11 font-sans min-w-10 text-right" style={{ color: barColor }}>
        {/* Design audit areas 11-18 #1: "Strong" was English for a Spanish reader. */}
        {score > 0 ? wordInLang(`pub.pw.${score}`, label) : label}
      </span>
    </div>
  );
}
