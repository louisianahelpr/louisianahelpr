/**
 * FTU-0203 (audit 12-16 lane ftu-01): the filter sheet's Saved searches dialog no longer works differently from the
 * "Save this search" sheet and Settings: its email alert is a visible switch (written to notify_email, not left to the
 * column's default), and its trash icon asks first ("Delete?") before deleting.
 *
 * @mutate src/components/SavedSearches.tsx |             notify_email: emailOn,\n |
 * @mutate src/components/SavedSearches.tsx |     if (confirmingId !== id) { |     if (false) {
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "../helpers/blankNonCode";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

const dialog = blankComments(readFileSync("src/components/SavedSearches.tsx", "utf8"));

describe("FTU-0203 one way to save a search", () => {
  it("the dialog shows the email switch and saves what it says", () => {
    expect(dialog).toMatch(/<Switch checked=\{emailOn\} onCheckedChange=\{setEmailOn\}/);
    expect(dialog).toMatch(/notify_email: emailOn,/);
    expect(en["jh.ss.emailMe"]).toBe("Email me new matches, at most one a day");
    expect((es as Record<string, string>)["jh.ss.emailMe"]).toBeTruthy();
  });

  it("delete asks first: the first tap only arms the confirm", () => {
    const body = dialog.slice(dialog.indexOf("const remove = async"), dialog.indexOf(".delete()", dialog.indexOf("const remove = async")));
    expect(body).toMatch(/if \(confirmingId !== id\) \{[\s\S]*?setConfirmingId\(id\);\s*return;/);
    expect((es as Record<string, string>)["jh.ss.confirmDelete"]).toBe("¿Eliminar?");
  });
});
