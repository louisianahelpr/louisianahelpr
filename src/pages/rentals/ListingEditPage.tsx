import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { useParams } from "react-router-dom";
import { RentalsGate } from "@/components/rentals/rentalsUi";
import { RentalsGateFrame } from "@/components/rentals/RentalsSkeletons";
import ListingEditor from "@/components/rentals/listings/ListingEditor";

/** Homes -> Rent listing editor (new and edit): "Coming soon" unless the hidden 'rentals' switch is on (RentalsGate). */
export default function ListingEditPage() {
  const { id } = useParams();
  return (
    <RentalsGate title={t(id ? "hm.unit.editListing" : "hm.le.titleRent")} skeleton={<RentalsGateFrame title={t(id ? "hm.unit.editListing" : "hm.le.titleRent")} backTo="/rentals" label={t("hm.lv.loading")} />}>
      <ListingEditor />
    </RentalsGate>
  );
}
