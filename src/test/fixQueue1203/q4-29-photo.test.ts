/**
 * Fix queue 12-03, packet Q4-29, V-530 (first-time user audit 12-03, /gift-guides/cyber-monday at 1440): the Dream Pairs
 * code card says "50% off boys' waterproof winter boots" but its photo was a women's blue heeled pump. The card now
 * shows the store's Waterproof Kids Snow Boots (navy, $39.99 list, matching "was $39.99"), cut out like every store
 * photo. The pump's bytes are named here so a revert of the file turns this red.
 *
 * @mutate scripts/gift-guide-store-photos.json |    "product": "Waterproof Kids Snow Boots, Navy", |    "product": "Square Toe Block Heel Knit Pumps, Denim Blue",
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { STORE_PHOTO_FILES } from "@/content/giftGuideStorePhotos";

const OLD_PUMP_SHA256 = "32d5ab1579ad5b2db2c665f08004289a8574f6d48067797d96fac0e5286b85f2";
const BOOT_SHA256 = "8b2680433b563a9e29bf392fffe4c1a2951394a0dd4bbc1e80e4b68a47c6b385";

describe("V-530: the Dream Pairs deal's picture is the deal's boot", () => {
  it("V-530: the code is still the boys' boot deal, and its photo file is the kids' waterproof snow boot (not the pump)", () => {
    const codes = readFileSync(resolve(process.cwd(), "src/content/giftGuideCodes.json"), "utf8");
    expect(codes).toMatch(/"store":"Dream Pairs","code":"BLC521","offer":"50% off boys' waterproof winter boots/);
    expect(STORE_PHOTO_FILES["dream-pairs"]).toBe("dream-pairs.webp");
    const bytes = readFileSync(resolve(process.cwd(), "public/gift-guides/deals/stores/dream-pairs.webp"));
    const sha = createHash("sha256").update(bytes).digest("hex");
    expect(sha).not.toBe(OLD_PUMP_SHA256);
    expect(sha).toBe(BOOT_SHA256);
    const src = JSON.parse(readFileSync(resolve(process.cwd(), "scripts/gift-guide-store-photos.json"), "utf8")) as { photos: Record<string, { file: string; product: string; page: string }> };
    expect(src.photos["Dream Pairs"].file).toBe("dream-pairs.webp");
    expect(src.photos["Dream Pairs"].product).toMatch(/Waterproof Kids Snow Boots/);
    expect(src.photos["Dream Pairs"].page).toMatch(/^https:\/\/www\.dreampairs\.com\/products\/waterproof-kids-snow-boots/);
  });
});
