import { Fragment } from "react";
import { Link } from "react-router-dom";
import { useSectionsOpen } from "@/components/landing/useSectionsOpen";
import { t, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enLanding";
import "@/lib/i18n/enPublic";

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
// FTU-0143: in the app look a guest has no footer and no dock, so this row carries the web footer's other doors too
// (Find a Helpr, Terms, Privacy), the same targets as Footer.tsx.
const LINKS: { to: string; key: MsgKey }[] = [
  { to: "/helprs", key: "footer.hireLocal" },
  { to: "/safety", key: "footer.safety" },
  { to: "/fees", key: "footer.fees" },
  { to: "/help", key: "footer.help" },
  { to: "/terms", key: "footer.terms" },
  { to: "/privacy", key: "footer.privacy" },
];

/** One side's body line: the three step titles joined. */
function howSideBody(side: Side): string {
  return STEPS[side].map((k) => t(k)).join(". ") + ".";
}

/**
 * First launch 12-03: the text-only "How it works" under a signed-out list (Jobs, Declutter; the app, phone web and
 * desktop). It answers what a newcomer asks before giving an email: how do I get paid, is my money safe, what's a
 * Helpr, what's Declutter, and (links, phone only: the desktop footer has them) where are Find a Helpr, Safety, Fees,
 * Help, Terms and Privacy.
 * No icons, number circles, cards, badges or buttons (owner 11-17 "no AI tells"), and no "Sign up" (Join says it).
 * Loaded lazily, after the list is on screen. Guard: src/test/firstLaunchPolish1203.test.tsx.
 *
 * The sell side is hidden while Declutter is closed, read from the same useSectionsOpen answer as the Jobs | Declutter
 * switch, and only where that switch asks it (Jobs in the app look, `links`), so desktop makes no new request.
 *
 * Visual check 2 (12-03): the two facts are two <p> on a phone and one line on desktop (`oneLine`, by default where
 * there are no links: desktop Jobs); phone-web Declutter has no links (the site footer has them) but is a phone, so it
 * passes oneLine={desktop}. `rule={false}` drops the top hairline where a job row's own bottom border is right above
 * (a read capped at GUEST_JOBS_LIMIT has no end card between them: two rules ~20px apart).
 */
export function GuestHowItWorks({ at, links, oneLine = !links, rule = true }: { at: "jobs" | "declutter"; links: boolean; oneLine?: boolean; rule?: boolean }) {
  useLanguage();
  const { open, settled } = useSectionsOpen(at === "jobs" && links);
  const declutterClosed = at === "jobs" && settled && !open?.has("declutter");
  const sides: Side[] = at === "jobs" ? (declutterClosed ? ["work", "hire"] : ["work", "hire", "sell"]) : ["sell", "work", "hire"];
  const facts: MsgKey[] = at === "jobs" ? ["pub.how.helpr", "pub.how.held"] : ["pub.how.declMoney", "pub.how.helpr"];
  return (
    <section data-guest-how="" aria-labelledby="guest-how-title" className={`mt-2 ${rule ? "border-t border-border/60 " : ""}pt-4 pb-2`}>
      <h2 id="guest-how-title" className="text-ds-11 font-semibold uppercase tracking-[0.08em] text-muted-foreground">{t("landing.how.title")}</h2>
      <dl className="mt-3 grid gap-3 md:grid-cols-3 md:gap-6">
        {sides.map((side) => (
          <div key={side} data-guest-how-side={side}>
            <dt className="text-ds-13 font-semibold text-foreground">{t(TITLE[side])}</dt>
            <dd className="text-ds-13 text-muted-foreground [text-wrap:pretty]">{howSideBody(side)}</dd>
          </div>
        ))}
      </dl>
      {oneLine ? (
        <p className="mt-3 text-ds-13 text-muted-foreground">{facts.map((k) => t(k)).join(" ")}</p>
      ) : (
        facts.map((k, i) => <p key={k} className={`${i === 0 ? "mt-3 " : ""}text-ds-13 text-muted-foreground`}>{t(k)}</p>)
      )}
      {links && (
        // Its own name (review 12-03): "Help center" was also its third link's name, read twice by VoiceOver.
        <nav aria-label={t("pub.how.linksAria")} className="mt-1 flex flex-wrap items-center">
          {LINKS.map((l, i) => (
            <Fragment key={l.to}>
              {i > 0 && <span aria-hidden className="text-muted-foreground">·</span>}
              <Link to={l.to} data-guest-how-link={l.to} className="inline-flex min-h-11 items-center px-2 first:pl-0 text-ds-13 font-semibold text-[hsl(var(--bark))] link-standard">
                {t(l.key)}
              </Link>
            </Fragment>
          ))}
        </nav>
      )}
    </section>
  );
}

