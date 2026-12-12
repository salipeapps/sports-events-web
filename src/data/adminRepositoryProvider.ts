import "server-only";

import { isLocalAdminDemo } from "@/config/adminData";
import { createLiveAdminRepository, isAdminSupabaseReadEnabled } from "@/integrations/admin/remoteAdminRepository";
import type { AdminRepository } from "./adminRepository";
import { FixtureAdminRepository } from "./fixtures/fixtureAdminRepository";
import { UnavailableAdminRepository } from "./unavailableAdminRepository";

let developmentAdminRepository: AdminRepository | undefined;
const unavailableAdminRepository: AdminRepository = new UnavailableAdminRepository();

export function getAdminRepository(): AdminRepository {
  if (isLocalAdminDemo()) {
    developmentAdminRepository ??= new FixtureAdminRepository();
    return developmentAdminRepository;
  }
  // Re-evaluated on every call; a missing or invalid Supabase configuration fails closed as NOT_AVAILABLE.
  if (isAdminSupabaseReadEnabled()) {
    try {
      return createLiveAdminRepository();
    } catch {
      return unavailableAdminRepository;
    }
  }
  return unavailableAdminRepository;
}
