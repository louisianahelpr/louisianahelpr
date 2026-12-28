/**
 * OPS-4 (owner approved 10-29): a town + service page for Google, /hire/<service>/<town> ("Handyman in Baton Rouge").
 * What Louisiana Helpr does for that job in that town, in the landing's own true words, one way to post the job, and
 * links to the same service in the nearby towns and the other services in this town (V-156). Never a "0" (lead 10-31): a
 * town with nobody listed for the work says so in words, with what to do next (PUB-06, audit 12-27). Data: src/lib/townPages.mjs.
 * Guard: src/pages/info/hireTownPage.test.tsx.
 */
import { Suspense, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { Button } from "@/components/ui/button";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useAgeGate } from "@/hooks/useAgeGate";
import NotFound from "@/pages/info/NotFound";
import { JOB_CATEGORY_VALUES, skillChipLabel, type JobCategory } from "@/lib/jobCategories";
import { LOUISIANA_CITIES } from "@/lib/louisianaCities";
// FTU-0050: the free-posting and trust lines, shared with the pre-JS body (seoBodies.hireBody) so both renders say them.
import { TOWN_FEES_LINK, TOWN_FREE_LINE, TOWN_TRUST_LINE } from "@/lib/townPageWords.mjs";
import { MATCHMAKER_PARAM } from "@/lib/matchmakerLink";
import { HIRE_STEPS } from "@/components/landing/hireSteps";
import { TOWN_PAGE_SERVICES, TOWN_PAGE_TOWNS, findTownPage, townPageMeta, townPagePath, type TownPageService, type TownPageTown } from "@/lib/townPages.mjs";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { NARROW_COLUMN, NARROW_HEADER_COLUMN } from "@/lib/publicContainer";
import { optionalLazy } from "@/lib/optionalLazy";
import { TownPhoto } from "@/pages/info/hireTown/TownPhoto";

/** V-154: the town's Helprs for this service (count, three cards, See all), loaded after the page's own words. */
const TellUsNeed = optionalLazy(() => import("@/components/jobs/TellUsNeed"), "TellUsNeed");
const TownHelprs = optionalLazy(() => import("@/pages/info/hireTown/TownHelprs"), "TownHelprs");

/** F063: the town page's column, and its header's (the column plus the shell's side padding at each breakpoint). */
const TOWN_COLUMN = NARROW_COLUMN;
const TOWN_HEADER_COLUMN = NARROW_HEADER_COLUMN;


export default function HireTownPage() {
  const { service: serviceSlug, town: townSlug } = useParams();
  const page = findTownPage(serviceSlug, townSlug);
  // F065 (owner UI audit 11-09; lead decision 11-09): a service/town pair with no page, for a real job category
  // (/hire/plumbing/natchitoches), opens Browse filtered to that category instead of the 404. Licensed trades still
  // get no town page of their own. Anything else is still the 404.
  const category = page ? null : unknownComboCategory(serviceSlug);
  // FTU-0049 (first-time audit 12-3): Browse is other people's open jobs; someone who searched to HIRE wants the
  // Helprs directory, by its chip label (find_helprs matches the label, never the slug) and the town when we know it.
  if (category) return <Navigate replace to={helprsFor(category, townSlug)} />;
  if (!page) return <NotFound />;
  return <TownPage service={page.service} town={page.town} />;
}

