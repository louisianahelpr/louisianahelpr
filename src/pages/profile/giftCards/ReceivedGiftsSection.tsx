import type { ReactNode } from "react";
import { wordInLang } from "@/lib/i18n/inLang";
import { ErrorState } from "@/components/ui/ErrorState";
import { OfflineEmptyState } from "@/components/ui/OfflineEmptyState";
import { CreditCard } from "./CreditCard";
import { EmptyState } from "./EmptyState";
import { giftSplitSummary } from "./giftSplit";
import { ReceivedListSkeleton } from "./ListSkeleton";
import { GIFT_RECEIVED_ID } from "./useShowReceivedGifts";
import type { GiftCardRow } from "./types";

/**
 * "Gift cards sent to you", split out of GiftCard.tsx (fix queue 12-03 Q3-20, FTU-1342) so the tab can draw it FIRST
 * for someone who has a gift to spend or just opened a claim link, and under the send form for everyone else.
 * `hero` (ReceivedGiftHero) sits inside the block, so the scroll to GIFT_RECEIVED_ID shows it too.
 */
export function ReceivedGiftsSection({
  hero, listsLoading, receivedOffline, receivedFailed, receivedFetching, myReceived, currentUserId, claiming,
  onRetry, onRedeem, onShop, onClaim,
}: {
  hero?: ReactNode;
  listsLoading: boolean;
  receivedOffline: boolean;
  receivedFailed: boolean;
  receivedFetching: boolean;
  myReceived: GiftCardRow[];
  currentUserId: string | null;
  claiming: boolean;
  onRetry: () => void;
  onRedeem: (creditId: string) => void;
  onShop: () => void;
  onClaim: (token: string) => void;
}) {
  return (
    <div id={GIFT_RECEIVED_ID} className="scroll-mt-4">
      {hero}
      <p className="text-ds-13 font-sans font-semibold mb-3" style={{ color: "hsl(var(--ink-deep))" }}>
        {wordInLang("gc.received", "Gift cards sent to you")}
      </p>
      {listsLoading ? (
        <ReceivedListSkeleton />
      ) : receivedOffline ? (
        <div className="flex">
          <OfflineEmptyState
            title={wordInLang("gc.offlineTitle", "You're offline.")}
            retryLabel={wordInLang("core.tryAgain", "Try again")}
            body={wordInLang("gc.receivedOffline", "Gift cards sent to you will load here as soon as you're back online.")}
            onRetry={onRetry}
          />
        </div>
      ) : receivedFailed ? (
        <div className="flex">
          <ErrorState
            variant="inline"
            title={wordInLang("gc.receivedFailedTitle", "We couldn't load your gift cards.")}
            body={wordInLang("gc.receivedFailedBody", "Any gift card sent to you is still yours — we just couldn't reach it right now. Tap Try again.")}
            onRetry={onRetry}
            retryLabel={wordInLang("core.tryAgain", "Try again")}
            retryDisabled={receivedFetching}
          />
        </div>
      ) : myReceived.length === 0 ? (
        <EmptyState message={wordInLang("gc.receivedEmpty", "When someone sends you a Helpr gift card, it'll show up here.")} />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {myReceived.map((credit) => (
            <CreditCard
              key={credit.id}
              credit={credit}
              split={giftSplitSummary(credit, myReceived)}
              perspective="received"
              currentUserId={currentUserId}
              onRedeem={onRedeem} onShop={onShop}
              onClaim={onClaim}
              claiming={claiming}
            />
          ))}
        </div>
      )}
    </div>
  );
}
