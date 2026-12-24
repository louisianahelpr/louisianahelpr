/**
 * JOB-284: the missed-return sheet showed picked photos as file names ("IMG_4821.HEIC"), and the Helpr's note,
 * which Send requires, was labelled just "Note".
 * @mutate src/components/jobs/MissedReturnSheet.tsx | "Why you can't come back (required)" | "Note"
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getUser: vi.fn() }, storage: { from: vi.fn() } } }));
vi.mock("@/lib/continueDayMissed", async (orig) => ({ ...(await orig<typeof import("@/lib/continueDayMissed")>()), reportContinueDayMissed: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

const { MissedReturnSheet } = await import("@/components/jobs/MissedReturnSheet");

describe("JOB-284", () => {
  it("the Helpr's note is marked required and says why Send is grey", () => {
    render(<MissedReturnSheet open onOpenChange={() => {}} jobId="j" side="helpr" otherFirst="Sam" onSent={() => {}} />);
    expect(screen.getByText("Why you can't come back (required)")).toBeTruthy();
    expect(screen.getByText("Write a short reason to send this.")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Truck broke down" } });
    expect(screen.queryByText("Write a short reason to send this.")).toBeNull();
  });

  it("the poster's photos show as pictures with a remove button, never as file names", () => {
    const created = vi.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() });
    render(<MissedReturnSheet open onOpenChange={() => {}} jobId="j" side="poster" otherFirst="Lexi" onSent={() => {}} />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["x"], "IMG_4821.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(screen.queryByText("IMG_4821.jpg")).toBeNull();
    expect(screen.getByRole("img", { name: "Photo 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove photo 1" })).toBeTruthy();
    expect(screen.getByText("Note (optional)")).toBeTruthy();
  });
});
