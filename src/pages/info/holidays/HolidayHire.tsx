/**
 * /holidays/hire-a-helpr (Louisiana Holiday Hub, owner-approved 2026-11-20): the holiday jobs a local Helpr can do
 * (lights, decorating, cleaning, party setup and cleanup, gift wrapping, hauling, yard prep), each opening Post a job
 * filled in with its category and title (the matchmaker link, every value re-checked on read), plus Post a job and Find
 * work. For everyone (never role-based). No ID prompt here (owner 11-20: ID only at an offer, a hire or a payout).
 * Guard: src/test/holidayHub.test.tsx.
 */
import { Link } from "react-router-dom";
import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { Button } from "@/components/ui/button";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { seasonPageMetaFor } from "@/lib/seasonPageMeta.mjs";
import { MATCHMAKER_PARAM } from "@/lib/matchmakerLink";
import { browseDestinationFor } from "@/lib/browseDestination";
import { HIRE_STEPS } from "@/components/landing/hireSteps";
import { HOLIDAY_HIRE_INTRO_AFTER, HOLIDAY_HIRE_INTRO_ANY, HOLIDAY_HUB_PATH, HOLIDAY_WORDS as W, holidayHelpOn, holidayHelpSeason, louisianaToday } from "@/content/holidayHub/holidayHub.mjs";
import { useHolidayPageView } from "./holidayParts";
import { giftGuides as G } from "@/content/giftGuides";
import { GIFT_GUIDES_CSS } from "../giftGuides/giftGuidesStyles";
import { biggerGuideText } from "../giftGuides/biggerGuideText";
import { GuidesFrame } from "../giftGuides/fun/FunPage";
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";
import { TOWN_FEES_LINK, TOWN_FREE_LINE } from "@/lib/townPageWords.mjs";

/** Walk 12-1 #58: the landing's three hiring steps by the landing's own keys (as the /hire town pages show them). */
const HIRE_STEP_KEYS = ["hire1", "hire2", "hire3"] as const;
/** A holiday job's title and body in the reader's language (holidayHelpOn names each one's key). */
const helpTitle = (h: { key: string; title: string }) => wl(`pub.hol.${h.key}Title`, h.title);
const helpBody = (h: { key: string; body: string }) => wl(`pub.hol.${h.key}Body`, h.body);

/** Post a job, filled in when a holiday job was picked. Audit 11-21 (P0, owner 11-20/21): a guest starts the post
 *  and signs up at the end, so the link is the form itself for everyone. */
function holidayPostLink(_signedIn: boolean, job?: { category: string; title: string }): string {
  return job ? `/post-job?${new URLSearchParams({ [MATCHMAKER_PARAM]: "1", cat: job.category, t: job.title }).toString()}` : "/post-job";
}

