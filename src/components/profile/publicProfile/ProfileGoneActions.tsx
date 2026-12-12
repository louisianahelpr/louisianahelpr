import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";
import { hasInAppHistory } from "@/lib/inAppHistory";

/**
 * Fix queue 1203 FTU-0232: the ways on from a profile that isn't there (/u/<unknown>, /user/<id> not found), the same
 * as /book's "This Helpr isn't available" (BookHelprRoute): Find a Helpr first, then Declutter, then home. The /user
 * card offered only "Browse jobs", even to someone who came from a Declutter listing.
 */
export function ProfileGoneActions({ signedIn }: { signedIn: boolean }) {
  const navigate = useNavigate();
  // V-190: a signed-in member who clicked a name gets back to where they were. "default" is a page opened cold (no back).
  const { key } = useLocation();
  const canGoBack = signedIn && hasInAppHistory(key);
  return (
    <div className="flex flex-col items-center gap-3" data-profile-gone-actions="">
      {canGoBack && (
        <Button type="button" className="btn-grad-primary rounded-full" onClick={() => (hasInAppHistory(key) ? navigate(-1) : navigate("/"))}>{wordInLang("pub.goBack", "Go back")}</Button>
      )}
      <Button asChild variant={canGoBack ? "outline" : "default"} className={canGoBack ? "rounded-full" : "btn-grad-primary rounded-full"}>
        <Link to="/helprs">{wordInLang("footer.findHelpr", "Find a Helpr")}</Link>
      </Button>
      <Button asChild variant="outline" size="sm" className="rounded-full">
        <Link to="/declutter">{wordInLang("pub.browseDeclutter", "Browse Declutter")}</Link>
      </Button>
      <Button asChild variant="outline" size="sm" className="rounded-full">
        <Link to={signedIn ? "/home" : "/"}>{wordInLang("pub.goHome", "Go home")}</Link>
      </Button>
    </div>
  );
}
