/**
 * JOB-271 (Jobs deep audit 12-03): the poster read "confirmed by the person who posted it" about themselves, on the
 * tracker's line and the map's job pin. The line and pin now take the reader.
 * @mutate src/components/trackingProofCaption.ts | const byPoster = viewer === "poster" ? "you" : "the person who posted it"; | const byPoster = "the person who posted it";
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { trackingProofCaption } from "@/components/trackingProofCaption";
import { arrivalMapLabel } from "@/lib/arrivalGate";

describe("JOB-271: the tracker line names the reader", () => {
  it("the poster reads 'you'; the Helpr keeps the role words", () => {
    expect(trackingProofCaption("confirmed", null, false, false, false, "poster").text).toBe("Arrival confirmed by you · no location shared");
    expect(trackingProofCaption("confirmed", 2.1, true, false, false, "poster").text).toBe("Arrival confirmed by you · last ping 2.1 mi from job");
    expect(trackingProofCaption("confirmed", null, false, false, true, "poster").text).toBe("Arrival GPS-verified and confirmed by you");
    expect(trackingProofCaption("confirmed", null, false, false, false, "helpr").text).toMatch(/by the person who posted it/);
    expect(arrivalMapLabel("confirmed", "poster")).toBe("You confirmed the arrival");
    expect(arrivalMapLabel("confirmed", "helpr")).toBe("Arrival confirmed by the person who posted it");
  });

  it("the Updated time is Louisiana's, the line is 12px, and the map's label fits the Helpr", () => {
    const line = readFileSync("src/components/TrackingStatusLine.tsx", "utf8");
    expect(line).toContain('timeZone: "America/Chicago"');
    expect(line).not.toContain("text-ds-10");
    const map = readFileSync("src/components/TrackingMap.tsx", "utf8");
    expect(map).toContain('"Map showing you and the job location"');
    const view = readFileSync("src/components/JobTrackingView.tsx", "utf8");
    expect(view.match(/viewer=\{_isOwner \? "poster" : "helpr"\}/g)?.length).toBe(2);
  });
});
