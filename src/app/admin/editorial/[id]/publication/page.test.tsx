import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminReadError } from "@/domain/adminRead";
import PublicationAccessPage from "./page";

const { requireAccess, read, createReader } = vi.hoisted(() => ({
  requireAccess: vi.fn(),
  read: vi.fn(),
  createReader: vi.fn(),
}));
vi.mock("@/integrations/auth/adminAuth", () => ({ requireAdminAccess: requireAccess }));
vi.mock("@/integrations/admin/remoteAdminRepository", () => ({ createLiveAdminReader: createReader }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

const id = "ca73b0ff-8001-4000-8000-111111111111";
const render = () => PublicationAccessPage({ params: Promise.resolve({ id }) });

beforeEach(() => {
  requireAccess.mockReset().mockResolvedValue({ role: "admin" });
  read.mockReset();
  createReader.mockReset().mockReturnValue({ getLinkedPublicationRegistration: read });
});

it.each(["admin", "reviewer"])("shows only the publication's verified access for %s", async (role) => {
  requireAccess.mockResolvedValue({ role });
  read.mockResolvedValue({
    candidateFound: true,
    item: { id, status: "published", registration: { method: "OPEN_ACCESS", url: null, verified: true } },
  });
  const html = renderToStaticMarkup(await render());
  expect(requireAccess).toHaveBeenCalledWith("catalog.review");
  expect(read).toHaveBeenCalledWith(id);
  expect(html).toContain("Acceso libre · Sin inscripción");
  expect(html).toContain("Verificada");
  expect(html).not.toContain("Consultar inscripción");
  expect(html).not.toContain("mailto:");
});

it("blocks a revoked session before creating the reader", async () => {
  requireAccess.mockRejectedValue(new Error("DENIED"));
  await expect(render()).rejects.toThrow("DENIED");
  expect(createReader).not.toHaveBeenCalled();
});

it("distinguishes no publication, missing candidate and unavailable read", async () => {
  read
    .mockResolvedValueOnce({ candidateFound: true, item: null })
    .mockResolvedValueOnce({ candidateFound: false, item: null });
  expect(renderToStaticMarkup(await render())).toContain("No hay una publicación enlazada.");
  await expect(render()).rejects.toThrow("NOT_FOUND");
  createReader.mockImplementation(() => {
    throw new AdminReadError("NOT_AVAILABLE");
  });
  expect(renderToStaticMarkup(await render())).toContain("NOT_AVAILABLE");
});
