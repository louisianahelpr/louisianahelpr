import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { useParams } from "react-router-dom";
import { RentalsGate } from "@/components/rentals/rentalsUi";
import { RentalsGateFrame } from "@/components/rentals/RentalsSkeletons";
import ListingView, { ListingUnavailable, isListingId } from "@/components/rentals/listings/ListingView";

/** Homes -> Rent listing page: "Coming soon" unless the hidden 'rentals' switch is on (RentalsGate). */
export default function ListingPage() {
  const { id } = useParams();
  return (
    <RentalsGate title={t("hm.lv.home")} skeleton={isListingId(id) ? <RentalsGateFrame title={t("hm.lv.home")} backTo="/rentals" label={t("hm.lv.loading")} /> : <ListingUnavailable />}>
      <ListingView />
    </RentalsGate>
  );
}
