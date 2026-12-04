/**
 * Social pages (12-03, slice L2): small one-colour brand marks for the shop page's "Find us on" row (ShopSocialRow).
 * lucide-react 1.x has no brand icons, so these are inline SVGs drawn in currentColor, decorative only (the link
 * around each carries the aria-label).
 */
import type { ShopLinkKind } from "@/lib/shops/links";
import { ICON_STROKE_PX } from "@/lib/iconWeight";

type IconProps = { className?: string };

function InstagramIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={ICON_STROKE_PX} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      <rect x="3" y="3" width="18" height="18" rx="5" vectorEffect="non-scaling-stroke" />
      <circle cx="12" cy="12" r="4" vectorEffect="non-scaling-stroke" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function FacebookIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden focusable="false">
      <path d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.6-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.9v3h2.6V21h3z" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function TikTokIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden focusable="false">
      <path d="M16.6 3c.3 2.2 1.6 3.6 3.9 3.8v2.9c-1.4.1-2.6-.3-3.9-1.1v5.6c0 3.6-2.6 5.8-5.6 5.8-3.1 0-5.5-2.4-5.5-5.4 0-3.4 3-5.9 6.5-5.3v3c-1.6-.4-3.4.6-3.4 2.3 0 1.4 1.1 2.4 2.4 2.4 1.5 0 2.6-.9 2.6-2.9V3h3z" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export const SOCIAL_ICON: Record<ShopLinkKind, (p: IconProps) => JSX.Element> = {
  instagram: InstagramIcon,
  facebook: FacebookIcon,
  tiktok: TikTokIcon,
};
