/**
 * FTU-0333: the collapsed hired card said nothing about held pay or the ID check.
 *
 * @mutate src/pages/jobs/AppliedJobCard.tsx | const faceAction = withHeldNote(baseFace, heldNote); | const faceAction = baseFace;
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { heldFaceNote, withHeldNote } from "./heldFaceNote";
import { blankComments } from "@/test/helpers/blankNonCode";

describe("FTU-0333: the hired card's face says what is held", () => {
  it("names the held pay, the ID, both, or nothing", () => {
    expect(heldFaceNote({ payoutOwed: true, idOwed: false, amountLabel: "$40" })).toBe("Your $40 is held until you add your bank.");
    expect(heldFaceNote({ payoutOwed: false, idOwed: true, amountLabel: "$40" })).toBe("Verify your ID before the job day.");
    expect(heldFaceNote({ payoutOwed: true, idOwed: true, amountLabel: "$40" })).toBe("Your $40 is held until you add your bank. Verify your ID before the job day.");
    expect(heldFaceNote({ payoutOwed: false, idOwed: false, amountLabel: "$40" })).toBeNull();
  });

  it("rides under the face button unless the face already has its own note", () => {
    const base = { label: "Message Dana", onClick: () => {}, tone: "secondary" as const };
    expect(withHeldNote(base, "Verify your ID before the job day.")?.note).toBe("Verify your ID before the job day.");
    expect(withHeldNote({ ...base, note: "Mark it done in 12 min" }, "x")?.note).toBe("Mark it done in 12 min");
    expect(withHeldNote(null, "x")).toBeNull();
    expect(withHeldNote(base, null)).toBe(base);
  });

  it("the card passes the note to the collapsed face", () => {
    const card = blankComments(readFileSync(join(process.cwd(), "src/pages/jobs/AppliedJobCard.tsx"), "utf8"));
    expect(card).toContain("const faceAction = withHeldNote(baseFace, heldNote);");
    expect(card).toMatch(/const heldNote = isConfirmed && app\.status === "accepted" \? heldFaceNote\(/);
  });
});
