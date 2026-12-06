import "server-only";

import { canAdmin, type AdminSession } from "@/domain/adminAccess";
import type { DiscoveryReviewAccess } from "@/presentation/admin/discoveryReview";
import { commandsEnabled } from "./commandApi";

export function getDiscoveryReviewAccess(session: AdminSession): DiscoveryReviewAccess {
  const rejectionEnabled = commandsEnabled("rejection");
  const promotionEnabled = commandsEnabled("promotion");
  return {
    subject: session.subject,
    canReject: canAdmin(session.role, "discovery.reject"),
    canPromote: canAdmin(session.role, "discovery.promote"),
    rejectionEnabled,
    promotionEnabled,
  };
}
