/**
 * Fix queue 1203, packet Q5-149 (render tests). FTU-0957 / FTU-1558: a suggested Help answer on /support links to its
 * own question (/help#faq-<topic>-q<n>), and the Help center opens that topic AND that question; Spanish words with
 * accents stay whole when matching. FTU-0312: the guarantee's "How it works" lands on the Helpr Guarantee row of the
 * Terms, opened, not the top of the legal page.
 *
 * @mutate src/lib/helpSuggestions.ts | href: `/help#${questionAnchor(sec.topic, sec.items, i)}` | href: `/help#faq-${helpTopicSlug(sec.topic)}`
 * @mutate src/pages/info/HelpCenter.tsx | defaultOpen={n === targetedQuestion \|\| searching} | defaultOpen={false}
 * @mutate src/pages/info/HelpCenter.tsx |             const n = found >= 0 ? found : i; |             const n = i;
 * @mutate src/pages/info/support/useSpanishHelpSections.ts | esSections ?? (shippingOn ? withDeclutterShipping(FAQ_SECTIONS) : FAQ_SECTIONS) | esSections ?? FAQ_SECTIONS
 * @mutate src/lib/helpSuggestions.ts |   return text.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase(); |   return text.toLowerCase();
 * @mutate src/pages/info/legal/TermsSection.tsx | rowAnchors={[GUARANTEE_ROW_ANCHOR, GIFT_CARDS_ROW_ANCHOR]} | rowAnchors={[]}
 * @mutate src/lib/guarantee/promiseCopy.ts | our team reviews it and decides what's fair. | Louisiana Helpr steps in.
 * @mutate src/components/policy/CollapsedPolicy.tsx |       setOpen(true);\n      requestAnimationFrame(() => document.getElementById(anchorId) |       requestAnimationFrame(() => document.getElementById(anchorId)
 */
import { fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const features = vi.hoisted(() => ({ on: new Set<string>() }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (key: string) => features.on.has(key) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: null, isLoading: false }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/useOnboardingFee", async (orig) => ({ ...(await orig<typeof import("@/hooks/useOnboardingFee")>()), useOnboardingFeeCents: () => 200 }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({ PublicHeaderPage: ({ children, titleActions }: { children: ReactNode; titleActions?: ReactNode }) => <main>{titleActions}{children}</main> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: async () => ({ data: null, error: null }) } } }));
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn(), hapticSuccess: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import HelpCenter, { filterFaqSections } from "@/pages/info/HelpCenter";
import Support from "@/pages/info/Support";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { helpQuestionAnchor, questionAnchor, suggestHelp, targetedQuestionIndex } from "@/lib/helpSuggestions";
import { DECLUTTER_STRIKES_HELP_HREF } from "@/lib/declutter/strikes";
import { TermsContent } from "@/pages/info/legal/TermsSection";
import { GUARANTEE_PROMISE_BODY, GUARANTEE_ROW_ANCHOR, GUARANTEE_TERMS_HREF } from "@/lib/guarantee/promiseCopy";

afterEach(() => {
  window.location.hash = "";
  features.on.clear();
});

describe("Q5-149 Help links", () => {
  it("FTU-0957 FTU-1558: a suggestion links to its own question, and that question opens on /help", () => {
    expect(FAQ_SECTIONS.length).toBeGreaterThan(3);
    const s = suggestHelp("refund for a cancelled job", FAQ_SECTIONS);
    expect(s.length).toBeGreaterThan(0);
    for (const x of s) {
      const sec = FAQ_SECTIONS.find((f) => f.topic === x.topic)!;
      const i = sec.items.findIndex((it) => it.q === x.q);
      expect(x.href).toBe(`/help#${helpQuestionAnchor(sec.topic, i)}`);
    }
    expect(targetedQuestionIndex("faq-trust-safety-q3", "faq-trust-safety")).toBe(2);
    expect(targetedQuestionIndex("faq-trust-safety", "faq-trust-safety")).toBeNull();
    expect(targetedQuestionIndex("faq-trust-safety-q0", "faq-trust-safety")).toBeNull();

    // Pick a section with 2+ questions and target its second one.
    const sec = FAQ_SECTIONS.find((f) => f.items.length >= 2)!;
    const anchor = helpQuestionAnchor(sec.topic, 1);
    window.location.hash = `#${anchor}`;
    const { container, unmount } = render(<MemoryRouter initialEntries={[`/help#${anchor}`]}><HelpCenter /></MemoryRouter>);
    const row = container.querySelector(`#${anchor}`) as HTMLElement;
    expect(row).not.toBeNull();
    expect(row.querySelector("[aria-expanded]")?.getAttribute("aria-expanded")).toBe("true");
    expect(row.textContent).toContain(sec.items[1].a.slice(0, 40));
    // Only the named question opens; its neighbour stays closed.
    const first = container.querySelector(`#${helpQuestionAnchor(sec.topic, 0)}`) as HTMLElement;
    expect(first.querySelector("[aria-expanded]")?.getAttribute("aria-expanded")).toBe("false");
    unmount();
  });

  it("FTU-0957: while a search is on, each question keeps its own faq-<topic>-q<n> id", () => {
    // Find a search word that drops an earlier question, so a filtered position differs from the real one.
    let pick: { topic: string; q: string; full: number; word: string } | null = null;
    for (const sec of FAQ_SECTIONS) {
      for (let full = 1; full < sec.items.length && !pick; full++) {
        for (const word of sec.items[full].q.toLowerCase().match(/[a-z]{6,}/g) ?? []) {
          const hit = filterFaqSections(FAQ_SECTIONS, word).find((f) => f.topic === sec.topic);
          const at = hit ? hit.items.findIndex((x) => x.q === sec.items[full].q) : -1;
          if (at >= 0 && at !== full) { pick = { topic: sec.topic, q: sec.items[full].q, full, word }; break; }
        }
      }
      if (pick) break;
    }
    expect(pick).not.toBeNull();
    const { container, getByRole, unmount } = render(<MemoryRouter initialEntries={["/help"]}><HelpCenter /></MemoryRouter>);
    fireEvent.click(getByRole("button", { name: "Search help" }));
    fireEvent.change(container.querySelector('input[type="search"]') as HTMLInputElement, { target: { value: pick!.word } });
    const row = container.querySelector(`#${helpQuestionAnchor(pick!.topic, pick!.full)}`) as HTMLElement;
    expect(row).not.toBeNull();
    expect(row.textContent).toContain(pick!.q);
    unmount();
  });

  // SELL-10: "How strikes work" linked to the 10th Declutter question by its number. The three shipping questions a tester
  // sees push it to 13th, so the link opened "Do I need an ID?". A named question keeps its name wherever it sits.
  // @mutate src/lib/declutter/strikes.ts | "/help#faq-declutter-strikes" | "/help#faq-declutter-q10"
  // @mutate src/lib/helpSuggestions.ts |   return helpQuestionAnchor(topic, items.slice(0, i).filter((x) => !x.anchor).length); |   return helpQuestionAnchor(topic, i);
  // @mutate src/lib/helpSuggestions.ts |   if (named >= 0) return named; |
  it("SELL-10: the strikes link opens the strikes answer with and without shipping, and no other question's number moves", () => {
    const base = FAQ_SECTIONS.find((f) => f.topic === "Declutter")!.items;
    const openAt = (href: string) => {
      const anchor = href.slice(href.indexOf("#") + 1);
      window.location.hash = `#${anchor}`;
      const { container, unmount } = render(<MemoryRouter initialEntries={[href]}><HelpCenter /></MemoryRouter>);
      const open = [...container.querySelectorAll("#faq-declutter [data-faq-answer]")].map((a) => a.closest("[id]")!);
      const out = open.map((r) => `${r.id}: ${r.querySelector("button")!.textContent}`);
      unmount();
      return out;
    };
    for (const shipping of [false, true]) {
      if (shipping) features.on.add("declutter_shipping");
      const got = openAt(DECLUTTER_STRIKES_HELP_HREF);
      expect(got, `shipping ${shipping}`).toHaveLength(1);
      expect(got[0]).toMatch(/^faq-declutter-strikes: What is a Declutter strike/);
      // Every other question opens itself by the same link whether or not the shipping answers show.
      base.forEach((item, i) => {
        if (item.anchor) return;
        expect(openAt(`/help#${questionAnchor("Declutter", base, i)}`)[0], `${item.q} (shipping ${shipping})`).toContain(item.q);
      });
    }
    // A link to it sent before it had a name still opens it for everyone without shipping.
    features.on.clear();
    expect(openAt("/help#faq-declutter-q10")[0]).toMatch(/^faq-declutter-strikes: /);
  });

  it("FTU-0957 FTU-1558: with declutter_shipping on, a Declutter suggestion after 'How do I get the item?' opens its own question", () => {
    features.on.add("declutter_shipping");
    const decl = FAQ_SECTIONS.find((f) => f.topic === "Declutter")!;
    const getAt = decl.items.findIndex((x) => x.q === "How do I get the item?");
    const later = decl.items[getAt + 1];
    expect(getAt).toBeGreaterThanOrEqual(0);
    expect(later.q).toBe("What if something's wrong with my item?");

    // The shipping answers themselves are suggested only where shipping is on, by their own names (SELL-10).
    const ship = render(<MemoryRouter initialEntries={["/support"]}><Support /></MemoryRouter>);
    fireEvent.change(ship.getByLabelText(/Subject/), { target: { value: "How do I ship something I sold?" } });
    const hrefs = [...ship.container.querySelectorAll("[data-support-suggestions] a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/help#faq-declutter-shipping-sell");
    ship.unmount();

    const s = render(<MemoryRouter initialEntries={["/support"]}><Support /></MemoryRouter>);
    fireEvent.change(s.getByLabelText(/Subject/), { target: { value: later.q } });
    const link = [...s.container.querySelectorAll("[data-support-suggestions] a")].find((a) => a.textContent?.includes(later.q));
    expect(link).toBeDefined();
    const href = link!.getAttribute("href")!;
    s.unmount();

    const anchor = href.slice(href.indexOf("#") + 1);
    window.location.hash = `#${anchor}`;
    const { container, unmount } = render(<MemoryRouter initialEntries={[href]}><HelpCenter /></MemoryRouter>);
    const row = container.querySelector(`#${anchor}`) as HTMLElement;
    expect(row).not.toBeNull();
    expect(row.textContent).toContain(later.q);
    expect(row.querySelector("[aria-expanded]")?.getAttribute("aria-expanded")).toBe("true");
    unmount();
  });

  it("FTU-1558: Spanish words with accents stay whole ('articulo' finds 'artículo', 'envío' is kept)", () => {
    const sections = [
      { topic: "Uno", items: [{ q: "¿Cómo vendo un artículo?", a: "Publícalo en Declutter." }] },
      { topic: "Dos", items: [{ q: "¿Cuánto cuesta el envío?", a: "Depende de la tienda." }] },
    ];
    expect(suggestHelp("articulo", sections).map((x) => x.q)).toEqual(["¿Cómo vendo un artículo?"]);
    expect(suggestHelp("envío", sections).map((x) => x.q)).toEqual(["¿Cuánto cuesta el envío?"]);
    expect(suggestHelp("artículo", sections).map((x) => x.q)).toEqual(["¿Cómo vendo un artículo?"]);
  });

  it("FTU-0312: 'How it works' opens the Helpr Guarantee row of the Terms, not the top of the legal page", () => {
    expect(GUARANTEE_TERMS_HREF).toBe("/legal?tab=terms#helpr-guarantee");
    window.location.hash = `#${GUARANTEE_ROW_ANCHOR}`;
    const { container, unmount } = render(<MemoryRouter initialEntries={[GUARANTEE_TERMS_HREF]}><TermsContent /></MemoryRouter>);
    const row = container.querySelector(`#${GUARANTEE_ROW_ANCHOR}`) as HTMLElement;
    expect(row).not.toBeNull();
    expect(row.textContent).toContain("Helpr Guarantee");
    expect(row.textContent).toContain("Redo first:");
    unmount();
    // No hash: the row stays closed like every other row.
    window.location.hash = "";
    const plain = render(<MemoryRouter><TermsContent /></MemoryRouter>);
    expect(plain.container.textContent).not.toContain("Redo first:");
    plain.unmount();
  });

  it("FTU-0312: the promise says what the Terms say happens next, with no refund promised", () => {
    expect(GUARANTEE_PROMISE_BODY).toContain("If it still isn't right, our team reviews it and decides what's fair.");
    expect(GUARANTEE_PROMISE_BODY).not.toContain("steps in");
    expect(GUARANTEE_PROMISE_BODY).not.toMatch(/refund|money back/i);
  });
});
