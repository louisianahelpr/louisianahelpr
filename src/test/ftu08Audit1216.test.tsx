/**
 * First-time user audit 12-03, lane ftu-08 (owner 12-16: "Restart the workflows on all audit findings"): Legal,
 * Help, Support, /sms-opt-in and the 25 Days sponsor page (2026-12-16).
 *
 * @mutate src/pages/info/legal/LegalTabBar.tsx | btn-grad-primary shadow-[0_1px_2px | btn-grad-primary [box-shadow:inset_0_1px_0_white] shadow-[0_1px_2px
 * @mutate src/pages/info/legal/CommunityRulesLink.tsx |   return useContext(InAppLegalContext) ? IN_APP_COMMUNITY_RULES_HREF : PUBLIC_COMMUNITY_RULES_HREF; |   return PUBLIC_COMMUNITY_RULES_HREF;
 * @mutate src/pages/info/SmsOptInBody.tsx | {w("pub.sms.lead", "Text alerts are optional. Turn them on in You › Notifications › Text alerts.")} | Text alerts are optional. Turn them on in You › Notifications › Text alerts.
 * @mutate src/lib/sponsor/prizeText.ts |   return prize.replace(TRACKER_NOTES, "") | return prize.replace(/$^/, "")
 * @mutate src/components/sponsor/Sections.tsx |   if (hasPlaceholder(text) \|\| !FAQ_LINKS.test(text)) return <Txt text={text} />; |   return <Txt text={text} />;
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, ready: true, isReady: true, loading: false }) }));

import { CommunityRulesLink, InAppLegalContext, IN_APP_COMMUNITY_RULES_HREF, PUBLIC_COMMUNITY_RULES_HREF } from "@/pages/info/legal/CommunityRulesLink";
import { TAB_ORIGIN_LABELS } from "@/pages/info/legal/legalSections";
import { LEGAL_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { SmsOptInBody } from "@/pages/info/SmsOptInBody";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { NO_SHOW_ROW_ANCHOR } from "@/lib/reliabilityLadder";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { sponsorDeliveryLine } from "../../supabase/functions/_shared/email-templates/sponsorDelivery";
import { dedupePrizes, prizeWithoutBrand, withoutTrackerNotes } from "@/lib/sponsor/prizeText";
import { FaqAnswer, publicPartners } from "@/components/sponsor/Sections";
import { sponsorPage } from "@/content/sponsorPage";

const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const raw = (p: string) => readFileSync(p, "utf8");

beforeEach(() => {
  __resetLangForTests();
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("FTU-0953: the selected Legal pill is the plain primary (one small shadow, no shine)", () => {
  it("neither band stacks an inset shine and three drop shadows over btn-grad-primary", () => {
    for (const f of ["src/pages/info/legal/LegalTabBar.tsx", "src/components/profile/LegalTab.tsx"]) {
      const s = src(f);
      expect(s, f).not.toMatch(/inset 0 1px 0 hsl\(var\(--parchment\)/);
      expect(s, f).not.toMatch(/border: "1px solid hsl\(var\(--bark-border\)\)"/);
      expect(s, f).toContain("btn-grad-primary shadow-[0_1px_2px_hsl(var(--ink-deep)/0.10),0_2px_6px_-2px_hsl(var(--ink-deep)/0.12)]");
    }
  });
});

describe("FTU-0954: one name for the Community rules", () => {
  it("search chips, page title and the Terms' links and TL;DR say 'Community rules'", () => {
    expect(TAB_ORIGIN_LABELS.community).toBe("Community rules");
    expect(LEGAL_PAGE_META.community.title).toBe("Community rules — Helpr");
    const terms = src("src/pages/info/legal/TermsSection.tsx");
    expect(terms).not.toMatch(/>Community Rules/);
    expect(terms).not.toContain("Community Rules tab");
    expect(terms).toContain('data-tldr-rules-link="">our Community rules (the Rules tab)</Link>'); // V-608 made it the link
  });
});

describe("FTU-0971: the Terms' Community rules links stay inside the signed-in Legal tab", () => {
  it("public pages link /legal's Rules tab; inside LegalTab the same link opens the Rules document in place", () => {
    render(<MemoryRouter><CommunityRulesLink>Community rules</CommunityRulesLink></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Community rules" }).getAttribute("href")).toBe(PUBLIC_COMMUNITY_RULES_HREF);
    cleanup();
    render(
      <MemoryRouter>
        <InAppLegalContext.Provider value={true}><CommunityRulesLink>Community rules</CommunityRulesLink></InAppLegalContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Community rules" }).getAttribute("href")).toBe(IN_APP_COMMUNITY_RULES_HREF);
    expect(IN_APP_COMMUNITY_RULES_HREF).toBe("/profile?tab=legal&doc=community");
  });

  it("LegalTab provides the context around the policy text, and the Terms use the link everywhere", () => {
    expect(src("src/components/profile/LegalTab.tsx")).toMatch(/<InAppLegalContext\.Provider value=\{true\}>\{POLICY_CONTENT\[key\]\}/);
    expect(src("src/pages/info/legal/TermsSection.tsx")).not.toContain('to="/legal?tab=community"');
  });
});

describe("FTU-0955: Legal's chrome and the SMS opt-in lead in Spanish", () => {
  it("Legal's title, search and no-matches lines go through the dictionary, with Spanish for each", () => {
    const legal = src("src/pages/info/Legal.tsx");
    for (const english of ['"Search all policies"', "No matches for", "Try a different term", 'title="Legal"', 'aria-label="Close search"', 'placeholder="Search"']) {
      expect(legal, english).not.toContain(english);
    }
    for (const k of ["legal.title", "legal.search", "legal.searchAll", "legal.closeSearch", "legal.noMatches", "legal.noMatchesHint"] as const) {
      expect(enPublic[k], k).toBeTruthy();
      expect(esPublic[k], k).toBeTruthy();
    }
    expect(esPublic["legal.noMatches"]).toContain("{query}");
  });

  it("a Spanish reader of /sms-opt-in gets the lead and steps in Spanish, and is told the rest stays English", async () => {
    setLang("es");
    await act(async () => { await ensureLangLoaded(); });
    const { container } = render(<MemoryRouter><SmsOptInBody /></MemoryRouter>);
    expect(container.querySelector("[data-sms-opt-in-lead]")!.textContent!.trim()).toBe(esPublic["pub.sms.lead"]);
    expect(screen.getByText(esPublic["pub.sms.stepsTitle"])).toBeTruthy();
    expect(screen.getByText(esPublic["pub.sms.step2"])).toBeTruthy();
    expect(container.querySelector("[data-sms-opt-in-rest-english]")).not.toBeNull();
  });

  it("English readers (and Twilio's reviewer) see the English lead and no Spanish note", () => {
    const { container } = render(<MemoryRouter><SmsOptInBody /></MemoryRouter>);
    expect(container.querySelector("[data-sms-opt-in-lead]")!.textContent!.trim()).toBe("Text alerts are optional. Turn them on in You › Notifications › Text alerts.");
    expect(container.querySelector("[data-sms-opt-in-rest-english]")).toBeNull();
  });
});

describe("FTU-0965: /sms-opt-in reads in a column, not 1,150px lines", () => {
  it("the body and its header share the 760px reading column", () => {
    const { container } = render(<MemoryRouter><SmsOptInBody /></MemoryRouter>);
    expect(container.querySelector("[data-sms-opt-in-body]")!.className).toContain("max-w-[760px]");
    expect(src("src/pages/info/SmsOptIn.tsx")).toContain("headerWrapperClassName={NARROW_HEADER_COLUMN}");
  });
});

describe("FTU-0956: 'How no-show strikes work' opens the no-show row", () => {
  it("the job page links /rules#no-show, and that row has the anchor and opens its section", () => {
    expect(NO_SHOW_ROW_ANCHOR).toBe("no-show");
    expect(src("src/pages/jobs/jobPage/JobPage.tsx")).toContain("<Link to={`/rules#${NO_SHOW_ROW_ANCHOR}`}");
    expect(src("src/pages/jobs/jobPage/JobPage.tsx")).not.toContain("/rules#strikes-bans");
    const community = src("src/pages/info/legal/CommunitySection.tsx");
    expect(community).toMatch(/anchorId="cancellations" rowAnchors=\{\[NO_SHOW_ROW_ANCHOR\]\}/);
    expect(community).toMatch(/title="No-show: final warning, then admin review"\s+anchorId=\{NO_SHOW_ROW_ANCHOR\}/);
  });
});

describe("FTU-0958 + FTU-0964: Help's common problems and the support pages", () => {
  it("opening a tile brings its steps panel into view", () => {
    const help = src("src/pages/info/HelpCenter.tsx");
    expect(help).toMatch(/panelRef\.current\?\.scrollIntoView\?\.\(\{ block: "nearest"/);
    expect(help).toMatch(/ref=\{panelRef\}\s+id=\{`help-problem-/);
  });

  it("no uppercase tracked labels; the sent icon is olive and the AI box is muted, never rust", () => {
    expect(src("src/pages/info/HelpCenter.tsx")).not.toMatch(/uppercase tracking-wide text-muted-foreground">\{wl\("fd\.help\.common"/);
    expect(src("src/pages/info/support/SupportFormParts.tsx")).not.toMatch(/uppercase tracking-\[0\.14em\]"[^>]*>\s*\{wordInLang\("fd\.sup\.sendingAs"/);
    expect(src("src/components/support/SupportForm.tsx")).not.toContain("burnt-sienna");
    expect(src("src/pages/info/SupportAi.tsx")).not.toContain("burnt-sienna");
    expect(src("src/components/support/SupportForm.tsx")).toContain('<CheckCircle2 className="w-7 h-7 text-primary" />');
  });
});

describe("FTU-0960 + FTU-0961: two Help answers", () => {
  const answer = (sections: { items: { q: string; a: string }[] }[], q: RegExp) => sections.flatMap((s) => s.items).find((i) => q.test(i.q))!.a;

  it("the payment-hold answer stays in the payer's view: held until you approve, then the Helpr is paid", () => {
    const a = answer(FAQ_SECTIONS, /^How does Louisiana Helpr hold my payment\?$/);
    expect(a).toContain("until you approve the work. The Helpr is paid 3 days after the job is approved.");
    expect(a).not.toContain("you're paid");
    expect(answer(FAQ_SECTIONS_ES, /retiene Louisiana Helpr mi pago/)).toContain("Al Helpr se le paga");
  });

  it("the report answer names the controls as they look", () => {
    const a = answer(FAQ_SECTIONS, /^Can I report the other person on a job\?$/);
    expect(a).toContain("tap the flag icon (Report this job)");
    expect(a).toContain("tap the ⋮ menu, then Report");
    expect(a).not.toContain("—");
    expect(answer(FAQ_SECTIONS_ES, /reportar a la otra persona/)).toContain("ícono de la bandera");
  });
});

describe("FTU-1097: the confirmation email asks for what the form asked", () => {
  it("each delivery line keeps its 24-hour promise and adds the sponsor's part", () => {
    expect(sponsorDeliveryLine("winner", "a@b.co").line).toMatch(/within 24 hours of picking the winner; please ship within a week\. Before your day, reply with a photo of the prize/);
    expect(sponsorDeliveryLine("pickup", "a@b.co").line).toContain("Reply with your pickup address and hours so we can tell the winner.");
    expect(sponsorDeliveryLine("digital", "a@b.co").line).toContain("please send it before your day.");
  });

  it("FTU-1096: the email says the day was asked for, not final", () => {
    const email = src("supabase/functions/_shared/email-templates/sponsor-25days.tsx");
    expect(email).toContain('<Detail label="Day(s) you asked for">');
    expect(email).not.toContain('label="Your day(s)"');
    expect(email).toContain("We got your 25 Days sign-up: ${s.daysLabel}. We'll confirm your day.");
  });
});

describe("FTU-1101: the public lineup reads as prizes, not tracker notes", () => {
  it("notes for sponsors and a trailing 'per winner' come off", () => {
    expect(withoutTrackerNotes("$25 Wholy Matcha gift card (digital, emailed by the sponsor)")).toBe("$25 Wholy Matcha gift card");
    expect(withoutTrackerNotes("Winter Radiance Duo stocking stuffer (one each day)")).toBe("Winter Radiance Duo stocking stuffer");
    expect(withoutTrackerNotes("$50 gift card (one per winner; 6 winners)")).toBe("$50 gift card");
    expect(withoutTrackerNotes("LMNT Variety Pack (ships to winner)")).toBe("LMNT Variety Pack");
    expect(withoutTrackerNotes("1 TABASCO hot sauce per winner")).toBe("1 TABASCO hot sauce");
    expect(withoutTrackerNotes("Soap bar (winner picks)")).toBe("Soap bar (winner picks)");
    // Design audit r2 #19 (a prize never repeats its brand; the card names the brand above it) still holds.
    expect(prizeWithoutBrand("Active Beauty", "Active Beauty gift")).toBe("Gift");
    expect(prizeWithoutBrand("GentleStyle", "GentleStyle Brush")).toBe("Brush");
    expect(dedupePrizes(["Gift set", "Gift set + candle"])).toEqual(["Gift set + candle"]);
  });

  it("the real lineup shows none of those notes", () => {
    const all = publicPartners().flatMap((p) => p.prizes);
    expect(all.filter((p) => /\((one (each|per) day|one per winner|ships to winner|digital, emailed by the sponsor)/i.test(p) || /per winner$/i.test(p))).toEqual([]);
  });
});

describe("FTU-1108: brand FAQ answers link where they point", () => {
  it("'our Facebook post' and the email address are links, the words unchanged", () => {
    const text = "How to enter is on our Facebook post. Or email admin@louisianahelpr.com. A real person replies.";
    const { container } = render(<FaqAnswer text={text} />);
    expect(container.textContent).toBe(text);
    expect(container.querySelector("a[data-faq-link='facebook']")!.getAttribute("href")).toBe(sponsorPage.links.facebookPage);
    expect(container.querySelector("a[data-faq-link='email']")!.getAttribute("href")).toBe("mailto:admin@louisianahelpr.com");
  });
});

describe("FTU-1112 + FTU-1118: the brand page's About cards and social fields", () => {
  it("no Homes card; Explore the site stays in the same tab", () => {
    expect(sponsorPage.about.features.map((f) => f.title)).toEqual(["Jobs", "Declutter"]);
    expect(src("src/components/sponsor/Sections.tsx")).not.toContain("<ExternalButton href={C.links.website}");
    expect(src("src/components/sponsor/Sections.tsx")).toMatch(/<Link className="lh25-btn lh25-btn-outline" to="\/"[^>]*data-testid="sponsor-explore-site">/);
  });

  it("the Facebook and Instagram fields say why they're asked", () => {
    const f = sponsorPage.claim.form;
    expect(f.facebook).toBe("Facebook page link (optional, so we can tag you)");
    expect(f.instagram).toBe("Instagram (optional, so we can tag you)");
    expect(src("src/components/sponsor/ClaimSection.tsx")).toContain('placeholder="facebook.com/yourbrand"');
  });
});

describe("FTU-1115 + FTU-1116: the 25 Days hero on a small phone and while loading", () => {
  it("under 640px the logo, eyebrow and subhead are tighter", () => {
    const css = raw("src/pages/sponsor/sponsor.css");
    const block = /@media \(max-width: 639px\) \{([^}]*\}[^}]*\}[^}]*\}[^}]*\})/.exec(css)?.[1] ?? "";
    expect(block).toContain(".lh25-logo { width: 56px; height: 56px; padding: 6px; margin-bottom: 14px; }");
    expect(block).toContain(".lh25-eyebrow { margin: 10px 0 8px; }");
    expect(block).toContain(".lh25-subhead { font-size: 16px; margin-bottom: 20px; }");
  });

  it("the loading state draws the green hero band with the logo and title", () => {
    const page = src("src/pages/sponsor/SponsorPage.tsx");
    expect(page).toMatch(/<header className="lh25-hero" data-sponsor-skeleton=""/);
    expect(page).toMatch(/data-sponsor-skeleton[\s\S]{0,400}\{C\.hero\.headline\}[\s\S]{0,400}lh25-spinner/);
  });
});

describe("FTU-1022: the price-alert emails never promise a list another device can't open", () => {
  it("the button opens the gift guides, and says so", async () => {
    const { PRICE_ALERT_COPY } = await import("../../supabase/functions/_shared/giftPriceAlerts");
    expect(PRICE_ALERT_COPY.button).toBe("Open the gift guides");
    const tpl = src("supabase/functions/_shared/email-templates/giftPriceAlert.tsx");
    expect(tpl).not.toContain("/gift-guides/planner");
    // Train merge with ftu-10 (FTU-1503): the path is PRICE_ALERT_COPY.buttonPath.
    expect(PRICE_ALERT_COPY.buttonPath).toBe("/gift-guides");
    expect(tpl.match(/<BrandButton href=\{`\$\{appUrl\}\$\{C\.buttonPath\}`\} label=\{C\.button\}/g)?.length).toBe(2);
  });
});