/** FTU-0049: the Helprs directory for a category, in the slug's Louisiana town when it names one. */
function helprsFor(category: string, townSlug: string | undefined): string {
  const slug = (townSlug ?? "").toLowerCase();
  const town = LOUISIANA_CITIES.find((c) => c.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") === slug);
  return `/helprs?skill=${encodeURIComponent(skillChipLabel(category as JobCategory))}${town ? `&town=${encodeURIComponent(town)}` : ""}`;
}

/** The job category a /hire/<service> slug names ("auto-repair" -> auto_repair), or null. */
function unknownComboCategory(serviceSlug: string | undefined): string | null {
  const value = (serviceSlug ?? "").toLowerCase().replace(/-/g, "_");
  return (JOB_CATEGORY_VALUES as readonly string[]).includes(value) ? value : null;
}

/**
 * Walk 12-1 #44/#51: the page's own words in the reader's language. "Moving help in Lafayette" / "Ayuda con mudanzas
 * en Lafayette". The tab title and the server HTML stay English for search engines (townPageMeta, seoBodies).
 */
function serviceIn(s: TownPageService, townName: string): string {
  const name = wordInLang(`pub.town.svc.${s.category}`, s.pageLabel ?? s.label);
  return wordInLang("pub.town.svcIn", `${name} in ${townName}`, { service: name, town: townName });
}

/**
 * V-156 (audit 12-03): "nearby" means the same part of the state. The four Acadiana towns sit within about 25 miles of
 * each other; Baton Rouge is about 55 miles from Lafayette and is never listed as "nearby" for them (nor they for it).
 */
const ACADIANA_TOWNS: readonly string[] = ["lafayette", "new-iberia", "delcambre", "abbeville"];
function nearbyTowns(town: TownPageTown): TownPageTown[] {
  const inAcadiana = ACADIANA_TOWNS.includes(town.slug);
  return TOWN_PAGE_TOWNS.filter((t) => t.slug !== town.slug && ACADIANA_TOWNS.includes(t.slug) === inAcadiana);
}

/** The landing's three hiring steps (hireSteps.ts), by the landing's own keys, so both say the same in Spanish too. */
const HIRE_STEP_KEYS = ["hire1", "hire2", "hire3"] as const;

function TownPage({ service, town }: { service: TownPageService; town: TownPageTown }) {
  usePageMeta(townPageMeta(service, town));
  // How many Helprs here list this work (TownHelprs reads it): null until it is known, or when the read fails.
  const [listed, setListed] = useState<number | null>(null);
  // Walk 12-1 #44: re-render when the Spanish dictionary arrives or the footer switch flips the language.
  useLanguage();
  // Under 18 (Q1586(c)): the link greys out and says why instead of opening the form. It stays a real link, so
  // search engines and signed-out visitors still follow it.
  const { underAge, explain, gatedProps } = useAgeGate();
  // F244 (audit 11-10): the link carries the service and town into the form (the matchmaker-link shape, every value
  // re-checked by readMatchmakerLink), so someone who chose Cleaning in Baton Rouge does not start from a blank form
  // after signing up. The form opens at Details with the category and town filled, all still editable.
  const form = `/post-job?${new URLSearchParams({ [MATCHMAKER_PARAM]: "1", cat: service.category, town: town.name }).toString()}`;
  // Audit 11-21 (P0, owner 11-20/21): a guest starts the post and signs up at the end, like /helprs' Offer a job.
  const post = form;
  const ink = { color: "hsl(var(--ink-deep))" };
  const nearby = nearbyTowns(town);
  const serviceName = wordInLang(`pub.town.svc.${service.category}`, service.pageLabel ?? service.label);
  return (
    // F063 (owner UI audit 11-09): the page is a ~760px column, centred, title included (the header's max width is the
    // column plus the shell's own side padding at each breakpoint, px-5 / sm:px-8 / lg:px-12, so their left edges meet).
    <PublicHeaderPage title={serviceIn(service, town.name)} width="public" wrapTitle bottomPaddingClassName="pb-12 md:pb-16"
      headerWrapperClassName={TOWN_HEADER_COLUMN}>
      <div className={`mx-auto ${TOWN_COLUMN} space-y-section font-sans`} data-town-page={`${service.slug}/${town.slug}`}>
        {/* V-154: one real photo at the top. PUB-20 (audit 12-27): it is two mowed yards, so only the yard work pages show
            it; a pet care or moving page is plain until there is a photo of that work. */}
        {service.category === "yard_work" && <TownPhoto />}
        <section className="space-y-4">
          <p className="text-ds-17" style={ink}>
            {wordInLang("pub.town.intro", `Need ${service.phrase} in ${town.name}? Post the job on Louisiana Helpr, and Helprs can see it and apply.`, {
              phrase: wordInLang(`pub.town.phrase.${service.category}`, service.phrase),
              town: town.name,
            })}
          </p>
          {/* FTU-0050: the pre-JS page (seoBodies.hireBody) says posting is free; the app's page says it too now. */}
          <p className="text-ds-15 text-muted-foreground" data-town-free="">
            {wordInLang("pub.town.free", TOWN_FREE_LINE)}{" "}
            {/* V-153 (first-time audit 12-03): someone from Google asking what it costs gets the Fees page one tap away. */}
            <Link to="/fees" className="font-semibold underline underline-offset-2" style={ink} data-town-fees-link="">{wordInLang("pub.town.feesLink", TOWN_FEES_LINK)}</Link>
          </p>
          {/* Design audit 11-17 #13: the two calls were 48 px / 17 px and 40 px / 13 px. One row, one size now. */}
          {/* Audit 11-21 (P30): at 375 the outline filled row 1 and the primary sat alone on row 2. Phones stack both
              full width with the primary on top (column-reverse keeps it last in the DOM, right of the pair from sm up). */}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:flex-wrap" data-town-ctas="">
          {/* Train 11-18: the green primary on the right of the pair, both on one line (buttonPairsPrimaryRight). */}
          {/* L014: the page named no Helprs; the directory, filtered to this town, is one tap away. */}
          {/* F260t (audit 11-10): read as plain text at 1440 and in dark; now the secondary button it is. */}
          {/* PUB-06 (audit 12-27): with nobody listed for this work here, the button opened "No Helprs match yet". It
              opens the whole directory then. */}
          <Button asChild variant="outline" size="default" className="rounded-full w-full sm:w-auto">
            {listed === 0 ? (
              <Link to="/helprs" data-town-helprs="">{wordInLang("pub.helprs.title", "Find a Helpr")}</Link>
            ) : (
            <Link to={`/helprs?town=${encodeURIComponent(town.name)}`} data-town-helprs="">
              {wordInLang("pub.town.seeHelprs", `See Helprs in ${town.name}`, { town: town.name })}
            </Link>
            )}
          </Button>
          <Button asChild size="default" className="rounded-full w-full sm:w-auto">
            <Link
              to={post}
              onClick={(e) => {
                if (!underAge) return;
                e.preventDefault();
                explain("post");
              }}
              {...gatedProps("post")}
            >
              {wordInLang("pub.postJob", "Post a job")}
            </Link>
          </Button>
          </div>
          {/* V-017 (visual audit 12-03): someone who does this work lands here too, and every button was for hiring. */}
          <p className="text-ds-15 text-muted-foreground" data-town-find-jobs="">
            {wordInLang("pub.town.doThisWork", "Do this kind of work yourself?")}{" "}
            <Link to="/jobs" className="font-semibold underline underline-offset-2" style={ink}>{wordInLang("pub.town.findJobs", "Find jobs")}</Link>
          </p>
        </section>
        {/* GRO-12: three boxes for someone who does not know how to post it; its line's height is held while it loads. */}
        <div className="min-h-11"><Suspense fallback={null}><TellUsNeed key={town.slug} town={town.name} left /></Suspense></div>
        <section aria-labelledby="town-how" className="space-y-3">
          <h2 id="town-how" className="text-ds-17 font-semibold" style={ink}>{wordInLang("pub.town.how", "How it works")}</h2>
          <ol className="space-y-3">
            {/* L014 (landing audit 11-09): the landing's own three steps, word for word (hireSteps.ts). */}
            {HIRE_STEPS.map((s, i) => (
              <li key={s.title} className="rounded-2xl liquid-glass p-card">
                {/* Design audit 11-17 #13: numbered 1-2-3 like the landing's step cards. */}
                <span aria-hidden className="block text-ds-20 font-bold leading-none mb-2" style={{ color: "hsl(var(--olivewood))" }} data-town-step-n="">{i + 1}</span>
                <p className="font-semibold" style={ink}>{wordInLang(`landing.how.${HIRE_STEP_KEYS[i]}Title`, s.title)}</p>
                <p className="text-ds-15 text-muted-foreground">{wordInLang(`landing.how.${HIRE_STEP_KEYS[i]}Desc`, s.desc)}</p>
              </li>
            ))}
          </ol>
          {/* V-157: say who holds the money, and what keeps it safe. Words from the Safety page and Payment methods. */}
          <p className="text-ds-15 text-muted-foreground" data-town-trust="">
            {wordInLang("pub.town.trust", TOWN_TRUST_LINE)}{" "}
            <Link to="/safety" className="font-semibold underline underline-offset-2" style={ink}>{wordInLang("pub.town.safetyLink", "How we keep it safe")}</Link>
          </p>
        </section>
        {/* SPQ-12 (2026-12-28): the list comes about two seconds after the words on a slow phone. Above How it works it
            pushed that off the screen while someone was reading it; here it arrives below what they are reading. */}
        <Suspense fallback={null}>
          <TownHelprs skill={skillChipLabel(service.category as JobCategory)} town={town.name} onListed={setListed} />
        </Suspense>
        {/* V-156 (audit 12-03): two labelled groups, short chips that sit side by side on a phone, and only towns that
            really are nearby (no group at all when there are none, so nothing reads empty). */}
        {nearby.length > 0 && (
          <nav aria-labelledby="town-more-towns" className="space-y-3">
            <h2 id="town-more-towns" className="text-ds-17 font-semibold" style={ink}>
              {wordInLang("pub.town.nearTowns", `${serviceName} in nearby towns`, { service: serviceName })}
            </h2>
            {/* F063: chips, not a run-on line of small links. */}
            <ul className="flex flex-wrap gap-2" data-town-more="towns">
              {nearby.map((t) => (
                <li key={t.slug}><Button asChild variant="outline" size="sm" className="font-semibold tracking-normal"><Link to={townPagePath(service, t)} aria-label={serviceIn(service, t.name)}>{t.name}</Link></Button></li>
              ))}
            </ul>
          </nav>
        )}
        <nav aria-labelledby="town-more-services" className="space-y-3">
          <h2 id="town-more-services" className="text-ds-17 font-semibold" style={ink}>
            {wordInLang("pub.town.otherHelp", `Other help in ${town.name}`, { town: town.name })}
          </h2>
          <ul className="flex flex-wrap gap-2" data-town-more="services">
            {TOWN_PAGE_SERVICES.filter((s) => s.slug !== service.slug).map((s) => (
              <li key={s.slug}><Button asChild variant="outline" size="sm" className="font-semibold tracking-normal"><Link to={townPagePath(s, town)} aria-label={serviceIn(s, town.name)}>{wordInLang(`pub.town.svc.${s.category}`, s.pageLabel ?? s.label)}</Link></Button></li>
            ))}
          </ul>
        </nav>
      </div>
    </PublicHeaderPage>
  );
}
