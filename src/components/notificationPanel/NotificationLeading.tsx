import { UserAvatar } from "@/components/UserAvatar";
import { typeIcons, MONEY_TYPES, goodMoneyGlyph, isShopsMoneyNotice, isDeclutterChatOrHoldNotice } from "./notificationPanelHelpers";
import type { NotificationFace } from "./useNotificationFaces";
import type { Notification } from "./types";

/**
 * The start of a bell row. Q2037: a job notice caused by a member shows that member's photo (or initials) in place of
 * the type icon. Every other notice shows its type icon bare, in its tone's colour (polish audit 11-27 #13: no tinted
 * circle behind it; owner rule, no icons in circles).
 */
export function NotificationLeading({ n, face }: { n: Notification; face: NotificationFace | undefined }) {
  if (n.actor_id && face) {
    return (
      <UserAvatar
        data-notif-face=""
        userId={n.actor_id}
        src={face.avatarUrl}
        name={face.name}
        pixelSize={40}
        className="shrink-0 w-10 h-10"
      />
    );
  }
  const moneyKind = MONEY_TYPES.has(n.type);
  // SHO-495: a Shops money notice (paid, refunded, accepted with the charge) keeps the money tint it had as 'payment'.
  const money = moneyKind || isShopsMoneyNotice(n);
  // Design audit 11-17 #28: every non-money notice sat on the same grey circle. A warning wears the warning tone; the
  // rest a light olive tint. Money keeps rust (rust is money).
  const warn = n.type === "warning";
  // V-280: good money news (refund, hold released, not charged, card saved) wears the success tone and its own glyph.
  // DEC-488: a Declutter chat or hold notice is not money, so it keeps the plain tint, not the rust one.
  const plainChat = isDeclutterChatOrHoldNotice(n);
  const goodGlyph = money && !plainChat ? goodMoneyGlyph(n.title ?? "") : null;
  const good = goodGlyph !== null;
  const tint = good ? "good" : plainChat ? "plain" : money ? "money" : warn ? "warn" : "plain";
  // FTU-0505: the bare 18px glyph sits in the same 40px box as a member's face, so every row's title starts at one edge.
  return (
    <div
      className="shrink-0 w-10 h-10 flex items-center justify-center [&>svg]:h-[18px] [&>svg]:w-[18px]"
      data-notif-tint={tint}
      style={
        good
          ? { color: "hsl(var(--success-ink))" }
          : plainChat
          ? { color: "hsl(var(--bark))" }
          : money
          ? { color: "hsl(var(--burnt-sienna))" }
          : warn
            ? { color: "hsl(var(--alert-ink))" }
            : { color: "hsl(var(--bark))" }
      }
    >
      {goodGlyph ?? (typeIcons[n.type] || typeIcons.info)}
    </div>
  );
}
