/**
 * DEC-563 (Declutter deep audit 12-03): on Selling, "Listed for you" (ListedForYouCard) rendered nothing until its own
 * declutter_listed_for_me read landed, so it popped in above "Your listings" after the list painted and pushed it down.
 * SellingView now waits for that read (an arrival gate, capped) and paints the card and the list together; the read is
 * started by DeclutterMemberHome with the tab row's reads, so the wait is usually nothing.
 *
 * @mutate src/components/declutter/DeclutterHomeView.tsx |   if (!topReady) return <DeclutterTabBones />; |   void topReady;
 * @mutate src/components/declutter/DeclutterHomeView.tsx |   useQuery({ queryKey: LISTED_FOR_ME_KEY, queryFn: fetchListedForMe, enabled: !!user?.id && view === "selling" }); |   void fetchListedForMe;
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";

const src = blankComments(readFileSync("src/components/declutter/DeclutterHomeView.tsx", "utf8"));
const body = (name: string) => {
  const at = src.indexOf(`function ${name}(`);
  expect(at, name).toBeGreaterThan(-1);
  const next = src.indexOf("\nfunction ", at + 10);
  return src.slice(at, next === -1 ? undefined : next);
};

describe("DEC-563: Selling paints Listed for you and the list together", () => {
  it("SellingView waits for the listed-for-me read before drawing the cards and the list", () => {
    const sv = body("SellingView");
    const gate = sv.search(/if \(!topReady\) return <DeclutterTabBones \/>;/);
    expect(gate).toBeGreaterThan(-1);
    expect(sv).toMatch(/const listedForMe = useQuery\(\{ queryKey: LISTED_FOR_ME_KEY, queryFn: fetchListedForMe \}\);/);
    expect(sv).toMatch(/const topReady = useArrivalGate\(true, !listedForMe\.isPending\);/);
    // The gate comes before the first card and the list.
    for (const el of ["<ListedForYouCard", "<ManagerWaitingForOkGate", "<MyListingsView"]) {
      const i = sv.indexOf(el);
      expect(i, el).toBeGreaterThan(gate);
    }
  });

  it("DeclutterMemberHome starts the read with the tab row's reads, only on Selling", () => {
    const home = body("DeclutterMemberHome");
    expect(home).toMatch(/useQuery\(\{ queryKey: LISTED_FOR_ME_KEY, queryFn: fetchListedForMe, enabled: !!user\?\.id && view === "selling" \}\);/);
  });
});
