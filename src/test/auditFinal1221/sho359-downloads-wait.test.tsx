/**
 * SHO-359: the item editor offers "Digital download" only when shop_downloads is on for the member; an item that already
 * is a download keeps its kind. The server half is src/test/pglite/sho359DownloadsSwitch.pglite.mjs.
 *
 * @mutate src/components/shops/ShopItemKindType.tsx | k !== "digital" \|\| downloads \|\| d.kind === "digital" | true
 * @mutate src/components/shops/ShopItemKindType.tsx | downloads \|\| d.kind === "digital" | downloads
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const on = vi.hoisted(() => ({ keys: [] as string[] }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => on.keys.includes(k) }));

import { ShopItemKindType } from "@/components/shops/ShopItemKindType";
import { fromItem } from "@/components/shops/shopItemEditorInputs";
import type { ShopItemKind } from "@/lib/shops/items";

const kinds = (kind: ShopItemKind) => {
  render(<ShopItemKindType d={fromItem(null, kind)} setD={() => undefined} set={() => undefined} onPicked={() => undefined} />);
  const select = screen.getByLabelText("What kind of item") as HTMLSelectElement;
  return [...select.options].map((o) => o.value);
};
afterEach(() => {
  cleanup();
  on.keys = [];
});

describe("SHO-359: downloads wait for their own switch", () => {
  it("leaves the kind out while only Shops is on", () => {
    on.keys = ["shops"];
    const list = kinds("made");
    expect(list).not.toContain("digital");
    expect(list).toContain("service");
  });
  it("offers it once shop_downloads is on", () => {
    on.keys = ["shops", "shop_downloads"];
    expect(kinds("made")).toContain("digital");
  });
  it("keeps the kind on an item that already is a download", () => {
    expect(kinds("digital")).toContain("digital");
  });
});
