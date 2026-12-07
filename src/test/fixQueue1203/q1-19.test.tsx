/**
 * Fix queue 12-03, packet Q1-19 (mixed small items). One test per finding, each named by its id.
 *   FTU-0662  gift card claim: the email, the login notice and the gift tab say which email address the claim needs
 *             (the edge refusal's code is in src/test/fixQueue1203/q1-19.edge.test.ts).
 *   FTU-0560  a direct job offer's email button names the offer (the SQL email list is JOB-169, Q1-13; re-checked here).
 *   V-008     the Terms, Privacy and Rules panels no longer fade in from opacity 0.
 *   V-123     the card face's category gives way before the day and time, so the time is never clipped.
 *   FTU-0513  is in src/test/fixQueue1203/q1-19-tracking.test.tsx (the real JobTracking).
 *
 * @mutate supabase/functions/_shared/email-templates/gift-card.tsx |           ? `New to Louisiana Helpr? Create your account with this email address (${recipientEmail}) and the gift card is added automatically. If you didn't expect this, you can ignore it.` |           ? `New to Louisiana Helpr? The link will help you create an account and add the gift card automatically. If you didn't expect this, you can ignore it.`
 * @mutate supabase/functions/_shared/giftCardEmail.ts |       recipientEmail: opts.recipientEmail,\n |
 * @mutate src/pages/auth/loginNotice.ts | Choose Create account and use the email address the gift was sent to. The credit | Choose Create account and the credit
 * @mutate src/pages/profile/giftCards/useGiftClaimAndReturn.ts |           if ((await functionErrorBody(error))?.code === "gift_email_mismatch") setWrongEmail(true); |
 * @mutate src/pages/profile/GiftCard.tsx |         {wrongEmail && !claiming && <GiftWrongEmailCard myEmail={user?.email ?? ""} />}\n |
 * @mutate supabase/functions/_shared/email-templates/notificationAction.ts |   "You got a direct job offer!": "See the offer",\n |
 * @mutate src/pages/info/legal/LegalPanels.tsx |         <div key="terms-panel"> |         <div key="terms-panel" className="motion-safe:animate-[fade-in_350ms_cubic-bezier(0.22,1,0.36,1)_both]">
 * @mutate src/components/policy/CollapsedPolicy.tsx | pt-2 text-ds-13 text-foreground space-y-1.5 | pt-2 text-ds-13 text-muted-foreground space-y-1.5
 * @mutate src/components/policy/CollapsedPolicy.tsx | px-3 pt-2 pb-3 text-ds-11 text-foreground space-y-1.5 | px-3 pt-2 pb-3 text-ds-11 text-muted-foreground space-y-1.5
 * @mutate src/components/job/JobFaceMeta.tsx | tinted className="shrink min-w-[2.75rem]" /> | tinted className="shrink-0" />
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { GIFT_CLAIM_NOTICE, loginNoticeInLang } from "@/pages/auth/loginNotice";
import { GiftWrongEmailCard } from "@/pages/profile/giftCards/WhatIsThis";
import { useGiftClaimAndReturn } from "@/pages/profile/giftCards/useGiftClaimAndReturn";
import { actionLabelInLanguage, notificationActionLabel } from "../../../supabase/functions/_shared/email-templates/notificationAction";
import { jobFaceRow } from "@/components/job/JobFaceMeta";
import { Tabs } from "@/components/ui/tabs";
import { LegalPanels } from "@/pages/info/legal/LegalPanels";
import { PolicyFullTextContext, PolicyRowItem, PolicySearchContext } from "@/components/policy/CollapsedPolicy";
import { FileText } from "lucide-react";

const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/pages/info/legal/TermsSection", () => ({ TermsContent: () => <p>Terms body</p> }));
vi.mock("@/pages/info/legal/CommunitySection", () => ({ CommunityContent: () => <p>Rules body</p> }));
vi.mock("@/pages/info/legal/PrivacySection", () => ({ PrivacyContent: () => <p>Privacy body</p> }));

const ROOT = resolve(__dirname, "../../..");
const read = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

afterEach(() => {
  cleanup();
  invoke.mockReset();
  toastMock.mockClear();
});

describe("FTU-0662: a gift card names the email address its claim needs", () => {
  it("FTU-0662 the gift email's footer names the recipient's address, and the sender passes it", () => {
    const tpl = read("supabase/functions/_shared/email-templates/gift-card.tsx");
    expect(tpl).toContain("Create your account with this email address (${recipientEmail}) and the gift card is added automatically.");
    // The old promise (any new account gets the credit) is gone.
    expect(tpl).not.toContain("The link will help you create an account");
    expect(tpl).toMatch(/recipientEmail\?: string \| null/);
    const sender = read("supabase/functions/_shared/giftCardEmail.ts");
    expect(sender).toMatch(/React\.createElement\(GiftCardEmail, \{[\s\S]*recipientEmail: opts\.recipientEmail,[\s\S]*\}\)/);
    expect(tpl).not.toContain("\u2014");
  });

  it("FTU-0662 the signed-out claim notice says to sign up with the address the gift was sent to, in English and Spanish", () => {
    expect(GIFT_CLAIM_NOTICE).toBe("Log in to claim your gift card. New to Helpr? Choose Create account and use the email address the gift was sent to. The credit is added once you’re in.");
    expect((enPublic as Record<string, string>)["ln.p.giftClaim"]).toBe(GIFT_CLAIM_NOTICE);
    expect((esPublic as Record<string, string>)["ln.p.giftClaim"]).toContain("use el correo al que se envió el regalo");
    // The notice still maps to its Spanish key (loginNoticeInLang reads the English text).
    expect(loginNoticeInLang(GIFT_CLAIM_NOTICE)).toBe(GIFT_CLAIM_NOTICE);
  });

  it("FTU-0662 a refusal for the wrong email leaves a card on the gift tab saying the two ways out", async () => {
    const body = { error: "This gift was sent to a different email address. Sign in with that email to claim it.", code: "gift_email_mismatch" };
    invoke.mockResolvedValue({ data: null, error: Object.assign(new Error("non-2xx"), { context: new Response(JSON.stringify(body), { status: 403 }) }) });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}><MemoryRouter initialEntries={["/profile?tab=gift_card"]}>{children}</MemoryRouter></QueryClientProvider>
    );
    const { result } = renderHook(() => useGiftClaimAndReturn({ authLoading: false, userId: "me" }), { wrapper: wrap });
    expect(result.current.wrongEmail).toBe(false);
    await act(async () => { await result.current.claimGift("tok"); });
    await waitFor(() => expect(result.current.wrongEmail).toBe(true));
    // The toast still fires with the server's sentence.
    expect(toastMock.error).toHaveBeenCalled();

    // Any other refusal leaves no card.
    invoke.mockResolvedValue({ data: null, error: Object.assign(new Error("non-2xx"), { context: new Response(JSON.stringify({ error: "This gift has expired." }), { status: 410 }) }) });
    await act(async () => { await result.current.claimGift("tok"); });
    expect(result.current.wrongEmail).toBe(false);

    render(<GiftWrongEmailCard myEmail="sam@example.com" />);
    expect(screen.getByText("This gift was sent to another email address. Log out and sign in with that address, or ask the sender to send it to sam@example.com.")).toBeTruthy();
    expect((enAccount as Record<string, string>)["gc.wrongEmail"]).toContain("{email}");
    expect((esAccount as Record<string, string>)["gc.wrongEmail"]).toContain("{email}");
    expect((esAccount as Record<string, string>)["gc.wrongEmailYours"]).toBe("su correo");
    // The gift tab mounts the card from the hook's flag.
    expect(read("src/pages/profile/GiftCard.tsx")).toContain('{wrongEmail && !claiming && <GiftWrongEmailCard myEmail={user?.email ?? ""} />}');
  });
});

describe("FTU-0560: a direct job offer's email says what to do", () => {
  it("FTU-0560 the offer email's button is 'See the offer' (Spanish 'Ver la oferta'), and the offer stays on the email list", () => {
    expect(notificationActionLabel("/jobs/abc", "You got a direct job offer!")).toBe("See the offer");
    expect(actionLabelInLanguage("See the offer", "es")).toBe("Ver la oferta");
    // Other job notices are unchanged.
    expect(notificationActionLabel("/jobs/abc", "New application")).toBe("See the job");
    // The SQL half (JOB-169, Q1-13): the newest jobs_notice_email_type sends the direct offer under Job offers.
    const def = effectiveDefs("supabase/migrations").get("jobs_notice_email_type");
    expect(def?.stmt).toBeTruthy();
    expect(blankSqlComments(def?.stmt ?? "")).toMatch(/WHEN p_type = 'new_offers' AND p_title IN \('You got a direct job offer!'\) THEN 'new_offers'/);
  });
});

describe("V-008: the legal text paints at full strength", () => {
  it("V-008 the Terms, Rules and Privacy panels carry no fade or opacity class", () => {
    for (const [tab, words] of [["terms", "Terms body"], ["community", "Rules body"], ["privacy", "Privacy body"]] as const) {
      const { unmount } = render(<Tabs value={tab}><LegalPanels /></Tabs>);
      let el: HTMLElement | null = screen.getByText(words);
      let walked = 0;
      while (el && el !== document.body) {
        expect(el.getAttribute("class") ?? "", tab).not.toMatch(/animate-|opacity-|fade/);
        walked += 1;
        el = el.parentElement;
      }
      // Floor: the walk reached the tab panel itself.
      expect(walked).toBeGreaterThan(2);
      expect(document.querySelectorAll('[role="tabpanel"]').length).toBeGreaterThan(0);
      unmount();
    }
  });
});

describe("V-008: the legal body text is the normal dark text colour", () => {
  const row = <PolicyRowItem icon={FileText} title="Refunds" body={<p>Refund body words</p>} />;
  it("V-008 the full-text row body (Legal page, profile Legal tab) is text-foreground, not muted grey", () => {
    render(<PolicyFullTextContext.Provider value={true}>{row}</PolicyFullTextContext.Provider>);
    const body = screen.getByText("Refund body words").closest("[data-policy-row-body]") as HTMLElement;
    expect(body).not.toBeNull();
    expect(body.className.split(/\s+/)).toContain("text-foreground");
    expect(body.className).not.toMatch(/text-muted-foreground|opacity-/);
  });
  it("V-008 the expanded collapsible row body is text-foreground, not muted grey", () => {
    // A search query forces the matching row open, so its body is in the DOM.
    render(<PolicySearchContext.Provider value="refund">{row}</PolicySearchContext.Provider>);
    const body = document.querySelector("[data-policy-row-body]") as HTMLElement;
    expect(body).not.toBeNull();
    expect(body.textContent).toContain("body words");
    expect(body.className.split(/\s+/)).toContain("text-foreground");
    expect(body.className).not.toMatch(/text-muted-foreground|opacity-/);
  });
});

describe("V-123: the card face's time is never clipped", () => {
  it("V-123 the category is the part that gives (it truncates, floored), while the day and time stay whole", () => {
    const { meta } = jobFaceRow(
      { category: "furniture_assembly", date_needed: "2037-11-27", start_time: "11:00:00", status: "accepted" },
      "Baton Rouge",
    );
    const { container } = render(<MemoryRouter>{meta}</MemoryRouter>);
    const row = container.querySelector("[data-job-face-meta]") as HTMLElement;
    expect(row.className).toContain("flex-nowrap"); // owner 11-27: one line
    const cat = row.querySelector(".job-cat-label") as HTMLElement;
    expect(cat).not.toBeNull();
    const catCls = cat.className.split(/\s+/);
    expect(catCls).not.toContain("shrink-0");
    expect(catCls).toEqual(expect.arrayContaining(["shrink", "min-w-0", "min-w-[2.75rem]"]));
    expect(cat.querySelector(".truncate")).not.toBeNull();
    const time = row.querySelector("[data-meta-time]") as HTMLElement;
    const day = row.querySelector("[data-meta-day]") as HTMLElement;
    expect(time.textContent).toBe("11 AM");
    expect(time.className).toContain("shrink-0");
    expect(day.className).toContain("shrink-0");
  });
});
