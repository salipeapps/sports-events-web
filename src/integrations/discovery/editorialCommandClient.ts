import "server-only";

import type { DiscoveryTokenResult } from "@/integrations/auth/discoveryToken";
import {
  dispatchEditorialDiscoveryCommand,
  EditorialBffError,
  type EditorialDiscoveryAnswer,
} from "@/integrations/editorial/boundary";
import {
  DiscoveryCommandError,
  isUuid,
  promotionKeys,
  type CommandErrorCode,
  type CommandOperation,
  type DiscoveryCommandExecutor,
  type PromotionCommand,
  type PromotionReceipt,
  type RejectionCommand,
  type RejectionReceipt,
} from "./commandApi";

type Access = Extract<DiscoveryTokenResult, { status: "authorized" }>;
type Dispatch = typeof dispatchEditorialDiscoveryCommand;
type Receipt = RejectionReceipt | PromotionReceipt;

/**
 * Closed list per operation and HTTP status (engine `docs/editorial-discovery-commands.md`, «Respuestas de error»).
 * Any other status/code pair is an incompatible contract, never relayed.
 */
const engineErrors: Record<CommandOperation, Partial<Record<number, readonly CommandErrorCode[]>>> = {
  rejection: {
    400: ["INVALID_REQUEST"],
    401: ["UNAUTHENTICATED"],
    403: ["FORBIDDEN"],
    404: ["NOT_CONFIGURED", "NOT_FOUND"],
    409: ["REJECTION_CONFLICT"],
    422: ["INVALID_REJECTION_REASON"],
    429: ["RATE_LIMITED"],
    503: ["WRITE_UNAVAILABLE"],
  },
  promotion: {
    400: ["INVALID_REQUEST"],
    401: ["UNAUTHENTICATED"],
    403: ["FORBIDDEN"],
    404: ["NOT_CONFIGURED", "NOT_FOUND"],
    409: ["PROMOTION_CONFLICT"],
    422: [
      "CLASSIFICATION_NOT_SUPPORTED",
      "ADAPTER_NOT_REGISTERED",
      "INVALID_ALLOWED_DOMAINS",
      "INVALID_REQUEST_BUDGET",
    ],
    429: ["RATE_LIMITED"],
    503: ["WRITE_UNAVAILABLE"],
  },
};

