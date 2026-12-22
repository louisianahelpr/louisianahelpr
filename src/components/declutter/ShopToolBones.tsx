/** Its own small file (Q178): the Selling tab holds the cards' place with it while their code is fetched. */

/** The Shop sale and Away cards' floor, shared by their bones so neither pops in (11-20 #13). */
export const SHOP_TOOL_MIN = "min-h-[172px] sm:min-h-[136px]";

/** The place a shop tool card holds while its read is on the way. */
export function ShopToolBones({ name }: { name: string }) {
  return <div className={`${SHOP_TOOL_MIN} animate-pulse rounded-[20px] bg-muted/60`} data-shop-tool-bones={name} aria-hidden />;
}
