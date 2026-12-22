/**
 * SHO-050 (Shops deep audit 12-03): a held shop's photos (hidden by Helpr, or 3 Shops strikes) sit in the private
 * shop-photos-held bucket, so the public URL drew broken images and Remove deleted from the wrong bucket. Held: a
 * plain tile per photo, a line saying why, Remove off. Not held: the photos as before.
 *
 * @mutate src/components/shops/ShopEditPhotos.tsx |   if (!held) return <img src={shopPhotoUrl(path ?? "")} alt="" className={className} />; |   return <img src={shopPhotoUrl(path)} alt="" className={className} />;
 * @mutate src/components/shops/ShopEditPhotos.tsx |   const removeOff = working \|\| removeLocked \|\| held; |   const removeOff = working \|\| removeLocked;
 * @mutate src/components/shops/ShopEditView.tsx | held={hidden \|\| !!paused} | held={hidden}
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ShopEditPhotos from "./ShopEditPhotos";

afterEach(cleanup);

const photos = [
  { id: "c", kind: "cover" as const, storage_path: "u1/shops/c.jpg" },
  { id: "l", kind: "logo" as const, storage_path: "u1/shops/l.jpg" },
  { id: "g", kind: "gallery" as const, storage_path: "u1/shops/g.jpg" },
];
const noop = () => undefined;

describe("SHO-050: a held shop's own photos", () => {
  it("held: no broken public images, a tile each, the reason, and Remove off", () => {
    const { container } = render(<ShopEditPhotos photos={photos} busy={false} held onAdd={noop} onRemove={noop} />);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(container.querySelectorAll("[data-photo-held]")).toHaveLength(3);
    expect(screen.getByTestId("shop-photos-held").textContent).toBe("Your photos are put away while your shop can't be seen. They come back when it can.");
    const removes = screen.getAllByRole("button", { name: /Remove/ });
    expect(removes.length).toBe(3);
    for (const b of removes) expect((b as HTMLButtonElement).disabled).toBe(true);
  });

  it("not held: the photos and an enabled Remove, no held line", () => {
    const { container } = render(<ShopEditPhotos photos={photos} busy={false} onAdd={noop} onRemove={noop} />);
    expect(container.querySelectorAll("img")).toHaveLength(3);
    expect(screen.queryByTestId("shop-photos-held")).toBeNull();
    for (const b of screen.getAllByRole("button", { name: /Remove/ })) expect((b as HTMLButtonElement).disabled).toBe(false);
  });

  it("Edit my shop holds the photos for a hidden shop and at 3 strikes", () => {
    const src = readFileSync(resolve(__dirname, "ShopEditView.tsx"), "utf8");
    expect(src).toContain("held={hidden || !!paused}");
  });
});
