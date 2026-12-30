/**
 * JOB PHOTOS ON SOCIAL MEDIA, WITH AN OPT-OUT (owner 2026-10-20).
 *
 * The Terms ("Photos from jobs") and the Privacy policy both name the opt-out
 * by the exact label You › Settings shows, SHARE_JOB_PHOTOS_LABEL
 * (src/lib/jobPhotosConsent.ts); the Terms say a job's photos are used only
 * when BOTH the poster and the Helpr allow it; the setting writes
 * profiles.share_job_photos (checked write) and the server helper
 * job_photos_shareable is admin-only and needs every party's yes (PGlite proof:
 * src/test/pglite/jobPhotosShareable.pglite.mjs, S2-S12).
 *
 * @mutate src/lib/jobPhotosConsent.ts | export const SHARE_JOB_PHOTOS_LABEL = "Let Helpr share my job photos"; | export const SHARE_JOB_PHOTOS_LABEL = "Share photos";
 * @mutate src/pages/info/legal/TermsSection.tsx | <p>A job’s photos are only used when BOTH the poster and the Helpr allow it.</p> | <p>A job’s photos may be used.</p>
 * @mutate src/pages/info/legal/PrivacySection.tsx | &ldquo;{SHARE_JOB_PHOTOS_LABEL}&rdquo; in{" "} | &ldquo;photo sharing&rdquo; in{" "}
 * @mutate src/components/profile/SettingsTab.tsx |         await supabase.from("profiles").update({ share_job_photos: next }).eq("user_id", profile.user_id).select("user_id"), |         await supabase.from("profiles").update({ share_job_photos: true }).eq("user_id", profile.user_id).select("user_id"),
 * @mutate src/lib/i18n/enSettings.ts | they never show. Photos aren't blurred. | they never show. Faces and addresses are hidden.
 * @mutate src/pages/info/legal/jobPhotoWords.ts | We don’t blur or edit photos, so | We crop or blur photos, so
 * @mutate src/pages/info/legal/TermsSummaryEs.tsx | de los trabajos, solo mientras | de los trabajos, nunca su dirección, solo mientras
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { SHARE_JOB_PHOTOS_LABEL } from "@/lib/jobPhotosConsent";
import { JOB_PHOTO_WORDS } from "@/pages/info/legal/jobPhotoWords";
import { enSettings } from "@/lib/i18n/enSettings";
import { es } from "@/lib/i18n/es";

const read = (p: string) => blankComments(readFileSync(resolve(__dirname, "../..", p), "utf8"));

describe("job photos clause, opt-out and server helper", () => {
  const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
  it("the label is the owner's wording", () => {
    expect(SHARE_JOB_PHOTOS_LABEL).toBe("Let Helpr share my job photos");
  });

  // PRO-01 (owner approved these words 2026-12-29): nobody blurs a photo, and nobody checks one for a house number.
  it("PRO-01: Terms, Privacy and Settings say photos aren't blurred, and never promise they are", () => {
    const flat = (f: string) => read(f).replace(/\s+/g, " ");
    const words = "The before and after photos from a job only go on a Helpr’s public page if the customer says yes for that job. "
      + "Helprs can also add their own pictures of past work. We don’t blur or edit photos, so please keep faces, house numbers "
      + "and license plates out of the picture. We never name you or your Helpr without asking first.";
    expect(JOB_PHOTO_WORDS).toBe(words);
    for (const f of ["TermsSection", "PrivacySection"]) expect(flat(`src/pages/info/legal/${f}.tsx`), f).toContain("{JOB_PHOTO_WORDS}");
    const pages = ["TermsSection.tsx", "PrivacySection.tsx", "TermsSummaryEs.tsx", "PrivacySummaryEs.tsx", "legalHeadsEs.ts"];
    for (const f of pages) {
      const src = flat(`src/pages/info/legal/${f}`);
      expect(src, f).not.toMatch(/crop or blur/i);
      expect(src, f).not.toMatch(/photos from jobs, never|job photos \(never|de los trabajos, nunca su|trabajos \(nunca su/);
    }
    expect(enSettings["settings.sharePhotosWhere"]).toMatch(/ Photos aren't blurred\.$/);
    expect(es["settings.sharePhotosWhere"]).toMatch(/ Las fotos no se difuminan\.$/);
    expect(read("src/components/profile/SettingsTab.tsx")).toContain(`sub="${enSettings["settings.sharePhotosWhere"]}"`);
  });

  it("Terms and Privacy name the setting by that label and link to Settings", () => {
    for (const f of ["src/pages/info/legal/TermsSection.tsx", "src/pages/info/legal/PrivacySection.tsx"]) {
      const src = read(f);
      expect(src, f).toContain("&ldquo;{SHARE_JOB_PHOTOS_LABEL}&rdquo;");
      expect(src, f).toContain('to="/profile?tab=settings"');
    }
    const terms = read("src/pages/info/legal/TermsSection.tsx");
    expect(terms).toContain("A job’s photos are only used when BOTH the poster and the Helpr allow it.");
    expect(terms).toContain("It stops future posts; it can’t pull posts already shared.");
  });

  it("the setting shows the label and writes the member's own flag, checked", () => {
    const src = read("src/components/profile/SettingsTab.tsx");
    expect(src).toContain("label={SHARE_JOB_PHOTOS_LABEL}");
    expect(src).toContain('await supabase.from("profiles").update({ share_job_photos: next }).eq("user_id", profile.user_id).select("user_id"),');
    expect(src).toMatch(/unwrapMutation\(\s*await supabase\.from\("profiles"\)\.update\(\{ share_job_photos: next \}\)/);
  });

  it("the migration defaults the flag on and keeps the helper admin-only, never anon", () => {
    const dir = resolve(__dirname, "../../supabase/migrations");
    // The column's own migration, found by its slug: its functions have newer definitions, read below.
    const sql = readFileSync(resolve(dir, readdirSync(dir).find((f) => f.endsWith("_job_photos_share_opt_out.sql"))!), "utf8");
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS share_job_photos boolean NOT NULL DEFAULT true/);
    // The helper is read from the migration that defines it last (PRO-01 made it answer no for every job).
    const def = defs.get("job_photos_shareable")!;
    expect(def.stmt).toMatch(/IF NOT public\.has_role\(auth\.uid\(\), 'admin'\) THEN\s*RAISE EXCEPTION 'admin_only'/);
    const home = readFileSync(resolve(__dirname, "../../supabase/migrations", def.file), "utf8");
    expect(home).toMatch(/REVOKE ALL ON FUNCTION public\.job_photos_shareable\(uuid\) FROM PUBLIC, anon;/);
  });
});
