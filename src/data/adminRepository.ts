import type {
  ActivityFilters,
  ActivityListItem,
  AdminCandidate,
  CandidateFilters,
  CandidateBlockerKind,
  DashboardSummary,
  EditorialActor,
  EngineRun,
  EventDetails,
  Organizer,
  PageResult,
  PublishedOccurrence,
  SourceConfig,
} from "@/domain/admin";

export interface CandidateApprovalInput {
  actor: EditorialActor;
  expectedVersion: string;
  reason?: string;
  corrections?: Partial<EventDetails>;
}

export interface CandidateCorrectionInput {
  actor: EditorialActor;
  expectedVersion: string;
  reason?: string;
  corrections: Partial<EventDetails>;
}

export interface CandidateDecisionInput {
  actor: EditorialActor;
  expectedVersion: string;
  reason: string;
}

export interface CandidateActionInput {
  actor: EditorialActor;
  expectedVersion: string;
  reason?: string;
}

export interface CandidatePublishedBaselineRefreshInput extends CandidateDecisionInput {
  expectedOccurrenceVersion: string;
}

export interface CandidateBlockerResolutionInput extends CandidateDecisionInput {
  kind: CandidateBlockerKind;
  targetId: string;
  disposition?: "accepted" | "rejected" | "distinct" | "duplicate";
}

export interface AdminRepository {
  getDashboardSummary(): Promise<DashboardSummary>;
  listActivities(filters?: ActivityFilters): Promise<PageResult<ActivityListItem>>;
  listCandidates(filters?: CandidateFilters): Promise<PageResult<ActivityListItem>>;
  listRunCandidates(
    runId: string,
    pagination?: { page?: number; pageSize?: number },
  ): Promise<PageResult<ActivityListItem>>;
  getCandidate(candidateId: string): Promise<AdminCandidate | null>;
  getLinkedPublishedOccurrence(candidateId: string): Promise<PublishedOccurrence | null>;
  listOrganizers(): Promise<Organizer[]>;
  getOrganizer(organizerId: string): Promise<Organizer | null>;
  updateCandidateFinal(candidateId: string, input: CandidateCorrectionInput): Promise<AdminCandidate>;
  refreshCandidatePublishedBaseline(
    candidateId: string,
    input: CandidatePublishedBaselineRefreshInput,
  ): Promise<AdminCandidate>;
  approveCandidate(candidateId: string, input: CandidateApprovalInput): Promise<AdminCandidate>;
  rejectCandidate(candidateId: string, input: CandidateDecisionInput): Promise<AdminCandidate>;
  blockCandidate(candidateId: string, input: CandidateDecisionInput): Promise<AdminCandidate>;
  unblockCandidate(candidateId: string, input: CandidateDecisionInput): Promise<AdminCandidate>;
  resolveCandidateBlocker(candidateId: string, input: CandidateBlockerResolutionInput): Promise<AdminCandidate>;
  requestRequery(candidateId: string, input: CandidateActionInput): Promise<AdminCandidate>;
  requestReprocess(candidateId: string, input: CandidateActionInput): Promise<AdminCandidate>;
  /** Bounded inventory (at most 100 sources). */
  listSources(): Promise<SourceConfig[]>;
  getSource(sourceId: string): Promise<SourceConfig | null>;
  /** Most recent capture runs first, at most 100; optionally for one source. */
  listRuns(filters?: { sourceId?: string }): Promise<EngineRun[]>;
  getRun(runId: string): Promise<EngineRun | null>;
}
