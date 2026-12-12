/**
 * FTUD-206 (12-11): "Message buyer/seller" on Problems wrote a one-way bell notice that nobody could answer and nothing
 * kept. It opens the two-way Team thread now (AdminMessageUserDialog, admin_send_team_message), starting with the
 * order, and each side's Team messages are linked on the problem.
 *
 * @mutate src/components/admin/settings/DeclutterProblemPeople.tsx |         <AdminMessageUserDialog | <AdminMessageUserDialogGone
 * @mutate src/components/admin/settings/DeclutterProblemPeople.tsx |         {p.id ? <>{" · "}<a href={teamThreadLink(p.id)} className="link-standard" data-team-thread={side}>Team messages</a></> : null} |
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("@/components/admin/AdminMessageUserDialog", () => ({
  AdminMessageUserDialog: ({ profile, initialText }: { profile: { user_id: string; full_name: string | null } | null; initialText?: string }) =>
    profile ? <p>Team thread to {profile.user_id} ({profile.full_name}): {initialText}</p> : null,
}));
const notify = vi.fn();
vi.mock("@/lib/notifications", () => ({ createNotification: (...a: unknown[]) => notify(...a) }));

import { ProblemPeople } from "./DeclutterProblemPeople";
import type { AdminProblemDetail } from "@/lib/declutter/handover";

const d = { buyer_id: "b-1", buyer_name: "Bea", seller_id: "s-1", seller_name: "Sam", buyer_strikes: 0, seller_strikes: 1 } as unknown as AdminProblemDetail;
afterEach(() => cleanup());

describe("FTUD-206: Message buyer/seller is the two-way Team thread", () => {
  it("opens the Team thread to that side, about the order, and links each side's thread", () => {
    render(<ProblemPeople d={d} orderId="3f2a9c1d-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Message seller" }));
    expect(screen.getByText("Team thread to s-1 (Sam): About your Declutter order HLP-3F2A9C1D:")).toBeTruthy();
    expect(notify).not.toHaveBeenCalled();
    const links = screen.getAllByRole("link", { name: "Team messages" }).map((a) => a.getAttribute("href"));
    expect(links).toEqual(["/messages?teamThread=b-1", "/messages?teamThread=s-1"]);
  });
});
