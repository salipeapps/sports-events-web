import "server-only";

import { isApprovedStagingDeployment } from "@/integrations/engine/workloadIdentity";
import { createSupabaseReadRepository } from "./supabaseRead";
import { DiscoveryReadError, type DiscoveryReadRepository } from "./readContract";

export * from "./readContract";

// The Cloud Run/Google OIDC reader transport was retired (#55, part A): live discovery reads go only
// through Supabase Auth + the read-model/RLS (`SUPABASE_READ`). Any other deployed value fails closed.
export type DiscoveryMode = "demo" | "SUPABASE_READ" | "disabled";

export function getDiscoveryMode(env: NodeJS.ProcessEnv = process.env): DiscoveryMode {
  const localDemo =
    env.NODE_ENV === "development" &&
    env.APP_ENV === "development" &&
    env.ADMIN_DEV_AUTH_MODE === "enabled" &&
    !env.VERCEL &&
    !env.VERCEL_ENV &&
    /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?$/.test(env.APP_ORIGIN ?? "");
  const requested = env.DISCOVERY_READ_MODE;
  if (requested === "demo" && !localDemo) return "disabled";
  if (requested === "demo" || (!requested && localDemo)) return "demo";
  if (
    requested === "SUPABASE_READ" &&
    isApprovedStagingDeployment(env) &&
    env.DISCOVERY_STAGING_SMOKE_ENABLED !== "enabled" &&
    env.DISCOVERY_REJECTION_ENABLED !== "enabled" &&
    env.DISCOVERY_PROMOTION_ENABLED !== "enabled"
  )
    return "SUPABASE_READ";
  return "disabled";
}

export function getLiveDiscoveryRepository(): DiscoveryReadRepository {
  if (getDiscoveryMode() !== "SUPABASE_READ") throw new DiscoveryReadError("NOT_CONFIGURED");
  return createSupabaseReadRepository();
}
