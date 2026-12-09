/**
 * Fix queue 12-03, packet Q4-77: Search and Find a Helpr (the pure and source half; the screens are in
 * q4-77.render.test.tsx). Behaviour of find_helprs on real Postgres: src/test/pglite/findHelprsDirectory.pglite.mjs
 * (Q477=skip runs without 20261209233000: the FTU-0206 / FTU-0207 checks FAIL).
 *
 * @mutate supabase/migrations/20261209233000_q4_77_find_helprs_order_and_parish_words.sql |    ORDER BY c.town_exact DESC,\n            COALESCE(st.review_count, 0) DESC, |    ORDER BY (c.photo IS NOT NULL) DESC, c.joined_at ASC, c.town_exact DESC,\n            COALESCE(st.review_count, 0) DESC,
 * @mutate supabase/migrations/20261209233000_q4_77_find_helprs_order_and_parish_words.sql |     v_town := NULLIF(btrim(regexp_replace(regexp_replace(v_town, '[,\s]+(la\|louisiana)\.?$', '', 'i'), '\s+parish$', '', 'i')), ''); |     v_town := v_town;
 * @mutate src/pages/helprs/findHelprsModel.ts |   return typed.trim().replace(/[,\s]+(la\|louisiana)\.?$/i, "").replace(/\s+parish$/i, "").trim(); |   return typed.trim();
 * @mutate src/pages/helprs/FindHelprs.tsx | {w("pub.helprs.loading2", "Finding Helprs…")} | {w("pub.helprs.loading", "Finding Helprs near you…")}
 * @mutate src/pages/info/helpCenter/helpSearchWords.ts |   return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[¿¡?!.,]/g, " "); |   return text.toLowerCase().replace(/[?!.,]/g, " ");
 * @mutate src/pages/info/helpCenter/helpSearchWords.ts |   return new RegExp(`(^\|[^\\p{L}\\p{N}])${escapeRe(form)}`, "u").test(text); |   return text.includes(form);
 * @mutate src/pages/info/helpCenter/helpSearchWords.ts |   scam: ["report", "outside the app", "safe"], |   scam: ["scam"],
 * @mutate src/pages/u/PublicProfilePage.tsx | aria-hidden />{wordInLang("pub.pp.hireMe", "Hire me")}</>); | aria-hidden />Hire me</>);
 * @mutate src/components/profile/publicProfile/PublicProfileTabs.tsx | label: wordInLang("pub.pp.lookingFor", "Looking for"), count | label: "Looking for", count
 * @mutate src/components/profile/publicProfile/PublicProfileReviews.tsx | d.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "long" | d.toLocaleDateString("en-US", { month: "long"
 * @mutate src/pages/info/HelpCenter.tsx | <Button asChild variant="outline" size="md"><Link to="/support" data-help-no-match-support="">{wl("fd.help.linkSupport", "Contact support")}</Link></Button> | {null}
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { directoryCardFacts, normalizeTownSearch } from "@/pages/helprs/findHelprsModel";
import { filterFaqSections } from "@/pages/info/HelpCenter";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

const ROOT = resolve(__dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const findHelprs = () => {
  const def = effectiveDefs(join(ROOT, "supabase", "migrations")).get("find_helprs");
  expect(def).toBeDefined();
  return { file: def!.file, body: blankSqlComments(def!.stmt) };
};
const hits = (sections: Parameters<typeof filterFaqSections>[0], q: string) => filterFaqSections(sections, q).flatMap((s) => s.items);

describe("Q4-77 Search and Find a Helpr", () => {
  it("FTU-0206: find_helprs orders by reviews, rating and jobs done (town matches first), not photo then oldest sign-up", () => {
    const { file, body } = findHelprs();
    expect(file).toBe("20261209233000_q4_77_find_helprs_order_and_parish_words.sql");
    expect(body).toContain("public.get_public_profile_stats(ARRAY(SELECT c.uid FROM cand c))");
    const order = body.slice(body.indexOf("ORDER BY"), body.indexOf("LIMIT v_limit"));
    expect(order.replace(/\s+/g, " ")).toMatch(/^ORDER BY c\.town_exact DESC, COALESCE\(st\.review_count, 0\) DESC, COALESCE\(st\.avg_rating, 0\) DESC, COALESCE\(st\.completed_jobs_as_helper, 0\) DESC,/);
    expect(order).not.toMatch(/created_at ASC|joined_at ASC/);
    // The page no longer says "near you" while it lists all of Louisiana.
    const page = blankComments(read("src/pages/helprs/FindHelprs.tsx"));
    expect(page).toContain('{w("pub.helprs.loading2", "Finding Helprs…")}');
    expect(page).toContain('w("pub.helprs.intro2", "Pick a skill, add your town, then offer someone your job at your price. If they pass, it opens to everyone.")');
    expect(page).not.toMatch(/"pub\.helprs\.(loading|intro)"/);
    expect(es["pub.helprs.loading2"]).toBe("Buscando Helprs…");
    expect(es["pub.helprs.intro2"]).not.toMatch(/cerca de usted/);
  });

  it("FTU-0207: 'Lafayette Parish' and 'New Iberia, LA' search as the town (page and server), matched anywhere in the town", () => {
    expect(normalizeTownSearch("Lafayette Parish")).toBe("Lafayette");
    expect(normalizeTownSearch("  New Iberia, LA ")).toBe("New Iberia");
    expect(normalizeTownSearch("Houma Louisiana")).toBe("Houma");
    expect(normalizeTownSearch("St. Martin Parish, La.")).toBe("St. Martin");
    expect(normalizeTownSearch("Lafayette")).toBe("Lafayette");
    expect(normalizeTownSearch("La")).toBe("La");
    expect(blankComments(read("src/pages/helprs/FindHelprs.tsx"))).toContain('setParam("town", normalizeTownSearch(townDraft).slice(0, 60));');
    const { body } = findHelprs();
    expect(body).toContain("regexp_replace(regexp_replace(v_town, '[,\\s]+(la|louisiana)\\.?$', '', 'i'), '\\s+parish$', '', 'i')");
    // Still literal text: the typed town's % _ \ are escaped in both matches.
    expect(body).toContain("OR p.location ILIKE '%' || replace(replace(replace(v_town, '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%' ESCAPE '\\'");
  });

  it("FTU-1535: help search finds verify, background check, guarantee, scam, contact, appeal, text alerts, 1099, phone number, location", () => {
    for (const q of ["verify", "background check", "guarantee", "scam", "contact", "appeal", "text alerts", "1099", "phone number", "location"]) {
      expect(hits(FAQ_SECTIONS, q).length, q).toBeGreaterThan(0);
    }
  });

  it("FTU-1535: 'id' matches where a word starts (not 'paid' or 'inside'), and 'ban' no longer finds 'bank'", () => {
    const idHits = hits(FAQ_SECTIONS, "id");
    expect(idHits.length).toBeGreaterThan(0);
    for (const i of idHits) expect(`${i.q} ${i.a}`, i.q).toMatch(/\b(id|identity|verif)/i);
    for (const i of hits(FAQ_SECTIONS, "ban")) expect(`${i.q} ${i.a}`, i.q).toMatch(/\b(banned|bans|suspend|restrict)/i);
  });

  it("FTU-1535: Spanish search folds accents and drops ¿ ¡ and Spanish filler words", () => {
    expect(hits(FAQ_SECTIONS_ES, "¿cuánto cuesta?").length).toBeGreaterThan(0);
    expect(hits(FAQ_SECTIONS_ES, "como cancelo").length).toBeGreaterThan(0);
    expect(hits(FAQ_SECTIONS_ES, "¿Cómo cancelo un trabajo?").length).toBeGreaterThan(0);
    // Typed without the accents the answers carry ("cancelación", "Garantía").
    expect(hits(FAQ_SECTIONS_ES, "cancelacion").length).toBeGreaterThan(0);
    expect(hits(FAQ_SECTIONS_ES, "¿hay garantia?").length).toBeGreaterThan(0);
  });

  it("FTU-1535: the no-match box has a real Contact support button to /support", () => {
    const page = blankComments(read("src/pages/info/HelpCenter.tsx"));
    expect(page).toContain('<Link to="/support" data-help-no-match-support="">{wl("fd.help.linkSupport", "Contact support")}</Link>');
    expect(page).not.toContain("contact support below");
    expect(en["fd.help.noMatch2"]).toBe("No answers match “{q}”. Try other words, or ask us.");
    expect(es["fd.help.noMatch2"]).toMatch(/pregúntenos/);
  });

  it("FTU-0204: a card's rating and jobs done read through the Spanish words (English unchanged)", () => {
    const base = { user_id: "u1", full_name: "Ana B.", avatar_url: null, skills: "Yard work", town: "Abbeville", parish: "Vermilion", is_id_verified: false };
    const f = directoryCardFacts(base, { user_id: "u1", review_count: 3, avg_rating: "4.8", completed_jobs_as_helper: 1 });
    expect([f.rating, f.jobsDone]).toEqual(["4.8 (3 reviews)", "1 job done"]);
    const model = blankComments(read("src/pages/helprs/findHelprsModel.ts"));
    for (const k of ["pub.helprs.ratingOne", "pub.helprs.ratingMany", "pub.helprs.jobDoneOne", "pub.helprs.jobsDone"]) {
      expect(model, k).toContain(`"${k}"`);
      expect((es as Record<string, string>)[k], k).toBeTruthy();
    }
    expect(es["pub.helprs.ratingMany"]).toBe("{avg} ({n} reseñas)");
  });

  it("FTU-0204: the public profile's Hire me, Share, For sale, Looking for, I have this, Open jobs, Reviews and load error read Spanish", () => {
    const page = blankComments(read("src/pages/u/PublicProfilePage.tsx"));
    const tabs = blankComments(read("src/components/profile/publicProfile/PublicProfileTabs.tsx"));
    const copy = blankComments(read("src/components/profile/publicProfile/profileCopy.ts"));
    const reviews = blankComments(read("src/components/profile/publicProfile/PublicProfileReviews.tsx"));
    const all = [page, tabs, copy, reviews].join("\n");
    for (const bare of ['/>Hire me<', 'isMe ? "Share my profile"', '>Share<', 'title={`For sale · ${', 'title="Looking for"', '>I have this<', 'title="We couldn\'t load this profile."', 'label: "For sale"', 'label: "Looking for"', '? "Open jobs"', '?? `Reviews · ${']) {
      expect(all, bare).not.toContain(bare);
    }
    for (const k of ["pub.pp.hireMe", "pub.pp.shareThis", "pub.pp.shareOf", "pub.pp.shareMine", "pub.pp.share", "pub.pp.forSaleN", "pub.pp.tabForSale", "pub.pp.lookingFor", "pub.pp.iHaveThis", "pub.pp.loadFailed", "pub.pp.openJobs", "pub.pp.reviewsN"]) {
      expect(all, k).toContain(`"${k}"`);
      expect((es as Record<string, string>)[k], k).toBeTruthy();
      expect((es as Record<string, string>)[k], k).not.toBe((en as Record<string, string>)[k]);
    }
    // Review dates in the reader's language, not a hard-coded "en-US".
    expect(reviews).toContain('d.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "long"');
  });
});
