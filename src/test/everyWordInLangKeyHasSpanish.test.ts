/**
 * HSU-12 (home audit 12-27): wordInLang("fd.home.accountFailed", "We couldn't load your account.") asked for a key no
 * dictionary had, and wordInLang falls back to the English in silence, so the card stayed English for a Spanish reader.
 * Every literal key given to wordInLang, under whatever name a file imports it, has Spanish words. PRO-23 (12-29): the
 * public profile's photo count and photo buttons too.
 *
 * @mutate src/lib/i18n/esFrontDoor.ts |   "fd.home.accountFailed": "No pudimos cargar su cuenta.",\n |
 * @mutate src/components/profile/publicProfile/PublicJobPhotos.tsx | : wordInLang("yp.photoMany", "{n} photos", { n: photos.length }) | : `${photos.length} photos`
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { blankComments } from "./helpers/blankNonCode";
import { trackedFiles } from "./helpers/trackedFiles";
import { es } from "@/lib/i18n/es";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), storage: { from: vi.fn() } } }));
const photos = vi.hoisted(() => ({ rows: [] as { id: string; category: string; month: string }[] }));
vi.mock("@/lib/profileLink/jobPhotos", async (real) => ({ ...(await real<object>()), fetchPublicJobPhotos: async () => photos.rows }));

/** Each literal first argument of wordInLang (or its import alias) in one file. */
export function keysAsked(src: string): string[] {
  const code = blankComments(src);
  const names = [...code.matchAll(/\bwordInLang(?:\s+as\s+(\w+))?\s*[,}]/g)].map((m) => m[1] ?? "wordInLang");
  return names.flatMap((n) => [...code.matchAll(new RegExp(`(?<![\\w.])${n}\\(\\s*"([\\w.-]+)"`, "g"))].map((m) => m[1]));
}

afterEach(() => __resetLangForTests());

describe("every word asked for by its key has Spanish", () => {
  it("no key is missing from the Spanish dictionary", () => {
    const words = es as Record<string, string>;
    const asked = trackedFiles().filter((f) => /^src\/.*\.tsx?$/.test(f) && !f.includes(".test.") && !f.startsWith("src/test/"))
      .flatMap((f) => keysAsked(readFileSync(f, "utf8")).map((k) => ({ f, k })));
    expect(asked.length).toBeGreaterThan(3500);
    expect(asked.filter(({ k }) => !words[k]).map(({ f, k }) => `${f}: ${k}`)).toEqual([]);
  });

  it("the reader follows an import alias and skips comments", () => {
    expect(keysAsked('import { wordInLang as wl } from "x";\n// wl("c.d", "no")\nwl("a.b", "Yes"); awl("e.f", "No");')).toEqual(["a.b"]);
  });

  it.each([[1, "1 foto"], [3, "3 fotos"]])("PRO-23: %i job photo(s) on a public profile are counted and named in Spanish", async (n, count) => {
    const { PublicJobPhotos } = await import("@/components/profile/publicProfile/PublicJobPhotos");
    photos.rows = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, category: "cleaning", month: "2026-11" }));
    setLang("es");
    await ensureLangLoaded();
    render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(PublicJobPhotos, { handle: "ana" })));
    expect(await screen.findByText(count)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(`^Abrir la foto 1 de ${n}: `) })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\bphotos?\b/i);
  });
});
