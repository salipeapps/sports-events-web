import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

import { homeMetadata } from "./homeRoute";

afterEach(() => vi.unstubAllEnvs());

describe("home metadata (#53)", () => {
  it("publishes canonical and hreflang only on the production origin", () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("APP_ORIGIN", "https://moumeet.example");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(homeMetadata("es", {}).alternates).toEqual({
      canonical: "/",
      languages: { es: "/", en: "/en", "x-default": "/" },
    });
    expect(homeMetadata("en", {})).toMatchObject({
      alternates: { canonical: "/en" },
      title: { absolute: "Sports Events" },
    });
  });

  it("never indexes filtered searches nor emits alternates outside production", () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("APP_ORIGIN", "https://moumeet.example");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(homeMetadata("en", { categoria: "yoga" })).toEqual({ robots: { index: false, follow: true } });
    vi.stubEnv("APP_ENV", "staging");
    expect(homeMetadata("es", {}).alternates).toBeUndefined();
  });
});
