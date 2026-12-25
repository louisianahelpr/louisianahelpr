import { Store } from "lucide-react";
import { PolicyRowItem, PolicySection } from "@/components/policy/CollapsedPolicy";
import { useFeature } from "@/hooks/useFeature";
import { DECLUTTER_BUYER_FEE_WORDS } from "@/lib/declutter/money";
import { SHOP_STRIKE_LIMIT } from "@/lib/shops/strikeLimit";

/**
 * SHO-503 / SHO-509 (2026-12-24): what the Terms and Privacy Policy say about Shops. Shops has not launched, so both
 * parts show only where the `shops` switch is on for the viewer. Each line says what the order code already does.
 * Guard: src/test/legalWords1224.test.tsx.
 */
export function ShopsTermsSection() {
  const shopsOn = useFeature("shops");
  if (!shopsOn) return null;
  return (
    <PolicySection icon={Store} title="Shops" subtitle="Ordering from a local shop, and selling as one">
      <PolicyRowItem
        icon={Store}
        title="Ordering from a shop"
        body={
          <>
            <p><strong className="text-foreground">Who you buy from:</strong> the shop makes and sells the item. Louisiana Helpr takes the payment and pays the shop.</p>
            <p><strong className="text-foreground">What you pay:</strong> the items, a service fee of {DECLUTTER_BUYER_FEE_WORDS}, the shop’s delivery fee if you choose delivery, and sales tax where it applies. You see the total before you order.</p>
            <p><strong className="text-foreground">When you’re charged:</strong> we hold the amount on your card when you order. The shop has 24 hours to accept, and you are charged only if it does.</p>
            <p><strong className="text-foreground">Cancelling:</strong> each shop’s cancel rule is on the order screen before you pay. If the shop cancels an order it accepted, you get all your money back.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Store}
        title="Selling as a shop"
        body={
          <>
            <p><strong className="text-foreground">Getting paid:</strong> we pay the shop 24 hours after the buyer gets the order, if no problem is reported.</p>
            <p><strong className="text-foreground">Strikes:</strong> cancelling an order you accepted is a strike, and so is a buyer not showing up. A strike lasts one year. At {SHOP_STRIKE_LIMIT} strikes you can’t order or sell in Shops until one ends.</p>
          </>
        }
      />
    </PolicySection>
  );
}

/** The Privacy Policy's Shops row; PrivacySection shows it only where the switch is on. */
export const SHOPS_PRIVACY_BODY = (
  <>
    <p><strong className="text-foreground">What a shop sees:</strong> your first name and your order. If you choose delivery, it sees your street address only after it accepts.</p>
    <p><strong className="text-foreground">What a buyer sees:</strong> the shop’s page. A private pickup address shows only after the shop accepts the order or a preorder is paid.</p>
    <p><strong className="text-foreground">What we check:</strong> shop photos, and copies of food permits, which our team reads.</p>
    <p><strong className="text-foreground">Sales tax:</strong> we send the order’s address to Stripe to work out the tax.</p>
  </>
);
