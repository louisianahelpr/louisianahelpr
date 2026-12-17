/**
 * Helpr Guarantee panel, audit 12-03 (lane job-11):
 *  JOB-460  a 'disputed' claim reads its dispute: deciding, decided but processing, or settled with the stamped amount.
 *  JOB-473  "Not done right": a hint while the note is short, photos shrunk and ADDED on a second pick, an X on each,
 *           and a placeholder on "Still not right".
 *  JOB-480  the same shrink + append (the guarantee half).
 *  JOB-483  answer-by times in Louisiana time, never the device's zone.
 *  JOB-490  the form and status lines in Spanish for a Spanish reader.
 *
 * @mutate src/components/guarantee/HelprGuaranteePanel.tsx |     setFiles((prev) => [...prev, ...ready].slice(0, GUARANTEE_RULES.maxPhotos)); |     setFiles(ready.slice(0, GUARANTEE_RULES.maxPhotos));
 * @mutate src/components/guarantee/HelprGuaranteePanel.tsx | const when = (iso: string \| null) => (iso ? laWhen(new Date(iso)) : ""); | const when = (iso: string \| null) => (iso ? new Date(iso).toUTCString() : "");
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { GuaranteeClaim, GuaranteeDispute, GuaranteeJob } from "@/lib/guarantee";

const s = vi.hoisted(() => ({ claim: null as unknown, dispute: null as unknown, shrunk: [] as string[] }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/useProofPhotoUrls", () => ({ useProofPhotoUrls: (v: string[]) => v.map(() => null) }));
vi.mock("@/lib/disputeEvidencePhotos", () => ({
  shrinkDisputePhotos: async (files: File[]) => {
    s.shrunk.push(...files.map((f) => f.name));
    return { ready: files, tooBig: [] };
  },
}));
vi.mock("@/lib/guarantee", async (orig) => ({
  ...(await orig<typeof import("@/lib/guarantee")>()),
  fetchGuaranteeClaim: async () => s.claim,
  fetchGuaranteeDispute: async () => s.dispute,
}));

import { HelprGuaranteePanel } from "@/components/guarantee/HelprGuaranteePanel";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

const ago = (h: number) => new Date(Date.now() - h * 3600e3).toISOString();
const job = (over: Partial<GuaranteeJob> = {}): GuaranteeJob => ({
  id: "j1", customer_id: "me", helper_id: "h1", status: "completed", payment_status: "payout_pending", is_group_job: false,
  helper_completed_at: ago(3), poster_completed_at: ago(2), ...over,
});
const claim = (over: Partial<GuaranteeClaim> = {}): GuaranteeClaim => ({
  id: "c1", job_id: "j1", poster_id: "me", helper_id: "h1", note: "Two shelves are crooked and a bracket is loose.",
  photo_paths: [], status: "awaiting_helpr", helpr_answer_by: ago(-40), fix_date: null, fixed_at: null,
  poster_answer_by: null, closed_at: null, close_reason: null, poster_reject_note: null, created_at: ago(1), dispute_id: null, ...over,
});
const dispute = (over: Partial<GuaranteeDispute> = {}): GuaranteeDispute => ({
  status: "open", decided_at: null, payout_split: null, execution_status: null, execution_refund_cents: null, execution_helper_cents: null, ...over,
});
function renderPanel(j: GuaranteeJob, userId: string, side: "poster" | "helpr") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <HelprGuaranteePanel job={j} userId={userId} side={side} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  s.claim = null;
  s.dispute = null;
  s.shrunk.length = 0;
});
afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("JOB-460 a claim our team took over shows where the decision stands", () => {
  const taken = () => claim({ status: "disputed", dispute_id: "d1", closed_at: ago(1), close_reason: "poster_rejected" });

  it("while the dispute is open: our team is deciding", async () => {
    s.claim = taken();
    s.dispute = dispute();
    renderPanel(job(), "me", "poster");
    expect(await screen.findByText(/Our team is deciding this, including whether you get a refund/)).toBeTruthy();
  });

  it("decided but not paid yet: says the payment is processing, never 'deciding'", async () => {
    s.claim = taken();
    s.dispute = dispute({ status: "decided", decided_at: ago(1), payout_split: { poster: 1, helper: 0 }, execution_status: "pending" });
    renderPanel(job(), "me", "poster");
    expect(await screen.findByText(/The payment is processing/)).toBeTruthy();
    expect(screen.queryByText(/is deciding this/)).toBeNull();
  });

  it("settled: the poster sees the refund that moved, the Helpr sees their pay", async () => {
    s.claim = taken();
    s.dispute = dispute({ status: "decided", decided_at: ago(1), payout_split: { poster: 0.5, helper: 0.5 }, execution_status: "executed", execution_refund_cents: 5000, execution_helper_cents: 4430 });
    renderPanel(job(), "me", "poster");
    expect(await screen.findByText("$50.00 back to you.")).toBeTruthy();
    expect(screen.queryByText(/is deciding this/)).toBeNull();
    cleanup();
    renderPanel(job({ customer_id: "p1", helper_id: "me" }), "me", "helpr");
    expect(await screen.findByText("You take home $44.30.")).toBeTruthy();
    expect(screen.queryByText(/Your pay for this job waits until then/)).toBeNull();
  });
});

describe("JOB-473 / JOB-480 the Not done right form", () => {
  it("says how much more the note needs, adds photos on a second pick, and each photo has an X", async () => {
    window.location.hash = "#guarantee-fix";
    renderPanel(job({ helper_completed_at: ago(3), poster_completed_at: ago(2) }), "me", "poster");
    const note = await screen.findByLabelText("What wasn't done right?");
    expect(screen.getByText("Add a little more: 15 more characters.")).toBeTruthy();
    fireEvent.change(note, { target: { value: "Shelf is crooked" } });
    expect(screen.queryByText(/Add a little more/)).toBeNull();
    expect((screen.getByRole("button", { name: "Ask for a fix" }) as HTMLButtonElement).disabled).toBe(false);

    const input = document.getElementById("guarantee-photos") as HTMLInputElement;
    const pick = async (names: string[]) => {
      const files = names.map((n) => new File(["x"], n, { type: "image/jpeg" }));
      Object.defineProperty(input, "files", { value: files, configurable: true });
      await act(async () => { fireEvent.change(input); });
    };
    await pick(["a.jpg", "b.jpg"]);
    await pick(["c.jpg"]);
    expect(s.shrunk).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^Remove photo/ })).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: "Remove photo 2" }));
    expect(screen.getAllByRole("button", { name: /^Remove photo/ })).toHaveLength(2);
    window.location.hash = "";
  });

  it("Still not right has a placeholder and a hint while short", async () => {
    s.claim = claim({ status: "fixed", fixed_at: ago(1), poster_answer_by: ago(-40) });
    renderPanel(job(), "me", "poster");
    fireEvent.click(await screen.findByRole("button", { name: "Still not right" }));
    expect((screen.getByLabelText("What's still not right?") as HTMLTextAreaElement).placeholder).toBe("For example: the shelf still wobbles.");
    expect(screen.getByText("Add a little more: 15 more characters.")).toBeTruthy();
  });
});

describe("JOB-483 answer-by times are Louisiana time", () => {
  it("an instant late on a Louisiana evening reads as that evening, whatever the device's zone", async () => {
    // 03:30 UTC Dec 18 is 9:30 PM Thu Dec 17 in Louisiana (CST).
    s.claim = claim({ helpr_answer_by: "2026-12-18T03:30:00Z" });
    renderPanel(job({ customer_id: "p1", helper_id: "me" }), "me", "helpr");
    expect(await screen.findByText(/Answer by Thu, Dec 17, 9:30\sPM\./)).toBeTruthy();
  });
});

describe("JOB-490 the panel in Spanish", () => {
  it("the Helpr's request and buttons read in Spanish", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    s.claim = claim();
    renderPanel(job({ customer_id: "p1", helper_id: "me" }), "me", "helpr");
    expect(await screen.findByText("La persona que publicó este trabajo dice que no quedó bien.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Aceptar el arreglo" })).toBeTruthy();
    expect(screen.queryByText(/Accept fix/)).toBeNull();
  });
});