export default function HolidayHire() {
  // NEW-09 (audit 12-25) and final review 12-26: the jobs, the intro and the head go by the day (holidayHelpSeason).
  const today = louisianaToday();
  const season = holidayHelpSeason(today);
  usePageMeta({ ...PUBLIC_PAGE_META["/holidays/hire-a-helpr"], ...seasonPageMetaFor("/holidays/hire-a-helpr", { helpSeason: season }) });
  useHolidayPageView("holidays_hire");
  const { user } = useCurrentUser();
  const signedIn = Boolean(user);
  // Walk 12-1 #58: re-render when the Spanish dictionary arrives or the footer switch flips the language.
  useLanguage();
  const idOn = useIdentityCheckOnStore();
  return (
    // FTU-0915: the guides' one top (GuidesTop: back arrow, green banner, the guides' menu), as the Holiday Hub wears it,
    // so this page no longer looks like another site. Share alone on the row (tools="share"); no affiliate links here.
    <PublicHeaderPage title={wl("pub.hol.title", W.hireTitle)} backTo={HOLIDAY_HUB_PATH} wrapTitle hideHeader bottomPaddingClassName="pb-12 md:pb-16">
      <style>{GIFT_GUIDES_CSS}{biggerGuideText(GIFT_GUIDES_CSS)}</style>
      <GuidesFrame title={wl("pub.hol.title", W.hireTitle)} path="/holidays/hire-a-helpr" banner={G.pageBanners["/holidays/hire-a-helpr"]} tools="share">
      <div className="space-y-section font-sans" data-holiday-page="hire">
        <section className="space-y-4">
          <p className="max-w-[68ch] text-ds-17 text-foreground">
            {season === "after" ? wl("pub.hol.introAfter", HOLIDAY_HIRE_INTRO_AFTER) : season === "any" ? wl("pub.hol.introAny", HOLIDAY_HIRE_INTRO_ANY) : wl("pub.hol.intro", "The holidays are busy. A neighbor can hang the lights, get the house ready and clean up after the party, so you get to enjoy it. Post the job for free and name your price, or find holiday work near you.")}
          </p>
          {/* Train 11-18 rule (buttonPairsPrimaryRight): the green primary on the right of the pair. */}
          <div className="flex flex-wrap gap-3" data-holiday-ctas="">
            <Button asChild variant="outline" className="rounded-full">
              <Link to={browseDestinationFor(user)} data-holiday-find-work="">{wl("pub.hol.findWork", "Find work")}</Link>
            </Button>
            <Button asChild className="rounded-full">
              <Link to={holidayPostLink(signedIn)} data-holiday-post="">{wl("pub.postJob", "Post a job")}</Link>
            </Button>
          </div>
          {/* V-158 (visual audit 12-3): what it costs was the #1 unanswered question. The /hire town pages' own line
              (the Fees page's facts) and the Fees page one tap away. */}
          <p className="text-ds-15 text-muted-foreground" data-holiday-free="">
            {wl("pub.town.free", TOWN_FREE_LINE)}{" "}
            <Link to="/fees" className="font-semibold underline underline-offset-2 text-[hsl(var(--bark))]" data-holiday-fees-link="">{wl("pub.town.feesLink", TOWN_FEES_LINK)}</Link>
          </p>
          {/* V-159 (fix queue 1203 Q4-50): who these people are and how the money is kept safe, right under the buttons.
              Only true lines: the ID line while the ID check is on (as the landing's proofLine), else "You pick who helps". */}
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ds-14 text-muted-foreground" data-holiday-trust="">
            <li>{idOn ? wl("pub.hol.trustId", "Photo ID checked before anyone hires or heads out") : wl("pub.hol.trustPick", "You pick who helps")}</li>
            <li>{wl("pub.hol.trustPaid", "Your payment is held until you approve the work")}</li>
            <li><Link to="/safety" className="link-standard inline-flex min-h-11 items-center font-semibold text-[hsl(var(--bark))]" data-holiday-trust-safety="">{wl("pub.hol.trustSafety", "How we keep it safe")}&nbsp;›</Link></li>
          </ul>
        </section>
        {/* V-160 (audit 12-3): how hiring and paying work comes right under the buttons, before the job cards. */}
        <section aria-labelledby="holiday-how" className="space-y-3">
          <h2 id="holiday-how" className="text-ds-20 font-semibold text-foreground">{wl("pub.town.how", "How it works")}</h2>
          {/* The landing's own three steps, word for word (hireSteps.ts), as the /hire town pages show them. */}
          <ol className="list-decimal space-y-1.5 pl-5 text-ds-15 text-foreground">
            {HIRE_STEPS.map((s, i) => <li key={s.title}><span className="font-semibold">{wl(`landing.how.${HIRE_STEP_KEYS[i]}Title`, s.title)}.</span> {wl(`landing.how.${HIRE_STEP_KEYS[i]}Desc`, s.desc)}</li>)}
          </ol>
        </section>
        <section aria-labelledby="holiday-help" className="space-y-3">
          <h2 id="holiday-help" className="text-ds-20 font-semibold text-foreground">{wl("pub.hol.whatHelpr", "What a Helpr can do")}</h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {holidayHelpOn(today).map((h) => (
              <li key={h.title} className="flex min-w-0 flex-col rounded-[20px] border border-border bg-card p-5" data-holiday-help={h.category}>
                <h3 className="text-ds-17 font-semibold text-foreground">{helpTitle(h)}</h3>
                <p className="mt-1 text-ds-15 text-muted-foreground">{helpBody(h)}</p>
                <div className="mt-auto pt-4">
                  <Button asChild variant="outline" size="sm" className="rounded-full">
                    <Link to={holidayPostLink(signedIn, { category: h.category, title: helpTitle(h) })} data-holiday-help-post={h.title}>
                      {wl("pub.hol.postThis", "Post this job")}<span className="sr-only">: {helpTitle(h)}</span>
                    </Link>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <nav aria-label={wl("pub.hol.moreNav", "More holiday pages")} className="flex flex-wrap gap-x-6 gap-y-2 text-ds-15">
          <Link to={HOLIDAY_HUB_PATH} className="link-standard inline-flex min-h-11 items-center font-semibold text-[hsl(var(--bark))]" data-holiday-hire-hub-link="">{wl("pub.hol.hubLink", "Christmas lights and holiday events")}&nbsp;›</Link>
        </nav>
      </div>
      </GuidesFrame>
    </PublicHeaderPage>
  );
}
