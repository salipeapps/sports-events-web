import "server-only";

import { randomUUID } from "node:crypto";

export type CommandOperation = "rejection" | "promotion";
export const rejectionReasons = ["UNSUITABLE_SOURCE", "OUT_OF_SCOPE", "DUPLICATE_SOURCE", "INVALID_SOURCE"] as const;
export interface RejectionCommand {
  reasonCode: (typeof rejectionReasons)[number];
}
export interface PromotionCommand {
  expectedReviewStatus: "PENDING_REVIEW";
  expectedClassificationVersion: number;
  sourceName: string;
  sourceKind:
    "ORGANIZER" | "AGGREGATOR" | "MUNICIPAL" | "BOOKING_PLATFORM" | "SEARCH_RESULT" | "SOCIAL_NETWORK" | "OTHER";
  canonicalSourceUrl: string;
  adapterKey: string;
  allowedDomain: string;
  requestBudget: number;
}
export interface RejectionReceipt {
  candidateId: string;
  reviewId: string;
  reviewStatus: "REJECTED";
  reasonCode: RejectionCommand["reasonCode"];
  reviewerRef: string;
  reviewedAt: string;
}
export interface PromotionReceipt {
  candidateId: string;
  sourceId: string;
  reviewId: string;
  reusedSource: boolean;
  promotedAt: string;
}
export type CommandErrorCode =
  | "INVALID_REQUEST"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "REJECTION_CONFLICT"
  | "PROMOTION_CONFLICT"
  | "INVALID_REJECTION_REASON"
  | "CLASSIFICATION_NOT_SUPPORTED"
  | "ADAPTER_NOT_REGISTERED"
  | "INVALID_ALLOWED_DOMAINS"
  | "INVALID_REQUEST_BUDGET"
  | "RATE_LIMITED"
  | "WRITE_UNAVAILABLE"
  | "NOT_CONFIGURED"
  | "INCOMPATIBLE_CONTRACT";
