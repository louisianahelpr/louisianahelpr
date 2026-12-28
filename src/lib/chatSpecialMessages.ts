/**
 * SEQ-04 (security audit 12-27): the two chat messages the app draws specially, and nothing else that starts like them.
 *
 * A message is free text its sender chose. "📍 Location: https://any-site.example/login" used to show as "View location
 * on map" and open that site, and "📷 https://any-site.example/x.png" made the reader's phone fetch a picture from the
 * sender's server. A location is now two numbers, whatever the message wrapped them in, and the map address is built
 * here from them. A photo is an object in our own storage. Anything else is plain text (MessageText). The server refuses
 * the rest too: public.refuse_fake_special_message (20261228061000), held to these patterns by
 * src/lib/chatSpecialMessages.test.ts.
 */

/** The bare coordinates the app sends, or the maps.google.com address it sent before 2026-09-15. */
const LOCATION = /^📍 Location: (?:https:\/\/maps\.google\.com\/\?q=)?(-?[0-9]{1,3}\.[0-9]{1,8}),(-?[0-9]{1,3}\.[0-9]{1,8})$/u;

/** The map link for a location message, or null when it is not one. */
export function locationMapUrl(content: string): string | null {
  const m = LOCATION.exec(content.trim());
  if (!m || Math.abs(Number(m[1])) > 90 || Math.abs(Number(m[2])) > 180) return null;
  return `https://maps.google.com/?q=${m[1]},${m[2]}`;
}

/** The photo's address and caption, or null when the message is not a photo from our own storage. */
export function chatPhoto(content: string, storageOrigin = import.meta.env.VITE_SUPABASE_URL as string): { url: string; caption: string } | null {
  if (!content.startsWith("📷 ")) return null;
  const [first, ...rest] = content.slice("📷 ".length).trim().split("\n");
  try {
    const url = new URL(first.trim());
    if (url.origin !== new URL(storageOrigin).origin || !url.pathname.startsWith("/storage/v1/object/")) return null;
    return { url: url.href, caption: rest.join("\n").trim() };
  } catch {
    return null; // not an address at all: plain text
  }
}
