import { useEffect } from "react";
import { useSectionsOpen } from "@/components/landing/useSectionsOpen";

/**
 * SHO-019: tells the footer Shops is open to everyone (features_open_to_everyone, the landing's own answer). Draws
 * nothing. Its own chunk, mounted only once the footer is near the screen, so no public page's first paint carries it.
 * A failed read says nothing and the footer stays as it was. Guard: src/test/fixQueue1203/q2-09.test.tsx.
 */
export default function FooterShopsCheck({ onOpen }: { onOpen: () => void }) {
  const { open } = useSectionsOpen(true);
  const shops = !!open?.has("shops");
  useEffect(() => {
    if (shops) onOpen();
  }, [shops, onOpen]);
  return null;
}
