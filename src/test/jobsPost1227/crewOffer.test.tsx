// @mutate supabase/migrations/20261228081332_crew_direct_offer_takes_a_spot.sql |     NEW.offered_to_helper_id := NULL; |     NEW.offered_to_helper_id := NEW.offered_to_helper_id;
// @mutate supabase/migrations/20261228081332_crew_direct_offer_takes_a_spot.sql |   EXCEPTION WHEN OTHERS THEN\n    v_seated := false; |   EXCEPTION WHEN unique_violation THEN\n    v_seated := false;
// @mutate src/components/postjob/CheckoutGlanceCard.tsx | crewSize > 1 ? (offerResponseHours === 1 | crewSize > 99 ? (offerResponseHours === 1
/**
 * JPO-16: a crew job offered to one Helpr is ONE SPOT offered to them; the others are open to everyone at once. The
 * offer used to be written as a one-person booking, which a crew refuses, so it could never be accepted and hid the job.
 *
 * The behaviour itself (every crew size, one offer and many, full crew, held card, no, run out, blocked, stuck rows) is
 * proven on the real functions in src/test/pglite/crewDirectOffer.pglite.mjs. Here: the two triggers keep their shape,
 * and the words on the form and on Review say the same thing.
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { resolve } from "node:path";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { DirectOfferBanner } from "@/pages/post-job/DirectOfferBanner";
import { CheckoutGlanceCard } from "@/components/postjob/CheckoutGlanceCard";

vi.mock("@/lib/posterIdAtOffer", () => ({ usePosterIdComesFirst: () => false, posterIdFirstLine: () => "" }));

const DEFS = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
const body = (n: string) => blankSqlComments(DEFS.get(n)?.stmt ?? "");

describe("JPO-16: a crew offer is one spot", () => {
  it("clears the offer off the job row before the broadcast triggers read it", () => {
    const b = body("jobs_crew_offer_leaves_the_job");
    expect(b).toMatch(/NEW\.is_group_job IS TRUE/);
    for (const col of ["offered_to_helper_id", "direct_offer_status", "direct_offer_expires_at"]) {
      expect(b).toMatch(new RegExp(`NEW\\.${col} := NULL;`));
    }
  });

  it("seats the Helpr the row named, and never stops the payment write", () => {
    const b = body("jobs_crew_offer_takes_a_spot");
    expect(b).toMatch(/INSERT INTO public\.group_job_helpers/);
    expect(b).toMatch(/v_helper uuid := OLD\.offered_to_helper_id/);
    expect(b).toMatch(/EXCEPTION WHEN OTHERS THEN\s+v_seated := false;/);
  });

  const banner = (crew: boolean) => {
    const { unmount } = render(<DirectOfferBanner offerToHelperName="Hallie Hebert" onCancel={() => {}} responseHours={24} onResponseHoursChange={() => {}} crew={crew} />);
    const text = document.body.textContent ?? "";
    unmount();
    return text;
  };
  it("the form says one spot is theirs and the rest are open, for a crew only", () => {
    expect(banner(true)).toMatch(/accept one spot on your crew\. Every other spot is open to all Helprs right away/);
    expect(banner(false)).toMatch(/accept before this job opens to all Helprs/);
  });

  const glance = (crewSize: number) => {
    const props = { title: "Move", description: "x", categoryLabel: "Moving", streetAddress: "1 Oak St", city: "Lafayette", addrState: "LA", zipCode: "70501",
      dateNeeded: "2027-01-10", startTime: "09:00", crewSize, imagePreviews: [], offerToHelperName: "Hallie Hebert", offerResponseHours: 24 } as unknown as React.ComponentProps<typeof CheckoutGlanceCard>;
    const { unmount } = render(<CheckoutGlanceCard {...props} />);
    const text = document.body.textContent ?? "";
    unmount();
    return text;
  };
  it("Review says the same", () => {
    expect(glance(2)).toMatch(/24 hours to take one spot\. The other spots are open to all Helprs/);
    expect(glance(2)).not.toMatch(/first look/);
    expect(glance(1)).toMatch(/first look for 24 hours, then open to all Helprs/);
  });
});
