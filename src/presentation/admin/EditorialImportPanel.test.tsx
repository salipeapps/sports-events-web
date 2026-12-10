import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EditorialImportPanel } from "./EditorialImportPanel";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

describe("EditorialImportPanel initial state", () => {
  const html = renderToStaticMarkup(<EditorialImportPanel />);

  it("renders one import form that requires a reason", () => {
    expect(html.match(/<form/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Importación editorial"');
    expect(html).toContain("Motivo editorial (obligatorio, una línea, sin tildes ni ñ)");
    expect(html).toContain('accept=".json,.csv"');
  });

  it("prefills nothing and shows no send button before review", () => {
    expect(html).not.toMatch(/<input[^>]*value="[^"]+"/);
    expect(html).not.toMatch(/<textarea[^>]*>[^<]+<\/textarea>/);
    expect(html).not.toMatch(/checked/);
    expect(html).not.toContain(">Importar<");
    expect(html).toContain("Revisar importación antes de enviar");
  });

  it("warns that imports never publish and may withdraw an existing publication", () => {
    expect(html).toContain("nunca se publica");
    expect(html).toContain("retira la aprobación y la publicación vinculada");
  });
});
