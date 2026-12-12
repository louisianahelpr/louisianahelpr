import { useLocation, useNavigate } from "react-router-dom";
import { hasInAppHistory } from "@/lib/inAppHistory";

/**
 * FTU-1254: the sell screens' back arrow goes back to where the member came from (Browse, Home, an item). Only a page
 * opened cold (no in-app history) falls back to the Selling tab.
 */
export function useSellBack(): () => void {
  const navigate = useNavigate();
  const { key } = useLocation();
  return () => (hasInAppHistory(key) ? navigate(-1) : navigate("/declutter?tab=selling"));
}
