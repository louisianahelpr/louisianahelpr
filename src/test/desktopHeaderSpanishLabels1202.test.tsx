/**
 * Polish 12-2 (#238): controls a Spanish screen-reader user meets on every screen are named in Spanish. The desktop
 * avatar button says "Perfil, <name>" (the existing nav.profile key), and the X on every dialog and anchored panel
 * says "Cerrar" (forgot.close, as sheet.tsx already does). wordInLang keeps the English inline, so the boot
 * dictionary does not grow.
 *
 * @mutate src/components/DesktopTopNav.tsx | avatarButtonLabel(wordInLang("nav.you", "You"), profile?.full_name) | avatarButtonLabel("You", profile?.full_name)
 * @mutate src/components/ui/dialog.tsx | <span className="sr-only">{wordInLang("forgot.close", "Close")}</span> | <span className="sr-only">Close</span>
 * @mutate src/components/ui/anchoredPanel.tsx | aria-label={wordInLang("forgot.close", "Close")} | aria-label="Close"
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { Title as DialogTitle } from "@radix-ui/react-dialog";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { blankComments } from "./helpers/blankNonCode";

const read = (p: string) => blankComments(readFileSync(p, "utf8")).replace(/\s+/g, " ");

describe("header and close labels in Spanish", () => {
  afterEach(() => __resetLangForTests());

  it("the desktop avatar button is named with nav.you (FTU-0171), not a hard-coded name", () => {
    const src = read("src/components/DesktopTopNav.tsx");
    expect(src).not.toContain('avatarButtonLabel("Profile"');
    // FTU-0171: one name for /profile, You (nav.you, "Perfil" in Spanish as before).
    expect(src).toContain('avatarButtonLabel(wordInLang("nav.you", "You")');
    expect(es["nav.you"]).toBe("Perfil");
  });

  it("the dialog and anchored-panel X are not hard-coded English", () => {
    expect(read("src/components/ui/dialog.tsx")).not.toContain('<span className="sr-only">Close</span>');
    const panel = read("src/components/ui/anchoredPanel.tsx");
    expect(panel).not.toContain('aria-label="Close"');
    expect(panel).toContain('wordInLang("forgot.close", "Close")');
    expect(es["forgot.close"]).toBe("Cerrar");
  });

  it("a dialog's X reads Close in English and Cerrar in Spanish", async () => {
    const mount = () =>
      render(
        <Dialog open>
          <DialogContent>
            <DialogTitle>T</DialogTitle>
            <DialogDescription>D</DialogDescription>
          </DialogContent>
        </Dialog>,
      );
    const first = mount();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    first.unmount();
    setLang("es");
    await ensureLangLoaded();
    mount();
    expect(screen.getByRole("button", { name: "Cerrar" })).toBeTruthy();
  });
});
