/**
 * Fix queue 1203, packet Q1-14 (Jobs: paying to post), client half. Edge half: q1-14.edge.test.ts.
 *
 * JOB-098: a gift the app already knows it can't use goes to create-payment as no gift (giftCardIdToSend).
 * JOB-046: a repost copies "Licensed only", the tax answer, photo proof, crew, urgent and repeat days; the extras
 *          fold opens when a repost fills it after mount.
 * JOB-047: a draft keeps the tax answer, pets, photo proof, repeat days, split-OK and the offer window, checks them on
 *          read, and names the direct offer's Helpr.
 * JOB-366: back from Stripe's tip page, the poster is told the tip went through and the card stops offering Tip.
 * JOB-049: back from Stripe's checkout page, the job's page is closed and Review says nothing was charged.
 * FTU-0141: a guest's kept post: /signup-pending says to come back to this browser, the confirm link carries
 *           ?resume=, and a browser without the post says where it is.
 *
 * @mutate src/pages/post-job/usePostJobGiftCard.ts |   return giftCardId && giftCard.usable ? giftCardId : null; |   return giftCardId;
 * @mutate src/pages/post-job/useJobFormEffects.ts |         setCredentialTier?.(extra.credentialTier); |
 * @mutate src/pages/post-job/useJobFormEffects.ts | materials_note, tax_kind`, (columns) => | materials_note`, (columns) =>
 * @mutate src/components/postjob/OptionalExtras.tsx |     if (filled) setOpen(true); |     if (filled) void 0;
 * @mutate src/pages/post-job/useJobFormEffects.ts | offerToHelperId, taxKind, selectedPetIds, requirePhotoProof, photoProofTouched, recurrenceDays, recurrenceWeeks, seriesSplitOk, offerResponseHours, priceMode, quoteWindowHours, photoCount, hasVideo }); | offerToHelperId });
 * @mutate src/pages/post-job/useJobEntry.ts |     if (extras.recurrenceDays \|\| !draft.isRecurring) setRecurrenceDays?.(extras.recurrenceDays ?? []); |
 * @mutate src/pages/post-job/draftExtras.ts |   const ok = days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6); |   const ok = days as number[];
 * @mutate src/components/job-card/useTipReturn.ts |     const mine = !!job && isJobPoster(job.customer_id, viewerId); |     const mine = !!job;
 * @mutate src/lib/tipActivityCache.ts | [jobId]: { ...meta, tipped: true, crewTips } | [jobId]: { ...meta, crewTips }
 * @mutate src/pages/post-job/checkoutCancelReturn.ts |     if (answer.paid === true) return "paid"; |
 * @mutate src/lib/signupResume.ts |   if (safe === CONFIRM_LINK_RESUME_PATHS.post) return "post"; |
 * @mutate src/pages/post-job/useJobEntry.ts | if (name && namingOffer.current === offerId) setOfferToHelperName(name); | if (name) setOfferToHelperName(name);
 * @mutate supabase/functions/_shared/confirmLink.ts |     return url.pathname === CONFIRM_LINK_PATH ? asResume(url.searchParams.get("resume")) : null; |     return null;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useSearchParams } from "react-router-dom";
import { FileText } from "lucide-react";

const h = vi.hoisted(() => ({
  rebookRow: null as Record<string, unknown> | null,
  selects: [] as string[],
  profiles: [] as Array<{ user_id: string; full_name: string }>,
  invoke: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => {
  const chain = () => {
    const q: Record<string, unknown> = {};
    q.eq = () => q;
    q.single = async () => ({ data: h.rebookRow, error: h.rebookRow ? null : { message: "none" } });
    q.maybeSingle = q.single;
    return q;
  };
  return {
    supabase: {
      from: () => ({ select: (cols: string) => { h.selects.push(cols); return chain(); } }),
      rpc: async (fn: string) => (fn === "get_safe_profiles" ? { data: h.profiles, error: null } : { data: null, error: null }),
      functions: { invoke: (...a: unknown[]) => h.invoke(...a) },
    },
  };
});
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: false }) }));
vi.mock("@/hooks/useJobAccessNote", () => ({ fetchJobAccessNote: async () => null }));
vi.mock("@/lib/checkDrift", () => ({ checkDrift: () => undefined }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/toastPolicy", () => ({ confirmConsequential: (...a: unknown[]) => h.confirm(...a) }));

import { giftCardIdToSend } from "@/pages/post-job/usePostJobGiftCard";
import { useJobFormEffects } from "@/pages/post-job/useJobFormEffects";
import { useJobEntry } from "@/pages/post-job/useJobEntry";
import { readDraftExtras } from "@/pages/post-job/draftExtras";
import { OptionalExtras } from "@/components/postjob/OptionalExtras";
import { useTipReturn } from "@/components/job-card/useTipReturn";
import { queryClient } from "@/lib/queryClient";
import { queryKeys } from "@/lib/queryKeys";
import { expireCancelledCheckout, readCheckoutCancelReturn } from "@/pages/post-job/checkoutCancelReturn";
import { rememberSignupRedirect } from "@/lib/jobIntent";
import { peekSignupResume } from "@/lib/signupResume";
import { getSignupConfirmRedirect } from "@/lib/authRedirects";
import { safeStorage } from "@/lib/safeStorage";
import type { JobDraft } from "@/hooks/useDraftJob";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import { enPostJob } from "@/lib/i18n/enPostJob";
import { enVerify } from "@/lib/i18n/enVerify";
import { es } from "@/lib/i18n/es";
import {
  confirmLinkResume, confirmLinkResumeFromRedirect, confirmLinkUrl, withConfirmLinkResume,
} from "../../../supabase/functions/_shared/confirmLink";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const JOB = "11111111-1111-4111-8111-111111111111";
const HELPR = "22222222-2222-4222-8222-222222222222";
const POSTER = "33333333-3333-4333-8333-333333333333";

/** useJobFormEffects' params: every setter a spy, every value empty, with overrides. */
function effectParams(search: string, over: Record<string, unknown> = {}) {
  const spies: Record<string, ReturnType<typeof vi.fn>> = {};
  const sp = new URLSearchParams(search);
  const p = new Proxy({}, {
    get: (_t, k) => {
      if (typeof k !== "string") return undefined;
      if (k in over) return over[k];
      if (k === "searchParams") return sp;
      if (k === "profile" || k === "offerToHelperId") return null;
      if (/^(set|flush|save|on)[A-Z]/.test(k)) return (spies[k] ??= vi.fn());
      if (k === "helpersNeeded") return "1";
      if (k === "credentialTier") return 0;
      return /^(is|include)/.test(k) ? false : "";
    },
  });
  return { params: p as never, spies };
}

