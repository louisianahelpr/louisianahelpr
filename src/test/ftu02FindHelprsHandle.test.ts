// @mutate src/pages/helprs/findHelprsModel.ts | return h.handle ? `/u/${encodeURIComponent(h.handle)}` : fallback(h.user_id); | return fallback(h.user_id);
/** FTU-0231 / FTU-0206 (audit 12-16 lane ftu-02): Find a Helpr links straight to /u/<handle> and never says "near you". */
import { describe, expect, it } from "vitest";
import { directoryProfilePath } from "@/pages/helprs/findHelprsModel";
import { memberProfilePath } from "@/lib/profileLink/memberProfilePath";
import { enPublic } from "@/lib/i18n/enPublic";
import { readSource } from "@/test/helpers/walkSource";

describe("Find a Helpr profile links", () => {
  it("a Helpr with a handle opens /u/<handle> in one read", () => {
    expect(directoryProfilePath({ user_id: "u1", handle: "ben-t" }, memberProfilePath)).toBe("/u/ben-t");
  });
  it("no handle falls back to the /user/<id> forward", () => {
    expect(directoryProfilePath({ user_id: "u1", handle: null }, memberProfilePath)).toBe(memberProfilePath("u1"));
  });
  it("every card link on /helprs goes through it", () => {
    const page = readSource("src/pages/helprs/FindHelprs.tsx") ?? "";
    expect(page).not.toContain("memberProfilePath(h.user_id)");
    expect(page.match(/directoryProfilePath\(h, memberProfilePath\)/g)?.length).toBe(3);
  });
  it("the loading line and intro don't promise 'near you' (the list is not by distance)", () => {
    expect(enPublic["pub.helprs.loading"]).toBe("Finding Helprs…");
    expect(enPublic["pub.helprs.intro"]).not.toMatch(/near you/);
  });
});
