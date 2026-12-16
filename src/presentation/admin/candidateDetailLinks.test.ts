import { describe, expect, it } from "vitest";
import { FixtureAdminRepository } from "@/data/fixtures/fixtureAdminRepository";
import { loadActivityCatalog } from "./adminActivityLoader";
import { candidateDetailHref, candidateReturnLink } from "./candidateDetailLinks";

const id = "ca73b0ff-8001-4000-8000-111111111111";

describe("candidate detail links", () => {
  it("opens an Engine candidate in the editorial inspector and keeps the origin", () => {
    expect(candidateDetailHref(id)).toBe(`/admin/editorial/${id}`);
    expect(candidateDetailHref(id, "/admin/candidates?page=2")).toBe(
      `/admin/editorial/${id}?from=%2Fadmin%2Fcandidates%3Fpage%3D2`,
    );
  });

  it("keeps local demo fixtures on their own screen", () => {
    expect(candidateDetailHref("candidate-valid-E019", "/admin")).toBe("/admin/candidates/candidate-valid-E019");
  });

  it.each(["candidates", "activities"] as const)("uses the canonical route from %s rows", async (scope) => {
    const repository = new FixtureAdminRepository();
    const list = scope === "candidates" ? "listCandidates" : "listActivities";
    const original = repository[list].bind(repository);
    repository[list] = async (filters) => {
      const page = await original(filters);
      return { ...page, items: page.items.map((item) => ({ ...item, id, kind: "candidate" as const })) };
    };
    const model = await loadActivityCatalog(repository, { tab: "review" }, scope);
    expect(model.rows.length).toBeGreaterThan(0);
    expect(model.rows[0].detailHref).toBe(candidateDetailHref(id, `/admin/${scope}?tab=review`));
  });

  it.each([
    ["/admin", "Volver al Resumen"],
    ["/admin/candidates?search=yoga&page=2", "Volver a Candidatos"],
    ["/admin/activities", "Volver a Actividades"],
    [`/admin/runs/${id}?page=3`, "Volver a la ejecución"],
  ])("returns to %s", (from, label) => {
    expect(candidateReturnLink(from)).toEqual({ href: from, label });
  });

  it.each([
    undefined,
    ["/admin"],
    "https://example.org",
    "//example.org",
    "/admin/../api",
    "/admin/discovery/results/1",
    "/admin/candidates#x",
    "/admin/candidates?a=1\\b",
    "javascript:alert(1)",
  ])("ignores the return target %s", (from) => {
    expect(candidateReturnLink(from)).toBeNull();
  });
});
