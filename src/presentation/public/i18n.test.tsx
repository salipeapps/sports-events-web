import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PublicOccurrence } from "@/domain/publicCatalog";
import { catalogHref, catalogReturnHref, selectCatalog } from "./catalogQuery";
import { homeAlternates, messages, occurrenceAlternates, occurrencePath } from "./i18n";
import { OccurrenceCard } from "./OccurrenceCard";
import { OccurrenceDetail } from "./OccurrenceDetail";
import { PublicHome } from "./PublicHome";
import { priceLabel } from "./occurrencePresentation";

const id = "00000000-0000-4000-8000-000000000001";
const occurrence: PublicOccurrence & { status: "upcoming" } = {
  id,
  title: "TEST · Ruta por la Albufera",
  organizerName: "TEST · Club",
  startInstant: "2026-11-14T08:00:00Z",
  endInstant: null,
  status: "upcoming",
  registrationUrl: null,
  registration: { method: "WEB", destination: "https://club.example/inscripcion", action: "OPEN_HTTPS" },
  sourceUrl: "https://club.example/convocatoria",
  activityLanguage: "es",
  category: "hiking",
  level: { es: "Iniciación", en: null },
  requirements: { es: "Calzado de montaña", en: "Hiking boots" },
  titleTranslations: { es: "TEST · Ruta por la Albufera", en: "TEST · Albufera trail" },
  lastVerifiedAt: "2026-11-01T10:00:00Z",
  verifiedUntil: "2026-11-20T10:00:00Z",
  locations: [],
  prices: [
    {
      type: "fixed",
      scope: "per_session",
      amount: 5,
      currency: "EUR",
      conditions: null,
      validFrom: null,
      validTo: null,
      transportCost: "unknown",
    },
  ] as PublicOccurrence["prices"],
  updatedAt: "2026-11-01T10:00:00Z",
};

describe("ES/EN interface (#53)", () => {
  it("keeps the established Spanish URLs and puts English under /en", () => {
    expect(occurrencePath("es", id)).toBe(`/actividades/${id}`);
    expect(occurrencePath("en", id)).toBe(`/en/activities/${id}`);
    expect(catalogHref({ period: "hoy" })).toBe("/?periodo=hoy#activities");
    expect(catalogHref({ period: "hoy", locale: "en" })).toBe("/en?periodo=hoy#activities");
    expect(catalogHref({ locale: "en" })).toBe("/en#activities");
    expect(homeAlternates("en")).toEqual({
      canonical: "/en",
      languages: { es: "/", en: "/en", "x-default": "/" },
    });
    expect(occurrenceAlternates("es", id).languages.en).toBe(`/en/activities/${id}`);
  });

  it("returns to the catalogue search in the same interface language only", () => {
    const origin = "https://moumeet.example";
    expect(catalogReturnHref(`${origin}/en?periodo=hoy`, origin, "en")).toBe("/en?periodo=hoy#activities");
    expect(catalogReturnHref(`${origin}/?periodo=hoy`, origin, "en")).toBeNull();
    expect(catalogReturnHref(`${origin}/en?periodo=hoy`, origin)).toBeNull();
  });

  it("gives both dictionaries exactly the same keys", () => {
    const keys = (value: object, prefix = ""): string[] =>
      Object.entries(value).flatMap(([key, child]) =>
        child && typeof child === "object" && !Array.isArray(child) ? keys(child, `${prefix}${key}.`) : [prefix + key],
      );
    expect(keys(messages("en")).sort()).toEqual(keys(messages("es")).sort());
  });

  it("renders the English home with English labels, /en links and a switch that keeps the search", () => {
    const selection = selectCatalog({ categoria: "yoga", periodo: "finde" }, new Date("2026-11-11T10:00:00Z"), "en")!;
    const html = renderToStaticMarkup(
      <PublicHome result={{ status: "ready", items: [], nextCursor: null }} selection={selection} locale="en" />,
    );
    for (const text of ["This weekend", "Filter activities", "No activities match these filters", "Active filters"])
      expect(html).toContain(text);
    expect(html).toContain('action="/en#activities"');
    expect(html).toContain('href="/en?periodo=hoy&amp;categoria=yoga#activities"');
    // Language switch: same search, Spanish interface.
    expect(html).toContain('href="/?periodo=finde&amp;categoria=yoga#activities" hrefLang="es" lang="es"');
    expect(html).not.toContain("Filtrar actividades");
  });

  it("never reinterprets the activity language and marks untranslated editorial text", () => {
    const html = renderToStaticMarkup(<OccurrenceDetail occurrence={occurrence} locale="en" />);
    expect(html).toContain("TEST · Albufera trail");
    expect(html).toContain('<h1 id="occurrence-title">TEST · Albufera trail</h1>');
    expect(html).toContain('Original title: <span lang="es">TEST · Ruta por la Albufera</span>');
    // The activity is taught in Spanish even though the interface is English.
    expect(html).toContain("Language of the activity</dt><dd>Spanish</dd>");
    // No English level was published: the Spanish one is shown and labelled, never translated.
    expect(html).toContain('<span lang="es">Iniciación</span>');
    expect(html).toContain("Hiking boots");
    expect(html).toContain("€5.00 · per session");
    expect(html).not.toMatch(/Inscripción|Precio|Nivel por confirmar/);
  });

  it("marks a Spanish title shown as fallback on English pages so it is not read as English", () => {
    const untranslated = { ...occurrence, titleTranslations: undefined };
    expect(renderToStaticMarkup(<OccurrenceDetail occurrence={untranslated} locale="en" />)).toContain(
      '<h1 id="occurrence-title" lang="es">TEST · Ruta por la Albufera</h1>',
    );
    expect(renderToStaticMarkup(<OccurrenceCard occurrence={untranslated} locale="en" />)).toMatch(
      /class="public-card-title" href="[^"]+" lang="es">TEST · Ruta por la Albufera</,
    );
    // Spanish pages inherit lang="es" from the document: no redundant attribute.
    expect(renderToStaticMarkup(<OccurrenceCard occurrence={untranslated} />)).not.toContain('lang="es"');
  });

  it("links English cards to English detail pages and keeps Spanish rendering unchanged", () => {
    expect(renderToStaticMarkup(<OccurrenceCard occurrence={occurrence} locale="en" />)).toContain(
      `href="/en/activities/${id}"`,
    );
    const spanish = renderToStaticMarkup(<OccurrenceCard occurrence={occurrence} />);
    expect(spanish).toContain(`href="/actividades/${id}"`);
    expect(spanish).toContain("TEST · Ruta por la Albufera");
    expect(priceLabel(occurrence.prices[0])).toMatch(/^5,00\s€ · por sesión$/);
  });

  it("tags organiser links for outbound metrics without exposing the destination in the tags", () => {
    const html = renderToStaticMarkup(<OccurrenceCard occurrence={occurrence} />);
    expect(html).toContain(
      `data-outbound="registration" data-outbound-channel="WEB" data-outbound-occurrence="${id}" data-outbound-surface="card"`,
    );
    expect(html).toContain('data-outbound="source" data-outbound-channel="LINK"');
    const tags = html.match(/data-outbound[a-z-]*="[^"]*"/g) ?? [];
    expect(tags.join(" ")).not.toMatch(/club\.example|https?:/);
  });
});