beforeEach(() => {
  h.rebookRow = null;
  h.selects.length = 0;
  h.profiles = [];
  h.invoke.mockReset();
  h.confirm.mockReset();
  safeStorage.removeItem("helpr.signupRedirect");
});
afterEach(cleanup);

describe("JOB-098: an unusable gift is a plain full-price post", () => {
  it("JOB-098: a gift the app knows it can't use is not sent to create-payment; a usable one is", () => {
    expect(giftCardIdToSend("gc-1", { usable: false })).toBeNull();
    expect(giftCardIdToSend("gc-1", { usable: true })).toBe("gc-1");
    expect(giftCardIdToSend(null, { usable: true })).toBeNull();
    // The submit is handed that id, never the raw URL one.
    const form = read("src/pages/post-job/usePostJobForm.ts");
    expect(form).toContain("giftCardId: giftCardIdToSend(giftCardId, giftCard),");
    expect(form).not.toMatch(/^\s*giftCardId,\s*$/m);
  });
});

describe("JOB-046: a repost keeps its answers", () => {
  it("JOB-046: the repost reads tax_kind and sets the tier, tax answer, photo proof, crew, urgent and repeat days", async () => {
    h.rebookRow = {
      id: JOB, title: "Deep clean the den rug", description: "One rug.", category: "cleaning", location: "1 Main St, Lafayette, LA 70501",
      budget: 120, estimated_hours: 2, is_recurring: true, recurrence_interval: "weekly",
      tax_kind: "fabric_cleaning", credential_tier: 2, require_photo_proof: false, is_group_job: true, helpers_needed: 3,
      is_urgent: true, urgent_fee: 10, recurrence_days: [4, 1, 9], recurrence_weeks: 6, series_split_ok: true,
    };
    const { params, spies } = effectParams(`rebook=${JOB}`);
    renderHook(() => useJobFormEffects(params));
    await waitFor(() => expect(spies.setTitle).toHaveBeenCalledWith("Deep clean the den rug"));
    expect(h.selects.some((c) => /\btax_kind\b/.test(c))).toBe(true);
    expect(spies.setTaxKind).toHaveBeenCalledWith("fabric_cleaning");
    expect(spies.setCredentialTier).toHaveBeenCalledWith(2);
    expect(spies.setRequirePhotoProof).toHaveBeenCalledWith(false);
    expect(spies.setIsGroupJob).toHaveBeenCalledWith(true);
    expect(spies.setHelpersNeeded).toHaveBeenCalledWith("3");
    expect(spies.setIsUrgent).toHaveBeenCalledWith(true);
    expect(spies.setUrgentFee).toHaveBeenCalledWith("10");
    // A weekday that is not 0-6 is dropped; the set is ordered.
    expect(spies.setRecurrenceDays).toHaveBeenCalledWith([1, 4]);
    expect(spies.setRecurrenceWeeks).toHaveBeenCalledWith(6);
    expect(spies.setSeriesSplitOk).toHaveBeenCalledWith(true);
  });

  it("JOB-046: a tax answer the category does not offer is cleared, not copied", async () => {
    h.rebookRow = { id: JOB, title: "Fix the light", description: "x", category: "electrical", location: null, budget: 80, tax_kind: "fabric_cleaning" };
    const { params, spies } = effectParams(`rebook=${JOB}`);
    renderHook(() => useJobFormEffects(params));
    await waitFor(() => expect(spies.setTaxKind).toHaveBeenCalled());
    expect(spies.setTaxKind).toHaveBeenCalledWith(null);
  });

  it("JOB-046: the extras fold opens when a repost fills it after mount", () => {
    const { rerender } = render(<OptionalExtras icon={FileText} title="Extras" summary="" filled={false} testId="fold"><p>Who can apply</p></OptionalExtras>);
    expect(screen.getByTestId("fold").hasAttribute("data-open")).toBe(false);
    rerender(<OptionalExtras icon={FileText} title="Extras" summary="" filled testId="fold"><p>Who can apply</p></OptionalExtras>);
    expect(screen.getByTestId("fold").hasAttribute("data-open")).toBe(true);
  });
});

