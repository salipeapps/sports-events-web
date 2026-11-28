// Offline mirror of the Engine V035 list contract (`catalog_occurrences_v3`, docs/catalog-filters-v3.md).
// It exists only to drive the Web E2E: the real SQL, RLS and keyset cursor are proven in the Engine.
import { createHash } from "node:crypto";

const accents = "ÁÀÂÄÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇáàâäãéèêëíìîïóòôöõúùûüñç";
const plain = "AAAAAEEEEIIIIOOOOOUUUUNCaaaaaeeeeiiiiooooouuuunc";
const categories = ["yoga", "running", "hiking", "cycling", "fitness", "swimming", "dance", "other"];
const languages = ["es", "en", "ca", "other"];
const places = ["activity", "departure", "meeting_point"];
const madridDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" });

/** Same folding as `catalog_read.fold_v3`: NFC, accents, lower case, collapsed whitespace. */
export function fold(value) {
  if (value === null || value === undefined) return null;
  const translated = [...value.normalize("NFC")].map((c) => (accents.includes(c) ? plain[accents.indexOf(c)] : c));
  return translated.join("").toLowerCase().replace(/\s+/g, " ").trim();
}

const location = (role, municipality, neighborhood, pointName) => ({
  role,
  municipality,
  neighborhood,
  pointName,
  address: null,
  latitude: null,
  longitude: null,
});
const price = (type, amount, extra = {}) => ({
  type,
  scope: "per_session",
  amount,
  currency: amount === null ? null : "EUR",
  conditions: null,
  validFrom: null,
  validTo: null,
  transportCost: "not_applicable",
  ...extra,
});

/** Filter dataset: every row is a published public projection row with fictitious TEST data. */
export function filterRows(now) {
  const yesterday = madridDay.format(new Date(now - 86_400_000));
  const special = [
    {
      title: "TEST · Yoga en Russafa",
      organizerName: "TEST · Estudio Lotus",
      category: "yoga",
      activityLanguage: "es",
      level: { es: "Iniciación", en: "Beginner" },
      locations: [location("activity", "València", "Russafa", "TEST · Sala Lotus")],
      prices: [price("free", null)],
    },
    {
      title: "TEST · Yoga al atardecer",
      organizerName: "TEST · Club de ejemplo",
      category: "yoga",
      activityLanguage: "en",
      level: { es: "Intermedio", en: null },
      locations: [location("activity", "Valencia", "Benimaclet", "TEST · Jardín")],
      prices: [price("fixed", 8)],
    },
    {
      title: "TEST · Danza contemporánea",
      organizerName: "TEST · Compañía de ejemplo",
      category: "dance",
      activityLanguage: "ca",
      level: { es: null, en: null },
      locations: [location("activity", "Alboraia", "Patacona", "TEST · Estudio de danza")],
      prices: [price("fixed", 15)],
    },
    {
      // The destination (Serra, Portaceli) never counts as a place filter or search match.
      title: "TEST · Ruta de montaña",
      organizerName: "TEST · Grupo excursionista",
      category: "hiking",
      activityLanguage: "es",
      level: { es: null, en: null },
      locations: [
        location("destination", "Serra", "Portaceli", "TEST · Cima"),
        location("departure", "València", "Benimaclet", "TEST · Punto de salida"),
      ],
      prices: [price("from", 5)],
    },
    {
      // A free option that expired yesterday is not free on the session date.
      title: "TEST · Yoga con oferta caducada",
      organizerName: "TEST · Club de ejemplo",
      category: "yoga",
      activityLanguage: null,
      level: { es: null, en: null },
      locations: [location("activity", "València", "Russafa", "TEST · Sala Russafa")],
      prices: [price("free", null, { validTo: yesterday })],
    },
  ];
  const running = Array.from({ length: 25 }, (_, index) => ({
    title: `TEST · Carrera popular ${String(index + 1).padStart(2, "0")}`,
    organizerName: "TEST · Club de atletismo",
    category: "running",
    activityLanguage: null,
    level: { es: null, en: null },
    locations: [location("meeting_point", "València", "Ciutat Vella", "TEST · Plaza")],
    prices: [],
  }));
  return [...special, ...running].map((row, index) => ({
    id: `00000000-0000-4000-8035-${String(index + 1).padStart(12, "0")}`,
    status: "published",
    contractVersion: 1,
    startInstant: new Date(now + 3600_000 + index * 60_000).toISOString(),
    endInstant: null,
    timeZone: "Europe/Madrid",
    registrationUrl: null,
    requirements: { es: null, en: null },
    lastVerifiedAt: new Date(now - 86_400_000).toISOString(),
    verifiedUntil: new Date(now + 6 * 86_400_000).toISOString(),
    updatedAt: new Date(now - 86_400_000).toISOString(),
    ...row,
  }));
}

