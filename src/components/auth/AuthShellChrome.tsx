import type { ComponentProps } from "react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import AuthShell, { type AuthWebChrome } from "@/components/auth/AuthShell";

const WEB_CHROME: AuthWebChrome = { Navbar, Footer };

/**
 * AuthShell with the public site's Navbar and Footer on the web, for the auth screens that keep them (AccountBanned,
 * Unsubscribe, PaymentSuccess, Under13Blocked). Imported statically here, so those pages draw them with the card as
 * before. The screens that pass `noWebChrome` (Login, Signup, the password pages, SignupPending, CompleteProfile)
 * import AuthShell itself and never download either (Q178, land #5218: /login's critical path).
 */
export default function AuthShellWithChrome(props: ComponentProps<typeof AuthShell>) {
  return <AuthShell {...props} webChrome={WEB_CHROME} />;
}
