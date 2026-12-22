/**
 * /declutter/sell: a new listing and a saved draft (?item=<draft id>) are the SAME one screen (SellOneScreen; owner
 * 2026-10-29: "ai should always be doing most of the work for declutter listing"; DEC-313). The five steps a draft used
 * to walk through are gone: it opens filled in, on the same photos, summary card and settings rows as a new listing.
 */
import { useSearchParams } from "react-router-dom";
import { SellOneScreen } from "./SellOneScreen";

export default function SellFlow() {
  const [params] = useSearchParams();
  const itemId = params.get("item");
  return <SellOneScreen key={itemId ?? "new"} itemId={itemId} />;
}
