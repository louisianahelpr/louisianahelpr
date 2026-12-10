import { adminPendingTotal, useAdminPendingCounts } from "@/components/admin/adminRailBadges";
import { YouAdminCountPill } from "./YouMenu";

/**
 * FTU-1659: You > Admin's waiting total, the same counts and cache the desktop rail reads (adminRailBadges). Mounted
 * only for an admin, so nobody else fetches.
 *
 * Its own chunk (land #5223, Q178): imported statically by YouMenu, adminRailBadges (every admin queue's count read,
 * ~4.2 KB gz) rode on every member's /profile first screen, though only an admin ever draws this. YouMenu loads it
 * for an admin only. Guard: src/test/declutterMemberSkipsGuestBrowse.test.ts.
 */
export default function YouAdminCount() {
  return <YouAdminCountPill count={adminPendingTotal(useAdminPendingCounts(true).data)} />;
}
