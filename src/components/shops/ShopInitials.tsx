/**
 * V-440: a shop with no logo shows ITS OWN initials (up to two letters) on a tint picked from its name, never one bare
 * letter on white: a lone "H" in a circle read as the Louisiana Helpr logo, so a stranger's shop looked official.
 */
import { placeholderToneClass } from "@/components/ui/PhotoPlaceholder";

/** "Bayou Candle Co" -> "BC"; "Pralines" -> "P"; "" -> "". Letters and digits only. */
export function shopInitials(name: string): string {
  const words = name.trim().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
  return words.slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("");
}

/** Fills the logo box it sits in (round on a card, rounded square on the shop page). */
export function ShopInitials({ name, className = "" }: { name: string; className?: string }) {
  return (
    <span data-shop-initials="" aria-hidden className={`flex h-full w-full items-center justify-center font-bold ${placeholderToneClass(name)} ${className}`}>
      {shopInitials(name)}
    </span>
  );
}
