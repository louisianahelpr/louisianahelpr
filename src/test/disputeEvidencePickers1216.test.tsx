/**
 * JOB-480: the follow-up dispute uploader shrinks photos like the filing dialog, instead of refusing anything over 5 MB.
 * JOB-489: both evidence pickers show the photos (56 px thumbnails, an X each), the follow-up commit says
 * "Attach N photos", and loading is a skeleton of the status card.
 *
 * @mutate src/components/DisputeTimelineDialog.tsx |     const { ready, tooBig } = await shrinkDisputePhotos(allowed); |     const ready = allowed.filter((f) => f.size <= 5 * 1024 * 1024); const tooBig: File[] = [];
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { EvidenceThumbs, attachPhotosLabel } from "@/components/disputeTimeline/EvidenceThumbs";

const src = (f: string) => readFileSync(resolve(__dirname, "../..", f), "utf8");

describe("JOB-480 follow-up photos are shrunk, not refused at 5 MB", () => {
  it("the timeline dialog runs shrinkDisputePhotos and has no raw 5 MB refusal", () => {
    const dialog = src("src/components/DisputeTimelineDialog.tsx");
    expect(dialog).toContain("await shrinkDisputePhotos(allowed)");
    expect(dialog).not.toMatch(/exceeds 5 MB limit/);
    expect(dialog).not.toMatch(/MAX_FILE_SIZE/);
  });
});

describe("JOB-489 evidence pickers show the photos", () => {
  it("a thumbnail and an X per photo; the X takes that one off", () => {
    const onRemove = vi.fn();
    const files = [new File(["a"], "IMG_4521.HEIC", { type: "image/heic" }), new File(["b"], "IMG_4522.jpg", { type: "image/jpeg" })];
    render(<EvidenceThumbs files={files} onRemove={onRemove} />);
    expect(screen.queryByText("IMG_4521.HEIC")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Remove photo/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Remove photo 2" }));
    expect(onRemove).toHaveBeenCalledWith(1);
  });

  it("both dialogs use the thumbnails; the follow-up button says Attach N photos; loading is a skeleton", () => {
    for (const f of ["src/components/DisputeDialog.tsx", "src/components/DisputeTimelineDialog.tsx"]) {
      const code = src(f);
      expect(code, f).toContain("<EvidenceThumbs files={evidenceFiles} onRemove={removeFile} />");
      expect(code, f).not.toContain('max-w-[120px] font-sans font-medium">{file.name}');
    }
    expect(attachPhotosLabel(1)).toBe("Attach 1 photo");
    expect(attachPhotosLabel(2)).toBe("Attach 2 photos");
    const dialog = src("src/components/DisputeTimelineDialog.tsx");
    expect(dialog).not.toMatch(/`Upload \$\{evidenceFiles\.length\} File/);
    expect(dialog).toContain("data-dispute-loading");
    expect(dialog).not.toContain("<DialogBody><p>Loading…</p></DialogBody>");
  });
});
