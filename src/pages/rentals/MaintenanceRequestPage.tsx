import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { RentalsGate } from "@/components/rentals/rentalsUi";
import { useParams } from "react-router-dom";
import { MaintenanceRequestUnavailable, RentalsGateFrame, isRequestId } from "@/components/rentals/RentalsSkeletons";
import MaintenanceRequestView from "@/components/rentals/MaintenanceRequestView";

/** Rentals S1: "Coming soon" unless the hidden 'rentals' switch is on (RentalsGate);
 * while the switch loads, its real header (RentalsGateFrame). */
export default function MaintenanceRequestPage() {
  const { id } = useParams();
  return (
    <RentalsGate title={t("hm.req.formLabel")} skeleton={isRequestId(id) ? <RentalsGateFrame title={t("hm.req.formLabel")} backTo="/rentals" label={t("hm.load.request")} /> : <MaintenanceRequestUnavailable />}>
      <MaintenanceRequestView />
    </RentalsGate>
  );
}
