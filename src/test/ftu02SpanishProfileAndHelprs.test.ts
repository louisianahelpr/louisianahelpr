/**
 * FTU-0204 (audit 12-16 lane ftu-02): a Spanish reader's Find a Helpr card words and public-profile tabs are Spanish;
 * an English reader's are unchanged.
 *
 * @mutate src/pages/u/PublicProfilePage.tsx | {wordInLang("yp.pp.hireMe", "Hire me")} | Hire me
 */
import { afterEach, describe, expect, it } from "vitest";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { directoryCardFacts } from "@/pages/helprs/findHelprsModel";
import { profileTabs } from "@/components/profile/publicProfile/PublicProfileTabs";
import { readSource } from "@/test/helpers/walkSource";

afterEach(() => __resetLangForTests());

const helpr = { user_id: "u1", full_name: "Ana B.", avatar_url: null, skills: "Cleaning", town: "Abbeville", parish: null, is_id_verified: false };
const stats = { user_id: "u1", review_count: 3, avg_rating: 4.8, completed_jobs_as_helper: 2 };
const profile = { listings: [{ id: "l1" }], listing_count: 1, jobs: [], helpr: { reviews: [], jobs_done: 0 }, poster: null, portfolio_urls: [], wanted: [{ id: "w1" }], declutter: null } as any;

describe("FTU-0204: Spanish on /helprs cards and /u tabs", () => {
  it("English is unchanged", () => {
    const f = directoryCardFacts(helpr, stats);
    expect(f.rating).toBe("4.8 (3 reviews)");
    expect(f.jobsDone).toBe("2 jobs done");
    expect(profileTabs(profile, { isMe: false, skillCount: 0 }).map((t) => t.label)).toEqual(["For sale", "Wanted"]);
  });

  it("Spanish reads Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    const f = directoryCardFacts(helpr, stats);
    expect(f.rating).toBe("4.8 (3 reseñas)");
    expect(f.jobsDone).toBe("2 trabajos hechos");
    expect(profileTabs(profile, { isMe: false, skillCount: 0 }).map((t) => t.label)).toEqual(["A la venta", "Se busca"]);
  });

  it("the page's own buttons and headings go through the dictionary", () => {
    const page = readSource("src/pages/u/PublicProfilePage.tsx");
    for (const key of ["yp.pp.hireMe", "yp.pp.shareMine", "yp.pp.skills", "yp.pp.forSaleN", "yp.pp.jobsDone", "yp.pp.wanted", "yp.pp.iHaveThis", "yp.pp.loadFailed"]) {
      expect(page, key).toContain(`wordInLang("${key}"`);
    }
    const helprs = readSource("src/pages/helprs/FindHelprs.tsx");
    for (const key of ["pub.helprs.noReviews", "pub.helprs.townPlaceholder"]) expect(helprs, key).toContain(`w("${key}"`);
  });
});
