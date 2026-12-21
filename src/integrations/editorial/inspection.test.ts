import { describe, expect, it } from "vitest";

import { buildCorrection } from "@/presentation/admin/editorialCorrection";
import { inspectionFixture } from "./inspection.fixture";
import { normalizeInspection } from "./inspection";

const id = inspectionFixture.candidateId;
const organizerId = "f5225129-1df5-4a37-b12f-41aa27c83943";
const engine = (registrationUri: string | null) => ({
  ...inspectionFixture,
  data: { ...inspectionFixture.data, organizerId: null, registrationUri },
});

describe("exact CORRECT snapshot", () => {
  it.each(["https://example.org", "https://example.org/a/../booking", "https://example.org/book", null])(
    "an organizer-only correction preserves the Engine registrationUri %s byte for byte",
    (registrationUri) => {
      const raw = engine(registrationUri);
      const inspection = normalizeInspection(raw, id);
      expect(inspection.correctionBase).not.toBeNull();
      const correction = buildCorrection(inspection.correctionBase!, { kind: "ORGANIZER", organizerId });
      expect(correction).toEqual({ ...raw.data, organizerId });
    },
  );

  it("keeps canonical safe links for display only", () => {
    const inspection = normalizeInspection(engine("https://example.org"), id);
    expect(inspection.data.registrationUri).toBe("https://example.org/");
    expect(inspection.correctionBase?.registrationUri).toBe("https://example.org");
  });

  it.each(["https://example.org/book?token=abc", "http://example.org/book", "https://user:pass@example.org/"])(
    "offers no snapshot and never exposes a filtered link: %s",
    (registrationUri) => {
      const inspection = normalizeInspection(engine(registrationUri), id);
      expect(inspection.data.registrationUri).toBeNull();
      expect(inspection.correctionBase).toBeNull();
      expect(JSON.stringify(inspection)).not.toContain(registrationUri);
    },
  );
});

it("reads a candidate whose registration evidence is a distance permalink the Engine accepts", () => {
  const registration = {
    method: "WEB",
    destination: "https://10kvalencia.com/",
    evidenceUrl: "https://www.fdmvalencia.es/eventos/10k-valencia-ibercaja-by-kiprun-2027-5k-valencia-ibercaja-2027/",
    organizerPublished: true,
  };
  const raw = { ...inspectionFixture, data: { ...inspectionFixture.data, registration } };
  expect(normalizeInspection(raw, id).data.registration).toEqual(registration);
});

it("keeps a reviewed Momoyoga lesson as source, booking destination and evidence in the inspector", () => {
  const lesson = "https://www.momoyoga.com/flowwithgiulia/lesson/30172006/Vinyasa-Yoga-The-Yoga-Box-studio";
  const registration = { method: "WEB", destination: lesson, evidenceUrl: lesson, organizerPublished: true };
  const raw = {
    ...inspectionFixture,
    source: { ...inspectionFixture.source, url: lesson },
    data: { ...inspectionFixture.data, registrationUri: lesson, registration },
  };
  const inspection = normalizeInspection(raw, id);
  expect(inspection.source.url).toBe(lesson);
  expect(inspection.data.registration).toEqual(registration);
  expect(inspection.correctionBase?.registrationUri).toBe(lesson);
});

describe("OPEN_ACCESS inspection", () => {
  const registration = {
    method: "OPEN_ACCESS",
    destination: null,
    evidenceUrl: "https://example.org",
    organizerPublished: true,
  };
  it("preserves the explicit null and exact evidence, including pending confirmation", () => {
    for (const organizerPublished of [true, false]) {
      const current = { ...registration, organizerPublished };
      const raw = {
        ...inspectionFixture,
        data: { ...inspectionFixture.data, registrationUri: null, registration: current },
      };
      expect(normalizeInspection(raw, id)).toMatchObject({
        registrationSupported: true,
        data: { registration: current, registrationUri: null },
        correctionBase: raw.data,
      });
    }
  });
  it.each([
    { registrationUri: "https://example.org/book" },
    { registrationUri: "http://example.org/book" },
    { registrationUri: undefined },
    { registration: { ...registration, destination: "https://example.org/book" } },
    { registration: { ...registration, evidenceUrl: undefined } },
    { registration: { ...registration, evidenceUrl: "https://example.org/?token=private" } },
    { registration: { ...registration, organizerPublished: "true" } },
  ])("rejects malformed or contradictory open access %j", (change) => {
    expect(() =>
      normalizeInspection(
        { ...inspectionFixture, data: { ...inspectionFixture.data, registrationUri: null, registration, ...change } },
        id,
      ),
    ).toThrow("INCOMPATIBLE_CONTRACT");
  });
});
