import { useSearchParams } from "react-router-dom";
import { ShopsGate } from "@/components/shops/shopsUi";
import ShopsHomeView from "@/components/shops/ShopsHomeView";
import { SectionGateFrame } from "@/components/sections/SectionGateFrame";

/** "Opens soon" unless the hidden 'shops' switch is on (ShopsGate, Q2005); while it loads, the settled section header
 * (SectionGateFrame: no back arrow, owner 2026-10-28). */
export default function ShopsPage() {
  // SHO-004 (L91): with Shops switched off, the Orders tab still opens for a member with an open order; Browse stays
  // "Coming soon".
  const [params] = useSearchParams();
  return (
    <ShopsGate title="Shops" skeleton={<SectionGateFrame section="shops" label="Loading Shops" />} allowOpenOrders={params.get("tab") === "orders"}>
      <ShopsHomeView />
    </ShopsGate>
  );
}
