import "server-only";

import { headers } from "next/headers";
import { DiscoveryReadError, jsonBounded, record } from "@/integrations/discovery/readContract";

// Vercel OIDC → Google STS → IAM identity for private Cloud Run services. The discovery READ path no
// longer uses it (Supabase read-model, #55 part A); it remains only for the still-active writer
// transports (discovery command BFF and editorial BFF) until their replacement (#55 part B).

// Project-scoped Hobby STAGING uses Vercel's "production" target, NOT our actual PROD project.
// These stable IDs are public identifiers, not credentials. Every condition fails closed.
export function isApprovedStagingDeployment(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    env.NODE_ENV === "production" &&
    env.APP_ENV === "staging" &&
    env.VERCEL === "1" &&
    env.VERCEL_ENV === "production" &&
    env.VERCEL_TARGET_ENV === "production" &&
    env.VERCEL_PROJECT_ID === "prj_MU4pprIXpAdKUGcBPx8uWztULHxb" &&
    env.VERCEL_GIT_COMMIT_REF === "develop" &&
    env.APP_ORIGIN === "https://sports-events-web-staging.vercel.app" &&
    env.NEXT_PUBLIC_SUPABASE_URL === "https://yfytzogjrhwstcnzspdv.supabase.co" &&
    env.ADMIN_DEV_AUTH_MODE === "disabled"
  );
}

export interface StageConfig {
  origin: string;
  providerAudience: string;
  serviceEmail: string;
  expectedIssuer: string;
  expectedAudience: string;
}

/**
 * Vercel OIDC → Google STS → IAM identity for a private `*.run.app` origin. The ID token audience is
 * exactly that origin. Shared by the discovery reader and the editorial BFF (phase P, Engine #125).
 */
export function workloadIdentityConfig(env: Partial<NodeJS.ProcessEnv>, origin: string): StageConfig {
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    throw new DiscoveryReadError("NOT_CONFIGURED");
  }
  if (
    u.origin !== origin ||
    u.protocol !== "https:" ||
    !/^[a-z0-9-]+(?:-[a-z0-9]+)?\.a\.run\.app$/.test(u.hostname) ||
    !/^\/\/iam\.googleapis\.com\/projects\/[0-9]+\/locations\/global\/workloadIdentityPools\/[a-zA-Z0-9-]+\/providers\/[a-zA-Z0-9-]+$/.test(
      env.GCP_WORKLOAD_PROVIDER_AUDIENCE ?? "",
    ) ||
    !/^[a-zA-Z0-9.-]+@[a-zA-Z0-9-]+\.iam\.gserviceaccount\.com$/.test(env.GCP_INVOKER_SERVICE_ACCOUNT_EMAIL ?? "") ||
    env.VERCEL_EXPECTED_OIDC_ISSUER !== "https://oidc.vercel.com/raulsp" ||
    env.VERCEL_EXPECTED_OIDC_AUDIENCE !== "https://vercel.com/raulsp"
  )
    throw new DiscoveryReadError("NOT_CONFIGURED");
  return {
    origin,
    providerAudience: env.GCP_WORKLOAD_PROVIDER_AUDIENCE!,
    serviceEmail: env.GCP_INVOKER_SERVICE_ACCOUNT_EMAIL!,
    expectedIssuer: env.VERCEL_EXPECTED_OIDC_ISSUER!,
    expectedAudience: env.VERCEL_EXPECTED_OIDC_AUDIENCE!,
  };
}

export function parseStageConfig(env: Partial<NodeJS.ProcessEnv> = process.env): StageConfig {
  let u: URL;
  try {
    u = new URL(env.ENGINE_STAGING_BASE_URL ?? "");
  } catch {
    throw new DiscoveryReadError("NOT_CONFIGURED");
  }
  if (
    u.protocol !== "https:" ||
    !/^[a-z0-9-]+(?:-[a-z0-9]+)?\.a\.run\.app$/.test(u.hostname) ||
    u.pathname !== "/" ||
    u.search ||
    u.hash ||
    u.username ||
    u.password ||
    u.port ||
    env.ENGINE_STAGING_ID_TOKEN_AUDIENCE !== u.origin
  )
    throw new DiscoveryReadError("NOT_CONFIGURED");
  return workloadIdentityConfig(env, u.origin);
}

function oidcClaims(token: string): Record<string, unknown> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new DiscoveryReadError("NOT_CONFIGURED");
  try {
    return record(JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")));
  } catch {
    throw new DiscoveryReadError("NOT_CONFIGURED");
  }
}

async function shortPost(url: string, body: string, headers: Record<string, string>): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers,
      body,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new DiscoveryReadError("READ_UNAVAILABLE");
  }
  if (!response.ok) {
    throw new DiscoveryReadError("READ_UNAVAILABLE");
  }
  try {
    return record(await jsonBounded(response));
  } catch {
    throw new DiscoveryReadError("READ_UNAVAILABLE");
  }
}

export async function workloadToken(config: StageConfig): Promise<string> {
  // Only STS verifies this assertion; unverified claims are a fail-closed preflight,
  // never the authority to impersonate a workload.
  const assertion = (await headers()).get("x-vercel-oidc-token");
  if (!assertion) throw new DiscoveryReadError("NOT_CONFIGURED");
  const claims = oidcClaims(assertion);
  const audience = claims.aud;
  if (
    claims.iss !== config.expectedIssuer ||
    !(
      audience === config.expectedAudience ||
      (Array.isArray(audience) && audience.includes(config.expectedAudience))
    ) ||
    claims.sub !== "owner:raulsp:project:sports-events-web-staging:environment:production" ||
    claims.owner_id !== "team_EH6GksyEmuYgo1EtauFaEdhv" ||
    claims.project_id !== "prj_MU4pprIXpAdKUGcBPx8uWztULHxb" ||
    claims.environment !== "production" ||
    typeof claims.exp !== "number" ||
    claims.exp <= Math.floor(Date.now() / 1000) + 30
  )
    throw new DiscoveryReadError("NOT_CONFIGURED");
  const form = new URLSearchParams({
    audience: config.providerAudience,
    grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
    requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
    subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    scope: "https://www.googleapis.com/auth/cloud-platform",
    subject_token: assertion,
  });
  const sts = await shortPost("https://sts.googleapis.com/v1/token", form.toString(), {
    "Content-Type": "application/x-www-form-urlencoded",
  });
  if (typeof sts.access_token !== "string") {
    throw new DiscoveryReadError("READ_UNAVAILABLE");
  }
  const iam = await shortPost(
    "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/" +
      encodeURIComponent(config.serviceEmail) +
      ":generateIdToken",
    JSON.stringify({ audience: config.origin, includeEmail: true }),
    { Authorization: "Bearer " + sts.access_token, "Content-Type": "application/json" },
  );
  if (typeof iam.token !== "string") {
    throw new DiscoveryReadError("READ_UNAVAILABLE");
  }
  return iam.token;
}
