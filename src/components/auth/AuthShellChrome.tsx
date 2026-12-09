import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

/**
 * The marketing bar and footer for an AuthShell page that draws them (AccountBanned, Unsubscribe, PaymentSuccess,
 * Under13Blocked). AuthShell loads this one module lazily, so the auth pages that pass `noWebChrome` (Login, Signup,
 * the password pages, SignupPending, CompleteProfile) never download Navbar or Footer (Q178, land #5218). One dynamic
 * import, not one per component: Navbar and Footer stay the single chunk PublicLayout's pages share.
 */
export default function AuthShellChrome({ part }: { part: "nav" | "footer" }) {
  return part === "nav" ? <Navbar solid={false} /> : <Footer />;
}
