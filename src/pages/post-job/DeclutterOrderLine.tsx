import { useSearchParams } from "react-router-dom";
import { wordInLang } from "@/lib/i18n/inLang";

/** DEC-558: an Add a Helpr post says where it came from and whose address goes where (the seller's is never shared). */
export function DeclutterOrderLine() {
  const [params] = useSearchParams();
  const move = params.get("help") === "move";
  return (
    <p data-testid="declutter-order-line" className="rounded-[20px] liquid-glass p-card text-sm">
      {move
        ? wordInLang("decl.addHelpr.postLineMove", "For your Declutter purchase. Check the details, then set the pay. Add where it's going on When and where; the seller's address is never shared.")
        : wordInLang("decl.addHelpr.postLine", "For your Declutter purchase. Check the details, then set the pay. Add your own address on When and where; the seller's address is never shared.")}
    </p>
  );
}
