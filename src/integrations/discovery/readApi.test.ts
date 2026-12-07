import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { getDiscoveryMode } from "./readApi";
import { isApprovedStagingDeployment } from "@/integrations/engine/workloadIdentity";

describe("discovery read mode selection", () => {
  const approvedHobbyStaging = {
    NODE_ENV: "production",
    APP_ENV: "staging",
    VERCEL: "1",
    VERCEL_ENV: "production",
    VERCEL_TARGET_ENV: "production",
    VERCEL_PROJECT_ID: "prj_MU4pprIXpAdKUGcBPx8uWztULHxb",
    VERCEL_GIT_COMMIT_REF: "develop",
    APP_ORIGIN: "https://sports-events-web-staging.vercel.app",
    NEXT_PUBLIC_SUPABASE_URL: "https://yfytzogjrhwstcnzspdv.supabase.co",
    ADMIN_DEV_AUTH_MODE: "disabled",
    DISCOVERY_READ_MODE: "disabled",
    DISCOVERY_STAGING_SMOKE_ENABLED: "enabled",
  } as const;

  it("allows only the dedicated Hobby STAGING project and retires the legacy `staging` mode", () => {
    expect(isApprovedStagingDeployment(approvedHobbyStaging)).toBe(true);
    expect(
      getDiscoveryMode({
        ...approvedHobbyStaging,
        DISCOVERY_READ_MODE: "SUPABASE_READ",
        DISCOVERY_STAGING_SMOKE_ENABLED: "disabled",
      }),
    ).toBe("SUPABASE_READ");
    expect(
      getDiscoveryMode({
        ...approvedHobbyStaging,
        DISCOVERY_READ_MODE: "staging",
        DISCOVERY_STAGING_SMOKE_ENABLED: "disabled",
      }),
    ).toBe("disabled");
  });

  it.each([
    ["real PROD project ID", { VERCEL_PROJECT_ID: "prj_mJZ53ELTCu9TBUAGHO3QbYfwJIdX" }],
    ["missing project ID", { VERCEL_PROJECT_ID: undefined }],
    ["generic preview", { VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview" }],
    ["non-production custom env", { VERCEL_TARGET_ENV: "staging" }],
    ["master branch", { VERCEL_GIT_COMMIT_REF: "master" }],
    ["missing branch", { VERCEL_GIT_COMMIT_REF: undefined }],
    ["local runtime", { VERCEL: undefined }],
    ["non-production Node runtime", { NODE_ENV: "development" as const }],
    ["wrong app environment", { APP_ENV: "production" }],
    ["unset app environment", { APP_ENV: undefined }],
    ["wrong origin", { APP_ORIGIN: "https://sports-events-web-raulsp.vercel.app" }],
    ["wrong Supabase", { NEXT_PUBLIC_SUPABASE_URL: "https://akqxscbqtqwtducvlozs.supabase.co" }],
    ["missing Supabase", { NEXT_PUBLIC_SUPABASE_URL: undefined }],
    ["dev bypass", { ADMIN_DEV_AUTH_MODE: "enabled" }],
    ["missing bypass lock", { ADMIN_DEV_AUTH_MODE: undefined }],
  ])("fails closed for %s", (_description, overrides) => {
    const env: NodeJS.ProcessEnv = { ...approvedHobbyStaging, ...overrides };
    expect(isApprovedStagingDeployment(env)).toBe(false);
    expect(getDiscoveryMode({ ...env, DISCOVERY_READ_MODE: "SUPABASE_READ" })).toBe("disabled");
  });

  it("never activates demo in Vercel and keeps offline dev demo local only", () => {
    expect(getDiscoveryMode({ NODE_ENV: "production", VERCEL_ENV: "production", DISCOVERY_READ_MODE: "demo" })).toBe(
      "disabled",
    );
    expect(getDiscoveryMode({ ...approvedHobbyStaging, DISCOVERY_READ_MODE: "disabled" })).toBe("disabled");
    expect(
      getDiscoveryMode({
        NODE_ENV: "development",
        APP_ENV: "development",
        ADMIN_DEV_AUTH_MODE: "enabled",
        APP_ORIGIN: "http://localhost:3000",
      }),
    ).toBe("demo");
  });
});
