/**
 * Plainer legal words, 2026-12-24 (FTU-0116 0931 0932 0933 0934 0942 0943 0944 0945 0951 0952 0966 0969 0970 1441,
 * SHO-503 SHO-509, V-598 V-601 V-623 V-630 V-633). Two things are held here:
 *
 * 1. Nobody is asked to agree again. The owner, 2026-12-24: "Just change it they don’t need to reagree". The accepted
 *    versions stay where they were, in the app, the server and the database. When she does want a re-agree, move the
 *    versions and PINNED together. The "Updated" date a reader sees (LAST_EDITED) is separate and may move.
 * 2. The jargon and stale claims those findings named do not come back.
 *
 * @mutate src/lib/consent.ts | export const LATEST_TERMS_VERSION = "Dec 2026" | export const LATEST_TERMS_VERSION = "Jan 2027"
 * @mutate supabase/functions/_shared/legalVersions.ts | LEGAL_PRIVACY_VERSION = "Nov 2026" | LEGAL_PRIVACY_VERSION = "Dec 2026"
 * @mutate src/pages/info/legal/TermsSection.tsx | PolicyFooter updated={LAST_EDITED.terms} | PolicyFooter updated={LAST_UPDATED.terms}
 * @mutate src/pages/info/legal/TermsSection.tsx | A Helpr can accept a job before adding a bank. | Helprs must link a Stripe Connect Express account before accepting offers.
 * @mutate src/pages/info/legal/PrivacySection.tsx | {shopsOn && <PolicyRowItem | {<PolicyRowItem
 * @mutate src/pages/info/legal/shopsLegal.tsx | if (!shopsOn) return null; | 
 * @mutate src/pages/info/legal/profileVisibility.ts | (with your business name) and the job milestones | (with your business name), your membership and the job milestones
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LATEST_PRIVACY_VERSION, LATEST_TERMS_VERSION } from "@/lib/consent";
import { LAST_EDITED, LAST_UPDATED } from "@/pages/info/legal/legalSections";
import { policyDateEs } from "@/pages/info/legal/legalHeadsEs";
import { PROFILE_SHOWS } from "@/pages/info/legal/profileVisibility";
import { ShopsTermsSection } from "@/pages/info/legal/shopsLegal";
import { readdirSync } from "./helpers/trackedFiles";
import { blankComments } from "./helpers/blankNonCode";

const flags = vi.hoisted(() => ({ shops: false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => (k === "shops" ? flags.shops : false) }));

const ROOT = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const page = (n: string) => blankComments(read(`src/pages/info/legal/${n}.tsx`));
const PINNED = { terms: "Dec 2026", privacy: "Nov 2026" };

describe("no member is asked to agree again", () => {
  it("the app, the server and the version map keep the accepted versions", () => {
    expect(LATEST_TERMS_VERSION).toBe(PINNED.terms);
    expect(LATEST_PRIVACY_VERSION).toBe(PINNED.privacy);
    expect(LAST_UPDATED).toEqual({ terms: PINNED.terms, community: PINNED.terms, privacy: PINNED.privacy });
    const edge = read("supabase/functions/_shared/legalVersions.ts");
    expect(edge).toMatch(/LEGAL_TERMS_VERSION = "Dec 2026"/);
    expect(edge).toMatch(/LEGAL_PRIVACY_VERSION = "Nov 2026"/);
  });

  it("the newest current_terms_version() in the database migrations is the same version", () => {
    const dir = resolve(ROOT, "supabase/migrations");
    const defs = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => readFileSync(resolve(dir, f), "utf8"))
      .filter((s) => /CREATE (OR REPLACE )?FUNCTION public\.current_terms_version\(\)/i.test(s));
    expect(defs.length).toBeGreaterThan(0);
    const body = defs[defs.length - 1].split(/FUNCTION public\.current_terms_version\(\)/i)[1];
    expect(body.match(/'([A-Z][a-z]{2} \d{4})'/)?.[1]).toBe(PINNED.terms);
  });

  it("each page shows the day its words changed, in both languages (FTU-0952)", () => {
    for (const [n, k] of [["TermsSection", "terms"], ["CommunitySection", "community"], ["PrivacySection", "privacy"]] as const) {
      expect(page(n)).toContain(`<PolicyFooter updated={LAST_EDITED.${k}} />`);
      expect(LAST_EDITED[k]).toMatch(/^[A-Z][a-z]{2} \d{1,2}, \d{4}$/);
    }
    expect(policyDateEs("Dec 24, 2026")).toBe("24 dic. 2026");
    expect(policyDateEs("Nov 2026")).toBe("nov. 2026");
  });
});

describe("the words", () => {
  const all = ["TermsSection", "CommunitySection", "PrivacySection"].map(page);
  it("drops the jargon and the claims that were no longer true", () => {
    expect(all.join("").length).toBeGreaterThan(50_000);
    for (const gone of [/Stripe Connect Express/, /LDR e-filing/, /One Big Beautiful Bill/, /1099-NEC/, /Total platform take/,
      /GPS proximity/, /machine-readable/, /role-based access/, /no self-service retry/, /marketplace facilitator/i,
      /Never share home addresses/, /Full contact details are only shared/, /Helpr support (steps|decides|reaches)/]) {
      for (const t of all) expect(t).not.toMatch(gone);
    }
    expect(page("TermsSection")).toContain("A Helpr can accept a job before adding a bank.");
    expect(page("TermsSection")).toContain("body={TERMS_WORDS_BODY}");
    expect(PROFILE_SHOWS.join(" ")).not.toMatch(/membership/i);
  });

  it("the company line names the company and no street address (FTU-0944)", () => {
    const w = page("termsWords");
    expect(w).toContain("Helpr LLC, in Delcambre, Louisiana");
    expect(w).toContain("admin@louisianahelpr.com");
    expect(w).not.toMatch(/\b\d{2,5} [A-Z][a-z]+ (St|Street|Rd|Road|Ave|Avenue|Dr|Drive|Ln|Lane)\b|\b705\d\d\b/);
  });
});

describe("Shops rules show only where Shops is on (SHO-503, SHO-509)", () => {
  beforeEach(() => { flags.shops = false; });
  it("off: nothing; on: the section", () => {
    const off = render(<MemoryRouter><ShopsTermsSection /></MemoryRouter>);
    expect(off.container.textContent).toBe("");
    off.unmount();
    flags.shops = true;
    const on = render(<MemoryRouter><ShopsTermsSection /></MemoryRouter>);
    expect(on.container.textContent).toContain("Shops");
    expect(page("PrivacySection").match(/\{shopsOn && </g)).toHaveLength(2);
    expect(page("PrivacySection")).toContain("body={SHOPS_PRIVACY_BODY}");
  });
});
