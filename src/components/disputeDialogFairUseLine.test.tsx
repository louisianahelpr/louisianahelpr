// @mutate src/components/DisputeDialog.tsx | Please only file for a real problem. False disputes | False disputes
// JOB-493 (audit 1216): the dispute form's bullet lists ended with two warnings ("False or frivolous disputes..."
// and "3+ disputes in 30 days...") aimed at the person who was wronged. They are one closing line after the list now,
// on both sides, with the same rule and numbers.
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: null, error: null }),
    auth: { getUser: async () => ({ data: { user: { id: "poster-1" } } }) },
    storage: { from: () => ({ upload: async () => ({ error: null }), createSignedUrl: async () => ({ data: null, error: null }) }) },
    from: () => ({ update: () => ({ eq: () => ({ in: () => ({ select: async () => ({ data: [], error: null }) }) }) }) }),
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticHeavy: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn(async () => undefined) }) }));
import { DisputeDialog } from "./DisputeDialog";

describe("DisputeDialog: one closing fair-use line, not two warning bullets", () => {
  for (const side of ["poster", "helper"] as const) {
    it(`${side}: no warning bullets in the list; one closing line keeps the rule`, () => {
      render(<DisputeDialog jobId="job-1" side={side} open onClose={() => {}} onDisputed={() => {}} />);
      const items = Array.from(document.querySelectorAll("li")).map((li) => li.textContent ?? "");
      expect(items.some((t) => /frivolous|disputes in 30 days/.test(t))).toBe(false);
      expect(items.some((t) => t.includes("—"))).toBe(false);
      const line = document.querySelector("[data-dispute-fair-use]");
      expect(line?.textContent).toMatch(/^Please only file for a real problem\./);
      expect(line?.textContent).toContain("3+ disputes in 30 days");
    });
  }
});