const safe = (value) => typeof value === "string" && value.length <= 100 && !/[\u0000-\u001f\u007f<>]/.test(value);

/** `catalog_read.terms_v3`: 1..max non-null public-safe values, folded, distinct and sorted; false if invalid. */
function terms(value, max) {
  if (value === undefined) return null;
  if (!Array.isArray(value) || value.length < 1 || value.length > max || !value.every(safe)) return false;
  return [...new Set(value.map(fold))].sort();
}

/** `catalog_read.choices_v3`: exact codes of a closed vocabulary; false if invalid. */
function choices(value, allowed) {
  if (value === undefined) return null;
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > allowed.length ||
    !value.every((v) => allowed.includes(v))
  )
    return false;
  return [...new Set(value)].sort();
}

const validOn = (p, day) => (p.validFrom === null || p.validFrom <= day) && (p.validTo === null || p.validTo >= day);

/** One page of the v3 list, or null for INVALID_REQUEST (PT400). The cursor is sealed to the normalized filters. */
export function listV3(rows, query, now) {
  const from = Date.parse(query.desde);
  const to = Date.parse(query.hasta);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 744 * 3600_000) return null;
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 100) return null;
  if (query.gratis !== undefined && query.gratis !== true) return null;
  const max = query.precioMax;
  if (max !== undefined && (typeof max !== "number" || max < 0 || max > 10_000 || Math.round(max * 100) !== max * 100))
    return null;
  if (query.precioComparable !== undefined && typeof query.precioComparable !== "boolean") return null;
  let words = null;
  if (query.q !== undefined) {
    if (typeof query.q !== "string" || query.q.length > 100 || /[\u0000-\u001f\u007f]/.test(query.q)) return null;
    if (fold(query.q).length < 2) return null;
    words = [...new Set(fold(query.q).split(" "))].sort();
    if (words.length > 6 || words.some((word) => word.length < 2)) return null;
  }
  const filters = {
    categorias: choices(query.categorias, categories),
    idiomas: choices(query.idiomas, languages),
    municipios: terms(query.municipios, 10),
    barrios: terms(query.barrios, 10),
    niveles: terms(query.niveles, 10),
  };
  if (Object.values(filters).includes(false)) return null;
  const context = createHash("sha256")
    .update(JSON.stringify([query.desde, query.hasta, words, filters, query.gratis, max, query.precioComparable]))
    .digest("hex");
  let offset = 0;
  if (query.cursor !== null && query.cursor !== undefined) {
    try {
      const cursor = JSON.parse(Buffer.from(query.cursor, "base64url").toString());
      if (cursor.v !== 3 || cursor.context !== context || !Number.isInteger(cursor.offset)) return null;
      offset = cursor.offset;
    } catch {
      return null;
    }
  }
  const eligible = rows
    .filter((row) => {
      const start = Date.parse(row.startInstant);
      if (start < Math.max(from, now) || start >= to) return false;
      const day = madridDay.format(new Date(start));
      const placesOf = row.locations.filter((l) => places.includes(l.role));
      const sessionPrices = row.prices.filter((p) => p.scope === "per_session" && validOn(p, day));
      const haystack = fold(
        [
          row.title,
          row.organizerName,
          ...placesOf.flatMap((l) => [l.pointName, l.address, l.neighborhood, l.municipality]),
        ]
          .filter(Boolean)
          .join("\n"),
      );
      return (
        (!filters.categorias || filters.categorias.includes(row.category)) &&
        (!filters.idiomas || filters.idiomas.includes(row.activityLanguage)) &&
        (!filters.niveles ||
          [row.level.es, row.level.en].some((l) => l !== null && filters.niveles.includes(fold(l)))) &&
        (!filters.municipios || placesOf.some((l) => filters.municipios.includes(fold(l.municipality)))) &&
        (!filters.barrios || placesOf.some((l) => filters.barrios.includes(fold(l.neighborhood)))) &&
        (!words || words.every((word) => haystack.includes(word))) &&
        (query.gratis === undefined || sessionPrices.some((p) => p.type === "free")) &&
        (max === undefined ||
          sessionPrices.some(
            (p) => p.type === "free" || (p.type === "fixed" && p.currency === "EUR" && p.amount <= max),
          )) &&
        (query.precioComparable === undefined ||
          query.precioComparable === sessionPrices.some((p) => p.type === "fixed" && p.currency === "EUR"))
      );
    })
    .sort((a, b) => a.startInstant.localeCompare(b.startInstant) || a.id.localeCompare(b.id));
  const page = eligible.slice(offset, offset + query.limit);
  const nextCursor =
    offset + query.limit < eligible.length
      ? Buffer.from(JSON.stringify({ v: 3, context, offset: offset + query.limit })).toString("base64url")
      : null;
  return { rows: page, nextCursor };
}
