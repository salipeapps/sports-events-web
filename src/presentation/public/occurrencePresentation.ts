import type { PublicLocation, PublicOccurrence, PublicPrice } from "@/domain/publicCatalog";
import { defaultLocale, intlLocale, messages, occurrencePath, type Locale } from "./i18n";

/** Shared public wording. Unknown values stay "por confirmar"; nothing is inferred or invented. */
function madridFormats(locale: Locale) {
  const tag = intlLocale[locale];
  return {
    start: new Intl.DateTimeFormat(tag, {
      timeZone: "Europe/Madrid",
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    }),
    shortDate: new Intl.DateTimeFormat(tag, { timeZone: "Europe/Madrid", day: "numeric", month: "short" }),
    time: new Intl.DateTimeFormat(tag, { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" }),
  };
}

const formats: Record<Locale, ReturnType<typeof madridFormats>> = { es: madridFormats("es"), en: madridFormats("en") };

/** Madrid date formatters for the interface language (times are always Europe/Madrid). */
export function madridFormat(locale: Locale = defaultLocale) {
  return formats[locale];
}

export const madridStart = formats.es.start;
export const madridShortDate = formats.es.shortDate;
export const madridTime = formats.es.time;

const madridLocalDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Madrid",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export const categoryLabels: Record<string, string> = messages("es").categories;

export const locationRoleLabels: Record<PublicLocation["role"], string> = messages("es").roles;

export function locationRoleLabel(role: PublicLocation["role"], locale: Locale = defaultLocale): string {
  return messages(locale).roles[role];
}

/** Display order: where the visitor must be first, then the excursion destination last. */
const roleOrder: PublicLocation["role"][] = ["activity", "meeting_point", "departure", "destination"];

export function orderedLocations(locations: PublicLocation[]): PublicLocation[] {
  return [...locations].sort((a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role));
}

export function locationText(location: PublicLocation, locale: Locale = defaultLocale): string {
  return (
    [location.pointName, location.address, location.neighborhood, location.municipality].filter(Boolean).join(" · ") ||
    messages(locale).place.unknown
  );
}

/**
 * A named area (park, neighbourhood, square) is not proof of the exact meeting point.
 * Only add a WhatsApp reminder when the published arrival locations have neither
 * an address nor coordinates. Do not infer or expose a private meeting location.
 */
export function needsWhatsAppMeetingPointConfirmation(
  occurrence: Pick<PublicOccurrence, "locations" | "registration">,
): boolean {
  if (occurrence.registration?.method !== "WHATSAPP") return false;
  const arrivalLocations = occurrence.locations.filter((location) => location.role !== "destination");
  return (
    arrivalLocations.length > 0 &&
    arrivalLocations.every((location) => !location.address && location.latitude === null && location.longitude === null)
  );
}

export const whatsAppMeetingPointReminder = messages("es").whatsAppMeetingPoint;

export function categoryLabel(category: string | null, locale: Locale = defaultLocale): string {
  const text = messages(locale);
  return category ? (text.categories[category] ?? category) : text.categoryUnknown;
}

/** The activity's own language, as published; never derived from the interface language. */
export function languageLabel(language: string | null, locale: Locale = defaultLocale): string {
  const text = messages(locale);
  return language ? (text.languages[language] ?? language) : text.languageUnknown;
}

export function priceLabel(price: PublicPrice, locale: Locale = defaultLocale): string {
  const text = messages(locale);
  const scope = text.scopes[price.scope];
  if (price.type === "unknown") return text.price.unknown;
  if (price.type === "free") return `${text.price.free} · ${scope}`;
  if (price.type === "donation" && price.amount === null) return `${text.price.donation} · ${scope}`;
  if (price.amount === null || price.currency === null) return text.price.unknown;
  const amount = new Intl.NumberFormat(intlLocale[locale], { style: "currency", currency: price.currency }).format(
    price.amount,
  );
  return `${text.price.prefixes[price.type]}${amount} · ${scope}`;
}

export function transportLabel(price: PublicPrice, locale: Locale = defaultLocale): string | null {
  const text = messages(locale).price;
  return price.transportCost === "included"
    ? text.transportIncluded
    : price.transportCost === "excluded"
      ? text.transportExcluded
      : null;
}

/**
 * Editorial ES/EN pair (level, requirements, title). The English interface prefers the English
 * value and otherwise shows the Spanish one marked `lang="es"`: never machine-translated.
 */
export function localizedText(
  value: { es: string | null; en: string | null } | null | undefined,
  locale: Locale = defaultLocale,
): { text: string; lang: Locale } | null {
  if (!value) return null;
  if (locale === "en" && value.en) return { text: value.en, lang: "en" };
  if (value.es) return { text: value.es, lang: "es" };
  return null;
}

/** Only price options whose validity contains the activity's Madrid calendar date. */
export function currentPrices(occurrence: Pick<PublicOccurrence, "prices" | "startInstant">): PublicPrice[] {
  const localDate = madridLocalDate.format(new Date(occurrence.startInstant));
  return occurrence.prices.filter(
    (price) => (!price.validFrom || price.validFrom <= localDate) && (!price.validTo || price.validTo >= localDate),
  );
}

export function sameMadridDay(a: string, b: string): boolean {
  return madridLocalDate.format(new Date(a)) === madridLocalDate.format(new Date(b));
}

export function occurrenceHref(id: string, locale: Locale = defaultLocale): string {
  return occurrencePath(locale, id);
}

/** Title in the interface language only when the editorial English title exists; otherwise as published. */
export function displayTitle(
  occurrence: Pick<PublicOccurrence, "title" | "titleTranslations">,
  locale: Locale = defaultLocale,
): string {
  return (locale === "en" && occurrence.titleTranslations?.en) || occurrence.title;
}

/** Language of `displayTitle`: the catalogue title is published in Spanish; only the EN translation is English. */
export function displayTitleLang(
  occurrence: Pick<PublicOccurrence, "titleTranslations">,
  locale: Locale = defaultLocale,
): Locale {
  return locale === "en" && occurrence.titleTranslations?.en ? "en" : "es";
}
