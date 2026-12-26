/**
 * Final review 12-26: the identity_check switch is OFF on prod (read 12-26), but every reader without the member's own
 * answer was told ON: the served /terms, /legal and /privacy (drawn at build time, when nothing can be read), the Safety
 * page until the switch was read (and for good when that read failed), the landing's line and the support chat's copy of
 * Help. An ID sentence now shows only once the switch is KNOWN to be on.
 *
 * Every surface is read three ways: not read yet, off, and on. "On" must show a claim, so a surface or a pattern that
 * could never fail is caught here too.
 *
 * @mutate src/lib/useIdCheckOnForViewer.ts | export const ID_CHECK_BEFORE_ANSWER = false; | export const ID_CHECK_BEFORE_ANSWER = true;
 * @mutate src/pages/info/helpCenter/helpIdViewer.ts | let viewerOn = false; | let viewerOn = true;
 * @mutate src/components/landing/LandingProof.tsx | (guestAnswer ?? false) | (guestAnswer ?? true)
 * @mutate src/pages/info/legal/PrivacySection.tsx | : "If you verify a photo ID, Stripe checks it and it is never shown to other members.", | : "Your photo ID is checked by Stripe and never shown to other members.",
 * @mutate src/pages/info/legal/PrivacySummaryEs.tsx | : "Si verifica una identificación con foto, Stripe la revisa y nunca se muestra a otros miembros.", | : "Stripe verifica su identificación con foto, y nunca se muestra a otros miembros.",
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactElement } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ensureOgShellSnapshot } from "./helpers/ogShellSnapshot";

const guest = vi.hoisted(() => ({ answer: null as boolean | null }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/lib/guestIdCheckAnswer", () => ({ useGuestIdCheckAnswer: () => guest.answer, readGuestIdCheckAnswer: async () => guest.answer }));

import { buildSeoData } from "@/prerender/seoData";
import { renderStaticPages } from "@/prerender/staticPages";
import { INFO_BODY_PATHS } from "@/lib/seoBodies.mjs";
import { helpIdOn, setHelpIdOn } from "@/pages/info/helpCenter/helpIdViewer";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import HelpCenter from "@/pages/info/HelpCenter";
import Safety from "@/pages/info/Safety";
import HolidayHire from "@/pages/info/holidays/HolidayHire";
import { TermsContent } from "@/pages/info/legal/TermsSection";
import { PrivacyContent } from "@/pages/info/legal/PrivacySection";
import { useProofLine } from "@/components/landing/LandingProof";
import HowHireIdLine from "@/components/landing/HowHireIdLine";
import HowWorkIdLine from "@/components/landing/HowWorkIdLine";

/** Before any test or render publishes an answer: what the support chat's copy of Help is written with. */
const HELP_AT_FIRST = helpIdOn();

/** A sentence that says members' IDs are checked. "We don't ask for an ID" and "if you verify a photo ID" are not. */
const CLAIMS = [
  /\bID checked\b/i,
  /(?<!\bif you )\bverif(?:y|ies) (?:a|your) photo ID\b/i,
  /\bask for (?:a photo|your) ID\b/i,
  /\bcheck(?:s)? (?:each person's|a photo) ID\b/i,
  /\byour (?:photo )?ID is checked\b/i,
  /(?<!\bsi )\b(?:se )?verifica(?:mos)? (?:una sola vez )?(?:una|la|su) identificación\b/i,
  /\b(?:le )?pedimos (?:una|su) identificación\b/i,
  /\bidentificación con foto, verificada\b/i,
  /\b(?:revisa|verificar) una identificación con foto\b/i,
  /\bidentificación ya esté verificada\b/i,
];
const claimsIn = (text: string) => CLAIMS.flatMap((re) => text.replace(/\s+/g, " ").match(re)?.[0] ?? []);

const ROOT = resolve(__dirname, "../..");
let handler: { fetch: (req: Request) => Promise<Response> };
const pages = { STATIC_PAGE_BODIES: {} as Record<string, string> };
beforeAll(async () => {
  vi.stubGlobal("fetch", async () => new Response("[]", { status: 200 }));
  ensureOgShellSnapshot(ROOT);
  const data = await buildSeoData();
  vi.doMock(resolve(ROOT, "scripts/generated/seo-data.js"), () => ({ SEO_DATA: data }));
  vi.doMock(resolve(ROOT, "scripts/generated/static-pages.js"), () => pages);
  handler = (await import(/* @vite-ignore */ ["..", "..", "api", "share"].join("/"))).default;
}, 120_000);
afterAll(() => vi.unstubAllGlobals());
afterEach(() => {
  cleanup();
  guest.answer = null;
  setHelpIdOn(HELP_AT_FIRST);
});

const LEGAL = ["terms", "legal", "privacy", "rules", "terms/full", "privacy/full"];
/** The page as Google reads it: the build draws the legal text with the switch at `answer`, then the server sends it. */
async function served(id: string, answer: boolean | null): Promise<string> {
  guest.answer = answer;
  Object.assign(pages.STATIC_PAGE_BODIES, renderStaticPages());
  const html = await (await handler.fetch(new Request(`https://www.louisianahelpr.com/api/share?_og=page&_id=${id}`))).text();
  return html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<\/?(?!meta)[^>]+>/g, " ");
}

