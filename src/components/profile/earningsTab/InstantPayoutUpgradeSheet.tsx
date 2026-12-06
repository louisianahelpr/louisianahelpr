import { Zap } from "lucide-react";
import ProUpgradeSheet from "@/components/ProUpgradeSheet";
import { instantPayoutFeeLabel, instantPayoutMinLabel } from "@/lib/instantPayoutFee";

/** Money's paywall for Cash out instantly (EarningsTab mounts it only while memberships are on). */
export function InstantPayoutUpgradeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <ProUpgradeSheet
      open={open}
      onClose={onClose}
      icon={Zap}
      // Title Case, no full stop — the only popup title in the app that
      // was sentence-cased with a period, sitting one tap away from
      // "Cash Out Instantly" (InstantPayoutDialog). Named for what the
      // sheet does (unlock), not the feature it gates, so the two are
      // distinguishable when read aloud.
      title="Unlock instant cash out"
      body="Skip the 1–2 business day wait. Subscribed Helprs can route earnings to a debit card in about 30 minutes."
      perks={[
        "Instant payouts to debit card (~30 min)",
        // Derived from the instant-payout authority, never hand-typed. This
        // line used to read "Stripe's standard 3% + $1 fee applies" — a fee
        // that is neither Stripe's nor charged: instant payout is a flat
        // percent of the amount cashed out with NO fixed add-on, and at the
        // $25 floor the invented "+ $1" more than doubled the real fee
        // ($1.75 quoted vs $0.75 charged).
        `${instantPayoutFeeLabel()} per instant cash-out · ${instantPayoutMinLabel()} minimum`,
        "Plus every other subscriber perk on your plan",
      ]}
      // Basic unlocks instant payouts (TIER_PERKS.basic) — the paywall
      // names the CHEAPEST tier that actually opens the gate, not Pro.
      requiredTier="basic"
    />
  );
}
