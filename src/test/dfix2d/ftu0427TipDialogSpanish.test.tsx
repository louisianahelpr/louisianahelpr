/**
 * FTU-0427 (first-time user audit 12-03), the tip sheet and the Job done dialog's own words: a Spanish member saw
 * "Add a tip for Hallie?", "No tip", "Job done", "Send review", "Not now" inside otherwise Spanish screens. They now
 * read their words by key (jdn.*, enJobWorking / esJobWorking), English unchanged.
 *
 * @mutate src/components/TipDialog.tsx | wordInLang("jdn.tipTitle", `Add a tip for ${first}?`, { name: first }) | `Add a tip for ${first}?`
 * @mutate src/components/TipDialog.tsx | {wordInLang("jdn.noTip", "No tip")} | No tip
 * @mutate src/components/CompletionPrompts.tsx | title={wordInLang("jdn.jobDone", "Job done")} | title="Job done"
 * @mutate src/components/CompletionPrompts.tsx | wordInLang("jdn.sendReview", "Send review") | "Send review"
 * @mutate src/lib/i18n/esJobWorking.ts |   "jdn.noTip": "Sin propina", |   "jdn.noTipX": "Sin propina",
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

const HELPR = "00000000-0000-4000-8000-0000000000aa";
vi.mock("@/integrations/supabase/client", () => {
  const jobsChain = {
    select: () => jobsChain,
    eq: () => jobsChain,
    maybeSingle: async () => ({ data: { title: "Kitchen clean", budget: 40, is_group_job: false, helpers_needed: 1, helper_id: HELPR }, error: null }),
  };
  return {
    supabase: {
      rpc: async (_n: string, args: { user_ids: string[] }) => ({ data: (args?.user_ids ?? []).map((id) => ({ user_id: id, is_payout_ready: true, is_id_verified: true })), error: null }),
      from: () => jobsChain,
      functions: { invoke: vi.fn() },
    },
  };
});
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/haptics", () => ({ hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));

import { TipDialog } from "@/components/TipDialog";

const wrap = (ui: ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

afterEach(() => { cleanup(); __resetLangForTests(); });

describe("FTU-0427: the tip sheet speaks the member's language", () => {
  it("Spanish: the title and No tip are Spanish", async () => {
    setLang("es");
    await act(async () => { await ensureLangLoaded(); });
    wrap(<TipDialog jobId="job-1" helperName="Hallie H." open onClose={() => {}} />);
    expect(await screen.findByText("¿Dejar una propina para Hallie?")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: "Sin propina" })).toBeTruthy());
    expect(screen.queryByText("Add a tip for Hallie?")).toBeNull();
  });

  it("English is unchanged", async () => {
    wrap(<TipDialog jobId="job-1" helperName="Hallie H." open onClose={() => {}} />);
    expect(await screen.findByText("Add a tip for Hallie?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "No tip" })).toBeTruthy();
  });

  it("the Job done dialog reads its title and buttons by key, and every key has Spanish", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../../components/CompletionPrompts.tsx"), "utf8"));
    const es = readFileSync(resolve(__dirname, "../../lib/i18n/esJobWorking.ts"), "utf8");
    const keys = ["jdn.jobDone", "jdn.sendReview", "jdn.sending", "jdn.notNow", "jdn.noTip", "jdn.openingCheckout", "jdn.pickRating", "jdn.tipWent"];
    for (const k of keys) {
      expect(src, k).toContain(`wordInLang("${k}"`);
      expect(es, k).toMatch(new RegExp(`"${k.replace(".", "\\.")}": "[^"]+"`));
    }
    expect(keys.length).toBeGreaterThan(5);
    expect(src).not.toMatch(/title="Job done"|>No tip<|>Not now<|"Send review"\}/);
  });
});