const ProofLine = () => <p>{useProofLine()}</p>;
const SCREENS: Record<string, () => ReactElement> = {
  Safety: () => <Safety />,
  "Terms (English and Spanish summaries)": () => <TermsContent />,
  "Privacy (English and Spanish summaries)": () => <PrivacyContent />,
  "landing line": () => <ProofLine />,
  "landing, I need help": () => <HowHireIdLine />,
  "landing, I want to work": () => <HowWorkIdLine />,
};
async function screenText(el: ReactElement, answer: boolean | null): Promise<string> {
  guest.answer = answer;
  const { container } = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20)); // the landing line reads its answer from a module loaded on demand
  });
  return container.textContent ?? "";
}
const helpWords = (sections: typeof FAQ_SECTIONS) => sections.flatMap((s) => s.items.map((i) => i.a)).join("\n");

describe("no page says members are ID checked until the switch is known to be on", () => {
  it("the pages as served", async () => {
    const ids = [...new Set([...LEGAL, ...INFO_BODY_PATHS.map((p) => p.slice(1)), "holidays/hire-a-helpr"])];
    expect(ids.length).toBeGreaterThan(15);
    for (const answer of [null, false]) for (const id of ids) expect(claimsIn(await served(id, answer)), `/${id} ${answer}`).toEqual([]);
    for (const id of ["terms", "legal", "privacy", "terms/full", "privacy/full"]) expect(claimsIn(await served(id, true)).length, `/${id} on`).toBeGreaterThan(0);
  }, 120_000);

  it.each(Object.keys(SCREENS))("%s", async (name) => {
    for (const answer of [null, false]) {
      expect(claimsIn(await screenText(SCREENS[name](), answer)), String(answer)).toEqual([]);
      cleanup();
    }
    expect(claimsIn(await screenText(SCREENS[name](), true)).length, "on").toBeGreaterThan(0);
  });

  it("the holiday help page", async () => {
    expect(claimsIn(await screenText(<HolidayHire />, null))).toEqual([]);
  });

  it("Help, in both languages", async () => {
    expect(HELP_AT_FIRST).toBe(false);
    for (const [name, sections] of [["English", FAQ_SECTIONS], ["Spanish", FAQ_SECTIONS_ES]] as const) {
      expect(claimsIn(helpWords(sections)), name).toEqual([]);
      setHelpIdOn(true);
      expect(claimsIn(helpWords(sections)).length, `${name} on`).toBeGreaterThan(2);
      setHelpIdOn(false);
    }
    await screenText(<HelpCenter />, null);
    expect(helpIdOn()).toBe(false);
  });

  it("the copy of Help and the Terms the support chat answers from", () => {
    const text = readFileSync(resolve(ROOT, "supabase/functions/_shared/helpKnowledge.ts"), "utf8");
    expect(text).toContain("We don't ask for an ID right now.");
    expect(claimsIn(text)).toEqual([]);
  });
});
