import { useRef, type ReactNode } from "react";
import { useGuideWords } from "../useGuideWords";
import type { PrintablePagePath } from "@/content/printables";
import { usePageMeta } from "@/hooks/usePageMeta";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { seasonPageMetaFor } from "@/lib/seasonPageMeta.mjs";
import { guideSeasonOver } from "@/lib/guideSeason.mjs";
import { GIFT_GUIDES_CSS } from "../giftGuidesStyles";
import { biggerGuideText } from "../biggerGuideText";
import { GIFT_WISH_CSS } from "../giftWishStyles";
import { giftGuides as G, type PageBanner } from "@/content/giftGuides";
import { GiftGuideTools } from "../GiftGuideShare";
import { GuidesTop } from "../GuidesTop";
import { GiftGuidesSidebar } from "../GiftGuidesSidebar";
import { GuidesDisclosure } from "../GuidesDisclosure";

/** Which head-row icons a frame page shows (GuidesFrame). */
type FrameTools = "all" | "share" | "none";
type FunPath = "/gift-guides/swipe" | "/gift-guides/planner" | "/gift-guides/draw-names" | PrintablePagePath;

/**
 * The shared shell's props for a fun page: the gift guides' public header, back to /gift-guides. Like every other gift
 * guides page the shell's own header row is off (hideHeader) and FunBody draws the guides' head row (holiday audit 1121
 * #13: the four fun pages had no search / My list heart / Share row and no left menu).
 */
export const funHeader = (title: string) => ({ title, backTo: "/gift-guides", bottomPaddingClassName: "pb-12 md:pb-16", wrapTitle: true, hideHeader: true });

/**
 * The body of the four fun pages (owner 2026-11-20), inside each page's own <PublicHeaderPage {...funHeader(title)}>
 * (the shared shell, src/test/shellConsistency.test.ts): the guides' own styles plus FUN_CSS and one centered column.
 * The three public pages take their head from PUBLIC_PAGE_META (the same words api/share.ts writes before JS); a
 * private page (a Secret Santa reveal) is noindex. `banner`: the page's banner words, by default its path's
 * (G.pageBanners, owner 11-22 #13).
 */
export function FunBody({ title, path, noindex, banner = G.pageBanners[path], tools = "all", unmarked = false, children }: { title: string; path: FunPath; noindex?: boolean; banner?: PageBanner; tools?: FrameTools; /** No menu row marked current (a private page that is not its path's menu entry). */ unmarked?: boolean; children: ReactNode }) {
  const meta = { ...PUBLIC_PAGE_META[path], ...seasonPageMetaFor(path, { guidesOver: guideSeasonOver() }) };
  usePageMeta(noindex ? { title: `${title} | Louisiana Helpr` /* FTU-1523: GUIDE_TITLE_SUFFIX */, description: meta.description, robots: "noindex", noCanonical: true } : meta);
  return (
    <>
      <style>{GIFT_GUIDES_CSS}{GIFT_WISH_CSS}{FUN_CSS}{biggerGuideText(GIFT_GUIDES_CSS + GIFT_WISH_CSS + FUN_CSS)}</style>
      <GuidesFrame title={title} path={path} banner={banner} tools={tools} unmarked={unmarked}>
        <div className="gg-fun w-full" data-gift-fun={path}>{children}</div>
      </GuidesFrame>
    </>
  );
}

/**
 * The gift guides' frame for a page outside GiftGuides.tsx (the fun pages, the printables, the Holiday Hub): the guides'
 * one top (GuidesTop: back arrow + "Holiday gift guides", search, My list heart and Share, the
 * phone's chip row, then the page's gingham banner holding its h1), then the page, the left menu and the disclosures
 * (holiday audit 1121 #13: the fun pages had no head row or menu). The caller brings GIFT_GUIDES_CSS. The disclosures
 * show only while the page carries an affiliate link (GuidesDisclosure, owner 11-22).
 * Owner 2026-11-22 #13 ("gifts tags and all the other sections should have the same top section as the guides and the
 * deals"): the banner replaces this morning's plain left serif title (polish audit 1122 #10).
 * `tools`: the head row's icons. "none" on the printables (owner 11-21: "remove the search, favorite ... just polish
 * this"; 11-22: "Same row, icons off there"): the title only. "share" on the Holiday Hub: Share only (owner 11-22: no
 * gift search beside the Hub's own lights search; 7:49 PM: "remove order by and the heart at the top ... i thought we
 * didnt do that for this section?"), so no My list heart there either.
 * No shipping pill (owner 11-22 8:58 PM took it off these free pages; owner 2026-11-24 ~8:30 PM, "Remove by Dec 15
 * everywhere", took it off every guides page).
 */