describe("JOB-047: a draft keeps every answer", () => {
  it("JOB-047: autosave writes the tax answer, pets, photo proof, repeat days, split-OK and the offer window", () => {
    const { params, spies } = effectParams("", {
      title: "Hem two pairs of pants", category: "other", taxKind: "clothing_alterations", selectedPetIds: ["pet-1"],
      requirePhotoProof: false, photoProofTouched: true, recurrenceDays: [1, 4], recurrenceWeeks: 8, seriesSplitOk: true,
      offerResponseHours: 4,
    });
    const { result } = renderHook(() => useJobFormEffects(params));
    act(() => result.current.saveDraftNow());
    expect(spies.saveDraft).toHaveBeenCalled();
    expect(spies.saveDraft.mock.calls[spies.saveDraft.mock.calls.length - 1]?.[0]).toMatchObject({
      taxKind: "clothing_alterations", selectedPetIds: ["pet-1"], requirePhotoProof: false, photoProofTouched: true,
      recurrenceDays: [1, 4], recurrenceWeeks: 8, seriesSplitOk: true, offerResponseHours: 4,
    });
  });

  it("JOB-047: loadDraft brings them back, checked on read, and names the direct offer's Helpr", async () => {
    h.profiles = [{ user_id: HELPR, full_name: "Hallie Helper" }];
    const draft = {
      title: "Steam the couch", description: "x", category: "cleaning", location: "", dateNeeded: "", startTime: "",
      estimatedHours: "", budget: "90", specialRequirements: "", isRecurring: true, recurrenceInterval: "weekly",
      recurrenceEndDate: "", jobDuration: "none", savedAt: Date.now(), offerToHelperId: HELPR,
      taxKind: "item_repair", // cleaning does not offer it: cleared
      selectedPetIds: ["pet-1", 7 as unknown as string], requirePhotoProof: false, photoProofTouched: true,
      recurrenceDays: [2, 2, 8, 5], recurrenceWeeks: 999, seriesSplitOk: true, offerResponseHours: 8,
    } as JobDraft;
    const set = new Proxy({}, { get: (t: Record<string, ReturnType<typeof vi.fn>>, k: string) => (t[k] ??= vi.fn()) }) as Record<string, ReturnType<typeof vi.fn>>;
    const names = ["setTitle", "setDescription", "setCategory", "setStreetAddress", "setCity", "setAddrState", "setZipCode",
      "setDateNeeded", "setStartTime", "setEstimatedHours", "setBudget", "setSpecialRequirements", "setIsRecurring",
      "setRecurrenceInterval", "setRecurrenceEndDate", "setIsGroupJob", "setHelpersNeeded", "setOfferToHelperId",
      "setOfferToHelperName", "setIsFlexibleSchedule", "setDateWindowEnd", "setIsUrgent", "setUrgentFee", "setCredentialTier",
      "setIncludeMaterials", "setMaterialsNote", "setStep", "setDraftConsumed", "setTaxKind", "setSelectedPetIds",
      "setRequirePhotoProof", "setRecurrenceDays", "setRecurrenceWeeks", "setSeriesSplitOk", "setOfferResponseHours"];
    const entryParams = Object.fromEntries(names.map((n) => [n, set[n]]));
    const { result } = renderHook(() => useJobEntry({ draft, hasDraft: true, ...entryParams } as never));
    act(() => result.current.loadDraft());
    expect(set.setTaxKind).toHaveBeenCalledWith(null);
    expect(set.setSelectedPetIds).toHaveBeenCalledWith(["pet-1"]);
    expect(set.setRequirePhotoProof).toHaveBeenCalledWith(false);
    expect(set.setRecurrenceDays).toHaveBeenCalledWith([2, 5]);
    expect(set.setRecurrenceWeeks).toHaveBeenLastCalledWith(4); // 999 weeks is not a value the picker allows: the default
    expect(set.setSeriesSplitOk).toHaveBeenCalledWith(true);
    expect(set.setOfferResponseHours).toHaveBeenCalledWith(8);
    await waitFor(() => expect(set.setOfferToHelperName).toHaveBeenCalledWith("Hallie Helper"));
    // The taxed answer a guest gave survives the trip when the category offers it.
    expect(readDraftExtras({ taxKind: "fabric_cleaning" }, "cleaning").taxKind).toBe("fabric_cleaning");
    // Photo proof the poster never touched follows the category default.
    expect(readDraftExtras({ requirePhotoProof: false, photoProofTouched: false }, "cleaning").requirePhotoProof).toBeUndefined();
    // usePostJobForm hands both hooks the state and the setters.
    const form = read("src/pages/post-job/usePostJobForm.ts");
    for (const k of ["setTaxKind,", "setSelectedPetIds,", "setOfferResponseHours,", "offerResponseHours,", "photoProofTouched,"]) expect(form).toContain(k);
  });

  it("JOB-047: a Helpr name that lands after Start fresh never comes back on a form with no offer", async () => {
    h.profiles = [{ user_id: HELPR, full_name: "Hallie Helper" }];
    const draft = {
      title: "Steam the couch", description: "x", category: "cleaning", location: "", dateNeeded: "", startTime: "",
      estimatedHours: "", budget: "90", specialRequirements: "", isRecurring: false, recurrenceInterval: "weekly",
      recurrenceEndDate: "", jobDuration: "none", savedAt: Date.now(), offerToHelperId: HELPR,
    } as JobDraft;
    const set = new Proxy({}, { get: (t: Record<string, ReturnType<typeof vi.fn>>, k: string) => (t[k] ??= vi.fn()) }) as Record<string, ReturnType<typeof vi.fn>>;
    const names = ["setTitle", "setDescription", "setCategory", "setStreetAddress", "setCity", "setAddrState", "setZipCode",
      "setDateNeeded", "setStartTime", "setEstimatedHours", "setBudget", "setSpecialRequirements", "setIsRecurring",
      "setRecurrenceInterval", "setRecurrenceEndDate", "setIsGroupJob", "setHelpersNeeded", "setOfferToHelperId",
      "setOfferToHelperName", "setIsFlexibleSchedule", "setIsUrgent", "setUrgentFee", "setCredentialTier",
      "setIncludeMaterials", "setMaterialsNote", "setStep", "setDraftConsumed"];
    const entryParams = Object.fromEntries(names.map((n) => [n, set[n]]));
    const { result } = renderHook(() => useJobEntry({ draft, hasDraft: true, ...entryParams } as never));
    act(() => { result.current.loadDraft(); result.current.startFresh(); });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(set.setOfferToHelperId).toHaveBeenLastCalledWith(null);
    expect(set.setOfferToHelperName).not.toHaveBeenCalledWith("Hallie Helper");
    // Control: without Start fresh the name does land.
    const again = renderHook(() => useJobEntry({ draft, hasDraft: true, ...entryParams } as never));
    act(() => again.result.current.loadDraft());
    await waitFor(() => expect(set.setOfferToHelperName).toHaveBeenCalledWith("Hallie Helper"));
  });
});

