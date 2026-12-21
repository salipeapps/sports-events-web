import "server-only";

import { getAuthConfig } from "@/config/env";
import type { AdminRepository } from "@/data/adminRepository";
import { AdminReadError } from "@/domain/adminRead";
import { getDiscoveryAccessToken } from "@/integrations/auth/discoveryToken";
import { isApprovedStagingDeployment } from "@/integrations/engine/workloadIdentity";
import { SupabaseAdminReadRepository } from "./supabaseAdminRead";

/**
 * Live Admin reads (Engine #382/#383, contracts v1) only on the approved STAGING deployment and only when
 * `ADMIN_READ_MODE=SUPABASE_READ`. Anything else keeps `UnavailableAdminRepository`.
 */
export function isAdminSupabaseReadEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ADMIN_READ_MODE === "SUPABASE_READ" && isApprovedStagingDeployment(env);
}

async function notAvailable(): Promise<never> {
  throw new AdminReadError("NOT_AVAILABLE");
}
async function writeUnavailable(): Promise<never> {
  throw new Error("WRITE_UNAVAILABLE");
}

/**
 * B1/B2 list, dashboard, organizer, source and run reads go to the Engine RPCs. There is no `AdminCandidate`
 * projection, so `getCandidate`, the linked publication and every command stay unavailable here: a live
 * candidate is inspected and maintained in `/admin/editorial/[id]` through the editorial BFF.
 */
export function createRemoteAdminRepository(reader: SupabaseAdminReadRepository): AdminRepository {
  return {
    getDashboardSummary: () => reader.getDashboardSummary(),
    listActivities: (filters) => reader.listActivities(filters),
    listCandidates: (filters) => reader.listCandidates(filters),
    listRunCandidates: (runId, page) => reader.listRunCandidates(runId, page),
    getCandidate: notAvailable,
    getLinkedPublishedOccurrence: notAvailable,
    listOrganizers: () => reader.listOrganizers(),
    getOrganizer: (id) => reader.getOrganizer(id),
    listSources: () => reader.listSources(),
    getSource: (id) => reader.getSource(id),
    listRuns: (filters) => reader.listRuns(filters),
    getRun: (id) => reader.getRun(id),
    updateCandidateFinal: writeUnavailable,
    refreshCandidatePublishedBaseline: writeUnavailable,
    approveCandidate: writeUnavailable,
    rejectCandidate: writeUnavailable,
    blockCandidate: writeUnavailable,
    unblockCandidate: writeUnavailable,
    resolveCandidateBlocker: writeUnavailable,
    requestRequery: writeUnavailable,
    requestReprocess: writeUnavailable,
  };
}

export function createLiveAdminReader(): SupabaseAdminReadRepository {
  if (!isAdminSupabaseReadEnabled()) throw new AdminReadError("NOT_AVAILABLE");
  const config = getAuthConfig();
  if (!config) throw new AdminReadError("NOT_AVAILABLE");
  return new SupabaseAdminReadRepository({
    origin: config.url,
    publishableKey: config.key,
    fetcher: fetch,
    authorize: getDiscoveryAccessToken,
  });
}

export function createLiveAdminRepository(): AdminRepository {
  return createRemoteAdminRepository(createLiveAdminReader());
}