function incompatible(): never {
  throw new DiscoveryCommandError("INCOMPATIBLE_CONTRACT");
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
function isInstant(value: unknown): value is string {
  return typeof value === "string" && instant.test(value) && Number.isFinite(Date.parse(value));
}
/** `X-Request-ID` is optional, but when present it must be a canonical UUID. */
function headerRequestId(answer: EditorialDiscoveryAnswer): string | null {
  if (answer.requestId === null) return null;
  return isUuid(answer.requestId) ? answer.requestId : incompatible();
}

/** Engine error envelope: `{code, requestId}` from the controller, `{code}` alone from the security chain. */
export function interpretEngineError(operation: CommandOperation, answer: EditorialDiscoveryAnswer): never {
  const result = answer.result;
  const allowed = engineErrors[operation][answer.status];
  if (
    !allowed ||
    !isRecord(result) ||
    !Object.keys(result).every((key) => key === "code" || key === "requestId") ||
    !allowed.includes(result.code as CommandErrorCode) ||
    (Object.hasOwn(result, "requestId") && !isUuid(result.requestId))
  )
    incompatible();
  const header = headerRequestId(answer);
  const bodyId = result.requestId as string | undefined;
  if (header !== null && bodyId !== undefined && header !== bodyId) incompatible();
  let retryAfter = 60;
  if (answer.status === 429) {
    // The Engine's own capacity hint is `Retry-After: 1`; only delta-seconds 1..86400 are accepted.
    if (!/^[1-9][0-9]{0,4}$/.test(answer.retryAfter ?? "") || Number(answer.retryAfter) > 86400) incompatible();
    retryAfter = Number(answer.retryAfter);
  }
  // Without an Engine correlation ID (security-chain 401/403) the error gets a fresh BFF one.
  throw new DiscoveryCommandError(result.code as CommandErrorCode, header ?? bodyId, retryAfter);
}

/** Exact rejection receipt for THIS candidate, reason and verified actor. Extra fields are dropped, never relayed. */
export function normalizeRejectionReceipt(
  raw: unknown,
  candidateId: string,
  sent: RejectionCommand,
  subject: string,
): RejectionReceipt {
  if (
    !isRecord(raw) ||
    raw.candidateId !== candidateId ||
    !isUuid(raw.reviewId) ||
    raw.reviewStatus !== "REJECTED" ||
    raw.reasonCode !== sent.reasonCode ||
    raw.reviewerRef !== subject ||
    !isInstant(raw.reviewedAt)
  )
    incompatible();
  return {
    candidateId,
    reviewId: raw.reviewId,
    reviewStatus: "REJECTED",
    reasonCode: sent.reasonCode,
    reviewerRef: subject,
    reviewedAt: raw.reviewedAt,
  };
}

/** Exact promotion receipt for THIS candidate. Extra fields are dropped, never relayed. */
export function normalizePromotionReceipt(raw: unknown, candidateId: string): PromotionReceipt {
  if (
    !isRecord(raw) ||
    raw.candidateId !== candidateId ||
    !isUuid(raw.sourceId) ||
    !isUuid(raw.reviewId) ||
    typeof raw.reusedSource !== "boolean" ||
    !isInstant(raw.promotedAt)
  )
    incompatible();
  return {
    candidateId,
    sourceId: raw.sourceId,
    reviewId: raw.reviewId,
    reusedSource: raw.reusedSource,
    promotedAt: raw.promotedAt,
  };
}

/** The exact Engine body, rebuilt from the validated DTO: no other key can travel. */
export function engineCommandBody(operation: CommandOperation, input: unknown): string {
  if (operation === "rejection") return JSON.stringify({ reasonCode: (input as RejectionCommand).reasonCode });
  const command = input as PromotionCommand;
  return JSON.stringify(Object.fromEntries(promotionKeys.map((key) => [key, command[key as keyof PromotionCommand]])));
}

function asCommandError(error: unknown): DiscoveryCommandError {
  if (error instanceof DiscoveryCommandError) return error;
  // Transport/gate errors of the editorial BFF share the closed code names, except its generic CONFLICT.
  if (error instanceof EditorialBffError)
    return new DiscoveryCommandError(error.code === "CONFLICT" ? "INCOMPATIBLE_CONTRACT" : error.code);
  // Timeout, reset or anything unexpected: the outcome is uncertain; retry with the same key and body.
  return new DiscoveryCommandError("WRITE_UNAVAILABLE");
}

/**
 * `DiscoveryCommandExecutor` over the editorial runtime (engine #384). One request per call, no automatic retry, the
 * user's `Idempotency-Key` as received. A success is reported only with a receipt that matches what was sent.
 */
export function createEditorialCommandClient(
  access: Access,
  dispatch: Dispatch = dispatchEditorialDiscoveryCommand,
): DiscoveryCommandExecutor {
  return {
    async execute(operation: CommandOperation, id: string, key: string, input: unknown) {
      try {
        const { value, requestId } = await dispatch(access, {
          operation,
          candidateId: id,
          key,
          body: engineCommandBody(operation, input),
          interpret(answer, current): { receipt: Receipt; requestId: string | null } {
            if (!answer.ok) interpretEngineError(operation, answer);
            if (answer.status !== 200) incompatible();
            const receipt =
              operation === "rejection"
                ? normalizeRejectionReceipt(answer.result, id, input as RejectionCommand, current.subject)
                : normalizePromotionReceipt(answer.result, id);
            return { receipt, requestId: headerRequestId(answer) };
          },
        });
        return { receipt: value.receipt, requestId: value.requestId ?? requestId };
      } catch (error) {
        throw asCommandError(error);
      }
    },
  } as DiscoveryCommandExecutor;
}
