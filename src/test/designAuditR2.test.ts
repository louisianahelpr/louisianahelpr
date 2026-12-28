/**
 * Design audit round 2 (11-17, ~/.lh-shots/design-audit-r2/FINDINGS.md): guards for the fixes on
 * design/audit-r2-fixes-1118.
 *
 * #1 (High): Post a job step 5 read "Helprs see the area now. undefined" on the live English bundle. enPostJob.ts
 * built postJob.whereH with a template literal around an imported constant, and in the production chunk order the
 * constant was not yet set when the dictionary object was built. Dictionaries are now plain string literals: no
 * dictionary imports anything but the registry, and no value is a template with ${...} interpolation. Every value
 * in both languages is also checked for the word "undefined" / "null" / "NaN".
 *
 * @mutate src/lib/i18n/enPostJob.ts | "postJob.whereH": "Pick the day, then the place.", | "postJob.whereH": `Pick the day, then ${undefined}.`,
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync, trackedFiles } from "./helpers/trackedFiles";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

const I18N = "src/lib/i18n";
/** The Homes words that live in tables (rent, lease, error copy): built from them, for types and tests only (last test here). */
const NEVER_SHIPPED = join(I18N, "enHomesTables.ts");
const dictionaryFiles = readdirSync(I18N)
  .filter((n) => /^(en|es)[A-Z]\w*\.ts$/.test(n) && n !== "enRegistry.ts")
  .map((n) => join(I18N, n));

