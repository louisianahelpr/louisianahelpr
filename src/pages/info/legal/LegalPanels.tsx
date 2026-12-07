import { TabsContent } from "@/components/ui/tabs";
import { TermsContent } from "./TermsSection";
import { CommunityContent } from "./CommunitySection";
import { PrivacyContent } from "./PrivacySection";

// Moved out of Legal.tsx unchanged (Q806).
// V-008 (first-time user visual audit 12-03, High): each panel used to fade in from opacity 0 on mount (the `fade-in`
// keyframe, 350 ms, fill `both`), so the Terms, Privacy and Rules text first painted see-through and the desktop
// shots of /legal, /terms, /privacy and /rules caught it pale grey, "as if disabled or still loading". The legal text
// now paints at full strength at once, as the page change itself does since Q1356 (owner 10-12: no page-change fade).
export function LegalPanels() {
  return (
    <>
      <TabsContent value="terms" className="mt-0" style={{ paddingBottom: "1rem" }}>
        <div key="terms-panel">
          <TermsContent />
        </div>
      </TabsContent>
      <TabsContent value="community" className="mt-0" style={{ paddingBottom: "1rem" }}>
        <div key="community-panel">
          <CommunityContent />
        </div>
      </TabsContent>
      <TabsContent value="privacy" className="mt-0" style={{ paddingBottom: "1rem" }}>
        <div key="privacy-panel">
          <PrivacyContent />
        </div>
      </TabsContent>
    </>
  );
}
