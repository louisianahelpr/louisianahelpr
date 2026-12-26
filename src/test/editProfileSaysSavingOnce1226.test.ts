/**
 * V-373 (audit 12-25): Edit profile said "photos save by themselves" twice, in the Recent work card and in fine print
 * under everything, where nobody reads it before they edit. Said once, above the first field.
 *
 * @mutate src/components/profile/ProfileEditForm.tsx | <p className="font-sans leading-snug text-ds-14 text-muted-foreground" data-save-note=""> | <p hidden>
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

const src = (f: string) => blankComments(readFileSync(f, "utf8"));

describe("V-373: how saving works is said once, first", () => {
  it("the note sits above the first section and Recent work does not repeat it", () => {
    const form = src("src/components/profile/ProfileEditForm.tsx");
    expect(form.match(/pef\.saveNoteStart/g)).toHaveLength(1);
    expect(form).toMatch(/data-save-note=""/);
    expect(form.indexOf('data-save-note=""')).toBeGreaterThan(form.indexOf("<form onSubmit={submit}"));
    expect(form.indexOf('data-save-note=""')).toBeLessThan(form.indexOf("<PhotoNameSection\n"));
    const recent = src("src/components/profile/profileEditForm/RecentWorkSection.tsx");
    expect(recent.length).toBeGreaterThan(2000);
    expect(recent).not.toMatch(/save automatically|photosAutoSave/i);
  });
});
