import type { AdminRepository } from "./adminRepository";
import { AdminReadError } from "@/domain/adminRead";

async function unavailableRead(): Promise<never> {
  throw new AdminReadError("NOT_AVAILABLE");
}

async function unavailableCommand(): Promise<never> {
  throw new Error("WRITE_UNAVAILABLE");
}

/** No approved B1 read contract yet (Engine #382/#383; #123 delivered commands only). B3 is not a substitute. */
export class UnavailableAdminRepository implements AdminRepository {
  getDashboardSummary = unavailableRead;
  listActivities = unavailableRead;
  listCandidates = unavailableRead;
  listRunCandidates = unavailableRead;
  getCandidate = unavailableRead;
  getLinkedPublishedOccurrence = unavailableRead;
  listOrganizers = unavailableRead;
  getOrganizer = unavailableRead;
  listSources = unavailableRead;
  getSource = unavailableRead;
  listRuns = unavailableRead;
  getRun = unavailableRead;

  updateCandidateFinal = unavailableCommand;
  refreshCandidatePublishedBaseline = unavailableCommand;
  approveCandidate = unavailableCommand;
  rejectCandidate = unavailableCommand;
  blockCandidate = unavailableCommand;
  unblockCandidate = unavailableCommand;
  resolveCandidateBlocker = unavailableCommand;
  requestRequery = unavailableCommand;
  requestReprocess = unavailableCommand;
}
