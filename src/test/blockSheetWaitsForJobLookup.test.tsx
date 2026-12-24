/**
 * JOB-422: the block sheet's shared-job read decides the cost warning. While it loads Block is off; when it fails the
 * sheet says it couldn't check (role=alert, Try again) and Block stays off, never a blank "safe" sheet.
 * JOB-448: the dismiss reads "Don't block" (block sheet) and "Not now" (no-show sheet), never "Cancel".
 * @mutate src/components/BlockUserDialog.tsx | disabled={submitting \|\| lookup !== "done"} | disabled={submitting}
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";

const h = vi.hoisted(() => ({ result: { data: [] as unknown[] | null, error: null as { message: string } | null } }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/userBlocks", () => ({ blockUser: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    // This database has no block_quote (JOB-414), so the sheet uses its own read, which these tests are about.
    rpc: vi.fn(() => Promise.resolve({ data: null, error: { code: "PGRST202", message: "Could not find the function public.block_quote(p_blocked) in the schema cache" } })),
    auth: { getUser: vi.fn(() => Promise.resolve({ data: { user: { id: "poster-1" } } })) },
    from: vi.fn(() => ({
      select: vi.fn(() => ({ or: vi.fn(() => ({ in: vi.fn(() => ({ is: vi.fn(() => Promise.resolve(h.result)) })) })) })),
    })),
  },
}));

import { BlockUserDialog } from "@/components/BlockUserDialog";

const openSheet = () => {
  render(<BlockUserDialog open onClose={vi.fn()} blockedUserId="helper-1" blockedUserName="Marie" />);
  return screen.getByRole("dialog");
};

beforeEach(() => { h.result = { data: [], error: null }; });

describe("block sheet waits for its job lookup (JOB-422)", () => {
  it("a failed lookup says so and keeps Block off; Try again re-reads", async () => {
    h.result = { data: null, error: { message: "boom" } };
    const dialog = openSheet();
    const alert = await within(dialog).findByTestId("block-lookup-failed");
    expect(alert.textContent).toContain("We couldn't check whether you share a job with Marie.");
    expect(within(dialog).getByRole("button", { name: "Block" })).toBeDisabled();
    h.result = { data: [], error: null };
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Block" })).not.toBeDisabled());
  });
  it("Block is off until the lookup answers", async () => {
    const dialog = openSheet();
    expect(within(dialog).getByRole("button", { name: "Block" })).toBeDisabled();
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Block" })).not.toBeDisabled());
  });
});

describe("dismiss words (JOB-448)", () => {
  it("block sheet: Don't block", async () => {
    const dialog = openSheet();
    expect(within(dialog).getByRole("button", { name: "Don't block" })).toBeTruthy();
  });
  it("no-show sheet: Not now", () => {
    const src = readFileSync("src/components/job-card/NoShowDialog.tsx", "utf8");
    expect(src).toContain(`<DialogSecondaryAction onClick={onClose}>{wordInLang("jw.ns.notNow", "Not now")}</DialogSecondaryAction>`);
  });
});