describe("JOB-366: back from Stripe's tip page", () => {
  function Tip({ viewer, posted }: { viewer: string; posted: Array<{ id: string; customer_id: string }> }) {
    const [sp, setSp] = useSearchParams();
    const loc = useLocation();
    useTipReturn({ searchParams: sp, setSearchParams: setSp, ready: true, viewerId: viewer, postedJobs: posted, helperNames: { [HELPR]: "Hallie H." } });
    return <p data-testid="url">{loc.search}</p>;
  }
  const detailKey = [...queryKeys.activity.all, "postedDetail", "test"];

  it("JOB-366: the poster is told the tip is on its way, the card is marked tipped, and the job opens", async () => {
    queryClient.setQueryData(detailKey, { completedJobMeta: { [JOB]: { tipped: false, reviewed: true } } });
    render(<MemoryRouter initialEntries={[`/posts?tipped=${JOB}&tip_to=${HELPR}`]}><Tip viewer={POSTER} posted={[{ id: JOB, customer_id: POSTER }]} /></MemoryRouter>);
    await waitFor(() => expect(screen.getByTestId("url").textContent).toBe(`?job=${JOB}`));
    expect(h.confirm).toHaveBeenCalledWith("Your tip to Hallie H. is on its way. They get all of it.");
    expect((queryClient.getQueryData(detailKey) as { completedJobMeta: Record<string, { tipped: boolean }> }).completedJobMeta[JOB].tipped).toBe(true);
    // create-payment sends the tipper back to that return, and the words are in both languages.
    const cp = read("supabase/functions/create-payment/index.ts");
    expect(cp).toContain("success_url: buildRedirectUrl(`/posts?tipped=${jobId}&tip_to=${helperId}`, isNative),");
    expect(cp).not.toContain("/posts?tip=success");
    expect(es["jp.tipReturnSent"]).toContain("{name}");
    expect(enJobPoster["jp.tipReturnSent"]).not.toMatch(/—/);
  });

  it("JOB-366: another account opening the return link is told nothing and the params go", async () => {
    render(<MemoryRouter initialEntries={[`/posts?tipped=${JOB}&tip_to=${HELPR}`]}><Tip viewer={HELPR} posted={[{ id: JOB, customer_id: POSTER }]} /></MemoryRouter>);
    await waitFor(() => expect(screen.getByTestId("url").textContent).toBe(""));
    expect(h.confirm).not.toHaveBeenCalled();
  });
});

