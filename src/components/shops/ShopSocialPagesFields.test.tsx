/**
 * Social pages (owner 12-03, slice L2): the owner's side. The Edit my shop form's three link boxes (Instagram,
 * Facebook, TikTok; no website, owner Q3 no) refuse a bad link at once under its own box, in English and Spanish,
 * with the same words the server's refusal gets; a stored link shows in the short form the placeholders teach and
 * saves back to the same link; setMyShopLinks sends the three boxes to shops_set_my_links and hands a refused box's
 * code and name to the form.
 *
 * @mutate src/components/shops/shopEditForm.tsx |     if (!r.ok) out[kind] = shopLinkErrorWords(r.code) ?? SHOP_LINK_ERROR_COPY[r.code]; |
 * @mutate src/lib/shops/api.ts |         Object.assign(thrown as object, { linkKind: kind, linkCode: code }); |
 * @mutate src/components/shops/shopEditForm.tsx |   link_hub: "shb.social.err.hub", |   link_hub: "shb.social.err.shortener",
 * @mutate src/components/shops/ShopEditView.tsx |       if (!hidden) await saveLinksIfChanged(form, myId.data ? shop.data?.links : null); |
 * @mutate src/components/shops/shopEditForm.tsx |     return !r.ok \|\| r.url !== (saved?.[k] ?? null); |     return false;
 * @mutate src/components/shops/PublicShopView.tsx | links={shop.links} |
 * @mutate src/components/shops/ShopView.tsx | links={s.links} |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { ShopSocialPagesFields } from "./ShopSocialPagesFields";
import { EMPTY, FIELD_ORDER, linkErrorOf, linksOnlyChange, saveLinksIfChanged, shopLinkErrorWords, validate, withSavedLinks } from "./shopEditForm";
import { setMyShopLinks } from "@/lib/shops/api";
import { SHOP_LINK_ERROR_COPY } from "@/lib/shops/rpcErrorCopy";
import { normalizeShopLink, SHOP_LINK_ERROR_CODES, shopLinkForBox, type ShopLinkKind } from "@/lib/shops/links";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

const CASES = JSON.parse(readFileSync(join(process.cwd(), "src/test/fixtures/shopLinkCases.json"), "utf8")) as {
  pass: { kind: ShopLinkKind; input: string; url: string | null }[];
  refused: { kind: ShopLinkKind; input: string; error: string }[];
};

beforeEach(() => rpc.mockReset());
afterEach(() => {
  cleanup();
  __resetLangForTests();
});

const valid = { ...EMPTY, name: "Bayou Bakes", category: "food", areaLabel: "Broussard" };

describe("the link boxes' field errors", () => {
  it("every refusal code has words, and the English is the server copy word for word", () => {
    for (const code of SHOP_LINK_ERROR_CODES) {
      expect(SHOP_LINK_ERROR_COPY[code], code).toBeTruthy();
      expect(shopLinkErrorWords(code), code).toBe(SHOP_LINK_ERROR_COPY[code]);
    }
    expect(shopLinkErrorWords("invalid_name")).toBeNull();
    expect(Object.keys(enShopsBrowse).filter((k) => k.startsWith("shb.social.err."))).toHaveLength(8);
  });

  it("refuses each fixture under its own box, with the code's words, and leaves the other boxes alone", () => {
    expect(validate(valid)).toEqual({});
    for (const c of CASES.refused) {
      const out = validate({ ...valid, [c.kind]: c.input });
      expect(out[c.kind], `${c.kind} ${c.input}`).toBe(SHOP_LINK_ERROR_COPY[c.error as keyof typeof SHOP_LINK_ERROR_COPY]);
      expect(Object.keys(out), `${c.kind} ${c.input}`).toEqual([c.kind]);
    }
    for (const c of CASES.pass) expect(validate({ ...valid, [c.kind]: c.input }), `${c.kind} ${c.input}`).toEqual({});
  });

  it("puts the link boxes right after About in the scroll-to-first-problem order", () => {
    expect(FIELD_ORDER.slice(0, 6)).toEqual(["name", "category", "about", "instagram", "facebook", "tiktok"]);
  });

  it("shows the words in Spanish for a Spanish member", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(validate({ ...valid, instagram: "https://linktr.ee/x" }).instagram).toBe(esShopsBrowse["shb.social.err.hub"]);
    expect(validate({ ...valid, tiktok: "me@x.com" }).tiktok).toBe(esShopsBrowse["shb.social.err.contact"]);
    expect(validate({ ...valid, facebook: "https://bit.ly/x" }).facebook).toBe(esShopsBrowse["shb.social.err.shortener"]);
    for (const k of Object.keys(enShopsBrowse).filter((x) => x.startsWith("shb.social.err."))) {
      const key = k as keyof typeof esShopsBrowse;
      expect(esShopsBrowse[key], k).not.toBe(enShopsBrowse[key]);
    }
  });
});

describe("a stored link in the edit box", () => {
  it("shows the short form and saves back to the very same link (every passing fixture)", () => {
    for (const c of CASES.pass) {
      if (!c.url) continue;
      const box = shopLinkForBox(c.kind, c.url);
      expect(box.startsWith("https://"), box).toBe(false);
      expect(normalizeShopLink(c.kind, box), `${c.kind} ${box}`).toEqual({ ok: true, url: c.url });
    }
    expect(shopLinkForBox("instagram", "https://www.instagram.com/yourshop")).toBe("@yourshop");
    expect(shopLinkForBox("tiktok", "https://www.tiktok.com/@yourshop")).toBe("@yourshop");
    expect(shopLinkForBox("facebook", "https://www.facebook.com/yourshop")).toBe("facebook.com/yourshop");
    expect(shopLinkForBox("instagram", null)).toBe("");
  });
});

describe("ShopSocialPagesFields", () => {
  it("renders the three boxes with labels, placeholders and the field error under its box", () => {
    render(
      <ShopSocialPagesFields
        values={{ instagram: "@yourshop", facebook: "", tiktok: "x" }}
        errors={{ tiktok: SHOP_LINK_ERROR_COPY.link_bad_tiktok }}
        onChange={() => undefined}
      />,
    );
    expect(screen.getByRole("group", { name: `${enShopsBrowse["shb.social.title"]} (optional)` })).toBeTruthy();
    const ig = screen.getByLabelText("Instagram") as HTMLInputElement;
    expect(ig.value).toBe("@yourshop");
    expect(ig.placeholder).toBe("@yourshop");
    expect((screen.getByLabelText("Facebook") as HTMLInputElement).placeholder).toBe("facebook.com/yourshop");
    const tt = screen.getByLabelText("TikTok");
    expect(tt.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(tt.getAttribute("aria-describedby") ?? "")?.textContent).toBe(SHOP_LINK_ERROR_COPY.link_bad_tiktok);
    expect(screen.queryByLabelText(/website|sitio web/i)).toBeNull();
  });

  it("reads Spanish placeholders and words", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<ShopSocialPagesFields values={{ instagram: "", facebook: "", tiktok: "" }} errors={{}} onChange={() => undefined} />);
    expect(screen.getByRole("group", { name: "Redes sociales (opcional)" })).toBeTruthy();
    expect((screen.getByLabelText("Instagram") as HTMLInputElement).placeholder).toBe("@tutienda");
    expect((screen.getByLabelText("Facebook") as HTMLInputElement).placeholder).toBe("facebook.com/tutienda");
  });
});

describe("setMyShopLinks", () => {
  it("sends the three boxes to shops_set_my_links and returns the stored links", async () => {
    const stored = { instagram: "https://www.instagram.com/yourshop", facebook: null, tiktok: null };
    rpc.mockResolvedValue({ data: stored, error: null });
    await expect(setMyShopLinks({ instagram: "@yourshop", facebook: "", tiktok: "" })).resolves.toEqual(stored);
    expect(rpc).toHaveBeenCalledWith("shops_set_my_links", { p_instagram: "@yourshop", p_facebook: "", p_tiktok: "" });
  });

  it("hands a refused box's code and name to the form, which shows the words under that box", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "link_hub", details: "facebook", code: "22023", hint: null } });
    const err = await setMyShopLinks({ instagram: "", facebook: "https://linktr.ee/x", tiktok: "" }).catch((e: unknown) => e);
    expect(err).toMatchObject({ linkKind: "facebook", linkCode: "link_hub", userMessage: SHOP_LINK_ERROR_COPY.link_hub });
    expect(linkErrorOf(err)).toEqual({ field: "facebook", message: SHOP_LINK_ERROR_COPY.link_hub });
  });

  it("a refusal about the whole shop is not a box error", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "shop_hidden", details: null, code: "42501", hint: null } });
    const err = await setMyShopLinks({ instagram: "", facebook: "", tiktok: "" }).catch((e: unknown) => e);
    expect(linkErrorOf(err)).toBeNull();
    expect((err as { userMessage?: string }).userMessage).toMatch(/hidden by Louisiana Helpr/);
  });
});

describe("saveLinksIfChanged: the Edit my shop save adds, edits and clears the links", () => {
  const saved = { instagram: "https://www.instagram.com/yourshop", facebook: null, tiktok: null };
  beforeEach(() => rpc.mockResolvedValue({ data: {}, error: null }));

  it("unchanged boxes send nothing", async () => {
    await saveLinksIfChanged({ ...valid, instagram: "@yourshop" }, saved);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("an edited box sends all three boxes", async () => {
    await saveLinksIfChanged({ ...valid, instagram: "@yourshop", tiktok: "@new.shop" }, saved);
    expect(rpc).toHaveBeenCalledWith("shops_set_my_links", { p_instagram: "@yourshop", p_facebook: "", p_tiktok: "@new.shop" });
  });

  it("a cleared box sends the empty box", async () => {
    await saveLinksIfChanged({ ...valid, instagram: "" }, saved);
    expect(rpc).toHaveBeenCalledWith("shops_set_my_links", { p_instagram: "", p_facebook: "", p_tiktok: "" });
  });

  it("a new shop with empty boxes sends nothing", async () => {
    await saveLinksIfChanged({ ...valid }, null);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("linksOnlyChange and withSavedLinks", () => {
    const loaded = { ...valid, instagram: "@yourshop" };
    const json = JSON.stringify(loaded);
    expect(linksOnlyChange({ ...loaded, tiktok: "@new.shop" }, json)).toBe(true);
    expect(linksOnlyChange({ ...loaded, name: "Other Name" }, json)).toBe(false);
    expect(linksOnlyChange({ ...loaded, tiktok: "@new.shop" }, null)).toBe(false);
    const back = JSON.parse(withSavedLinks({ ...loaded, name: "Other Name", instagram: "", tiktok: "@new.shop" }, json));
    expect(back).toMatchObject({ name: "Other Name", instagram: "@yourshop", facebook: "", tiktok: "" });
  });

  it("ShopEditView saves the shop first, then the links", () => {
    const src = readFileSync(join(process.cwd(), "src/components/shops/ShopEditView.tsx"), "utf8");
    const shopAt = src.indexOf("await saveMyShopAll(");
    const linksAt = src.indexOf("await saveLinksIfChanged(form");
    expect(shopAt).toBeGreaterThan(-1);
    expect(linksAt).toBeGreaterThan(shopAt);
  });

  it("both shop pages pass the links to the About card", () => {
    const read = (f: string) => readFileSync(join(process.cwd(), "src/components/shops", f), "utf8");
    expect(read("PublicShopView.tsx")).toContain("links={shop.links}");
    expect(read("ShopView.tsx")).toContain("links={s.links}");
  });
});
