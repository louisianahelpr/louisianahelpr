// @mutate src/lib/contactLeakField.ts | ?? contactLeakFieldError(p.skills, "what you help with") | 
// @mutate src/lib/contactLeakField.ts | .filter((h) => field !== "name" \|\| h.type === "phone_number" \|\| h.type === "email"); | ;
// @mutate src/components/profile/CredentialsTab.tsx | toast.error(contactLeakRejectionMessage(err) ?? mutationErrorMessage(err, wordInLang("jt.cred.weCouldntSaveYourBusiness" | toast.error(mutationErrorMessage(err, wordInLang("jt.cred.weCouldntSaveYourBusiness"
// @mutate src/pages/profile/Profile.tsx | ...(hasIdBadge(profile?.idv_status) ? {} : { full_name: merged }) | full_name: merged
// @mutate supabase/migrations/20261228063354_profile_text_has_no_phone_numbers.sql | BEFORE INSERT OR UPDATE OF bio, skills, location, business_name, full_name ON | BEFORE INSERT OR UPDATE OF bio ON
// @mutate supabase/migrations/20261228063355_verified_name_is_locked.sql |   IF OLD.idv_status IS DISTINCT FROM 'verified' |   IF true
// @mutate supabase/migrations/20261228063349_crew_members_earn_the_referral_bonus.sql | SELECT DISTINCT x.u FROM unnest(public.job_booked_helpr_ids(NEW.id) \|\| NEW.customer_id) AS x(u) | SELECT DISTINCT x.u FROM unnest(ARRAY[NEW.helper_id, NEW.customer_id]) AS x(u)
/*
 * PRO-13 and PRO-14 (audit 12-27). A phone number was refused in "About you" and saved in skills and Area, both public;
 * a verified name was locked on screen only. PRO-03: a crew job settles the referral bonus for each person on it. The
 * database rules run on every migration in src/test/pglite/profileRules1227.pglite.mjs; here: the form checks every
 * public field first, reads the server's own words, never sends a verified name, and the rules stay in place.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contactLeakFieldError, contactLeakRejectionMessage, profileContactLeak } from "@/lib/contactLeakField";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const ROOT = join(__dirname, "../..");
const defs = effectiveDefs(join(ROOT, "supabase/migrations"));
const clean = { bio: "I mow lawns.", skills: "Yard work", location: "Lafayette", name: "Hal Helpr" };

describe("PRO-13: no phone number in any public profile field", () => {
  it("the form catches each one, in plain words", () => {
    expect(profileContactLeak(clean)).toBeNull();
    expect(profileContactLeak({ ...clean, skills: "Call 337-555-0199 for cheap yard work" })).toMatch(/in what you help with \("337-555-0199"\)\. Keep contact details and payment off your profile/);
    expect(profileContactLeak({ ...clean, location: "Lafayette - text 337-555-0199" })).toMatch(/in your area/);
    expect(profileContactLeak({ ...clean, name: "Hal 337-555-0199" })).toMatch(/in your name/);
    expect(contactLeakFieldError("337-555-0199", "job title")).toMatch(/in the job title/);
  });
  it("a name is refused only for a phone number or an email, and only when it changes", () => {
    expect(profileContactLeak({ ...clean, name: "Zelle Landry" })).toBeNull();
    expect(profileContactLeak({ ...clean, name: "hal@example.test" })).toMatch(/in your name/);
    expect(profileContactLeak({ ...clean, name: "Hal 337-555-0199", savedName: "Hal 337-555-0199" })).toBeNull();
    expect(profileContactLeak({ ...clean, skills: "Pay me on Zelle" })).toMatch(/in what you help with/);
    expect(blankComments(readFileSync(join(ROOT, "src/pages/profile/Profile.tsx"), "utf8"))).toContain("savedName: profile?.full_name");
  });
  it("the business name's refusal shows the database's reason", () => {
    expect(blankComments(readFileSync(join(ROOT, "src/components/profile/CredentialsTab.tsx"), "utf8"))).toMatch(/toast\.error\(contactLeakRejectionMessage\(err\) \?\? mutationErrorMessage\(err, wordInLang\("jt\.cred\.weCouldntSaveYourBusiness"/);
  });
  it("and shows the server's own refusal when it gets there first", () => {
    for (const where of ["what you help with", "your area", "your business name", "your name", "your bio"]) {
      const message = `Phone number detected in ${where}. Keep contact details and payment off your profile; hiring and payment happen in the app.`;
      expect(contactLeakRejectionMessage({ code: "23514", message })).toBe(message);
    }
  });
  it("the database checks the same fields", () => {
    const def = defs.get("reject_contact_leak_in_profile")!;
    for (const col of ["skills", "location", "business_name", "full_name"]) expect(blankSqlComments(def.stmt)).toContain(`NEW.${col}, OLD.${col}`);
    expect(blankSqlComments(readFileSync(join(ROOT, "supabase/migrations", def.file), "utf8"))).toContain("BEFORE INSERT OR UPDATE OF bio, skills, location, business_name, full_name ON public.profiles");
  });
});

describe("PRO-14: a verified name", () => {
  it("is refused by its own rule in the database, and never sent by the form", () => {
    expect(blankSqlComments(defs.get("profiles_verified_name_is_locked")!.stmt)).toMatch(/IF OLD\.idv_status IS DISTINCT FROM 'verified'/);
    expect(blankComments(readFileSync(join(ROOT, "src/pages/profile/Profile.tsx"), "utf8"))).toContain("...(hasIdBadge(profile?.idv_status) ? {} : { full_name: merged })");
  });
});

describe("PRO-03: a crew job counts for each person on it", () => {
  it("in both referral functions", () => {
    expect(blankSqlComments(defs.get("check_referral_bonus")!.stmt)).toContain("public.job_booked_helpr_ids(NEW.id) || NEW.customer_id");
    expect(blankSqlComments(defs.get("referral_member_has_completed_job")!.stmt)).toContain("WHERE g.helper_id = p_user AND j.status = 'completed'");
  });
});
