/**
 * Fix queue 12-03 Q4-72, JOB-384: on "After a job", tapping a default-tip pill SAVES (it used to change only the
 * screen, and the only Save sat under the Instant release card). The explicit Save stays for the typed amount and
 * the maximum, right under those fields, and only while they differ from what is saved.
 *
 * @mutate src/pages/profile/AutoTip.tsx |     const ok = await writeNow(patch, "AutoTip.pill"); |     const ok = true;
 * @mutate src/pages/profile/AutoTip.tsx |     if (!ok) {\n      setOther(before.other); |     if (false) {\n      setOther(before.other);
 * @mutate src/pages/profile/AutoTip.tsx |               disabled={tipBusy \|\| pillBusy}\n              aria-labelledby="auto-tip-heading" |               disabled={tipBusy}\n              aria-labelledby="auto-tip-heading"
 * @mutate src/pages/profile/AutoTip.tsx | onClick={() => void pickChip(c)} disabled={tipBusy \|\| pillBusy} | onClick={() => void pickChip(c)}
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const updates: Record<string, unknown>[] = [];
let profileRow: Record<string, unknown> = {};
let failNext = false;
let hold: Promise<void> | null = null;
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      update: (patch: Record<string, unknown>) => {
        updates.push(patch);
        return { eq: () => ({ select: async () => {
          if (hold) await hold;
          return failNext ? { data: null, error: { message: "boom" } } : { data: [{ user_id: "u1" }], error: null };
        } }) };
      },
    }),
  },
}));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "u1" }, profile: profileRow, refresh: vi.fn() }),
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(async () => {}), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

import AutoTip from "@/pages/profile/AutoTip";

const renderIt = () => render(<MemoryRouter><AutoTip onBack={() => {}} /></MemoryRouter>);

describe("JOB-384: default-tip pills save on tap", () => {
  beforeEach(() => {
    updates.length = 0;
    failNext = false;
    hold = null;
    profileRow = { user_id: "u1", auto_tip_mode: "percent", auto_tip_value: 15, auto_tip_cap: null, auto_release_on_complete: false };
  });

  it("JOB-384: tapping 20% writes 20% at once and shows Saved by the pills; no Save button is needed", async () => {
    renderIt();
    fireEvent.click(await screen.findByRole("radio", { name: "20%" }));
    await waitFor(() => expect(updates).toEqual([{ auto_tip_mode: "percent", auto_tip_value: 20, auto_tip_cap: null }]));
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save tip amount" })).toBeNull();
  });

  it("JOB-384: tapping $5 flat writes a fixed tip with no maximum", async () => {
    profileRow = { ...profileRow, auto_tip_cap: 40 };
    renderIt();
    fireEvent.click(await screen.findByRole("radio", { name: "$5 flat" }));
    await waitFor(() => expect(updates).toEqual([{ auto_tip_mode: "fixed", auto_tip_value: 5, auto_tip_cap: null }]));
  });

  it("JOB-384: a failed pill write puts the old pill back", async () => {
    failNext = true;
    renderIt();
    const twenty = await screen.findByRole("radio", { name: "20%" });
    fireEvent.click(twenty);
    await waitFor(() => expect(updates.length).toBe(1));
    await waitFor(() => expect(screen.getByRole("radio", { name: "15%" })).toHaveAttribute("aria-checked", "true"));
    expect(twenty).toHaveAttribute("aria-checked", "false");
  });

  it("JOB-384: Save shows only once the typed maximum differs, and sits above Instant release", async () => {
    renderIt();
    await screen.findByRole("radio", { name: "15%" });
    expect(screen.queryByRole("button", { name: "Save tip amount" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Maximum per job (optional)"), { target: { value: "25" } });
    const save = await screen.findByRole("button", { name: "Save tip amount" });
    const release = screen.getByRole("switch", { name: "Approve finished jobs for me" });
    expect(save.compareDocumentPosition(release) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("JOB-384 review: while a pill write is out, the on/off switch and the pills are locked, so two writes never race", async () => {
    let release!: () => void;
    hold = new Promise<void>((r) => { release = r; });
    renderIt();
    const sw = await screen.findByRole("switch", { name: "Tip automatically after each job" });
    expect(sw).not.toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "20%" }));
    await waitFor(() => expect(updates.length).toBe(1));
    await waitFor(() => expect(sw).toBeDisabled());
    expect(screen.getByRole("radio", { name: "10%" })).toBeDisabled();
    fireEvent.click(sw);
    fireEvent.click(screen.getByRole("radio", { name: "10%" }));
    expect(updates.length).toBe(1);
    release();
    await waitFor(() => expect(sw).not.toBeDisabled());
    expect(screen.getByRole("radio", { name: "10%" })).not.toBeDisabled();
    expect(updates).toEqual([{ auto_tip_mode: "percent", auto_tip_value: 20, auto_tip_cap: null }]);
    expect(sw).toHaveAttribute("aria-checked", "true");
  });
});
