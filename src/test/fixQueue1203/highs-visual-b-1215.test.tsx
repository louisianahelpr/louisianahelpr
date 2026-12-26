/**
 * First-time user audit 12-03, visual Highs (lane visual-b, 12-15): V-308, V-333, V-334, V-569, V-597.
 * V-463 (shop intro) is pinned in src/components/shops/shopOpenIntroCopy.test.tsx.
 *
 * - V-308: a brand-new member's Money card (Earned half) also says where paying lives, and "See Spent" opens Spent.
 * - V-333: the after-a-job auto-approval switch is "Approve finished jobs for me", says what it does in plain words,
 *   keeps the Helpr's real wait, and links the Helpr Guarantee's row in the Terms.
 * - V-334: the auto-tip switch, while off, says what turning it on would tip; the footnote names the card.
 * - V-569: while a day is live, /25days says where that day's prizes are (the day's Facebook post).
 * - V-597: the Terms short version's fee point is short labelled points (hiring, doing jobs), English and Spanish.
 *
 * @mutate src/components/profile/earningsTab/MoneyNewMemberCard.tsx | {chooseView && <>{" "}<InlineTextButton | {false && <>{" "}<InlineTextButton
 * @mutate src/components/profile/EarningsTab.tsx | <MoneyChooseView.Provider value={chooseView}> | <MoneyChooseView.Provider value={null}>
 * @mutate src/pages/profile/AutoTip.tsx |               {wordInLang("aut.approve", AUTO_APPROVE_LABEL)} |               Instant release
 * @mutate src/pages/profile/AutoTip.tsx | (savedLine ?? "") : offPreview} | (savedLine ?? "") : ""}
 * @mutate src/pages/profile/AutoTip.tsx | It goes on the card you saved most recently. If you | If you
 * @mutate src/components/sponsor/Sections.tsx | {countdown(Date.now()).phase === "live" && <p | {false && <p
 * @mutate src/pages/info/legal/TermsSection.tsx | `${POSTER_PAYS_SHORT}`, | `${POSTER_PAYS_SENTENCE}`,
 */
