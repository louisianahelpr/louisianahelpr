/**
 * Q955 (375 pass, 2026-11-04, Builder 1): the deal card on top of a chat thread cut "East Baton Rouge Parish" to
 * "East Baton Roug..." with nothing to read the rest from. Audit 11-30 High #5 then put the card's details on the owner's
 * ONE line (11-27: category · place · day · time, JobFaceMeta), so the parish is the one part that gives: it keeps a floor
 * (a pin + ~4 letters, never zero width) and its whole name is the chunk's title, never lost.
 * @mutate src/components/job/JobFaceMeta.tsx |           <span className="truncate" title={place}>{place}</span> |           <span className="truncate">{place}</span>
 * @mutate src/components/job/JobFaceMeta.tsx | inline-flex min-w-[3.25rem] items-center | inline-flex items-center
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

const src = blankComments(readFileSync(resolve(__dirname, "../components/messages/chatView/DealCard.tsx"), "utf8"));
const face = blankComments(readFileSync(resolve(__dirname, "../components/job/JobFaceMeta.tsx"), "utf8"));

describe("the chat deal card's parish is never lost (Q955, on the one-line row)", () => {
  it("builds the place from the parish", () => {
    // F260q: the parish words come from the dictionary (msg.dc.parish: "{parish} Parish").
    expect(src).toMatch(/job\.parish \? t\("msg\.dc\.parish", \{ parish: job\.parish \}\) : null/);
    expect(src).toMatch(/<JobFaceMeta\b/);
    expect(src.length).toBeGreaterThan(2000);
  });

  it("the place keeps a floor and its full name", () => {
    const chunk = /<span data-meta-place="" className="([^"]*)">[\s\S]*?<span className="([^"]*)" title=\{place\}>\{place\}<\/span>/.exec(face);
    expect(chunk, "place chunk with its title").not.toBeNull();
    expect(chunk![1].split(/\s+/)).toContain("min-w-[3.25rem]");
  });
});
