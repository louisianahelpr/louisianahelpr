import type { ReactNode } from "react";

/**
 * The landing's content measure (max-w-6xl, centred), the same one each landing section's inner column draws
 * (LandingBrowseShell, SectionsShowcase, HowItWorksSection, GiftGuidesBand). Index.tsx draws a band of its own (the 25
 * Days strip, V-052) inside it, so the strip lines up with the sections around it; a page under src/pages never writes
 * a capped column itself (pageColumnNotReCapped).
 */
export function LandingMeasure({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`mx-auto w-full max-w-6xl ${className}`.trim()}>{children}</div>;
}
