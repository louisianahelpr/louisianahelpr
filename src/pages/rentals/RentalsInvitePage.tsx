import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import "@/lib/i18n/enRentalsGate";
import { RentalsGate } from "@/components/rentals/rentalsUi";
import { RentalsGateFrame } from "@/components/rentals/RentalsSkeletons";
import RentalsInviteView from "@/components/rentals/RentalsInviteView";

/** Rentals S1: "Coming soon" unless the hidden 'rentals' switch is on (RentalsGate);
 * while the switch loads, its real header (RentalsGateFrame). */
export default function RentalsInvitePage() {
  return (
    <RentalsGate invite skeleton={<RentalsGateFrame title={t("homes.gate.inviteTitle")} backTo="/rentals" label={t("hm.invite.loading")} />}>
      <RentalsInviteView />
    </RentalsGate>
  );
}
