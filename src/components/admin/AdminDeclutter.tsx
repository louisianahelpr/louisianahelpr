import { useState } from "react";
import { Switch } from "@/components/ui/switch";
import { AdminViewShell } from "./AdminViewShell";
import { DeclutterReviewCard } from "./settings/DeclutterReviewCard";
import { DeclutterProblemsCard } from "./settings/DeclutterProblemsCard";
import { DeclutterWaitingOrdersCard } from "./settings/DeclutterWaitingOrdersCard";
import { DeclutterFlaggedSalesCard } from "./settings/DeclutterFlaggedSalesCard";
import { DeclutterOrderLookupCard } from "./settings/DeclutterOrderLookupCard";
import { MeetupSpotsCard } from "./settings/MeetupSpotsCard";
import { DeclutterShippingClaimsCard } from "./settings/DeclutterShippingClaimsCard";
import { DeclutterShippingTroubleCard } from "./settings/DeclutterShippingTroubleCard";
import { DonationPartnersCard } from "./settings/DonationPartnersCard";
import { DeclutterFunnelCard } from "./settings/DeclutterFunnelCard";
import { DeclutterPreviewCard } from "./settings/DeclutterPreviewCard";
import { DeclutterNeedsYou } from "./settings/DeclutterNeedsYou";
import { DeclutterStrikeAppealsCard } from "./settings/DeclutterStrikeAppealsCard";

/**
 * Design audit area 10 #2 (11-18): the Declutter admin work (problems queue, shipping claims, meetup spots,
 * donation partners, the funnel) sat at the bottom of Settings, under every switch. It is a queue someone works
 * daily, so it has its own row under Queues (adminNavGroups "declutter", with a badge: open problems plus claims
 * due). Guard: src/test/adminDeclutterView.test.ts.
 *
 * FTUD-209 (12-11): ten cards in one long scroll put safety and money below Review. A "Needs you" summary sits at the
 * top, and the cards run Problems > Sales waiting on a check > Waiting orders > Review > the rest.
 * FTUD-218 (12-11): the "Show test listings" switch on the Review card quietly changed five cards. It is one page-level
 * switch at the top now, "Show test accounts on this page"; each card still says when test accounts are in it.
 */
export default function AdminDeclutter() {
  const [showTest, setShowTest] = useState(false);
  return (
    <AdminViewShell>
      <label htmlFor="dcl-page-show-test" className="flex items-center justify-end gap-2 text-sm font-medium cursor-pointer" data-page-show-test="">
        Show test accounts on this page
        <Switch id="dcl-page-show-test" checked={showTest} onCheckedChange={setShowTest} />
      </label>
      <DeclutterNeedsYou includeTest={showTest} />
      <div id="dcl-problems"><DeclutterProblemsCard includeTest={showTest} /></div>
      {/* DEC-569 (12-03): sold listings that failed their check; pay the seller or send the refund to Problems. */}
      <div id="dcl-flagged"><DeclutterFlaggedSalesCard includeTest={showTest} /></div>
      {/* DEC-160 (12-03): paid pickups past their time with no tap; the quiet-porch staff alert opens here. */}
      <div id="dcl-waiting"><DeclutterWaitingOrdersCard includeTest={showTest} /></div>
      {/* DEC-492 (12-03): the one appeal each Declutter strike has; remove it or keep it. */}
      <div id="dcl-appeals"><DeclutterStrikeAppealsCard includeTest={showTest} /></div>
      <div id="dcl-review"><DeclutterReviewCard showTest={showTest} /></div>
      {/* DEC-570 (12-03): look up any order by name, email, item or id; the Problems card's order links here. */}
      <div id="dcl-find"><DeclutterOrderLookupCard includeTest={showTest} /></div>
      {/* FTUD-62 (12-11): failed labels, missed ship-by times and parcels with no scan for 5 days. */}
      <DeclutterShippingTroubleCard includeTest={showTest} />
      <DeclutterShippingClaimsCard includeTest={showTest} />
      <MeetupSpotsCard />
      <DonationPartnersCard />
      <DeclutterFunnelCard />
      <DeclutterPreviewCard />
    </AdminViewShell>
  );
}