export class DiscoveryCommandError extends Error {
  constructor(
    readonly code: CommandErrorCode,
    readonly requestId: string = randomUUID(),
    // Delta-seconds hint for RATE_LIMITED, verified from the writer or the local backstop.
    readonly retryAfter: number = 60,
  ) {
    super(code);
  }
}
export const commandStatus: Record<CommandErrorCode, number> = {
  INVALID_REQUEST: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  REJECTION_CONFLICT: 409,
  PROMOTION_CONFLICT: 409,
  INVALID_REJECTION_REASON: 422,
  CLASSIFICATION_NOT_SUPPORTED: 422,
  ADAPTER_NOT_REGISTERED: 422,
  INVALID_ALLOWED_DOMAINS: 422,
  INVALID_REQUEST_BUDGET: 422,
  RATE_LIMITED: 429,
  WRITE_UNAVAILABLE: 503,
  NOT_CONFIGURED: 404,
  INCOMPATIBLE_CONTRACT: 503,
};
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
}
function fail(code: CommandErrorCode = "INVALID_REQUEST"): never {
  throw new DiscoveryCommandError(code);
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail();
  return value as Record<string, unknown>;
}
function exact(value: Record<string, unknown>, keys: string[]) {
  if (Object.keys(value).length !== keys.length || keys.some((key) => !Object.hasOwn(value, key))) fail();
}
const promotionKeys = [
  "expectedReviewStatus",
  "expectedClassificationVersion",
  "sourceName",
  "sourceKind",
  "canonicalSourceUrl",
  "adapterKey",
  "allowedDomain",
  "requestBudget",
];
export function validateCommand(
  operation: CommandOperation,
  candidateId: string,
  key: string,
  value: unknown,
): RejectionCommand | PromotionCommand {
  if (!isUuid(candidateId) || !isUuid(key)) fail();
  const body = object(value);
  if (operation === "rejection") {
    exact(body, ["reasonCode"]);
    if (typeof body.reasonCode !== "string") fail();
    if (!rejectionReasons.includes(body.reasonCode as RejectionCommand["reasonCode"])) fail("INVALID_REJECTION_REASON");
  } else {
    exact(body, promotionKeys);
    if (
      body.expectedReviewStatus !== "PENDING_REVIEW" ||
      !Number.isSafeInteger(body.expectedClassificationVersion) ||
      (body.expectedClassificationVersion as number) < 1 ||
      (body.expectedClassificationVersion as number) > 1000000
    )
      fail();
    if (
      typeof body.sourceName !== "string" ||
      !body.sourceName.trim() ||
      body.sourceName !== body.sourceName.trim() ||
      body.sourceName.length > 120 ||
      /[\p{Cc}\p{Cf}]/u.test(body.sourceName)
    )
      fail();
    if (
      ![
        "ORGANIZER",
        "AGGREGATOR",
        "MUNICIPAL",
        "BOOKING_PLATFORM",
        "SEARCH_RESULT",
        "SOCIAL_NETWORK",
        "OTHER",
      ].includes(body.sourceKind as string)
    )
      fail();
    if (typeof body.adapterKey !== "string" || !/^[a-z][a-z0-9_-]{0,63}$/.test(body.adapterKey)) fail();
    if (
      !Number.isInteger(body.requestBudget) ||
      (body.requestBudget as number) < 1 ||
      (body.requestBudget as number) > 8
    )
      fail("INVALID_REQUEST_BUDGET");
    if (typeof body.canonicalSourceUrl !== "string" || body.canonicalSourceUrl.length > 2048) fail();
    let url: URL;
    try {
      url = new URL(body.canonicalSourceUrl);
    } catch {
      return fail();
    }
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.hash ||
      url.href !== body.canonicalSourceUrl
    )
      fail();
    if (
      typeof body.allowedDomain !== "string" ||
      body.allowedDomain.length > 253 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(body.allowedDomain) ||
      body.allowedDomain !== url.hostname
    )
      fail("INVALID_ALLOWED_DOMAINS");
  }
  if (Buffer.byteLength(JSON.stringify(body)) > (operation === "rejection" ? 1024 : 4096)) fail();
  return body as unknown as RejectionCommand | PromotionCommand;
}

/**
 * Commands are disabled (#55 part B). The Cloud Run writer transport (Vercel OIDC → Google STS/IAM →
 * `X-Serverless-Authorization`) was retired; a command can only be re-enabled by a new, audited boundary
 * that implements `DiscoveryCommandExecutor`. Until then every gate is closed, the UI is read-only and
 * the route fails closed before authenticating anything.
 */
export function commandsEnabled(_operation: CommandOperation, _env: NodeJS.ProcessEnv = process.env): boolean {
  void _operation;
  void _env;
  return false;
}

/** The only seam a future audited command boundary has to implement. */
export interface DiscoveryCommandExecutor {
  execute(
    operation: "rejection",
    id: string,
    key: string,
    input: RejectionCommand,
  ): Promise<{ receipt: RejectionReceipt; requestId: string }>;
  execute(
    operation: "promotion",
    id: string,
    key: string,
    input: PromotionCommand,
  ): Promise<{ receipt: PromotionReceipt; requestId: string }>;
  execute(
    operation: CommandOperation,
    id: string,
    key: string,
    input: unknown,
  ): Promise<{ receipt: RejectionReceipt | PromotionReceipt; requestId: string }>;
}

/** No transport exists: never reports success. */
export function createCommandClient(): DiscoveryCommandExecutor {
  return {
    async execute(): Promise<never> {
      return fail("NOT_CONFIGURED");
    },
  } as DiscoveryCommandExecutor;
}

export async function boundedText(body: ReadableStream<Uint8Array> | null, limit: number): Promise<string> {
  const reader = body?.getReader();
  if (!reader) fail();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        fail();
      }
      chunks.push(value);
    }
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
    } catch {
      return fail();
    }
  } finally {
    reader.releaseLock();
  }
}
