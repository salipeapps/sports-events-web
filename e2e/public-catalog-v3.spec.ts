import { expect, test, type Page } from "@playwright/test";

// Web #51 on contract v3 (Engine V035). The fixture mirrors the V035 contract; the real SQL, RLS and
// keyset cursor are proven in the Engine. All data is fictitious ("TEST ·").
const fixture = "http://127.0.0.1:3132";

test.beforeEach(async ({ request }) => {
  await request.post(`${fixture}/test/scenario/filters`);
});

const cardTitles = (page: Page) => page.getByRole("article").locator("h3");
// Waits for the server-rendered page: exactly these cards, in this order.
const expectTitles = (page: Page, expected: string[], message?: string) =>
  expect(cardTitles(page), message).toHaveText(expected);

test("OR inside a dimension, AND across dimensions, accent-folded places and a shareable URL", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(page.getByRole("article")).toHaveCount(24);
  const form = page.getByRole("form", { name: "Filtrar actividades" });
  await form.getByRole("checkbox", { name: "Yoga" }).check();
  await form.getByRole("checkbox", { name: "Baile" }).check();
  await form.getByLabel("Municipio").fill("valencia");
  await form.getByRole("button", { name: "Aplicar filtros" }).click();

  await expect(page).toHaveURL(/categoria=yoga&categoria=dance&municipio=valencia/);
  // "valencia" matches València and Valencia; the dance class in Alboraia is excluded by the AND.
  await expect(page.getByRole("article")).toHaveCount(3);
  await expectTitles(page, ["TEST · Yoga en Russafa", "TEST · Yoga al atardecer", "TEST · Yoga con oferta caducada"]);
  await expect(page.getByLabel("Filtros activos")).toContainText("Yoga o Baile");
  await expect(page.getByLabel("Filtros activos")).toContainText("Municipio: valencia");

  // The shared link reproduces the same search and the same form state.
  const shared = page.url();
  await page.goto("about:blank");
  await page.goto(shared);
  await expect(page.getByRole("article")).toHaveCount(3);
  await expect(form.getByRole("checkbox", { name: "Yoga" })).toBeChecked();
  await expect(form.getByRole("checkbox", { name: "Baile" })).toBeChecked();
  await expect(form.getByRole("checkbox", { name: "Running" })).not.toBeChecked();
  await expect(form.getByLabel("Municipio")).toHaveValue("valencia");
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);

  // Several municipalities are OR as well: Alboraia brings the dance class back.
  await form.getByLabel("Municipio").fill("valencia, Alboraia");
  await form.getByRole("button", { name: "Aplicar filtros" }).click();
  // One text field, comma-separated values: the server splits them into an OR list.
  await expect(page).toHaveURL(/municipio=valencia%2C\+Alboraia/);
  await expect(page.getByRole("article")).toHaveCount(4);
  await expect(page.getByRole("article").filter({ hasText: "Danza contemporánea" })).toHaveCount(1);

  // The visitor's session never reaches the public RPC.
  const headers = await (await request.get(`${fixture}/test/headers`)).json();
  expect(headers).toEqual({ authorization: null, cookie: null, apikey: "sb_publishable_offline_catalog" });
});

test("text search covers activity, organizer and place, never an excursion destination", async ({ page }) => {
  await page.goto("/?q=lotus");
  await expectTitles(page, ["TEST · Yoga en Russafa"]);
  await expect(page.getByLabel("Filtros activos")).toContainText("Texto: «lotus»");

  // Every term must appear, in any field and order, accent- and case-insensitive.
  await page.goto("/?q=RUSSAFA+yóga");
  await expectTitles(page, ["TEST · Yoga en Russafa", "TEST · Yoga con oferta caducada"]);

  // Portaceli and Serra exist only as the hiking destination.
  for (const path of ["/?q=portaceli", "/?barrio=Portaceli", "/?municipio=Serra"]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: "No hay actividades que cumplan estos filtros" }),
      path,
    ).toBeVisible();
  }
  // The departure neighbourhood does count.
  await page.goto("/?barrio=benimaclet");
  await expectTitles(page, ["TEST · Yoga al atardecer", "TEST · Ruta de montaña"]);
});

test("free and maximum price only count explicit per-session options valid on the session date", async ({ page }) => {
  await page.goto("/?gratis=1");
  // The expired free offer and the "from 5 €" excursion are not free.
  await expectTitles(page, ["TEST · Yoga en Russafa"]);
  await expect(page.getByLabel("Filtros activos")).toContainText("Gratis por sesión");

  await page.goto("/");
  const form = page.getByRole("form", { name: "Filtrar actividades" });
  await form.getByLabel("Precio máximo por sesión (EUR)").fill("10");
  await form.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page).toHaveURL(/precio-max=10/);
  // Free and 8 € qualify; 15 €, "from 5 €", the expired offer and rows without a price do not.
  await expectTitles(page, ["TEST · Yoga en Russafa", "TEST · Yoga al atardecer"]);
  await expect(page.getByLabel("Filtros activos")).toContainText("Hasta 10");
});

test("activity language and editorial level: an unknown value never satisfies an exact filter", async ({ page }) => {
  await page.goto("/?idioma=en");
  await expectTitles(page, ["TEST · Yoga al atardecer"]);
  await page.goto("/?idioma=es&idioma=ca");
  await expectTitles(page, ["TEST · Yoga en Russafa", "TEST · Danza contemporánea", "TEST · Ruta de montaña"]);
  await expect(page.getByLabel("Filtros activos")).toContainText("Idioma: Español o Valenciano");

  // Levels are free editorial text, compared without accents or case, in either language.
  for (const path of ["/?nivel=iniciacion", "/?nivel=BEGINNER"]) {
    await page.goto(path);
    await expectTitles(page, ["TEST · Yoga en Russafa"], path);
  }
});

