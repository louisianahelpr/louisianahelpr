import { useContext } from "react";
import { UNSAFE_LocationContext } from "react-router-dom";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useAuthReady } from "@/hooks/useAuthReady";
import { isGuestPublicFrameRoute, isGuestViewer } from "@/lib/guestPublicFrame";

/**
 * Q2784 + Q2785: true on the web for a guest on a guest-reachable app page (GUEST_PUBLIC_FRAME_ROUTES,
 * src/lib/guestPublicFrame.ts). AppPage and SectionScreen then draw PublicLayout (the public header and footer,
 * document scroll) instead of AppShell.
 * Guard: src/test/guestPagesWearPublicFrame.test.tsx.
 */
export function useGuestPublicFrame(): boolean {
  // The context, not useLocation(): AppPage and SectionScreen also render in tests with no router, where useLocation
  // throws. Outside a router the location is null, and the frame stays AppShell.
  const pathname = useContext(UNSAFE_LocationContext)?.location?.pathname ?? null;
  const { user, isReady } = useAuthReady();
  const desktop = useIsWebDesktop();
  // Owner 12-21 (quiet list): a phone's guest Declutter is Jobs' twin, the app's own frame with the shared tab row, so
  // moving between the two tabs keeps one header. Desktop, and every other page here, keeps the public frame.
  if (pathname === "/declutter" && !desktop) return false;
  return pathname !== null && isGuestViewer(user, isReady) && isGuestPublicFrameRoute(pathname);
}