describe("design audit r2 #1: no English or Spanish string renders 'undefined'", () => {
  it("every dictionary value is a real string with no undefined/null/NaN in it", () => {
    const all = [...Object.entries(en), ...Object.entries(es)];
    expect(all.length).toBeGreaterThan(2000);
    const bad = all.filter(([, v]) => typeof v !== "string" || /\b(undefined|null|NaN)\b/.test(v)).map(([k]) => k);
    expect(bad).toEqual([]);
  });

  it("dictionaries are plain literals: no imports but the registry, no ${...} template interpolation", () => {
    expect(dictionaryFiles.length).toBeGreaterThan(50);
    const bad: string[] = [];
    for (const f of dictionaryFiles.filter((d) => d !== NEVER_SHIPPED)) {
      const src = blankComments(readFileSync(f, "utf8"));
      // a type-only import is erased at build time, so it cannot leave a value unset
      const imports = [...src.matchAll(/^import(?!\s+type\b)[^;]*from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
      // A sibling dictionary (itself checked by this loop) is plain literals too: enDeclSell spreads enDeclSellTabs (Q178, 12-11).
      const isDictionary = (m: string) => /^\.\/(en|es)[A-Z]\w*$/.test(m) && dictionaryFiles.some((d) => d.endsWith(`${m.slice(1)}.ts`));
      if (imports.some((m) => m !== "./enRegistry" && !isDictionary(m))) bad.push(`${f}: imports ${imports.join(", ")}`);
      if (/`[^`]*\$\{[^}]*\}[^`]*`/.test(src)) bad.push(`${f}: template interpolation`);
    }
    expect(bad).toEqual([]);
  });

  it("the one dictionary built from tables is in no page: only en.ts reads it, and the app reads en.ts only as a type", () => {
    const shipped = trackedFiles("src").filter((f) => /\.tsx?$/.test(f) && !/\.(test|spec)\.tsx?$/.test(f) && !f.startsWith("src/test/"));
    expect(shipped.length).toBeGreaterThan(1500);
    const readers = (...what: RegExp[]) => shipped.filter((f) => what.some((re) => re.test(blankComments(readFileSync(f, "utf8")))));
    expect(readers(/["'][^"']*\/enHomesTables["']/)).toEqual([join(I18N, "en.ts")]);
    expect(readers(
      /^import(?!\s+type\b)[^;]*from\s+["'](?:@\/lib\/i18n|\.|\.\.\/i18n)\/en["']/m,
      /\bimport\(\s*["'][^"']*\/i18n\/en["']/,
    )).toEqual([]);
  });
});

/**
 * #2 (High): the price on Post a job step 4 drew a 15px number inside a pill: the hero CurrencyInput used the shared
 * field surface (glass-field, rounded-2xl border, text-ds-15), and tailwind-merge does not treat text-ds-40 as a
 * font size, so ds-15 won. The hero field is now bare: no surface, one font size, the text colour.
 * @mutate src/components/ui/currency-input.tsx |             look="bare"\n | \n
 */
describe("design audit r2 #2: the price field is a big bare number, not a pill", () => {
  it("the hero input carries no field surface and only the top text size", async () => {
    const { render } = await import("@testing-library/react");
    const { createElement } = await import("react");
    const { CurrencyInput } = await import("@/components/ui/currency-input");
    const { container } = render(createElement(CurrencyInput, { hero: true, value: 60, onChange: () => {}, "aria-label": "Job budget in dollars" }));
    const input = container.querySelector("input")!;
    expect(input).not.toBeNull();
    const cls = input.className.split(/\s+/);
    expect(cls).not.toContain("glass-field");
    expect(cls).not.toContain("text-ds-15");
    expect(cls).toContain("text-ds-40");
    expect(input.getAttribute("style") ?? "").not.toMatch(/burnt-sienna/);
  });
});

/**
 * #31 (High): the You page was English in Spanish ("View my public profile", "Your activity", "Money", "Settings",
 * "Talk to a real person", "Log out", "Delete account"). The rows, captions, card and activity tiles now draw t().
 * @mutate src/components/profile/profileLanding/YouMenu.tsx | title={t(ROW_KEY[row.key])}>{t(ROW_KEY[row.key])}</span> | title={row.label}>{row.label}</span>
 * @mutate src/components/profile/profileLanding/YouCard.tsx |           {pageHidden ? t("yp.you.yourProfile") : t("yp.you.publicProfile")}\n |           {pageHidden ? t("yp.you.yourProfile") : "View my public profile"}\n
 */
describe("design audit r2 #31: the You page follows the member's language", () => {
  it("Spanish: the menu rows, captions and the card's link are Spanish", async () => {
    const { render, cleanup } = await import("@testing-library/react");
    const { createElement } = await import("react");
    const { MemoryRouter } = await import("react-router-dom");
    const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
    const { YouMenuList, youStaticCaptions } = await import("@/components/profile/profileLanding/YouMenu");
    const { YouCard } = await import("@/components/profile/profileLanding/YouCard");
    const { profilePageTitle } = await import("@/components/profile/profileLanding/profilePageTitle");
    try {
      expect(profilePageTitle()).toBe("You");
      setLang("es");
      await ensureLangLoaded();
      expect(profilePageTitle()).toBe("Perfil");
      const menu = render(createElement(YouMenuList, { captions: youStaticCaptions(), showAdmin: true }));
      const text = menu.container.textContent ?? "";
      for (const es of ["Dinero", "Ajustes de notificaciones", "Ajustes", "Contactar a soporte", "Mensajes a nuestro equipo"]) expect(text).toContain(es);
      for (const en of ["Money", "Notification settings", "Settings", "Questions, the tour, a real person", "Alerts and email"]) expect(text).not.toContain(en);
      cleanup();
      const card = render(createElement(MemoryRouter, null, createElement(YouCard, { profile: null, userId: "u1", displayName: "", avgRating: null, reviewCount: 0 })));
      // Owner 11-18 (train): the link reads "Public profile" / "Perfil público" (area 09), through t().
      expect(card.container.textContent).toContain("Perfil público");
      expect(card.container.textContent).not.toContain("View my public profile");
    } finally {
      cleanup();
      __resetLangForTests();
    }
  });
});

/**
 * #32 (High): Post a job steps 3-6 were English in Spanish except the questions. The field labels, tiers, photo-proof
 * toggle, When chips, review rows, "You pay", "Continue to payment" and the app bar now draw t(). Every key added has
 * real Spanish (not the English copied).
 * @mutate src/components/postjob/LogisticsSection.tsx |             {tr("postJob.f.anyWeek")}\n |             Any day this week works\n
 * @mutate src/pages/post-job/CheckoutStepView.tsx | question={tr("postJob.f.lookGood")} | question="Look good?"
 */
describe("design audit r2 #32: Post a job steps 3-6 follow the member's language", () => {
  const FORBIDDEN: Record<string, string[]> = {
    "src/components/postjob/detailsSection/TitleField.tsx": [">Job title <"],
    "src/components/postjob/detailsSection/DescriptionField.tsx": [">Description <"],
    "src/components/postjob/detailsSection/CredentialTierSelector.tsx": [">Who can apply?<", "Require credentials for licensed trade work."],
    "src/components/postjob/detailsSection/PhotoProofToggle.tsx": ["Require before &amp; after photos", "\"Your Helpr has to upload"],
    "src/components/postjob/LogisticsSection.tsx": [">Job type<", ">Any time that day<", "Any day this week works\n", "Need it today\n", "More dates\n", "Start time\n", "\"Date needed\""],
    "src/components/postjob/CheckoutGlanceCard.tsx": ["Your post at a glance\n", ">Job<", ">Category<", ">Details<", "/>Location", "/>When"],
    "src/components/postjob/CheckoutPlainYouPay.tsx": [">You pay<"],
    "src/components/postjob/CheckoutStep.tsx": [": \"Continue to payment\""],
    "src/pages/post-job/CheckoutStepView.tsx": ["question=\"Look good?\""],
    "src/pages/post-job/PostJob.tsx": ["title: \"Post a job\""],
  };
  it("no hard-coded English is left in those screens", () => {
    const bad: string[] = [];
    let checked = 0;
    for (const [f, words] of Object.entries(FORBIDDEN)) {
      const src = blankComments(readFileSync(f, "utf8"));
      for (const w of words) { checked++; if (src.includes(w)) bad.push(`${f}: ${JSON.stringify(w)}`); }
    }
    expect(checked).toBeGreaterThan(20);
    expect(bad).toEqual([]);
  });

  it("every step 3-6 key has Spanish of its own", () => {
    const keys = Object.keys(en).filter((k) => k.startsWith("postJob.f."));
    expect(keys.length).toBeGreaterThan(30);
    const same = keys.filter((k) => es[k as keyof typeof es] === en[k as keyof typeof en]);
    expect(same).toEqual([]);
  });
});

/**
 * #6 (Medium): in dark mode the unselected Post a job chips had no border: `[data-theme="dark"] :where(.bg-card)`
 * dims every .bg-card border to the card's own tone. A choice button on bg-card keeps a light hairline in dark.
 * @mutate src/index.css | :root[data-theme="dark"] button.bg-card:is([role="radio"], [aria-pressed]) { | :root[data-theme="dark"] button.bg-card:is([data-never]) {
 */
describe("design audit r2 #6: unselected choices keep an edge in dark mode", () => {
  it("index.css gives a dark-mode choice button on bg-card a visible border, after the rule that dims it", () => {
    const css = readFileSync("src/index.css", "utf8");
    const dim = css.indexOf('[data-theme="dark"] :where(.bg-card) {');
    const fix = css.indexOf(':root[data-theme="dark"] button.bg-card:is([role="radio"], [aria-pressed]) {');
    expect(dim).toBeGreaterThan(-1);
    expect(fix).toBeGreaterThan(dim);
    expect(css.slice(fix, css.indexOf("}", fix))).toMatch(/border-color:\s*hsl\(0 0% 100% \/ 0\.1[2-9]\)/);
    // The chips it reaches: ChoicePill is role="radio" on bg-card when unselected.
    expect(readFileSync("src/components/ui/ChoicePill.tsx", "utf8")).toMatch(/role="radio"[\s\S]*bg-card/);
  });
});

/**
 * #19, #20, #23, #29 (25 Days, presentation only): a prize no longer repeats its brand ("GentleStyle Brush" under
 * GentleStyle reads "Brush"; a prize equal to the brand is not shown twice); the calendar count is 12px; the date's
 * dot is upright with room each side; lineup cards align to the top of their row.
 * @mutate src/lib/sponsor/prizeText.ts |   if (p.toLowerCase() === b.toLowerCase()) return ""; |   if (p.toLowerCase() === "") return "";
 */
describe("design audit r2: 25 Days lineup presentation", () => {
  it("strips a leading brand from the prize and hides a prize that is only the brand", async () => {
    const { prizeWithoutBrand } = await import("@/components/sponsor/Sections");
    expect(prizeWithoutBrand("GentleStyle", "GentleStyle Brush")).toBe("Brush");
    expect(prizeWithoutBrand("GentleStyle Brush", "GentleStyle Brush")).toBe("");
    expect(prizeWithoutBrand("RYSE", "RYSE Fuel bundle")).toBe("Fuel bundle");
    expect(prizeWithoutBrand("Acme", "$50 gift card")).toBe("$50 gift card");
    const { sponsorPage } = await import("@/content/sponsorPage");
    const all: ReadonlyArray<{ brand: string; prize: string }> = sponsorPage.lineup.days.flatMap(
      (d): ReadonlyArray<{ brand: string; prize: string }> => d.partners,
    );
    expect(all.length).toBeGreaterThan(25);
    // No shown prize starts with its own brand.
    expect(all.filter((p) => { const s = prizeWithoutBrand(p.brand, p.prize); return s && s.toLowerCase().startsWith(`${p.brand.toLowerCase()} `); })).toEqual([]);
  });

  it("the CSS: 12px calendar count, upright spaced dot, top-aligned lineup cards", () => {
    const css = readFileSync("src/pages/sponsor/sponsor.css", "utf8");
    expect(css).toMatch(/\.lh25-tile-count \{ font-size: 12px;/);
    expect(css).toMatch(/\.lh25-lineup-dot \{ font-style: normal; margin: 0 \.3em; \}/);
    // V-571 (audit 12-3): one brand per card now, so the cards in a row are the same height (was align-items: start).
    expect(css).toMatch(/\.lh25-lineup \{[^}]*align-items: stretch;/);
  });
});

/**
 * #24 (25 Days): How-it-works cards had a numeral, an icon circle and a title; the numeral alone marks the step.
 * @mutate src/components/sponsor/Sections.tsx |             <span className="lh25-step-num" aria-hidden="true">{i + 1}</span>\n |             <span className="lh25-step-num" aria-hidden="true">{i + 1}</span>\n            <span className="lh25-icon-badge"><Icon name={s.icon} /></span>\n
 */
describe("design audit r2 #24: How it works shows the numeral, not a second icon mark", () => {
  it("HowItWorks draws no icon badge", () => {
    const src = blankComments(readFileSync("src/components/sponsor/Sections.tsx", "utf8"));
    const how = src.slice(src.indexOf("export function HowItWorks"), src.indexOf("export function", src.indexOf("export function HowItWorks") + 10));
    expect(how).toContain("lh25-step-num");
    expect(how).not.toMatch(/lh25-icon-badge/);
  });
});

/**
 * #22 (25 Days): the back-to-top button was a white disc with a grey shadow on the cream page; there it wears cream
 * with a 1px gold edge and no shadow.
 * @mutate src/components/ScrollToTop.tsx |         ...(onGiveawayPage(pathname) ? GIVEAWAY_LOOK : null),\n | \n
 */
describe("design audit r2 #22: back-to-top matches the 25 Days page", () => {
  it("ScrollToTop applies the cream + gold look on /25days", () => {
    const src = blankComments(readFileSync("src/components/ScrollToTop.tsx", "utf8"));
    expect(src).toMatch(/GIVEAWAY_LOOK = \{ background: "#fbf7ee", border: "1px solid #b08d57"[^}]*boxShadow: "none" \}/);
    expect(src).toContain("...(onGiveawayPage(pathname) ? GIVEAWAY_LOOK : null),");
  });
});

/**
 * #21 (25 Days): the trust strip wrapped 2-3 lines per label at 390/768. Below 1024px it drops the uppercase tracking.
 * @mutate src/pages/sponsor/sponsor.css |   .lh25-trust { letter-spacing: .02em; text-transform: none; font-size: 13px; } |   .lh25-trust { }
 */
describe("design audit r2 #21: the 25 Days trust strip fits below 1024px", () => {
  it("sponsor.css untracks and un-uppercases the strip under 1024px", () => {
    const css = readFileSync("src/pages/sponsor/sponsor.css", "utf8");
    expect(css).toMatch(/@media \(max-width: 1023px\) \{\s*\.lh25-trust \{ letter-spacing: \.02em; text-transform: none; font-size: 13px; \}/);
  });
});

/**
 * #42, #17: below 1024px (the bottom nav is up) the toaster's bottom offset clears the nav + 16px, also on a tablet
 * where it sits bottom-right; the close X draws at 16px inside its 44px hit area.
 * Deep audit 11-22 #13: the tablet value is TOAST_TABLET_BOTTOM, the taller of the nav and a sticky bottom bar + 16px.
 * @mutate src/components/ui/sonner.tsx | bottom: navShown ? TOAST_TABLET_BOTTOM : `calc(var(${STICKY_ACTION_H_VAR}, 0px) + 24px)` | bottom: "24px"
 */
describe("design audit r2 #42/#17: toasts clear the bottom nav on a tablet", () => {
  it("the offset follows the nav, and the X is 16px", () => {
    const src = blankComments(readFileSync("src/components/ui/sonner.tsx", "utf8"));
    expect(src).toContain('window.matchMedia("(min-width: 1024px)")');
    expect(src).toContain("bottom: navShown ? TOAST_TABLET_BOTTOM : `calc(var(${STICKY_ACTION_H_VAR}, 0px) + 24px)`");
    expect(src).toContain("const TOAST_TABLET_BOTTOM = `calc(max(var(--safe-area-bottom, 0px) + var(--bottom-nav-h, 96px), var(${STICKY_ACTION_H_VAR}, 0px)) + 16px)`;");
    expect(src).toContain("[&_svg]:!w-4 [&_svg]:!h-4");
  });
});

/**
 * #50: the filter sheet's "Clear all" was 13px next to a 56px primary; it is 16px semibold olive.
 * #33 part: the job card swipe underlays ("Not interested", "Apply") follow the member's language.
 * #34 part: the Spanish inbox title is "Mensajes" ("Bandeja de entrada" was cut at 390).
 * @mutate src/components/dashboard/filterSheet/FilterSheetFooter.tsx | "min-h-11 text-ds-16"} px-1 font-semibold | "min-h-11 text-ds-14"} px-1 font-bold
 * @mutate src/components/dashboard/SwipeMotionLayer.tsx |             {tr("jobCard.swipeApply")}\n |             Apply\n
 */
describe("design audit r2 #50/#33/#34", () => {
  it("Clear all is 16px semibold", () => {
    expect(readFileSync("src/components/dashboard/filterSheet/FilterSheetFooter.tsx", "utf8")).toContain('"min-h-11 text-ds-16"} px-1 font-semibold');
  });
  it("the swipe labels and the inbox title are Spanish in Spanish", () => {
    const src = blankComments(readFileSync("src/components/dashboard/SwipeMotionLayer.tsx", "utf8"));
    expect(src).toContain('{tr("jobCard.swipeNo")}');
    expect(src).toContain('{tr("jobCard.swipeApply")}');
    expect(src).not.toMatch(/>\s*(Not interested|Apply)\s*</);
    expect(es["jobCard.swipeNo"]).toBe("No me interesa");
    // Area 08 L16: "Buzón" (short enough at 390; "Bandeja de entrada" was cut off).
    expect(es["inbox.title"]).toBe("Buzón");
  });
});

/**
 * #11: the review's Helpr line said "have worked jobs in X Parish — your job will reach an active community"; it says
 * "N Helprs work in X Parish." The step 3 tip is 13px and translated.
 * JPO-07: the words are in the dictionary now (pjm.workInParish), so a Spanish reader gets them too.
 * @mutate src/lib/i18n/enPostJobMore.ts | "work in {parish} Parish." | "have worked jobs in {parish} Parish, your job will reach an active community."
 */
describe("design audit r2 #11: plain copy on Post a job", () => {
  it("the Helpr activity line is the plain fact, and the tip is 13px", () => {
    const note = blankComments(readFileSync("src/components/postjob/HelprActivityNote.tsx", "utf8"));
    expect(note).toContain('tr("pjm.workInParish", { parish: activity.parish })');
    const words = readFileSync("src/lib/i18n/enPostJobMore.ts", "utf8");
    expect(words).toContain('"pjm.workInParish": "work in {parish} Parish."');
    expect(note + words).not.toMatch(/active community/);
    const desc = blankComments(readFileSync("src/components/postjob/detailsSection/DescriptionField.tsx", "utf8"));
    // Audit 11-21 (L28): each tip is its own sentence ("repair?; How many" read as broken).
    expect(desc).toContain("{tr(\"postJob.f.tip\", { tips: unmet.map((tip) => (/[.?!]$/.test(tip.trim()) ? tip.trim() : `${tip.trim()}.`)).join(\" \") })}");
    expect(desc).not.toContain('unmet.join("; ")');
    expect(desc).not.toMatch(/text-ds-11 font-sans leading-snug/);
  });
});

/**
 * #4 (part): two 28px bold headings stacked ("Post a job" + the step question); the question is 20px semibold now.
 * @mutate src/components/postjob/PostJobStepHeader.tsx | font-moment text-ds-20 font-semibold | font-moment text-ds-32 font-semibold
 */
describe("design audit r2 #4: the step question sits one size under the page title", () => {
  it("PostJobStepHeader's question is text-ds-20", () => {
    const src = blankComments(readFileSync("src/components/postjob/PostJobStepHeader.tsx", "utf8"));
    expect(src).toMatch(/<h2 className="[^"]*\btext-ds-20\b[^"]*">\{question\}<\/h2>/);
  });
});

/**
 * #35: the item page and cards were English in Spanish ("incl. fee", "Listed 1 week ago", "About 1 mi away",
 * "Protected:...", "Joined...", the seller badges), and the card's porch chip "Recoger en el porche" truncated.
 * #36: Spanish used "Ventas" in the nav but "Declutter" on the page; Declutter is the section's brand name everywhere.
 * @mutate src/lib/declutter/sellerBadges.ts | return a ? wordInLang("ip.listed", `Listed ${a}`, { when: a }) : null; | return a ? `Listed ${a}` : null;
 * @mutate src/lib/i18n/es.ts | "nav.declutter": "Declutter", | "nav.declutter": "Ventas",
 */
describe("design audit r2 #35/#36: Declutter item words in Spanish, one section name", () => {
  it("the item page's words follow the reader's language", async () => {
    const { setLang, ensureLangLoaded } = await import("@/lib/i18n/language");
    const { listedAgo, sellerBadges } = await import("@/lib/declutter/sellerBadges");
    const { milesLabel } = await import("@/lib/declutter/distance");
    const now = new Date("2026-11-17T12:00:00Z");
    const weekAgo = new Date(now.getTime() - 8 * 24 * 3600 * 1000).toISOString();
    try {
      setLang("es");
      await ensureLangLoaded();
      expect(listedAgo(weekAgo, now)).toBe("Publicado hace 1 semana");
      expect(milesLabel(1.2, true)).toBe("A unos 1 mi");
      expect(sellerBadges({ othersForSale: 9, onTime: true, activeBand: "today" }).map((b) => b.label)).toEqual(["10 artículos a la venta", "Entregas a tiempo", "Activo hoy"]);
      expect(es["decl.card.porch"]).toBe("En el porche");
    } finally {
      setLang("en");
    }
    expect(listedAgo(weekAgo, now)).toBe("Listed 1 week ago");
    expect(milesLabel(1.2, true)).toBe("About 1 mi away");
  });

  it("Spanish names the section Declutter, never Ventas", () => {
    const hits = Object.entries(es).filter(([, v]) => /\bVentas\b/.test(v)).map(([k]) => k);
    expect(Object.keys(es).length).toBeGreaterThan(2000);
    expect(hits).toEqual([]);
    expect(es["nav.declutter"]).toBe("Declutter");
  });
});

/**
 * #13: the photo tool's error was a bare card with no icon; it is the shared Notice (info, icon) with a text "Try again".
 * @mutate src/components/declutter/SellAiDraft.tsx |       <Notice\n        data-ai-draft="error" |       <div\n        data-ai-draft="error"
 */
describe("design audit r2 #13: the photo tool's error is the shared Notice", () => {
  it("SellAiDraft's error branch draws Notice with an icon and a link-style Try again", () => {
    const src = blankComments(readFileSync("src/components/declutter/SellAiDraft.tsx", "utf8"));
    const branch = src.slice(src.indexOf('if (state.status === "error")'), src.indexOf("return (", src.indexOf('if (state.status === "error")') + 40) + 400);
    expect(branch).toMatch(/<Notice\s+data-ai-draft="error"\s+icon=\{Info\}/);
    expect(branch).toMatch(/variant="link"[^>]*onClick=\{onRun\}>\{t\("aid.tryAgain"\)\}/);
  });
});

/**
 * #41: at 768 Home, Inbox and Settings stretched to 736px under a 510px nav pill. From 640px to the 1024px desktop
 * breakpoint the content column (AppPage/SectionScreen scroll children, the explore header, the page column and
 * PageScaffold's column) caps at 42rem (max-w-2xl), centred. The rule sits after the tablet band's own
 * `.ds-desktop-wide { max-width: none }` so it wins on order at the same specificity.
 * @mutate src/index.css |     max-width: 42rem;\n    margin-inline: auto; |     max-width: none;\n    margin-inline: auto;
 */
describe("design audit r2 #41: the tablet column caps at max-w-2xl", () => {
  it("index.css caps every page column at 42rem from 640 to 1023px, after the band's uncap", () => {
    const css = readFileSync("src/index.css", "utf8");
    const at = css.indexOf("@media (min-width: 640px) and (max-width: 1023.98px) {\n  html.app-shell:not(.web-desktop) [data-app-page-scroll] > *");
    expect(at).toBeGreaterThan(0);
    const body = css.slice(at, css.indexOf("\n}\n", at));
    for (const sel of ["[data-app-page-scroll] > *", ".explore-header", ".page-column", "[data-scaffold-container] > .ds-desktop-wide"]) {
      expect(body).toContain(`html.app-shell:not(.web-desktop) ${sel}`);
    }
    expect(body).toMatch(/max-width: 42rem;\s*margin-inline: auto;/);
    expect(at).toBeGreaterThan(css.indexOf("html.app-shell:not(.web-desktop) .app-shell-frame .ds-desktop-wide {\n    max-width: none;"));
    expect(readFileSync("src/components/ui/PageScaffold.tsx", "utf8")).toContain('data-scaffold-container=""');
  });
});

/**
 * #44: Home's skeleton did not match the loaded layout (the page jumped). Both loading frames reserve the loaded
 * Needs-you card's ~176px: the route skeleton (and index.html's copy of it) and HomeDashboard's in-page top card.
 * @mutate src/lib/homeSkeleton.ts | export const HOME_NEEDS_YOU_MIN_PX = 176; | export const HOME_NEEDS_YOU_MIN_PX = 0;
 */
describe("design audit r2 #44: Home's skeleton reserves the Needs-you card's height", () => {
  it("the route skeleton's first card and the in-page loader are at least 176px tall", async () => {
    const { HOME_NEEDS_YOU_MIN_PX } = await import("@/lib/homeSkeleton");
    expect(HOME_NEEDS_YOU_MIN_PX).toBeGreaterThanOrEqual(170);
    expect(readFileSync("index.html", "utf8")).toContain(`data-skeleton-part="next-up" style="min-height:${HOME_NEEDS_YOU_MIN_PX}px"`);
    const home = blankComments(readFileSync("src/pages/home/homeDashboard/HeldBlocksSkeleton.tsx", "utf8"));
    expect(home).toMatch(/data-testid="home-top-loading"[^>]*style=\{\{ minHeight: HOME_NEEDS_YOU_MIN_PX \}\}/);
  });
});

/**
 * #46/#47: the admin sub-nav was 11px under a 16px main nav (now 13px, the next size on the five-size scale); the admin
 * home's greeting named nothing ("There are items needing attention today."), its plate had a pink burnt-sienna glow,
 * and a zero KPI tile still drew a flat chart line.
 * @mutate src/components/admin/dashboard/homeStanding.ts |     if (n > 0) parts.push(`${n} in ${QUEUE_NAME[id]}`); |     if (n > 0) parts.push("items");
 * @mutate src/components/DesktopSidebarNav.tsx | pl-11 pr-3 text-left text-ds-13 ctl-tint | pl-11 pr-3 text-left text-ds-12 ctl-tint
 */
describe("design audit r2 #46/#47: admin nav size and home polish", () => {
  it("the attention line names what is waiting", async () => {
    const { attentionLine } = await import("@/components/admin/dashboard/homeStanding");
    expect(attentionLine({ idvreview: 2, disputes: 0 }, 10)).toBe("10 app problems, 2 in Identity review need a look.");
    expect(attentionLine({ fraud: 1 }, 0)).toBe("1 in Fraud needs a look.");
    expect(attentionLine({}, 0)).toBeNull();
  });
  it("no pink glow, no zero chart line, 13px admin sub-nav", () => {
    const home = blankComments(readFileSync("src/components/admin/dashboard/DashboardHome.tsx", "utf8"));
    expect(home).not.toContain("--burnt-sienna");
    expect(home).toContain("{standingLine}");
    const kpi = blankComments(readFileSync("src/components/admin/dashboard/KpiCard.tsx", "utf8"));
    expect(kpi).not.toContain('<div className="h-px w-full bg-border" />');
    expect(kpi).toContain('data-kpi-spark-empty=""');
    expect(readFileSync("src/components/DesktopSidebarNav.tsx", "utf8")).toContain("pl-11 pr-3 text-left text-ds-13 ctl-tint");
  });
});

/**
 * #48: the phone sponsors list printed "· —" for a sponsor with no prize value, and the five-tab strip clipped at the
 * phone's edge. The line now drops the empty part, and the strip scrolls with a right-edge fade below 640px.
 * @mutate src/pages/admin/sponsors/AdminSponsorsPage.tsx | {[s.prize_description, s.prize_value == null ? null : prizeValueLabel(s.prize_value)].filter(Boolean).join(" · ")} | {s.prize_description} · {prizeValueLabel(s.prize_value)}
 */
describe("design audit r2 #48: phone sponsors list", () => {
  it("no '· —' on a chip, and the tab strip scrolls with a fade", () => {
    const src = blankComments(readFileSync("src/pages/admin/sponsors/AdminSponsorsPage.tsx", "utf8"));
    expect(src).not.toContain("{s.prize_description} · {prizeValueLabel(s.prize_value)}");
    expect(src).toMatch(/<div data-admin-tabs-scroll="" className="admin-tabs-scroll">\s*<UnderlineTabs\s+ariaLabel="Sponsor admin sections"/);
    const css = readFileSync("src/index.css", "utf8");
    expect(css).toContain(".admin-tabs-scroll { overflow-x: auto; scrollbar-width: none; }");
    expect(css).toMatch(/@media \(max-width: 639px\) \{\s*\.admin-tabs-scroll \{\s*-webkit-mask-image: linear-gradient/);
  });
});

/**
 * #32 (rest): the price step (minimum, cap, gift, urgent lines, the budget buttons' names), Set a price / Get quotes,
 * the day strip's weekday names and the Any time that day / Other time chips were English in Spanish.
 * @mutate src/components/postjob/whenChoices.ts |       weekday: at.toLocaleDateString(locale, { weekday: "short", timeZone: "UTC" }), |       weekday: at.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
 * @mutate src/components/quotes/PostJobQuoteChoice.tsx |           { value: "price", label: tr("postJob.f.priceSet") }, |           { value: "price", label: "Set a price" },
 */
describe("design audit r2 #32: the price and when steps in Spanish", () => {
  it("the weekday names follow the locale", async () => {
    const { dayStrip } = await import("@/components/postjob/whenChoices");
    expect(dayStrip("2026-11-18", 1, "es-US")[0].weekday.toLowerCase()).toMatch(/^mi[eé]/);
    expect(dayStrip("2026-11-18", 1)[0].weekday).toBe("Wed");
  });
  it("the price step and the price choice draw dictionary words", () => {
    const budget = blankComments(readFileSync("src/components/postjob/BudgetSection.tsx", "utf8"));
    for (const k of ["budgetMin", "budgetSetTo", "budgetCap", "urgentToggle", "urgentHelp", "urgentBonusRange", "customBonus", "giftPre", "giftPost", "budgetAria"]) {
      expect(budget).toContain(`tr("postJob.f.${k}"`);
      expect(es[`postJob.f.${k}` as keyof typeof es]).toBeTruthy();
    }
    expect(budget).not.toMatch(/>\s*Mark as urgent\s*</);
    const choice = blankComments(readFileSync("src/components/quotes/PostJobQuoteChoice.tsx", "utf8"));
    expect(choice).not.toMatch(/label: "(Set a price|Get quotes)"/);
    expect(es["postJob.f.priceSet"]).toBe("Poner un precio");
    const where = blankComments(readFileSync("src/components/postjob/LogisticsSection.tsx", "utf8"));
    expect(where).toContain('dayStrip(todayYmd(), undefined, lang === "es" ? "es-US" : "en-US")');
    expect(where).not.toMatch(/>(Any time that day|Other time)</);
  });
});

/**
 * #33 (rest): the Jobs feed card showed English category names and English dates to a Spanish reader. Category names
 * come from enJobCats/esJobCats (the English equal to JOB_CATEGORY_LABELS), and formatJobDate formats with es-US.
 * @mutate src/lib/dateUtils.ts | toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", {\n    weekday: "short",\n    month: "short",\n    day: "numeric",\n  }); | toLocaleDateString("en-US", {\n    weekday: "short",\n    month: "short",\n    day: "numeric",\n  });
 * @mutate src/components/job/JobCategoryTab.tsx |         {wordInLang(`jc.${category}`, categoryLabels[category] \|\| formatCategory(category))} |         {categoryLabels[category] \|\| formatCategory(category)}
 */
describe("design audit r2 #33: Spanish job categories and dates", () => {
  it("the English category words equal JOB_CATEGORY_LABELS, and every one has Spanish", async () => {
    const { JOB_CATEGORY_LABELS } = await import("@/lib/jobCategories");
    const entries = Object.entries(JOB_CATEGORY_LABELS);
    expect(entries.length).toBeGreaterThan(20);
    for (const [k, v] of entries) {
      expect(en[`jc.${k}` as keyof typeof en]).toBe(v);
      expect(es[`jc.${k}` as keyof typeof es]).toBeTruthy();
    }
  });
  it("the card's category and date read Spanish for a Spanish reader", async () => {
    const { setLang, ensureLangLoaded } = await import("@/lib/i18n/language");
    const { formatJobDate } = await import("@/lib/dateUtils");
    const { render, screen } = await import("@testing-library/react");
    const { createElement } = await import("react");
    const { JobCategoryTab } = await import("@/components/job/JobCategoryTab");
    try {
      setLang("es");
      await ensureLangLoaded();
      expect(formatJobDate("2026-11-18")).toMatch(/mi[eé]/i);
      expect(formatJobDate("2026-11-18")).toMatch(/nov/i);
      render(createElement(JobCategoryTab, { category: "yard_work" }));
      expect(screen.getByText("Jardinería")).toBeTruthy();
    } finally {
      setLang("en");
    }
    expect(formatJobDate("2026-11-18")).toBe("Wed, Nov 18");
  });
});

/**
 * #37 (rest): Home's count lines ("15 need you", "241 items near you"), the post-step-1 gift-card banner, Settings'
 * "Your profile link" and "Password", and the guest's "Log in / Join free / Sign up to buy..." were English in Spanish.
 * @mutate src/pages/home/homeDashboard/useHomeSummary.ts |       : wordInLang("home.c.itemsNear", `${near.declutter} for sale`, { n: near.declutter! }) |       : `${near.declutter} for sale`
 * @mutate src/components/declutter/DeclutterGuest.tsx | <span className="text-muted-foreground">{gw("g.newHere")}</span> | <span className="text-muted-foreground">New here? <Link to="/signup">Sign up</Link></span>
 */
describe("design audit r2 #37: the stragglers follow the reader's language", () => {
  it("Home's counts, the profile line and the guest words read Spanish for a Spanish reader", async () => {
    const { setLang, ensureLangLoaded } = await import("@/lib/i18n/language");
    const { sectionCardLines } = await import("@/pages/home/homeDashboard/useHomeSummary");
    const { accountLines } = await import("@/components/profile/SettingsTab");
    try {
      setLang("es");
      await ensureLangLoaded();
      expect(sectionCardLines({ jobs: null, declutter: null }, 0, { jobs: 3, declutter: 241 })).toEqual({ jobs: "3 trabajos abiertos", declutter: "241 en venta" });
      expect(accountLines("a@b.co", [{ provider: "email" }])).toEqual(["a@b.co", "Inicie sesión con contraseña"]);
    } finally {
      setLang("en");
    }
    expect(sectionCardLines({ jobs: null, declutter: null }, 0, { jobs: 3, declutter: 241 })).toEqual({ jobs: "3 open jobs", declutter: "241 for sale" });
    const guest = blankComments(readFileSync("src/components/declutter/DeclutterGuest.tsx", "utf8"));
    expect(guest).not.toMatch(/>(Log in|Sign up|Make offer)</);
    expect(guest).not.toMatch(/"Log in to see your/);
    const nav = blankComments(readFileSync("src/components/Navbar.tsx", "utf8"));
    expect(nav).toContain('{wordInLang("g.joinFree", "Join free")}');
    expect(es["g.joinFree"]).toBe("Únase gratis");
    // Area 09 moved the profile link row to the dictionary (enAccount.ts "acct.linkTitle"), app language.
    expect(blankComments(readFileSync("src/components/profile/ProfileLinkRow.tsx", "utf8"))).toContain('{t("acct.linkTitle")}');
    expect(blankComments(readFileSync("src/pages/post-job/GiftCardTeaser.tsx", "utf8"))).toContain('"postJob.gift.many"');
  });
});

/**
 * #34 (rest): the Spanish inbox's section chips ("Jobs"), job-status pills ("Completed", "Disputed"), role caption
 * ("Your job") and row dates ("Nov 5", "10h") were English.
 * @mutate src/components/messages/rowAge.ts |     new Date(lastAt).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "short", day: "numeric" }); |     new Date(lastAt).toLocaleDateString("en-US", { month: "short", day: "numeric" });
 * @mutate src/components/messages/ConversationRow.tsx |     const label = wordInLang(`msg.st.${english}`, english); |     const label = english;
 */
describe("design audit r2 #34: the inbox rows in Spanish", () => {
  it("row age, role caption and every status chip word read Spanish for a Spanish reader", async () => {
    const { setLang, ensureLangLoaded } = await import("@/lib/i18n/language");
    const { rowAge } = await import("@/components/messages/rowAge");
    const { threadRoleCaption } = await import("@/components/messages/messageSections");
    const { JOB_STATUS_LABELS } = await import("@/lib/statusLabels");
    const now = new Date("2026-11-17T18:00:00Z").getTime();
    try {
      setLang("es");
      await ensureLangLoaded();
      expect(rowAge(new Date(now - 3 * 3600_000).toISOString(), now)).toBe("3 h");
      expect(rowAge("2026-11-05T18:00:00Z", now)).toMatch(/nov/i);
      expect(rowAge("2026-11-05T18:00:00Z", now)).not.toMatch(/Nov 5/);
      expect(threadRoleCaption({ teamThread: undefined, viewerIsPoster: true, viewerIsAssignedHelper: false, jobStatus: "open" })).toBe("Su trabajo");
    } finally {
      setLang("en");
    }
    expect(rowAge(new Date(now - 3 * 3600_000).toISOString(), now)).toBe("3h");
    for (const w of Object.values(JOB_STATUS_LABELS)) expect(es[`msg.st.${w}` as keyof typeof es], w).toBeTruthy();
    const row = blankComments(readFileSync("src/components/messages/ConversationRow.tsx", "utf8"));
    expect(row).toContain("const label = wordInLang(`msg.st.${english}`, english);");
    const chips = blankComments(readFileSync("src/pages/messages/useMessageSections.tsx", "utf8"));
    // Area 08 H2: the chips read the nav keys through SECTION_CHIP_KEY.
    expect(chips).toContain("label: SECTION_CHIP_KEY[k] ? t(SECTION_CHIP_KEY[k]) : sectionByKey(k).label");
  });
});
