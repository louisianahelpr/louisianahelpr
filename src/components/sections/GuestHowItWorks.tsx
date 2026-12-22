import { Link } from "react-router-dom";
import { giveawayLinkShows } from "@/components/giftGuidesPromoGate";
import { isNativePlatform } from "@/lib/nativeInit";
import { useSectionsOpen } from "@/components/landing/useSectionsOpen";
import { t, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enLanding";
import "@/lib/i18n/enPublic";
import "@/lib/i18n/enGuest";

type Side = "work" | "hire" | "sell";
const TITLE: Record<Side, MsgKey> = {
  work: "landing.how.side.work",
  hire: "landing.how.side.hire",
  sell: "pub.how.sellSide",
};
// Each side's body is the three approved landing step titles, joined: "Find work nearby. Get picked. Get paid when it's done."
const STEPS: Record<Side, [MsgKey, MsgKey, MsgKey]> = {
  work: ["landing.how.work1Title", "landing.how.work2Title", "landing.how.work3Title"],
  hire: ["landing.how.hire1Title", "landing.how.hire2Title", "landing.how.hire3Title"],
  sell: ["landing.how.sell1Title", "landing.how.sell2Title", "landing.how.sell3Title"],
};
// FTU-0143: in the app look a guest has no footer and no dock, so the sheet carries the web footer's doors too (the same
// targets as Footer.tsx), and Gift guides, whose icon left the header on 12-21.
const links = (): { to: string; key: MsgKey }[] => [
  { to: "/helprs", key: "footer.findHelpr" },
  { to: "/help", key: "footer.help" },
  { to: "/safety", key: "footer.safety" },
  { to: "/fees", key: "footer.fees" },
  { to: "/gift-guides", key: "pub.giftGuides" },
  // Website only, December 1 to 25, on the same rule as the site header (Apple 5.3.2).
  ...(giveawayLinkShows(isNativePlatform) ? [{ to: "/25days", key: "g.giveawayShort" as MsgKey }] : []),
  { to: "/terms", key: "footer.terms" },
  { to: "/privacy", key: "footer.privacy" },
];

/** One side's body line: the three step titles joined. */
function howSideBody(side: Side): string {
  return STEPS[side].map((k) => t(k)).join(". ") + ".";
}

/**
 * The words of the "How it works" sheet (GuestHowItWorksSheet), opened from the foot of the signed-out Jobs and Declutter
 * lists. It answers what a newcomer asks before giving an email: what this is, how do I get paid, is my money safe,
 * what's a Helpr, what's Declutter, and where Find a Helpr, Safety, Fees, Help, Terms and Privacy are.
 *
 * Owner 12-21 (quiet list): this used to sit open under every list, with the intro lines above it (D-004, D-060). The
 * payment, price and Helpr sentences moved here word for word; never reword them.
 * No icons, number circles, cards or badges (owner 11-17 "no AI tells"), and no "Sign up" (the header says it).
 *
 * The sell side is hidden while Declutter is closed, read from the same useSectionsOpen answer the tab row reads. Opened
 * by a tap, so desktop asks it only then. Guard: src/test/quietJobRows1221.test.tsx.
 */
export function GuestHowItWorks({ at }: { at: "jobs" | "declutter" }) {
  useLanguage();
  const { open, settled } = useSectionsOpen(at === "jobs");
  const declutterClosed = at === "jobs" && settled && !open?.has("declutter");
  const sides: Side[] = at === "jobs" ? (declutterClosed ? ["work", "hire"] : ["work", "hire", "sell"]) : ["sell", "work", "hire"];
  const facts: MsgKey[] = at === "jobs" ? ["pub.guest.intro.jobs", "pub.how.helpr", "pub.how.held"] : ["pub.how.declMoney", "pub.how.helpr"];
  return (
    <div data-guest-how="">
      <p className="mt-1 text-ds-15 text-muted-foreground">{t(declutterClosed ? "pub.guest.intro.leadJobsOnly" : "pub.guest.intro.lead")}</p>
      <dl className="mt-4 grid gap-3">
        {sides.map((side) => (
          <div key={side} data-guest-how-side={side}>
            <dt className="text-ds-15 font-semibold text-foreground">{t(TITLE[side])}</dt>
            <dd className="text-ds-15 text-muted-foreground [text-wrap:pretty]">{howSideBody(side)}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 grid gap-2 border-t border-border/60 pt-4">
        {facts.map((k) => <p key={k} className="text-ds-13 text-muted-foreground [text-wrap:pretty]">{t(k)}</p>)}
      </div>
      {/* Two even columns (D-141: the old wrapped row left a dangling dot and a crooked second line). */}
      <nav aria-label={t("pub.how.linksAria")} className="mt-3 grid grid-cols-2 gap-x-4 border-t border-border/60 pt-2">
        {links().map((l) => (
          <Link key={l.to} to={l.to} data-guest-how-link={l.to} className="inline-flex min-h-11 items-center text-ds-15 font-semibold text-[hsl(var(--bark))] link-standard">
            {t(l.key)}
          </Link>
        ))}
      </nav>
    </div>
  );
}
