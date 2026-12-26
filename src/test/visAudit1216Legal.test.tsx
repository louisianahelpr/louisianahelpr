/**
 * First-time user audit (visual findings, lane vis-07, 12-16): the Legal page (Terms, Rules, Privacy).
 * Each test names its finding ids.
 *
 * @mutate src/pages/info/legal/LegalChrome.tsx | flex flex-col items-start gap-1 sm:flex-row | flex items-center justify-between gap-3 sm:flex-row
 * @mutate src/components/policy/CollapsedPolicy.tsx | <span className="block text-ds-13 line-clamp-2 leading-snug" | <span className="block text-ds-11 line-clamp-2 leading-snug"
 * @mutate src/pages/info/legal/TermsSection.tsx | subtitle="Who handles taxes: us, people who hire, and Helprs" | subtitle="Platform, posters, and Helprs"
 * @mutate src/pages/info/legal/CommunitySection.tsx | subtitle="What happens if someone breaks the rules" | subtitle="Escalating consequences for bad behavior"
 * @mutate src/lib/i18n/enPublic.ts |   "legal.pageTitle": "Terms, rules & privacy", |   "legal.pageTitle": "Legal",
 * @mutate src/pages/info/legal/PrivacySection.tsx | ...(idCheckOn ? [`We also ask for ${ID_ONCE_PER_ACCOUNT}.`] : []), | ...([]),
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const auth = vi.hoisted(() => ({ user: null as null | { id: string } }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: auth.user, isReady: true }) }));
// The ID check is on for this file: its bullets are what these tests read (off by default since 12-26).
vi.mock("@/lib/guestIdCheckAnswer", () => ({ useGuestIdCheckAnswer: () => true, readGuestIdCheckAnswer: async () => true }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: new Set(["identity_check"]), settled: true, failed: false }) }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));

import { PolicyFooter } from "@/pages/info/legal/LegalChrome";
import { PolicyDocHrefContext, PolicySection } from "@/components/policy/CollapsedPolicy";
import { TermsContent } from "@/pages/info/legal/TermsSection";
import { CommunityContent } from "@/pages/info/legal/CommunitySection";
import { PrivacyContent } from "@/pages/info/legal/PrivacySection";
import { LEGAL_HEADS_ES } from "@/pages/info/legal/legalHeadsEs";
import { DataExportCard } from "@/pages/info/legal/DataExportCard";
import { Scale } from "lucide-react";

const read = (p: string) => readFileSync(p, "utf8");
const tldrItems = (container: HTMLElement) => {
  const card = container.querySelector("[data-tldr-heading]")!.closest("div.rounded-\\[20px\\]") as HTMLElement;
  return [...card.querySelectorAll("li")];
};

afterEach(() => {
  cleanup();
  auth.user = null;
});

describe("vis-07: Legal page layout", () => {
  it("V-606: the footer stacks on a phone and 'Contact support' never splits", () => {
    const { container } = render(<MemoryRouter><PolicyFooter updated="Oct 2026" /></MemoryRouter>);
    const box = container.querySelector("[data-policy-footer]") as HTMLElement;
    expect(box.className).toMatch(/(^| )flex-col( |$)/);
    expect(box.className).toContain("sm:flex-row");
    const link = container.querySelector('a[href="/support"]') as HTMLElement;
    expect(link.className).toContain("whitespace-nowrap");
  });

  it("V-607/V-613: section subtitles are 13px in the secondary ink, not 11px muted grey", () => {
    const { container } = render(
      <MemoryRouter><PolicySection icon={Scale} title="Eligibility & accounts" subtitle="Who can use Helpr">x</PolicySection></MemoryRouter>,
    );
    const sub = container.querySelector("[data-policy-subtitle]") as HTMLElement;
    expect(sub.textContent).toBe("Who can use Helpr");
    expect(sub.className).toContain("text-ds-13");
    expect(sub.className).not.toContain("text-ds-11");
    expect(sub.className).not.toContain("text-muted-foreground");
  });
});

describe("vis-07: plain words on the section rows", () => {
  it("V-600/V-603/V-604/V-612/V-619: subtitles say it plainly, in English and Spanish", () => {
    const terms = read("src/pages/info/legal/TermsSection.tsx");
    const rules = read("src/pages/info/legal/CommunitySection.tsx");
    const privacy = read("src/pages/info/legal/PrivacySection.tsx");
    expect(terms).toContain('subtitle="When we may share job photos (never your address), and how to say no"');
    expect(terms).toContain('subtitle="We hold the money until the job is approved, then pay the Helpr"');
    expect(terms).toContain('subtitle="Who handles taxes: us, people who hire, and Helprs"');
    expect(rules).toContain('subtitle="First ask for a fix, then open a dispute, then our team decides"');
    expect(rules).toContain('subtitle="What happens if someone breaks the rules"');
    expect(privacy).toContain('subtitle="Essential, analytics and ad cookies, and how to turn ad cookies off"');
    for (const old of ["How money moves on the platform", "Platform, posters, and Helprs", "→", "Escalating consequences"])
      expect(`${terms}${rules}`).not.toContain(`subtitle="${old}`);
    expect(LEGAL_HEADS_ES["When something goes wrong"][1]).not.toContain("→");
    expect(LEGAL_HEADS_ES["Tax responsibilities"][1]).toContain("Quién se encarga de los impuestos");
  });

  it("V-605/V-614/V-620: the heading names the documents and the search says what it searches", () => {
    const en = read("src/lib/i18n/enPublic.ts");
    const es = read("src/lib/i18n/esPublic.ts");
    expect(en).toContain('"legal.pageTitle": "Terms, rules & privacy"');
    expect(es).toContain('"legal.pageTitle": "Términos, reglas y privacidad"');
    const page = read("src/pages/info/Legal.tsx");
    expect(page).not.toMatch(/title="Legal"/);
    expect(page.match(/title=\{pageTitle\}/g)?.length).toBe(2);
    // FTU-0955: in the reader's language; the English words are "Search all policies".
    expect(page).toContain('placeholder={t("legal.searchAll")}');
    expect(readFileSync("src/lib/i18n/enPublic.ts", "utf8")).toContain('"legal.searchAll": "Search all policies"');
    expect(page).toContain('title="Search Terms, Rules and Privacy"');
  });
});

describe("vis-07: the short versions", () => {
  it("V-608: the Terms bullet names the Rules tab as it is labelled and opens it, inside Profile too", () => {
    const pub = render(<MemoryRouter><TermsContent /></MemoryRouter>);
    const link = pub.container.querySelector("[data-tldr-rules-link]") as HTMLAnchorElement;
    expect(link.textContent).toBe("our Community rules (the Rules tab)"); // FTU-0954: one name
    expect(link.getAttribute("href")).toBe("/legal?tab=community");
    pub.unmount();
    const inProfile = render(
      <MemoryRouter>
        <PolicyDocHrefContext.Provider value={(d) => `/profile?tab=legal&doc=${d}`}><TermsContent /></PolicyDocHrefContext.Provider>
      </MemoryRouter>,
    );
    expect(inProfile.container.querySelector("[data-tldr-rules-link]")!.getAttribute("href")).toBe("/profile?tab=legal&doc=community");
  });

  it("V-610: the Rules short version has a line for Declutter buyers and sellers, linking to its Terms", () => {
    const { container } = render(<MemoryRouter><CommunityContent /></MemoryRouter>);
    const last = tldrItems(container).slice(-1)[0]!;
    expect(last.querySelector("strong")?.textContent).toBe("If you buy or sell on Declutter:");
    expect(last.textContent).toContain("After pickup you have 24 hours to ask the seller for a refund");
    expect(last.querySelector("[data-rules-declutter-link]")!.getAttribute("href")).toBe("/legal?tab=terms#declutter");
  });

  it("V-615/V-617: the collect line is short and the ID rule is its own bullet", () => {
    const { container } = render(<MemoryRouter><PrivacyContent /></MemoryRouter>);
    const items = tldrItems(container).map((li) => li.textContent ?? "");
    const collect = items.find((t) => t.startsWith("We collect"))!;
    expect(collect).not.toMatch(/photo ID/);
    expect(collect).toContain("usage data (how you use the site)");
    expect(collect.split(/\s+/).length).toBeLessThan(30);
    expect(items[items.indexOf(collect) + 1]).toMatch(/^We also ask for a photo ID, checked once per account/);
  });

  it("V-616: the export bullet is a link: to the card signed in, to Your rights signed out", () => {
    const guest = render(<MemoryRouter><PrivacyContent /></MemoryRouter>);
    let link = guest.container.querySelector("[data-tldr-export-link]") as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("#data-retention");
    expect(guest.container.querySelector("#data-retention")).not.toBeNull();
    expect(guest.container.textContent).not.toContain("Download your data card in this policy");
    guest.unmount();
    auth.user = { id: "u1" };
    const member = render(<MemoryRouter><PrivacyContent /></MemoryRouter>);
    link = member.container.querySelector("[data-tldr-export-link]") as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("#download-your-data");
    expect(member.container.querySelector("#download-your-data")).not.toBeNull();
  });

  it("V-618: the GDPR/CCPA line sits in its own card, led by the plain rule", () => {
    const { container } = render(<MemoryRouter><DataExportCard /></MemoryRouter>);
    const note = container.querySelector("[data-rights-note]") as HTMLElement;
    expect(note).not.toBeNull();
    expect(note.firstElementChild?.textContent).toBe("Wherever you live, you can see, correct, download or delete your data.");
    expect(note.textContent).toContain("Under the EU GDPR and California CCPA");
  });
});

describe("vis-07: Declutter terms", () => {
  it("V-627: Free items and Trades read one rule per line, still one paragraph each", () => {
    const terms = read("src/pages/info/legal/TermsSection.tsx");
    for (const head of ["Free items.</strong>", "Trades.</strong>"]) {
      const at = terms.indexOf(head);
      const para = terms.slice(at, terms.indexOf("</p>", at));
      expect(para.match(/<TermsStep>/g)?.length).toBe(5);
    }
  });
});