export function GuidesFrame({ title, path, banner, tools = "all", unmarked = false, children }: { title: string; path: string; banner: PageBanner; tools?: FrameTools; unmarked?: boolean; children: ReactNode }) {
  useGuideWords();
  const frame = useRef<HTMLDivElement>(null);
  return (
    <div className="gg w-full" data-gift-fun-frame="" ref={frame}>
      <GuidesTop backTo="/gift-guides" banner={banner}
        tools={tools === "none" ? null : <GiftGuideTools path={path} title={title} search={tools === "all"} heart={tools !== "share"} />} nav={{ active: null, page: unmarked ? undefined : path }} />
      {/* Page, then menu, then disclosures in the code (holiday audit 1121 #22 / #27), as on the guides. */}
      <div className="gg-layout">
        <div className="gg-main">{children}</div>
        <GiftGuidesSidebar active={null} page={unmarked ? undefined : path} />
        {/* Holiday audit 1121 (High): Swipe's Shop links and the planner's ideas are affiliate links (Amazon's among
            them), so a fun page that shows one ends with the same small muted line as the guides. Owner 11-22: a page
            with none (the printables, Secret Santa, the Holiday Hub) shows no line. */}
        <GuidesDisclosure scope={frame} data-gift-fun-disclosure="" />
      </div>
    </div>
  );
}