import { describe, expect, it, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

let profileRow: Record<string, unknown> = {};
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: profileRow, refresh: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(async () => {}), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

const { default: AutoTip } = await import("@/pages/profile/AutoTip");
const { MoneyNewMemberCard } = await import("@/components/profile/earningsTab/MoneyNewMemberCard");
const { MoneyChooseView } = await import("@/components/profile/earningsTab/MoneyViewSwitcher");
const { EntrantHero } = await import("@/components/sponsor/Sections");
const { sponsorPage } = await import("@/content/sponsorPage");

const src = (rel: string) => blankComments(readFileSync(resolve(process.cwd(), rel), "utf8"));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("visual Highs, lane b (12-15)", () => {
  it("V-308: the new-member Money card says where paying lives, and See Spent opens Spent", () => {
    const choose = vi.fn();
    render(<MemoryRouter><MoneyChooseView.Provider value={choose}><MoneyNewMemberCard /></MoneyChooseView.Provider></MemoryRouter>);
    const line = document.querySelector("[data-money-new-spent]");
    expect(line?.textContent).toContain("Hiring help or buying something? You pay at checkout, and what you spend shows under Spent.");
    fireEvent.click(screen.getByRole("button", { name: "See Spent" }));
    expect(choose).toHaveBeenCalledWith("spent");
    // The tab hands its own chooser down (the same one the Earned | Spent switch uses).
    expect(src("src/components/profile/EarningsTab.tsx")).toContain("<MoneyChooseView.Provider value={chooseView}>");
  });

  it("V-333: the switch says what it approves, keeps the Helpr's real wait, and links the guarantee", async () => {
    profileRow = { user_id: "u1", auto_tip_mode: "off", auto_tip_value: null, auto_tip_cap: null, auto_release_on_complete: false };
    render(<MemoryRouter><AutoTip onBack={() => {}} /></MemoryRouter>);
    const sw = await screen.findByRole("switch", { name: "Approve finished jobs for me" });
    const desc = document.getElementById(sw.getAttribute("aria-describedby") ?? "")?.textContent?.replace(/\s+/g, " ").trim();
    expect(desc).toBe("When your Helpr marks the job done with photo proof, we approve it for you right away. You still have 48 hours to report a problem. They're paid 3 days later.");
    expect(document.body.textContent).not.toMatch(/Instant release/i);
    expect(screen.getByRole("link", { name: "What's the Helpr Guarantee?" }).getAttribute("href")).toBe("/legal?tab=terms#helpr-guarantee");
    // The job card's offer toast names the same switch.
    expect(src("src/components/job-card/activityActions/useLifecycleHandlers.ts")).toContain('`Turn on "${AUTO_APPROVE_LABEL}" to approve');
  });

  it("V-334: off, the tip switch says what it would tip; the footnote names the card", async () => {
    profileRow = { user_id: "u1", auto_tip_mode: "off", auto_tip_value: null, auto_tip_cap: null, auto_release_on_complete: false };
    render(<MemoryRouter><AutoTip onBack={() => {}} /></MemoryRouter>);
    const sw = await screen.findByRole("switch", { name: /Tip automatically/ });
    const desc = document.getElementById(sw.getAttribute("aria-describedby") ?? "")?.textContent?.trim();
    expect(desc).toMatch(/^Turned on, it tips 15% of the job price \(\$23 on a \$150 job\)\. You can pick another amount\./);
    expect(document.querySelector("[data-auto-tip-card]")?.textContent?.replace(/\s+/g, " ")).toContain("It goes on the card you saved most recently.");
  });

  it("V-569: a live day's hero says where today's prizes are; before the start it does not", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T18:00:00Z"));
    render(<MemoryRouter><EntrantHero enterUrl="https://example.com" /></MemoryRouter>);
    expect(document.querySelector("[data-testid='today-on-facebook']")?.textContent).toBe(sponsorPage.entrant.todayOnFacebook);
    expect(sponsorPage.entrant.todayOnFacebook).toBe("Today's prizes and sponsors are in today's post on our Facebook page.");
    cleanup();
    vi.setSystemTime(new Date("2026-11-20T18:00:00Z"));
    render(<MemoryRouter><EntrantHero enterUrl="https://example.com" /></MemoryRouter>);
    expect(document.querySelector("[data-testid='today-on-facebook']")).toBeNull();
  });

  it("V-597: the short version's fee point is two short labelled points, mirrored in Spanish", () => {
    const terms = src("src/pages/info/legal/TermsSection.tsx");
    const tldr = terms.slice(terms.indexOf("<TldrCard"), terms.indexOf("/>", terms.indexOf("<TldrCard")));
    expect(tldr.length).toBeGreaterThan(500);
    expect(tldr).toContain("`${POSTER_PAYS_SHORT}`,");
    expect(tldr).toContain('"Doing jobs: Louisiana Helpr keeps a service fee');
    expect(tldr).not.toContain("POSTER_PAYS_SENTENCE");
    const short = /POSTER_PAYS_SHORT =\s*POSTER_FEE_ON_DEFAULT_CENTS === 0\s*\?\s*"([^"]+)"/.exec(src("src/pages/info/legal/termsPosterPays.ts"))?.[1] ?? "";
    expect(short).toMatch(/^Hiring: /);
    expect(short).not.toMatch(/apart from|nothing on top/);
    for (const sentence of short.split(/(?<=\.) /)) expect(sentence.split(/\s+/).length, sentence).toBeLessThanOrEqual(30);
    const es = src("src/pages/info/legal/TermsSummaryEs.tsx");
    expect(es).toContain('"Contratar: publicar un trabajo no tiene cargo por trabajo.');
    expect(es).toContain('"Hacer trabajos: Louisiana Helpr se queda con una tarifa de servicio');
  });
});
