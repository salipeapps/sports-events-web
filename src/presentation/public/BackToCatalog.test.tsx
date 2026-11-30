import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BackToCatalog } from "./BackToCatalog";

describe("BackToCatalog", () => {
  it("renders the plain agenda on the server, where no referrer is known", () => {
    const html = renderToStaticMarkup(<BackToCatalog />);
    expect(html).toContain('href="/#activities"');
    expect(html).toContain("Volver a la agenda");
  });
});
