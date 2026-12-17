/**
 * FTU-0373: reporting a job from the Browse sheet had no "Also block <name>" (the job page's flag has it), and the
 * reported job stayed on the reporter's feed. The sheet's report now offers the block hand-over and, once the report
 * is in, takes the job off this account's feed.
 *
 * @mutate src/components/ReportDialog.tsx |     onSent?.();\n |
 * @mutate src/pages/home/DashboardDialogs.tsx |           onSent={() => onReported?.(reportJobId)} |
 * @mutate src/pages/home/Dashboard.tsx | handleApplyConfirm={handleApplyConfirm} onReported={hideReportedJob} | handleApplyConfirm={handleApplyConfirm}
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => {
  const chain = () => {
    const self: Record<string, unknown> = {};
    self.select = () => self;
    self.single = () => self;
    self.then = (resolve: (v: unknown) => void) => resolve({ data: { id: "0a1b2c3d-0000-0000-0000-000000000000" }, error: null });
    return self;
  };
  return { supabase: { auth: { getUser: async () => ({ data: { user: { id: "me" } } }) }, from: () => ({ insert: () => chain() }) } };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticLight: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import ReportDialog from "./ReportDialog";

const src = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));

describe("FTU-0373: the sheet's job report blocks and hides like the job page's", () => {
  it("a job report says when it is sent (and only then), and offers Also block", async () => {
    const onSent = vi.fn();
    render(<ReportDialog open onClose={vi.fn()} reportedType="job" reportedId="j1" alsoBlock={{ name: "Dana", onBlock: vi.fn() }} onSent={onSent} />);
    expect(screen.getByRole("switch", { name: "Also block Dana" })).toBeTruthy();
    fireEvent.click(screen.getAllByRole("radio")[0]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Asked me to pay in cash." } });
    expect(onSent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
    await waitFor(() => expect(screen.getByText("Report sent")).toBeTruthy());
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it("the Browse sheet's report passes Also block and hides the job once sent", () => {
    const dialogs = src("src/pages/home/DashboardDialogs.tsx");
    expect(dialogs).toMatch(/alsoBlock=\{reportedPosterId && reportedPosterId !== user\?\.id \? \{ name: reportedPosterName, onBlock: /);
    expect(dialogs).toContain("onSent={() => onReported?.(reportJobId)}");
    expect(dialogs).toContain("<BlockUserDialog open onClose={() => setBlockTarget(null)}");
    expect(src("src/pages/home/Dashboard.tsx")).toContain("onReported={hideReportedJob}");
  });
});
