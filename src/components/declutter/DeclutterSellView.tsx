/**
 * /declutter/sell: ONE screen for a new listing and for a saved draft (?item=<id>). FTU-0855: a draft used to open a
 * separate five-step form with its own words; it now opens on the same screen, filled in (SellOneScreen).
 */
import { useSearchParams } from "react-router-dom";
import { SellOneScreen } from "./SellOneScreen";

export default function SellFlow() {
  const [params] = useSearchParams();
  return <SellOneScreen itemId={params.get("item")} />;
}
