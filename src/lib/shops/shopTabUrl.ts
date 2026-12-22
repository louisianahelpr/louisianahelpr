/** The Shops section's Shop tab, with an old /shops/dashboard link's own query and #place kept (SHO-250). */
export function shopTabUrl(search = "", hash = ""): string {
  const q = new URLSearchParams(search);
  q.delete("tab");
  const rest = q.toString();
  return `/shops?tab=shop${rest ? `&${rest}` : ""}${hash}`;
}
