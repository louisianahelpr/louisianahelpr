/**
 * Fix queue 12-03, packet Q1-19 (mixed small items). One test per finding, each named by its id.
 *   FTU-0662  gift card claim: the email, the login notice and the gift tab say which email address the claim needs
 *             (the edge refusal's code is in src/test/fixQueue1203/q1-19.edge.test.ts).
 *   FTU-0560  a direct job offer's email button names the offer (the SQL email list is JOB-169, Q1-13; re-checked here).
 *   V-008     the Terms, Privacy and Rules panels no longer fade in from opacity 0.
 *   V-123     the card face's town, day and time come first: the category takes only what is left and drops out
 *             whole when even "Fu…" does not fit, so the time is never clipped and "Baton Rouge" stays whole on a 375
 *             phone (owner 11-27: the row stays one line). jsdom has no layout, so these checks pin the structure;
 *             the widths were measured in headless Chrome (packet Q1-19 report: before 81 of 84 town cases cut,
 *             all 12 "Baton Rouge" ones; after 0 "Baton Rouge", 3 of 84 left, "Denham Springs" alone too long).
 *   FTU-0237  the Applicants panel is a history step: Back closes it, the job page's link returns there, and the
 *             profile links are router links (no full reload that lost the panel).
 *   FTU-1729  is in src/test/fixQueue1203/q1-19-tracking.test.tsx (the real JobTracking beside the face).
 *   FTU-0513  is in src/test/fixQueue1203/q1-19-tracking.test.tsx (the real JobTracking).
 *   V-438     is in src/test/fixQueue1203/q1-19-shops.test.tsx (the phone's Shops tabs row).
 *
 * @mutate supabase/functions/_shared/email-templates/gift-card.tsx |           ? `New to Louisiana Helpr? Create your account with this email address (${recipientEmail}), then open this link again to add your gift card. If you didn't expect this, you can ignore it.` |           ? `New to Louisiana Helpr? The link will help you create an account and add the gift card automatically. If you didn't expect this, you can ignore it.`
 * @mutate supabase/functions/_shared/giftCardEmail.ts |       recipientEmail: opts.recipientEmail,\n |
 * @mutate src/pages/auth/loginNotice.ts | Choose Create account and use the email address the gift was sent to. The credit | Choose Create account and the credit
 * @mutate src/pages/profile/giftCards/useGiftClaimAndReturn.ts |           if ((await functionErrorBody(error))?.code === "gift_email_mismatch") setWrongEmail(true); |
 * @mutate src/pages/profile/GiftCard.tsx |         {wrongEmail && !claiming && <GiftWrongEmailCard myEmail={user?.email ?? ""} />}\n |
 * @mutate supabase/functions/_shared/email-templates/notificationAction.ts |   "You got a direct job offer!": "See the offer",\n |
 * @mutate src/pages/info/legal/LegalPanels.tsx |         <div key="terms-panel"> |         <div key="terms-panel" className="motion-safe:animate-[fade-in_350ms_cubic-bezier(0.22,1,0.36,1)_both]">
 * @mutate src/components/policy/CollapsedPolicy.tsx | pt-2 text-ds-13 text-foreground space-y-1.5 | pt-2 text-ds-13 text-muted-foreground space-y-1.5
 * @mutate src/components/policy/CollapsedPolicy.tsx | px-3 pt-2 pb-3 text-ds-13 text-foreground space-y-1.5 | px-3 pt-2 pb-3 text-ds-13 text-muted-foreground space-y-1.5
 * @mutate src/components/job/JobFaceMeta.tsx | className="order-2 flex min-w-[2.25rem] | className="flex min-w-[2.25rem]
 * @mutate src/components/job/JobFaceMeta.tsx | flex max-h-[1lh] flex-row-reverse | flex flex-row-reverse
 * @mutate src/components/job/JobFaceMeta.tsx | tinted className="mr-2.5" /> | tinted className="mr-2.5 min-w-[2.75rem]" />
 * @mutate src/components/job/JobFaceMeta.tsx | job-meta-row flex flex-nowrap items-center order-1 | job-meta-row flex flex-nowrap items-center
 * @mutate src/index.css | html.senior-mode [data-job-face-meta] {\n  max-height: none; | html.senior-mode [data-job-face-meta] {
 * @mutate src/index.css | @supports not (max-height: 1lh) { | @supports not (max-height: 1.5em) {
 * @mutate src/index.css |     max-height: 1.45em;\n | 
 * @mutate src/components/job-card/useManageDeepLink.ts |       else setParams(next, { state: { ...prev, [PANEL_BACK]: "tap" }, preventScrollReset: true }); |       else setParams(next, { replace: true, preventScrollReset: true });
 * @mutate src/components/job-card/useManageDeepLink.ts |       if (openJobId && was.url === openJobId && was.url !== inUrl) closeRef.current?.(null); |
 * @mutate src/components/job-card/useManageDeepLink.ts |     if (fromLink) panelOpenedByLink = target; |
 * @mutate src/pages/posts/postedJobs/applicantsPanel/ApplicantAvatarLink.tsx |       to={memberProfilePath(helperId)} |       href={memberProfilePath(helperId)}
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useState } from "react";
import { applicantsLinkJobId, useApplicantsPanelInUrl, useReviewApplicantsDeepLink } from "@/components/job-card/useManageDeepLink";
import { ApplicantAvatarLink } from "@/pages/posts/postedJobs/applicantsPanel/ApplicantAvatarLink";
import { memberProfilePath } from "@/lib/profileLink/memberProfilePath";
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
    // PRO-17 (12-27): signing up alone adds nothing; the link does, so the footer says to open it again.
    expect(tpl).toContain("Create your account with this email address (${recipientEmail}), then open this link again to add your gift card.");
    expect(tpl).not.toContain("is added automatically");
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
    expect(notificationActionLabel("/jobs/abc", "Job starts soon")).toBe("See the job"); // FTU-0574: "New application" is "See who applied" now
    // The SQL half (JOB-169, Q1-13): the newest jobs_notice_email_type sends the direct offer under Job offers.
    const def = effectiveDefs("supabase/migrations").get("jobs_notice_email_type");
    expect(def?.stmt).toBeTruthy();
    expect(blankSqlComments(def?.stmt ?? "")).toMatch(/WHEN p_type = 'new_offers' AND p_title IN \('You got a direct job offer!', 'New job offer'\) THEN 'new_offers'/);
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

describe("V-123: the card face's time is never clipped, and the town wins over the category", () => {
  function faceRow(town: string | null, category: string | null = "furniture_assembly") {
    const { meta } = jobFaceRow({ category, date_needed: "2037-12-16", start_time: "10:00:00", status: "accepted" }, town);
    const { container } = render(<MemoryRouter>{meta}</MemoryRouter>);
    return container.querySelector("[data-job-face-meta]") as HTMLElement;
  }
  const cls = (el: Element | null) => (el as HTMLElement).className.split(/\s+/);

  it("V-123 the row is one line tall and hides what wraps, and the town, day and time share a box that never wraps", () => {
    const row = faceRow("Baton Rouge");
    // Owner 11-27: one line. The row may wrap only so the category can drop out of sight; it is one line tall and clips.
    expect(cls(row)).toEqual(expect.arrayContaining(["flex", "flex-wrap", "max-h-[1lh]", "overflow-hidden", "flex-row-reverse", "justify-end"]));
    const where = row.querySelector("[data-meta-where]") as HTMLElement;
    expect(cls(where)).toEqual(expect.arrayContaining(["flex-nowrap", "order-1", "min-w-0"]));
    // The day and time never give; the town gives only when it alone is too long (floored, full name kept as its title).
    for (const sel of ["[data-meta-day]", "[data-meta-time]"]) expect(cls(where.querySelector(sel))).toContain("shrink-0");
    const place = where.querySelector("[data-meta-place]") as HTMLElement;
    expect(place.textContent).toBe("Baton Rouge");
    expect(cls(place)).toContain("min-w-[3.25rem]");
    expect(cls(place)).not.toContain("shrink-0");
    expect(place.querySelector("[title]")?.getAttribute("title")).toBe("Baton Rouge");
    expect(where.querySelector("[data-meta-time]")?.textContent).toBe("10 AM");
    expect(where.querySelector("[data-meta-day]")?.textContent).toBe("Wed 12/16");
  });

  it("V-123 the category takes what is left: it truncates, and below about three letters it wraps away whole", () => {
    const row = faceRow("Baton Rouge");
    const cat = row.querySelector(":scope > [data-meta-cat]") as HTMLElement;
    expect(cat).not.toBeNull();
    // Last in flex order, so it is the part that wraps to the hidden second line; flex-row-reverse draws it first.
    expect(cls(cat)).toEqual(expect.arrayContaining(["order-2", "min-w-[2.25rem]", "basis-[2.25rem]", "grow", "max-w-max", "overflow-hidden"]));
    // No floor on the label itself (the old 44px floor is what cut the town), and it still truncates.
    const tab = cat.querySelector(".job-cat-label") as HTMLElement;
    expect(tab.className).not.toMatch(/min-w-\[/);
    expect(tab.querySelector(".truncate")?.textContent).toBe("Furniture assembly");
    // The DOM keeps town, day, time, then the category: a category that wraps away leaves the rest one unbroken run, so
    // the face link's name still holds the visible words (WCAG 2.5.3, axe on /jobs at 320, 12-11).
    const order = [...row.querySelectorAll("[data-meta-cat], [data-meta-place], [data-meta-day], [data-meta-time]")].map(
      (el) => [...el.attributes].find((a) => a.name.startsWith("data-meta-"))?.name,
    );
    expect(order).toEqual(["data-meta-place", "data-meta-day", "data-meta-time", "data-meta-cat"]);
    // The 10px space after the category lives inside its clipped box, so a hidden category leaves no space behind.
    expect(cls(tab)).toContain("mr-2.5");
    expect(cls(row)).not.toContain("gap-x-2.5");
    expect(cls(row.querySelector("[data-meta-place]"))).not.toContain("ml-2.5");
    expect(cls(row.querySelector("[data-meta-day]"))).toContain("ml-2.5");
  });

  it("V-123 with no category there is no empty box, and with no town the day gets no leading space", () => {
    expect(faceRow("Baton Rouge", null).querySelector("[data-meta-cat]")).toBeNull();
    const row = faceRow(null, null);
    expect(cls(row.querySelector("[data-meta-day]"))).not.toContain("ml-2.5");
    expect(cls(row.querySelector("[data-meta-time]"))).toContain("ml-2.5");
  });

  it("V-123 Senior text: the row wraps like the other details rows, nothing hidden, the category back in front", () => {
    const css = readFileSync(resolve(ROOT, "src/index.css"), "utf8");
    const rule = /html\.senior-mode \[data-job-face-meta\] \{([^}]*)\}/.exec(css);
    expect(rule, "senior rule for the face row").not.toBeNull();
    expect(rule![1]).toMatch(/max-height: none;/);
    expect(rule![1]).toMatch(/flex-direction: row;/);
    expect(rule![1]).toMatch(/justify-content: flex-start;/);
    expect(css).toMatch(/html\.senior-mode \[data-job-face-meta\] > \[data-meta-cat\] \{ order: 0; \}\s*html\.senior-mode \[data-job-face-meta\] > \[data-meta-where\] \{ order: 1; \}/);
  });

  it("V-123 iOS 15 to 16.3 (no lh unit) still clip the row to one line", () => {
    const css = blankComments(readFileSync(resolve(ROOT, "src/index.css"), "utf8"));
    // The app's IPHONEOS_DEPLOYMENT_TARGET is 15.0; WebKit drops max-height: 1lh before 16.4, so the row needs a fallback.
    const block = /@supports not \(max-height: 1lh\) \{\s*\[data-job-face-meta\] \{([^}]*)\}\s*\}/.exec(css);
    expect(block, "the no-lh fallback for the face row").not.toBeNull();
    // Its callers (MineJobFace, DealCard) use text-ds-12, line-height 1.45: the fallback pins that and clips at 1.45em.
    expect(block![1]).toMatch(/line-height: 1\.45;/);
    expect(block![1]).toMatch(/max-height: 1\.45em;/);
    for (const f of ["src/components/job-card/MineJobFace.tsx", "src/components/messages/chatView/DealCard.tsx"]) {
      expect(read(f), f).toMatch(/text-ds-12[^"]*" data-(?:mine-face|deal)-meta=""/);
    }
    expect(readFileSync(resolve(ROOT, "tailwind.config.ts"), "utf8")).toMatch(/"ds-12": \["11px", \{ lineHeight: "1\.45"/);
  });
});

describe("FTU-0237: the Applicants panel is a page in the history", () => {
  type J = { id: string };
  const JOBS: J[] = [{ id: "j1" }];
  /** Posted's two pieces of the panel: the deep link that opens it and the URL hook, with a tap, Back and the arrow. */
  function Posted() {
    const [params] = useSearchParams();
    const [selected, setSelected] = useState<J | null>(null);
    useReviewApplicantsDeepLink(applicantsLinkJobId(params, "posted"), JOBS, ((j: J) => setSelected(j)) as never, () => true);
    const arrow = useApplicantsPanelInUrl(selected?.id ?? null, setSelected);
    const navigate = useNavigate();
    const loc = useLocation();
    return (
      <>
        <p data-testid="where">{loc.pathname + loc.search}</p>
        <p data-testid="panel">{selected ? `open ${selected.id}` : "closed"}</p>
        <button onClick={() => setSelected(JOBS[0])}>tap Review</button>
        <button onClick={() => navigate(-1)}>phone Back</button>
        <button onClick={arrow}>panel back arrow</button>
      </>
    );
  }
  function JobPage() {
    const loc = useLocation();
    return <p data-testid="where">{loc.pathname}</p>;
  }
  const where = () => screen.getByTestId("where").textContent;
  const panel = () => screen.getByTestId("panel").textContent;
  const at = (entries: string[]) => (
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      <Routes>
        <Route path="/jobs" element={<Posted />} />
        <Route path="/jobs/:id" element={<JobPage />} />
      </Routes>
    </MemoryRouter>
  );

  it("FTU-0237 the phone's Back closes a panel opened by a tap, and stays on the Posted list", async () => {
    render(at(["/home", "/jobs?tab=posted"]));
    fireEvent.click(screen.getByText("tap Review"));
    await waitFor(() => expect(where()).toBe("/jobs?tab=posted&panel=j1"));
    expect(panel()).toBe("open j1");
    fireEvent.click(screen.getByText("phone Back"));
    await waitFor(() => expect(panel()).toBe("closed"));
    expect(where()).toBe("/jobs?tab=posted"); // Back closed the panel; it did not leave Jobs
  });

  it("FTU-0237 the panel's back arrow takes the same step off, so a second Back does not reopen it", async () => {
    render(at(["/home", "/jobs?tab=posted"]));
    fireEvent.click(screen.getByText("tap Review"));
    await waitFor(() => expect(where()).toBe("/jobs?tab=posted&panel=j1"));
    fireEvent.click(screen.getByText("panel back arrow"));
    await waitFor(() => expect(panel()).toBe("closed"));
    expect(where()).toBe("/jobs?tab=posted");
    // The step came off history: the next Back leaves the list for the page before it, not a copy of the list.
    // Wait on the panel that IS on screen leaving (a positive wait, waitForEmptyIsVacuous), then assert it is gone.
    const shownPanel = screen.getByTestId("panel");
    fireEvent.click(screen.getByText("phone Back"));
    await waitFor(() => expect(shownPanel.isConnected).toBe(false));
    expect(screen.queryByTestId("panel")).toBeNull();
  });

  it("FTU-0237 opened from the job page's \"See applicants\", the back arrow returns to that job page", async () => {
    render(at(["/jobs/j1", "/jobs?tab=posted&highlight=j1&applicants=1"]));
    await waitFor(() => expect(panel()).toBe("open j1"));
    await waitFor(() => expect(where()).toContain("panel=j1"));
    fireEvent.click(screen.getByText("panel back arrow"));
    await waitFor(() => expect(where()).toBe("/jobs/j1"));
  });

  it("FTU-0237 a cold-opened link (nothing behind it) just closes the panel onto the list", async () => {
    render(at(["/jobs?tab=posted&highlight=j1&applicants=1"]));
    await waitFor(() => expect(panel()).toBe("open j1"));
    fireEvent.click(screen.getByText("panel back arrow"));
    await waitFor(() => expect(panel()).toBe("closed"));
    expect(where()).not.toContain("panel=");
  });

  it("FTU-0237 the applicant's photo and name are router links (no reload), in the card and the desktop table", () => {
    function Where() {
      const loc = useLocation();
      return <p data-testid="where">{loc.pathname}</p>;
    }
    render(
      <MemoryRouter initialEntries={["/jobs?tab=posted"]}>
        <ApplicantAvatarLink helperId="h1" avatarUrl={null} helperName="Yusef H." initials="YH" haloColor={null} />
        <Where />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("link", { name: "View Yusef H.'s profile" }));
    expect(where()).toBe(memberProfilePath("h1"));
    for (const f of ["src/pages/posts/postedJobs/ApplicantsPanel.tsx", "src/pages/posts/postedJobs/applicantsPanel/ApplicantsDesktopTable.tsx", "src/pages/posts/postedJobs/applicantsPanel/ApplicantAvatarLink.tsx"]) {
      const src = read(f);
      expect(src, f).toContain("to={memberProfilePath(");
      expect(src, f).not.toContain("href={memberProfilePath(");
    }
  });
});
