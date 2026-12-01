/**
 * Audit 12-1 Medium #55: picking a file the browser cannot decode (a HEIC on desktop Chrome, a corrupt or renamed
 * file) opened the crop dialog on an empty dark box, with "Use photo" greyed out forever and no word why. The image's
 * error event now shows "We couldn't open that photo. Try a JPG or PNG." (role=alert, Spanish twin) and keeps Use
 * photo off; Cancel still closes.
 *
 * @mutate src/components/profile/AvatarCropDialogView.tsx |             mediaProps={{ onError: () => setUnreadable(true) }}\n |
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import AvatarCropDialogView from "@/components/profile/AvatarCropDialogView";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { esAccount } from "@/lib/i18n/esAccount";
import { es } from "@/lib/i18n/es";

const show = () =>
  render(
    <AvatarCropDialogView
      src="blob:not-an-image"
      crop={{ x: 0, y: 0 }}
      zoom={1}
      area={null}
      saving={false}
      error={null}
      onCropChange={() => {}}
      onZoomChange={() => {}}
      onArea={() => {}}
      onCancel={() => {}}
      onSave={() => {}}
    />,
  );

describe("audit 12-1 #55: an unreadable photo says so", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
  });

  it("no message before the image fails", () => {
    show();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("the image's error shows the reason and Use photo stays off", () => {
    show();
    const img = document.querySelector("img");
    expect(img).not.toBeNull();
    fireEvent.error(img!);
    expect(screen.getByRole("alert").textContent).toBe("We couldn't open that photo. Try a JPG or PNG.");
    expect((screen.getByRole("button", { name: "Use photo" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("Spanish reads its twin", async () => {
    expect((es as Record<string, string>)["acct.photoUnreadable"]).toBe(esAccount["acct.photoUnreadable"]);
    setLang("es");
    await ensureLangLoaded();
    show();
    fireEvent.error(document.querySelector("img")!);
    expect(screen.getByRole("alert").textContent).toBe("No pudimos abrir esa foto. Pruebe con un JPG o PNG.");
  });
});
