import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { decodePublicRegistration, isRegistrationDestination, isSafeRegistrationUrl } from "./registration";

// Keep identical to Engine src/test/resources/reviewed-resource-urls.tsv.
const reviewedResourceUrls = readFileSync(new URL("./reviewed-resource-urls.tsv", import.meta.url), "utf8")
  .trimEnd()
  .split(/\r?\n/)
  .map((row) => {
    const [expected, url] = row.split("\t");
    return [url, expected === "true"] as const;
  });
it.each(reviewedResourceUrls)("enforces the reviewed resource URL contract for %s", (url, accepted) => {
  expect(isSafeRegistrationUrl(url)).toBe(accepted);
});

it.each([
  ["WEB", "https://example.org/book", "OPEN_HTTPS"],
  ["WHATSAPP", "+34600111222", "COPY_NUMBER"],
  ["PHONE", "+14155552671", "CALL"],
  ["EMAIL", "reservas+sport@example.org", "COMPOSE_EMAIL"],
])("accepts an explicit %s instruction", (method, destination, action) => {
  expect(decodePublicRegistration({ method, destination, action })).toEqual({ method, destination, action });
});
it.each([
  ["WEB", "https://wa.me/34600111222"],
  ["WEB", "https://api.whatsapp.com/send"],
  ["PHONE", "+012345678"],
  ["WHATSAPP", "600111222"],
  ["EMAIL", "mailto:person@example.org"],
  ["EMAIL", "person@example.local"],
  ["EMAIL", "person@example.org?subject=private"],
])("rejects %s %s", (method, value) => expect(isRegistrationDestination(method, value)).toBe(false));
it("accepts the genuine FDM long readable event permalink as verified evidence", () => {
  const fdm = "https://www.fdmvalencia.es/eventos/clinic-maria-calvo-balaguer-rugby/";
  expect(isSafeRegistrationUrl(fdm)).toBe(true);
  expect(isRegistrationDestination("WEB", fdm)).toBe(true);
  expect(decodePublicRegistration({ method: "WEB", destination: fdm, action: "OPEN_HTTPS" })).toEqual({
    method: "WEB",
    destination: fdm,
    action: "OPEN_HTTPS",
  });
});

it.each([
  "https://example.org/abcdefghijklmnopqrstuvwxyz0123456789",
  "https://example.org/clinic-maria-calvo-balaguer-rugby-12345678901234567890123456789012",
  "https://example.org/clinic-maria-CALVO-balaguer-rugby",
  "https://example.org/clinic-maria-calvo-balaguer-rugby?token=test",
])("does not relax opaque or unsafe URL rejection for %s", (url) => {
  expect(isSafeRegistrationUrl(url)).toBe(false);
});

it.each([
  "http://example.org/",
  "https://example.org/book?x=tracking",
  "https://user:pass@example.org/book",
  "https://127.0.0.1/book",
  "https://example.org/book#secret",
  "https://example.org/abcdefghijklmnopqrstuvwxyz0123456789",
])("rejects unsafe URLs %s", (url) => expect(isSafeRegistrationUrl(url)).toBe(false));

// Same corpus as Engine RegistrationTest (#346): year-suffixed slugs that name a race distance.
it.each([
  "https://www.fdmvalencia.es/eventos/10k-valencia-ibercaja-by-kiprun-2027-5k-valencia-ibercaja-2027/",
  "https://www.fdmvalencia.es/eventos/media-maraton-21k-valencia-trinidad-alfonso-2026/",
])("accepts the descriptive distance permalink %s", (url) => expect(isSafeRegistrationUrl(url)).toBe(true));

it.each([
  "10k-valencia-ibercaja-by-kiprun-2027-5k-valencia-ibercaja",
  "valencia-ibercaja-a1b2-kiprun-valencia-ibercaja-2027",
  "1000k-valencia-ibercaja-by-kiprun-valencia-ibercaja-2027",
  "10K-valencia-ibercaja-by-kiprun-valencia-ibercaja-2027",
  "10x-valencia-ibercaja-by-kiprun-valencia-ibercaja-2027",
  "10kvalencia-ibercaja-by-kiprun-valencia-ibercaja-2027",
  "10k-0123456789abcdef0123456789abcdef-2027",
  "10k-3f2a9b1c-4d5e-6f70-8192-a3b4c5d6e7f8-2027",
  "10k-valencia-ibercaja-by-kiprun-2026-2027/abcdefghijklmnopqrstuvwxyz0123456789",
])("keeps rejecting the opaque segment %s", (slug) =>
  expect(isSafeRegistrationUrl("https://www.fdmvalencia.es/eventos/" + slug + "/")).toBe(false),
);

it("uses NONE and an explicit null only for open access", () => {
  const registration = { method: "OPEN_ACCESS", destination: null, action: "NONE" };
  expect(decodePublicRegistration(registration)).toEqual(registration);
  for (const invalid of [
    { ...registration, destination: "" },
    { ...registration, destination: "https://example.org/book" },
    { ...registration, destination: undefined },
    { ...registration, action: "OPEN_HTTPS" },
    { ...registration, evidenceUrl: "https://example.org/activity" },
    { ...registration, method: "WEB" },
    { method: "OPEN_ACCESS", action: "NONE" },
  ])
    expect(() => decodePublicRegistration(invalid)).toThrow("INCOMPATIBLE_CONTRACT");
});