test("filtered pagination keeps the filters, repeats no row and seals the cursor to its filters", async ({ page }) => {
  await page.goto("/?categoria=running&municipio=Val%C3%A8ncia");
  await expect(page.getByRole("article")).toHaveCount(24);
  const first = await cardTitles(page).allInnerTexts();
  await page.getByRole("link", { name: "Ver más actividades" }).click();
  await expect(page).toHaveURL(/categoria=running/);
  await expect(page).toHaveURL(/municipio=Val%C3%A8ncia/);
  await expect(page).toHaveURL(/cursor=/);
  await expect(page.getByRole("article")).toHaveCount(1);
  await expectTitles(page, ["TEST · Carrera popular 25"]);
  const second = await cardTitles(page).allInnerTexts();
  expect(new Set([...first, ...second]).size).toBe(25);
  await expect(page.getByRole("link", { name: "Ver más actividades" })).toHaveCount(0);

  // The same cursor with other filters is refused instead of returning another search's page.
  const tampered = new URL(page.url());
  tampered.searchParams.set("municipio", "Alboraia");
  await page.goto(tampered.toString());
  await expect(page.getByRole("heading", { name: "No podemos mostrar esta búsqueda" })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);

  await page.goto("/?categoria=running&municipio=Val%C3%A8ncia");
  await page.getByRole("link", { name: "Ver más actividades" }).click();
  await page.getByRole("link", { name: "Volver al inicio del periodo" }).click();
  await expect(page).toHaveURL(/categoria=running/);
  await expect(page.getByRole("article")).toHaveCount(24);
});

test("explicit zero results and reset back to the whole period", async ({ page }) => {
  await page.goto("/?categoria=swimming&q=piscina");
  await expect(page.getByRole("heading", { name: "No hay actividades que cumplan estos filtros" })).toBeVisible();
  await expect(page.getByText("0 actividades en esta página")).toBeVisible();
  await page.getByRole("link", { name: "Limpiar filtros" }).first().click();
  await expect(page).not.toHaveURL(/categoria|q=/);
  await expect(page.getByRole("article")).toHaveCount(24);
});

test("extreme or malformed searches are rejected before any RPC call", async ({ page, request }) => {
  const elevenPlaces = Array.from(
    { length: 11 },
    (_, index) => `municipio=Lugar${String.fromCharCode(65 + index)}`,
  ).join("&");
  for (const path of [
    "/?q=a",
    "/?q=uno+dos+tres+cuatro+cinco+seis+siete",
    `/?q=${"x".repeat(101)}`,
    `/?${elevenPlaces}`,
    "/?precio-max=10001",
    "/?precio-max=1.234",
    "/?precio-max=-1",
    "/?gratis=0",
    "/?categoria=boxeo",
    "/?idioma=de",
    "/?nivel=%3Cb%3E",
    "/?barrio=%00",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "No podemos mostrar esta búsqueda" }), path).toBeVisible();
  }
  expect((await (await request.get(`${fixture}/test/calls`)).json()).calls).toBe(0);
});

test("the detail stays on the v2 contract and the way back keeps the v3 search", async ({ page }) => {
  await page.goto("/?categoria=yoga&categoria=dance&q=yoga");
  await expect(page.getByRole("article")).toHaveCount(3);
  const search = new URL(page.url()).search;
  await page
    .getByRole("article")
    .first()
    .getByRole("link", { name: /Ver ficha completa/ })
    .click();
  await expect(page).toHaveURL(/\/actividades\/00000000-0000-4000-8035-000000000001/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("TEST · Yoga en Russafa");
  // The href only carries the search once hydrated; clicking earlier would follow the no-JS fallback.
  const back = page.getByRole("link", { name: "Volver a la agenda" });
  await expect(back).toHaveAttribute("href", `/${search}#activities`);
  await back.click();
  await expect(page).toHaveURL(`/${search}#activities`);
  await expect(page.getByRole("article")).toHaveCount(3);
});

test("v3 list mixes explicit access with the four registration channels and links to v2 detail", async ({
  page,
  request,
}) => {
  await request.post("http://127.0.0.1:3132/test/scenario/open-access");
  await page.goto("/");
  const cards = page.getByRole("article");
  await expect(cards.nth(0).locator('[data-outbound-channel="WEB"]')).toBeVisible();
  await expect(cards.nth(1).locator('[data-outbound-channel="WHATSAPP"]')).toBeVisible();
  await expect(cards.nth(2).locator('[data-outbound-channel="PHONE"]')).toBeVisible();
  await expect(cards.nth(3).locator('[data-outbound-channel="EMAIL"]')).toBeVisible();
  const open = cards.nth(4);
  await expect(open.getByText("Acceso libre · Sin inscripción")).toBeVisible();
  await expect(open.locator('[data-outbound="registration"]')).toHaveCount(0);
  await open.getByRole("link", { name: /Ver ficha/ }).click();
  await expect(page.getByText("Acceso libre · Sin inscripción")).toBeVisible();
  await expect(page.locator('[data-outbound="registration"]')).toHaveCount(0);
});
