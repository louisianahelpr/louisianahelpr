import type { ReactNode } from "react";
import { GiftOut } from "./GiftOut";

/**
 * A pick's photo-and-name block: the outbound link, or (`plain`, a sponsor with no page of its own) the same block
 * with no link.
 *
 * Walk 12-1 #170 (owner 11-24: the website does not link to /25days, Facebook only): a sponsor with no page of its own
 * keeps its row (photo, name, gift type, heart) but the row is not a link. It used to open our 25 Days page in a new
 * tab marked rel="sponsored" (consistency audit 1122 #10).
 */
export function PickLink({ href, plain, children }: { href: string; plain: boolean; children: ReactNode }) {
  if (plain) return <div className="gg-item gg-item-plain" data-gift-title-link="" data-gift-no-link="">{children}</div>;
  return <GiftOut href={href} className="gg-item" data-gift-title-link="">{children}</GiftOut>;
}