describe("JOB-049: backing out of Stripe's checkout page", () => {
  it("JOB-049: the return is read, the job's page is closed first, and a paid page is never treated as cancelled", async () => {
    expect(readCheckoutCancelReturn(new URLSearchParams(`checkout=cancelled&left_job=${JOB}`))).toEqual({ jobId: JOB });
    expect(readCheckoutCancelReturn(new URLSearchParams("gift_card=x"))).toBeNull();
    h.invoke.mockResolvedValueOnce({ data: { expired: true }, error: null });
    expect(await expireCancelledCheckout(JOB)).toBe("expired");
    expect(h.invoke).toHaveBeenCalledWith("create-payment", { body: { action: "expire_checkout", jobId: JOB } });
    h.invoke.mockResolvedValueOnce({ data: { paid: true }, error: null });
    expect(await expireCancelledCheckout(JOB)).toBe("paid");
    h.invoke.mockResolvedValueOnce({ data: null, error: new Error("offline") });
    expect(await expireCancelledCheckout(JOB)).toBe("unknown");
  });

  it("JOB-049: Post a job reopens Review with the 'nothing was charged' line, and the draft card drops 'You started paying'", () => {
    const form = read("src/pages/post-job/usePostJobForm.ts");
    expect(form).toMatch(/const outcome = ret\.jobId \? await expireCancelledCheckout\(ret\.jobId\) : "unknown";/);
    expect(form).toMatch(/if \(loadDraftAndContinue\(\)\) setStep\("checkout"\);/);
    expect(read("src/pages/post-job/CheckoutStepView.tsx")).toMatch(/form\.checkoutCancelled && \([\s\S]*?tr\("postJob\.leftCheckout"\)/);
    expect(read("src/pages/post-job/EntryChoice.tsx")).toMatch(/form\.checkoutCancelled\s*\?\s*t\("postJob\.draftLeftCheckout"\)\s*:\s*draftCheckout === "open"/);
    expect(enPostJob["postJob.leftCheckout"]).toBe("You left the payment page. Nothing was charged, and your job isn't posted yet.");
    expect(es["postJob.leftCheckout"]).toBeTruthy();
  });
});

describe("FTU-0141: a guest's kept post when the email opens in another browser", () => {
  it("FTU-0141: the sign-up's confirm redirect and the email link carry ?resume=post|sell", () => {
    rememberSignupRedirect("/post-job?resume=draft");
    expect(peekSignupResume()).toBe("post");
    rememberSignupRedirect("/declutter/sell?resume=draft");
    expect(peekSignupResume()).toBe("sell");
    rememberSignupRedirect("/jobs");
    expect(peekSignupResume()).toBeNull();
    const redirectTo = getSignupConfirmRedirect(null, null, "post");
    expect(confirmLinkResumeFromRedirect(redirectTo)).toBe("post");
    expect(confirmLinkResumeFromRedirect("https://x.example/somewhere?resume=post")).toBeNull();
    const link = withConfirmLinkResume(confirmLinkUrl("https://app.example", "tokenhash123", "signup"), "post");
    expect(confirmLinkResume(new URL(link).search)).toBe("post");
    expect(read("supabase/functions/auth-email-hook/index.ts")).toContain("confirmLinkResumeFromRedirect(emailData.redirect_to)");
    expect(read("src/pages/auth/Signup.tsx")).toContain("getSignupConfirmRedirect(peekJobIntent() ?? peekSignupRedirectJob(), peekSignupRedirectItem(), peekSignupResume())");
  });

  it("FTU-0141: /signup-pending says to come back here, the confirmed link opens the post, and a browser without it says where it is", () => {
    const pending = read("src/pages/auth/SignupPending.tsx");
    expect(pending).toMatch(/keptHere === "sell" \? "verify\.keptListingHere" : "verify\.keptPostHere"/);
    expect(pending).toMatch(/return resume \? CONFIRM_LINK_RESUME_PATHS\[resume\] : "\/home";/);
    expect(pending.match(/postAuthDestination\(confirmedFallback\(\)/g)?.length).toBe(2);
    expect(enVerify["verify.keptPostHere"]).toMatch(/^Your job post is saved in this browser\./);
    const form = read("src/pages/post-job/usePostJobForm.ts");
    expect(form).toMatch(/if \(!hasDraft\) \{\s*setResumeMissing\(true\);/);
    expect(read("src/pages/post-job/EntryChoice.tsx")).toMatch(/form\.resumeMissing && \([\s\S]*?t\("postJob\.resumeNotHere"\)/);
    expect(es["postJob.resumeNotHere"]).toBeTruthy();
  });
});