/** Scoped under .gg like the guides' own CSS, shipped in the fun pages' lazy chunks only. */
const FUN_CSS = `
/* Owner 2026-11-22 ("the box with the guides should fill the space to the edge of the red part above"; "needs to be wider
   like the rest"): the fun pages and the printables fill the content column to the banner's right edge, as the guides
   do; no 640px column. Long lines inside keep their own measure (.gg-fun-lead below). */
.gg-fun{margin:0;padding:4px 0 24px}
.gg-fun h2{font-size:20px;font-weight:700;margin:4px 0 6px;color:var(--gg-ink)}
.gg-fun-lead{color:var(--gg-muted);font-size:14px;line-height:1.5;margin:0 0 16px;max-width:72ch}
.gg-fun-card{border:1px solid var(--gg-line);border-radius:16px;background:hsl(var(--card));padding:16px;margin:0 0 14px}
.gg-fun-row{display:flex;gap:8px;align-items:center}
.gg-fun-row>input,.gg-fun-row>select{flex:1;min-width:0}
/* Typing boxes only (follow-up 1122): a radio or a checkbox keeps its own small size (NativeRadio: h-4 w-4 min-h-0), its
   44px tap target is the label around it; this rule had stretched every printables radio to a 44px box. :where() keeps
   the old weight, so the rules that tune one box below still win. */
.gg-fun input:where(:not([type=radio],[type=checkbox])),.gg-fun select{min-height:44px;font:500 15px Montserrat,sans-serif;padding:8px 12px;border:1px solid hsl(var(--input));border-radius:10px;background:hsl(var(--background));color:var(--gg-ink);min-width:0}
.gg-fun label{display:block;font-size:13px;font-weight:600;margin:12px 0 6px;color:var(--gg-ink)}
.gg-fun-list{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
.gg-fun-list>li{min-width:0}
.gg-fun-err{color:hsl(var(--destructive-ink));font-size:13px;font-weight:600;margin:8px 0 0}
.gg-fun-note{color:var(--gg-muted);font-size:12px;margin:10px 0 0}
.gg-fun-x{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;flex:none;border:0;background:transparent;border-radius:999px;color:var(--gg-muted);cursor:pointer;font-size:20px}
.gg-fun-big{font-size:28px;font-weight:800;margin:6px 0;color:var(--gg-olive);overflow-wrap:anywhere}
.gg-fun-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.gg-swipe-stage{position:relative;max-width:360px;margin:0 auto;touch-action:pan-y}
.gg-swipe-card{position:relative;border:1px solid var(--gg-line);border-radius:20px;background:hsl(var(--card));box-shadow:0 6px 20px rgba(0,0,0,.08);display:flex;flex-direction:column;align-items:center;padding:16px;user-select:none;transition:transform .32s cubic-bezier(.2,.9,.3,1.2);cursor:grab;animation:gg-swipe-in .24s ease-out}
.gg-swipe-card{touch-action:pan-y;-webkit-user-select:none;-webkit-touch-callout:none}
.gg-swipe-card img{-webkit-user-drag:none;user-drag:none;pointer-events:none}
.gg-swipe-card.is-dragging{transition:none;cursor:grabbing;will-change:transform}
.gg-swipe-ghost{position:absolute;top:0;left:0;right:0;z-index:2;pointer-events:none;animation:none}
@keyframes gg-swipe-in{from{scale:.96;opacity:.5}to{scale:1;opacity:1}}
@media (prefers-reduced-motion:reduce){.gg-swipe-card{transition:none;animation:none}.gg-swipe-ghost{display:none}}
.gg-swipe-card .gg-photo,.gg-swipe-card .gg-letter{width:220px;height:220px}
.gg-swipe-card .gg-thumb{width:220px;height:220px;object-fit:contain}
.gg-swipe-name{font-size:17px;font-weight:700;text-align:center;margin:12px 0 4px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.gg-swipe-meta{display:flex;gap:8px;align-items:center;font-size:13px;color:var(--gg-muted)}
.gg-swipe-tag{position:absolute;top:18px;font-size:18px;font-weight:800;padding:4px 10px;border-radius:8px;border:3px solid;opacity:0;pointer-events:none}
.gg-swipe-tag.save{left:18px;color:#3f7a2c;border-color:#3f7a2c;opacity:clamp(0,var(--swipe-p,0),1)}
.gg-swipe-tag.skip{right:18px;color:#b26862;border-color:#b26862;opacity:clamp(0,calc(var(--swipe-p,0) * -1),1)}
.gg-swipe-btns{display:flex;justify-content:center;gap:16px;margin:16px 0 4px}
.gg-swipe-btn{min-width:120px}
.gg-swipe-acts{align-items:center}
.gg-swipe-acts .gg-shop-btn{margin:0;padding:0 6px}
@media (max-width:479px){.gg-swipe-done .gg-fun-actions>a:not(.gg-link),.gg-swipe-done .gg-fun-actions>button:not(.gg-link){flex:1 1 100%}}
/* Owner 11-22 #16: Swipe's saved gifts as the guides' cards (the Top 10's card), in a grid: 2 across on a phone, 4 from
   768px (the Top 10 itself scrolls sideways on a phone and runs 5 across). */
.gg .gg-top10.gg-swipe-saved{grid-auto-flow:row;grid-auto-columns:auto;grid-template-columns:repeat(2,minmax(0,1fr));overflow:visible;gap:20px 12px;margin:12px 0 4px;padding:0}
@media (min-width:768px){.gg .gg-top10.gg-swipe-saved{grid-template-columns:repeat(4,minmax(0,1fr));gap:20px 16px}}
.gg-swipe-done-acts{align-items:center;column-gap:16px}
/* FTU-1501: under each saved card, who it is for and Remove (no heart). */
.gg-swipe-saved-for{display:flex;flex-wrap:wrap;align-items:center;column-gap:10px;margin-top:4px;font-size:13px;color:var(--gg-muted)}
.gg-plan-person{border:1px solid var(--gg-line);border-radius:16px;padding:12px;margin:0 0 12px;background:hsl(var(--card))}
.gg-plan-head{display:flex;gap:8px;align-items:center}
.gg-plan-head input{flex:1;min-width:0;font-weight:700}
.gg-plan-budget{width:110px;flex:none}
.gg-plan-bar{height:8px;border-radius:999px;background:hsl(var(--muted));overflow:hidden;margin:10px 0 4px}
.gg-plan-bar i{display:block;height:100%;background:var(--gg-olive)}
.gg-plan-bar i.over{background:#b26862}
.gg-plan-money{display:flex;justify-content:space-between;font-size:12.5px;color:var(--gg-muted)}
.gg-plan-money .over{color:#b26862;font-weight:700}
.gg-plan-idea{display:flex;gap:6px;align-items:center}
.gg-plan-check{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;flex:none;cursor:pointer}
.gg-plan-idea .gg-plan-iname{flex:1;min-width:0;font-size:14px;overflow-wrap:anywhere}
.gg-plan-idea.bought .gg-plan-iname{text-decoration:line-through;color:var(--gg-muted)}
.gg-plan-price{width:90px;flex:none}
.gg-plan-idea .gg-photo,.gg-plan-idea .gg-thumb{width:40px;height:40px;flex:none}
.gg-plan-idea .gg-letter{font-size:9px;overflow:hidden}
.gg-plan-iname-t{display:block}
.gg-plan-shop{display:inline-flex;align-items:center;min-height:44px;font-size:13px;font-weight:600}
.gg-money-box{position:relative;display:inline-flex;flex:none;align-items:center}
.gg-money-box .gg-money-sign{position:absolute;left:11px;top:50%;transform:translateY(-50%);font:500 15px Montserrat,sans-serif;color:var(--gg-muted);pointer-events:none}
/* The $ shows (follow-up 1122): the shared field's backdrop blur made the box its own layer, painted after the $ and
   over it (its fill is opaque here), so the $ never showed. No blur on a money box, as index.css does for any field
   with an icon over it; the box then paints first and the $ on top. */
.gg-fun .gg-money-box input{width:100%;padding-left:22px;-webkit-backdrop-filter:none;backdrop-filter:none}
.gg-plan-picker{padding:0;max-width:none}
.gg-plan-picker-chips{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}
.gg-plan-picks{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:minmax(0,1fr);gap:4px;max-height:min(52vh,440px);overflow-y:auto;overscroll-behavior:contain}
.gg-plan-pick{display:flex;gap:10px;align-items:center;width:100%;min-height:60px;padding:6px;border:0;border-radius:12px;background:transparent;text-align:left;cursor:pointer;color:var(--gg-ink)}
.gg-plan-pick:hover:not(:disabled){background:hsl(var(--muted))}
.gg-plan-pick:focus-visible{outline:2px solid hsl(var(--ring));outline-offset:2px}
.gg-plan-pick:disabled{cursor:default;opacity:.6}
.gg-plan-pick .gg-photo,.gg-plan-pick .gg-thumb{width:48px;height:48px;flex:none}
.gg-plan-pick-nm{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.gg-plan-pick-name{font-size:14px;font-weight:600;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.gg-plan-pick-nm small{font-size:13px;color:var(--gg-muted)}
.gg-plan-pick-act{flex:none;min-width:44px;text-align:center;font-size:13px;font-weight:700;color:var(--gg-olive)}
.gg-plan-pick-act.add{font-size:22px;font-weight:600;line-height:1}
@media (max-width:479px){.gg-plan-idea{gap:4px}.gg-plan-idea .gg-photo,.gg-plan-idea .gg-thumb{width:34px;height:34px}.gg-plan-idea .gg-plan-price{width:62px}}
.gg-plan-head .gg-plan-budget,.gg-fun-row>.gg-plan-price,.gg-plan-idea .gg-plan-price{flex:0 0 auto}
.gg-plan-totals{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:8px;text-align:center}
.gg-plan-totals b{display:block;font-size:18px}
.gg-plan-totals span{font-size:12px;color:var(--gg-muted)}
.gg-santa-link{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;border-top:1px solid var(--gg-line);padding:10px 0}
.gg-santa-link:first-child{border-top:0}
.gg-santa-link b{font-size:15px;overflow-wrap:anywhere}
.gg-santa-who{display:inline-flex;flex-wrap:wrap;align-items:baseline;gap:8px;min-width:0}
@media (max-width:479px){.gg-swipe-card{padding:12px}.gg-swipe-card .gg-photo,.gg-swipe-card .gg-letter,.gg-swipe-card .gg-thumb{width:150px;height:150px}.gg-swipe-name{margin-top:8px}.gg-swipe-btns{margin-top:12px}.gg-plan-budget{width:92px}.gg-plan-price{width:78px}}
/* Planner polish (owner 2026-11-22): one calm card per person, spacing on 8/12/16/24. */
.gg-plan-people{gap:16px}
.gg-plan-person{display:flex;flex-direction:column;gap:12px;padding:16px;margin:0;border-radius:16px}
.gg-plan-person>*{margin:0}
.gg-plan-sum{display:flex;flex-direction:column;gap:6px}
.gg-plan-sum .gg-plan-bar{height:6px;margin:0}
.gg-plan-ideas{gap:0}
.gg-plan-ideas>li+li{border-top:1px solid var(--gg-line)}
.gg-plan-idea{gap:8px;padding:6px 0}
.gg-fun label.gg-plan-check{display:inline-flex;margin:0}
.gg-plan-idea .gg-photo,.gg-plan-idea .gg-thumb{width:44px;height:44px}
.gg-plan-iname-t{font-size:14px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.gg-plan-shop{min-height:32px;font-size:13px}
.gg-plan-idea .gg-plan-price{width:76px}
.gg-fun .gg-plan-idea .gg-money-box input{height:40px;font-size:14px;padding-left:20px;padding-right:6px}
@media (max-width:479px){
.gg-plan-idea{display:grid;grid-template-columns:44px 40px minmax(0,1fr) 44px;grid-template-areas:"chk pic nm x" "chk pic pr x";column-gap:8px;row-gap:2px;align-items:center}
.gg-plan-idea>.gg-plan-check{grid-area:chk}
.gg-plan-idea>.gg-photo,.gg-plan-idea>.gg-letter{grid-area:pic;width:40px;height:40px}
.gg-plan-idea .gg-thumb{width:40px;height:40px}
.gg-plan-idea>.gg-plan-iname{grid-area:nm}
.gg-plan-idea>.gg-plan-price{grid-area:pr;justify-self:start;width:84px}
.gg-plan-idea>.gg-fun-x{grid-area:x}
}
.gg-plan-tools{display:flex;flex-direction:column;align-items:flex-start;gap:8px}
.gg-plan-tools>*{margin:0}
.gg-plan-tools .gg-anystore{align-self:stretch;margin:0}
.gg-plan-tools .gg-anystore-row button,.gg-plan-tools>a{height:44px;min-height:44px}
.gg-plan-acts{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:8px 16px;padding-top:12px;border-top:1px solid var(--gg-line)}
.gg-plan-share{flex:1 1 220px;min-width:0}
.gg-plan-share .gg-wish-share{margin:0}
.gg-plan-share .gg-wish-share-btn{height:44px;min-height:44px;padding:0 20px;font-size:14px}
.gg-plan-help{margin:8px 0 0;font-size:12px;line-height:1.45;color:var(--gg-muted)}
.gg-fun .gg-plan-remove{flex:none;margin:0 0 0 auto;min-height:44px;padding:0 4px;background:transparent;font-size:13px;font-weight:500;color:var(--gg-muted);text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--gg-line)}
.gg-fun .gg-plan-remove:hover{color:hsl(var(--amber-ink));background:transparent}
.gg-plan-add{gap:8px;margin:16px 0 0}
.gg-plan-add input{height:44px;min-height:44px}
.gg-plan-add .gg-plan-add-btn{flex:none;height:44px;min-height:44px;padding:0 18px;font-size:14px}
.gg-plan-add .gg-plan-budget{width:96px}
/* PUB-16 (audit 12-27): on a phone the name shared its line with the budget and the button, 91px wide at 375 and 36px at
   320, so a name like Grandma Josephine read Grandm. It has its own line there. */
@media (max-width:479px){.gg-plan-add{flex-wrap:wrap}.gg-plan-add>input{flex:1 1 100%}.gg-plan-add>.gg-plan-budget{flex:1 1 96px}.gg-plan-add>.gg-plan-add-btn{padding:0 12px}}
.gg-plan-steps{margin:8px 0 0;padding-left:22px;font-size:14px;line-height:1.5;color:var(--gg-ink)}
.gg-plan-example{margin:10px 0 0;padding:10px 12px;border:1px dashed var(--gg-line);border-radius:10px;font-size:14px;color:var(--gg-muted)}
.gg-plan-example span{margin-right:6px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
.gg-fun .gg-mylists-shareall{margin:16px 0 0}
.gg-fun .gg-mylists-shareall .gg-price-note{margin:8px 0 0;font-size:12px}
.gg-alerts{display:flex;flex-direction:column;gap:8px;margin:24px 0 0}
.gg-alerts>*{margin:0}
.gg-alerts-t{font-size:15px;font-weight:700;color:var(--gg-ink)}
.gg-alerts-lead{font-size:13px;line-height:1.45;color:var(--gg-muted)}
.gg-alerts input[type=email]{height:44px}
.gg-fun label.gg-alerts-consent{display:flex;align-items:flex-start;gap:10px;min-height:44px;margin:4px 0 0;padding:2px 0;font-size:13px;font-weight:500;line-height:20px;color:var(--gg-ink);cursor:pointer}
.gg-alerts-consent>button{flex:none;margin-top:2px}
.gg-alerts-small{font-size:12px;line-height:1.45;color:var(--gg-muted)}
.gg-alerts .gg-alerts-btn{align-self:flex-start;height:44px;min-height:44px;padding:0 20px;font-size:14px;margin-top:4px}
.gg-alerts .gg-link{align-self:flex-start}
.gg-plan-sync{margin:24px 0 0;font-size:12px;line-height:1.5}
.gg-plan-sync .gg-link{display:inline;min-height:0;padding:12px 0;font-size:12px;font-weight:600;text-decoration:underline;text-underline-offset:2px}
.gg-plan-more{display:flex;flex-wrap:wrap;gap:0 20px;margin:4px 0 0}
.gg-plan-more .gg-link{font-size:14px;font-weight:700}
`;
