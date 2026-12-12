/**
 * Declutter first-time-user audit 2026-12-11 (/Users/lexilombas/.lh-shots/ftu-declutter-1211/findings.md), lane L12:
 * account, reviews, referral and deletion polish. One describe per finding id. Red before: origin/train/ftux-1203
 * 32b6d52073, measured by running this file with the source files put back to that tree.
 * SQL halves run in PGlite: src/test/pglite/ftud362ReferralWords.pglite.mjs (FTUD-362/363 notices) and
 * src/test/pglite/ftud280DeclutterReviewTagsReply.pglite.mjs (FTUD-280 tags, FTUD-281 one-time reply).
 * FTUD-364 is src/test/ftudL12BoughtWhatNextReferral.test.tsx.
 *
 * @mutate src/lib/i18n/enAccount.ts |   "acct.goneName": FORMER_MEMBER_LABEL, |   "acct.goneName": "A deleted account",
 * @mutate src/components/profile/DeleteAccountDialog.tsx |   if (checkClear) return ["deleteAccount.nothingOpen", "deleteAccount.whatMembership"]; |   if (false) return ["deleteAccount.nothingOpen", "deleteAccount.whatMembership"];
 * @mutate src/components/profile/DeleteAccountDialog.tsx |   if (refused) return ["deleteAccount.whatMembership"]; |   if (false) return ["deleteAccount.whatMembership"];
 * @mutate src/hooks/useDeleteAccount.ts |       if (!res?.error) { setCheckClear(true); return; } |       if (!res?.error) return;
 * @mutate src/lib/i18n/enScreens.ts |   "deleteAccount.erasedCredit": "Any referral bonus you haven't cashed out", |   "deleteAccount.erasedCredit": "Any referral credit you haven't spent",
 * @mutate src/lib/i18n/enSettings.ts |   "settings.referralsSub": "Invite friends and earn $5 cash", |   "settings.referralsSub": "Invite friends and earn credits",
 * @mutate src/hooks/useDataExport.ts |       const file = { read_me: exportReadMe(payload), ...payload }; |       const file = { ...payload };
 * @mutate src/components/profile/profileEditForm/TrustMarksCard.tsx |     .filter((r) => r.key !== "creds" \|\| jobWorker); |     .filter(() => true);
 * @mutate src/components/profile/profileEditForm/TrustMarksCard.tsx |   if ((profile.skills ?? "").split(",").some((s) => s.trim())) return true; |   if ((profile.skills ?? "").split(",").some((s) => s.trim())) return false;
 * @mutate src/components/profile/reviewsTab/reviewsAboutYou.tsx |             <DeclutterReviewReply reviewId={row.declutterReviewId} initial={row.responseText ?? null} /> |             {null}
 * @mutate src/components/profile/reviewsTab/reviewsAboutYou.tsx |         responseText: r.response_text ?? null, |         responseText: null,
 * @mutate src/components/declutter/DeclutterProfileSection.tsx |               {r.response_text?.trim() ? ( |               {false ? (
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const rpc = vi.fn();
const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...a), functions: { invoke: (...a: unknown[]) => invoke(...a) } },
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "9a0b9a0c-0000-4000-8000-000000000001" }, isReady: true }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/hooks/useIdentityCheckOn", () => ({ useIdentityCheckOn: () => true, useIdentityCheckStatus: () => ({ on: true, settled: true }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { FORMER_MEMBER_LABEL } from "@/lib/deletedPerson";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enScreens } from "@/lib/i18n/enScreens";
import { enSettings } from "@/lib/i18n/enSettings";
import { es } from "@/lib/i18n/es";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { exportReadMe } from "@/lib/dataExportSummary";
import type { Profile } from "@/components/profile/profileEditForm/types";

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (path = "/somewhere") => ({ children }: { children: ReactNode }) => (
  <MemoryRouter initialEntries={[path]}><QueryClientProvider client={client()}>{children}</QueryClientProvider></MemoryRouter>
);
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

beforeEach(() => { rpc.mockReset(); invoke.mockReset(); });

describe("FTUD-366: a deleted member is 'Former member' in Blocked people", () => {
  it("one label, the shared one, in both languages", () => {
    expect(enAccount["acct.goneName"]).toBe(FORMER_MEMBER_LABEL);
    expect(FORMER_MEMBER_LABEL).toBe("Former member");
    expect(esAccount["acct.goneName"]).toBe("Exmiembro");
  });
});

describe("FTUD-367: the delete dialog opens with what is true for this member", () => {
  const props = {
    open: true, onOpenChange: vi.fn(), deleteStep: 1 as const, setDeleteStep: vi.fn(), deleteConfirmText: "",
    setDeleteConfirmText: vi.fn(), deletingAccount: false, onDelete: vi.fn(), accountDeleted: false, onAcknowledgeDeleted: vi.fn(),
  };
  const RULE = "Open work finishes first.";
  const CLEAR = "Nothing is open, so you can delete now.";

  it("a clear check says so in one line, with no 40-word rule", async () => {
    const { DeleteAccountDialog } = await import("@/components/profile/DeleteAccountDialog");
    render(<DeleteAccountDialog {...props} checkClear />, { wrapper: wrap() });
    expect(text()).toContain(CLEAR);
    expect(text()).not.toContain(RULE);
  });

  it("a refusal names the one reason and drops the rule; still checking keeps the rule", async () => {
    const { DeleteAccountDialog } = await import("@/components/profile/DeleteAccountDialog");
    const { rerender } = render(<DeleteAccountDialog {...props} refusal={{ code: "declutter", side: null, message: "x" }} />, { wrapper: wrap() });
    expect(text()).toContain("You have a Declutter sale or delivery still in progress.");
    expect(text()).not.toContain(RULE);
    expect(text()).not.toContain(CLEAR);
    rerender(<DeleteAccountDialog {...props} />);
    expect(text()).toContain(RULE);
    expect(text()).not.toContain(CLEAR);
  });

  it("the hook reports the check clear only once it answered with no refusal", async () => {
    let answer: (v: unknown) => void = () => {};
    invoke.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const { useDeleteAccount } = await import("@/hooks/useDeleteAccount");
    const { result } = renderHook(() => useDeleteAccount(), { wrapper: wrap() });
    act(() => { result.current.requestDelete(); });
    expect(result.current.dialogProps.checkClear).toBe(false);
    await act(async () => { answer({ data: { ok: true }, error: null }); });
    await waitFor(() => expect(result.current.dialogProps.checkClear).toBe(true));
    expect(invoke).toHaveBeenCalledWith("delete-own-account", { body: { check: true } });
  });

  it("Spanish has the short line", () => {
    expect(es["deleteAccount.nothingOpen" as keyof typeof es]).toBe("No tiene nada abierto, así que puede borrarla ahora.");
    expect(enScreens["deleteAccount.nothingOpen"]).toBe(CLEAR);
  });
});

describe("FTUD-363: the referral $5 is cash, not store credit", () => {
  it("delete dialog, Settings and Money say cashed out / $5 cash, in both languages", () => {
    expect(enScreens["deleteAccount.erasedCredit"]).toBe("Any referral bonus you haven't cashed out");
    expect(es["deleteAccount.erasedCredit"]).toBe("Cualquier bono de referido que no haya cobrado");
    expect(enSettings["settings.referralsSub"]).toBe("Invite friends and earn $5 cash");
    expect(es["settings.referralsSub" as keyof typeof es]).toBe("Invite a sus amigos y gane $5 en efectivo");
    expect(enMoneyPages["mny.referralsSub"]).not.toMatch(/credit/i);
    expect(esMoneyPages["mny.referralsSub"]).not.toMatch(/crédito/i);
  });
});

describe("FTUD-362: the referral rule says when a sale or purchase counts", () => {
  it("picked up or delivered, and free items don't count, in both languages", () => {
    expect(enAccount["ref.ruleC"]).toContain("A sale or purchase counts once the item is picked up or delivered, and free items don't count.");
    expect(esAccount["ref.ruleC"]).toContain("Una venta o compra cuenta cuando el artículo se recoge o se entrega, y los artículos gratis no cuentan.");
    expect(enAccount["ref.step3b"]).toBe("When you have both finished a job, or a sale or purchase that was picked up or delivered, you each get $5. Free items don't count.");
    expect(esAccount["ref.step3b"]).toContain("Los artículos gratis no cuentan.");
  });

  it("the server's notices are in Spanish too", async () => {
    const { noticeInSpanish } = await import("@/lib/i18n/noticeEs");
    expect(noticeInSpanish("Referral bonus earned!")).toBe("¡Ganó su bono de referido!");
    expect(noticeInSpanish("You and the friend you invited have both finished a job or a Declutter sale or purchase that was picked up or delivered, so you each earned $5 cash!"))
      .toBe("Usted y el amigo que invitó ya terminaron un trabajo o una venta o compra en Declutter que se recogió o se entregó, así que cada uno ganó $5 en efectivo.");
  });
});

describe("FTUD-365: the data export opens with a readable summary", () => {
  it("read_me first: what the file is, the day, and each section with its count", () => {
    const payload = { exported_at: "2026-12-11T18:00:00Z", user_id: "u1", email: "a@b.c", profile: { x: 1 }, jobs: [1, 2, 3], reviews: [], saved_jobs: [1], declutter_orders: null };
    const me = exportReadMe(payload);
    expect(me.about).toMatch(/^This file is a copy of what your Louisiana Helpr account holds\./);
    expect(me.made_on).toBe("December 11, 2026");
    expect(me.account_email).toBe("a@b.c");
    expect(me.what_is_inside).toEqual({ profile: "included", jobs: "3 records", reviews: "none", saved_jobs: "1 record", declutter_orders: "none" });
  });

  it("the downloaded file starts with read_me, then the payload as sent", async () => {
    const saved: Blob[] = [];
    vi.doMock("@/lib/fileExport", () => ({ saveOrShareFile: async ({ blob }: { blob: Blob }) => { saved.push(blob); return true; } }));
    vi.resetModules();
    const { useDataExport } = await import("@/hooks/useDataExport");
    invoke.mockResolvedValueOnce({ data: { exported_at: "2026-12-11T18:00:00Z", user_id: "u1", email: "a@b.c", jobs: [1] }, error: null });
    const { result } = renderHook(() => useDataExport("u1"));
    await act(async () => { await result.current.startExport(); });
    expect(saved).toHaveLength(1);
    const json = JSON.parse(await saved[0].text());
    expect(Object.keys(json)[0]).toBe("read_me");
    expect(json.read_me.what_is_inside).toEqual({ jobs: "1 record" });
    expect(json.jobs).toEqual([1]);
    vi.doUnmock("@/lib/fileExport");
  });
});

describe("FTUD-279: no license or ID badge talk for a Declutter-only seller", () => {
  const P = (o: Partial<Profile>) => ({ user_id: "u-1", avatar_url: null, idv_status: null, stripe_payouts_enabled: false, skills: null, is_licensed: false, is_insured: false, license_status: "none", insurance_status: "none", ...o }) as unknown as Profile;

  it("a member with no skills and no license or insurance reads what buyers see, and no Licensed / Insured row", async () => {
    const { TrustMarksCard } = await import("@/components/profile/profileEditForm/TrustMarksCard");
    render(<TrustMarksCard profile={P({})} phone="" />, { wrapper: wrap("/profile?tab=profile") });
    expect(text()).toContain("Your name, photo and reviews are what buyers see.");
    expect(text()).not.toContain("license or insurance shows as a badge");
    expect(text()).not.toContain("Licensed / Insured");
  });

  it("a member who works jobs keeps the badge line and the row", async () => {
    const { TrustMarksCard } = await import("@/components/profile/profileEditForm/TrustMarksCard");
    render(<TrustMarksCard profile={P({ skills: "Yard work" })} phone="" />, { wrapper: wrap("/profile?tab=profile") });
    expect(text()).toContain("A checked ID, license or insurance shows as a badge on your profile");
    expect(text()).toContain("Licensed / Insured");
  });

  it("Spanish", () => {
    expect(esAccount["pef.trustSellerOnly"]).toBe("Su nombre, su foto y sus reseñas son lo que ven los compradores.");
  });
});

describe("FTUD-280: Declutter review tags a seller gives a buyer", () => {
  it("Picked up as planned and Clear messages replace Paid fast; old tags still read", async () => {
    const { REVIEW_TAGS, reviewTagLabel } = await import("@/lib/declutter/reviewTags");
    expect(REVIEW_TAGS.seller.map(([t]) => t)).toEqual(["picked_up_as_planned", "clear_messages", "friendly", "easy_to_deal"]);
    expect(reviewTagLabel("picked_up_as_planned")).toBe("Picked up as planned");
    expect(reviewTagLabel("clear_messages")).toBe("Clear messages");
    expect(reviewTagLabel("paid_fast")).toBe("Paid fast");
    const { esDeclReview } = await import("@/lib/i18n/esDeclReview");
    expect(esDeclReview["dcr.tag.picked_up_as_planned"]).toBe("Recogió como quedamos");
    expect(esDeclReview["dcr.tag.clear_messages"]).toBe("Mensajes claros");
  });
});

describe("FTUD-281: one public reply to a Declutter review", () => {
  const row = (responseText: string | null) => ({
    key: "declutter-r1", side: "seller" as const, rating: 2, text: "Late", createdAt: "2026-12-01T10:00:00Z", name: "A buyer",
    relation: "bought from you", about: null, tags: [], declutterReviewId: "r1", responseText,
  });

  it("Reply sends declutter_reply_to_review once, then shows the reply with no way to change it", async () => {
    const { AboutYouRowCard } = await import("@/components/profile/reviewsTab/reviewsAboutYou");
    rpc.mockResolvedValueOnce({ data: null, error: null });
    render(<AboutYouRowCard row={row(null)} />, { wrapper: wrap() });
    fireEvent.click(document.querySelector('[data-review-reply-button="declutter"]') as HTMLElement);
    expect(text()).toContain("You can reply once, in public.");
    fireEvent.change(screen.getByRole("textbox", { name: "Write a public reply" }), { target: { value: " It rained that day. " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(document.querySelector('[data-review-reply="declutter"]')?.textContent).toContain("It rained that day."));
    expect(rpc).toHaveBeenCalledWith("declutter_reply_to_review", { p_review_id: "r1", p_reply: "It rained that day." });
    expect(document.querySelector('[data-review-reply-button="declutter"]')).toBeNull();
  });

  it("a review already answered shows the reply and no Reply button", async () => {
    const { AboutYouRowCard, aboutYouRows } = await import("@/components/profile/reviewsTab/reviewsAboutYou");
    const rows = aboutYouRows([], [{ id: "r1", reviewer_side: "buyer", stars: 2, comment: "Late", created_at: "2026-12-01T10:00:00Z", tags: [], response_text: "Sorry" }]);
    expect(rows[0].responseText).toBe("Sorry");
    render(<AboutYouRowCard row={rows[0]} />, { wrapper: wrap() });
    expect(document.querySelector('[data-review-reply="declutter"]')?.textContent).toContain("Sorry");
    expect(document.querySelector('[data-review-reply-button="declutter"]')).toBeNull();
  });

  it("the reply shows under the review on the public profile", async () => {
    rpc.mockImplementation(async (name: string) => name === "declutter_visible_reviews"
      ? { data: [{ id: "r1", reviewer_side: "buyer", stars: 2, comment: "Late", created_at: "2026-12-01T10:00:00Z", tags: [], response_text: "Sorry about that" }], error: null }
      : { data: 3, error: null });
    vi.doMock("@/hooks/useFeature", async (orig) => ({ ...(await orig<typeof import("@/hooks/useFeature")>()), useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, failed: false }) }));
    vi.resetModules();
    const { DeclutterProfileSection } = await import("@/components/declutter/DeclutterProfileSection");
    render(<DeclutterProfileSection userId="u2" />, { wrapper: wrap("/u/someone") });
    await waitFor(() => expect(document.querySelector("[data-profile-review-reply]")?.textContent).toContain("Sorry about that"));
    vi.doUnmock("@/hooks/useFeature");
  });
});
