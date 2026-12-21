import { expect, test } from "@playwright/test";
test("contact actions preserve the published channel and copy WhatsApp without inventing a link", async ({
  page,
  context,
  request,
}) => {
  await request.post("http://127.0.0.1:3122/test/scenario/populated");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await expect(page.getByRole("article")).toHaveCount(24);
  await expect(
    page
      .getByRole("article")
      .first()
      .getByRole("link", { name: /Ir a inscripción/ }),
  ).toHaveAttribute("href", "https://example.org/book");
  const whatsapp = page.getByRole("article").nth(1);
  await expect(whatsapp).toContainText("Reservar por WhatsApp: +34600111222");
  await whatsapp.getByRole("button", { name: /Copiar número de WhatsApp/ }).click();
  await expect(whatsapp.getByRole("status")).toContainText("Número copiado");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("+34600111222");
  await expect(
    page
      .getByRole("article")
      .nth(2)
      .getByRole("link", { name: /Llamar/ }),
  ).toHaveAttribute("href", "tel:+34600111333");
  await expect(
    page
      .getByRole("article")
      .nth(3)
      .getByRole("link", { name: /Enviar correo/ }),
  ).toHaveAttribute("href", "mailto:reservas@example.org");
  expect(await page.content()).not.toContain("wa.me");
  await expect(page.getByRole("article").first().getByRole("link", { name: "Ver convocatoria" })).toHaveAttribute(
    "href",
    "https://example.org/activity",
  );
  await request.post("http://127.0.0.1:3122/test/scenario/empty");
  await page.reload();
  await expect(page.getByRole("article")).toHaveCount(0);
  await request.post("http://127.0.0.1:3122/test/scenario/error");
  await page.reload();
  await expect(page.getByRole("heading", { name: "El catálogo no está disponible ahora" })).toBeVisible();
});

test("detail page keeps the verified WhatsApp channel as copy-only and links the organiser source", async ({
  page,
  context,
  request,
}) => {
  await request.post("http://127.0.0.1:3122/test/scenario/populated");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/actividades/00000000-0000-4000-8000-000000000002");
  const detail = page.getByRole("article");
  await expect(detail).toContainText("Reservar por WhatsApp: +34600111222");
  await detail.getByRole("button", { name: /Copiar número de WhatsApp/ }).click();
  await expect(detail.getByRole("status")).toContainText("Número copiado");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("+34600111222");
  expect(await page.content()).not.toContain("wa.me");
  await expect(detail.getByRole("link", { name: /convocatoria original/ })).toHaveAttribute(
    "href",
    "https://example.org/activity",
  );
  await page.goto("/actividades/00000000-0000-4000-8000-000000000003");
  await expect(page.getByRole("article").getByRole("link", { name: /Llamar/ })).toHaveAttribute(
    "href",
    "tel:+34600111333",
  );
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`explicit access is not a registration CTA at ${viewport.width}px`, async ({ page, request }) => {
    await request.post("http://127.0.0.1:3122/test/scenario/open-access");
    await page.setViewportSize(viewport);
    await page.goto("/");
    const open = page.getByRole("article").filter({ hasText: "TEST · Actividad 05" });
    await expect(open.getByText("Acceso libre · Sin inscripción")).toBeVisible();
    await expect(open.locator('[data-outbound="registration"]')).toHaveCount(0);
    await expect(open.getByRole("link", { name: "Ver convocatoria" })).toHaveAttribute(
      "href",
      "https://example.org/activity",
    );
    // A genuinely free price remains independent of a channel requiring registration.
    await expect(
      page
        .getByRole("article")
        .nth(1)
        .getByRole("button", { name: /Copiar número/ }),
    ).toBeVisible();
    await expect(page.getByRole("article").nth(1)).not.toContainText("Acceso libre");
    await open.getByRole("link", { name: /Ver ficha/ }).click();
    const detail = page.getByRole("article");
    await expect(detail.getByText("Acceso libre · Sin inscripción")).toBeVisible();
    await expect(detail.locator('[data-outbound="registration"]')).toHaveCount(0);
    await expect(detail.getByRole("link", { name: /convocatoria original/ })).toHaveAttribute(
      "href",
      "https://example.org/activity",
    );
    await expect(detail.getByText("Precio por confirmar", { exact: false }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test("the mixed fixture exposes only WEB to legacy v1 and returns NOT_FOUND for open access", async ({ request }) => {
  await request.post("http://127.0.0.1:3122/test/scenario/open-access");
  const headers = { apikey: "sb_publishable_offline_catalog", "content-profile": "api" };
  const id = "00000000-0000-4000-8000-000000000005";
  const detail = await request.post("http://127.0.0.1:3122/rest/v1/rpc/catalog_occurrence_v1", {
    headers,
    data: { id },
  });
  expect(detail.status()).toBe(404);
  const list = await request.post("http://127.0.0.1:3122/rest/v1/rpc/catalog_occurrences_v1", {
    headers,
    data: {
      desde: new Date().toISOString(),
      hasta: new Date(Date.now() + 86400000 * 7).toISOString(),
      cursor: null,
      limit: 24,
    },
  });
  expect(list.ok()).toBe(true);
  const { items } = await list.json();
  expect(items.length).toBeGreaterThan(0);
  expect(items.some((item: { id: string }) => item.id === id)).toBe(false);
  expect(
    items.every(
      (item: { registrationUrl: string; registration?: unknown }) =>
        item.registrationUrl === "https://example.org/book" && item.registration === undefined,
    ),
  ).toBe(true);
});
