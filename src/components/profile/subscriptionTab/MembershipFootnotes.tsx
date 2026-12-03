import { wordInLang } from "@/lib/i18n/inLang";
import { Link } from "react-router-dom";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { Button } from "@/components/ui/button";
import { Crown } from "lucide-react";

/**
 * What /profile?tab=subscription shows in the store app, where memberships are
 * never shown or sold (useMembershipsOn, owner 2026-10-21): no plans, no
 * purchase, no Restore button. Moved out of SubscriptionTab.tsx for the
 * componentSizeRatchet.
 */
export function MembershipsUnavailable({ onBack }: { onBack: () => void }) {
  return (
    <ProfileTabBody>
      <ProfileTabHeader title={wordInLang("acct.mb.title", "Membership")} onBack={onBack} />
      {/* Fix queue 1203 V-412: the standard card with an icon, saying plainly that no membership is needed and that
          this page charges nothing (it was one gray line on a blank page that hinted at a future charge). */}
      <div className="rounded-2xl liquid-glass p-card flex flex-col items-start gap-3" data-memberships-card="">
        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center" aria-hidden>
          <Crown className="w-5 h-5 text-primary" />
        </div>
        <h2 className="font-display font-bold leading-tight text-headline-card" style={{ color: "hsl(var(--ink-deep))" }}>
          {wordInLang("acct.mb.noneNeeded", "No membership needed")}
        </h2>
        <p className="text-ds-14 text-muted-foreground" data-testid="memberships-unavailable">
          {wordInLang("acct.mb.noneNeededBody", "You don't need a membership to use Louisiana Helpr. Nothing on this page will charge you.")}
        </p>
        {/* F097 (owner UI audit 11-09): the page was one line with no next step; it offers the way back to You. */}
        <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onBack} data-testid="memberships-back-to-you">
          {wordInLang("acct.mb.backToAccount", "Back to my account")}
        </Button>
      </div>
    </ProfileTabBody>
  );
}

/*
 * The two static footnotes under the membership tier cards, moved out of
 * SubscriptionTab.tsx (componentSizeRatchet: that file is over the size
 * threshold and may only shrink). Rendering is unchanged.
 */

export function MembershipFeeNote() {
  return (
    <>
      {/* POSTING IS FREE OF PLATFORM FEES (owner, 2026-10-11). The tier
          sets only the cut on jobs you do; posting costs a service fee that
          covers card processing, on every tier. Stated once, in the place a
          reader looks for the catch, so nobody buys a tier expecting it to
          cut what they pay to post.

          Deliberately a single line rather than a fourth explainer box: the
          card list above is `flex-1 … justify-between`, so anything tall added
          here takes height from the cards. */}
      <p
        className="mt-3 text-center font-sans leading-snug text-ds-11"
        style={{ color: "hsl(var(--olivewood) / 0.85)" }}
      >
        <span className="font-sans font-bold" style={{ color: "hsl(var(--ink-deep))" }}>
          Posting a job costs only the job price.
        </span>{" "}
        Every job shows what you take home before you apply.
      </p>
    </>
  );
}

export function MembershipLegalLinks() {
  return (
    <>
      {/* Q1795 (App Store 3.1.2 / lh-compliance-store@c16b0f0dc#2): an app
          selling auto-renewing subscriptions must link its Terms of Use and
          Privacy Policy on the purchase surface itself. Shown everywhere: the
          same terms govern a membership bought on the web. */}
      <p className="mt-3 text-center text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
        <Link
          to="/legal?tab=terms"
          data-testid="membership-terms-link"
          className="underline underline-offset-2 rounded-ds-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Terms of Use
        </Link>
        {" · "}
        <Link
          to="/legal?tab=privacy"
          data-testid="membership-privacy-link"
          className="underline underline-offset-2 rounded-ds-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Privacy Policy
        </Link>
      </p>
    </>
  );
}
