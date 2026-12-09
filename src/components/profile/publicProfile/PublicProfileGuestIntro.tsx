/**
 * Fix queue 1203 V-174: a guest who opens a shared profile link was never told what Louisiana Helpr is. One slim line
 * above the profile says it, with a link to how it works on the home page. Guests only (the public shell).
 */
import { Link } from "react-router-dom";
import { wordInLang } from "@/lib/i18n/inLang";

export function PublicProfileGuestIntro({ className = "" }: { className?: string }) {
  return (
    <p className={`mb-4 rounded-xl border border-border bg-muted/40 px-3 py-2 text-ds-14 text-foreground ${className}`} data-testid="pp-guest-intro">
      {wordInLang("pub.pp.guestIntro", "Louisiana Helpr: hire local help, find paid jobs near you, and buy and sell used stuff in Louisiana. Free to join.")}{" "}
      <Link to="/#how-it-works" className="font-semibold underline underline-offset-2">{wordInLang("pub.pp.howItWorks", "How it works")}</Link>
    </p>
  );
}
