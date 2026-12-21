/**
 * Public interface languages (#53). Only the interface is translated: the activity's own language,
 * organiser texts and editorial values are shown as published, never reinterpreted.
 *
 * URLs: Spanish keeps the established `/` and `/actividades/{id}`; English lives under `/en` and
 * `/en/activities/{id}`. Search parameters (`categoria`, `periodo`, …) are shared by both.
 */
export type Locale = "es" | "en";
export const locales: Locale[] = ["es", "en"];
export const defaultLocale: Locale = "es";

/** Request header set by the proxy for `/en` routes so the root layout can emit `<html lang>`. */
export const localeHeader = "x-moumeet-locale";

export const intlLocale: Record<Locale, string> = { es: "es-ES", en: "en-GB" };

export function homePath(locale: Locale): string {
  return locale === "en" ? "/en" : "/";
}

export function occurrencePath(locale: Locale, id: string): string {
  return locale === "en" ? `/en/activities/${id}` : `/actividades/${id}`;
}

export function otherLocale(locale: Locale): Locale {
  return locale === "en" ? "es" : "en";
}

/** hreflang alternates, relative to the indexable origin (metadataBase). */
export function homeAlternates(locale: Locale) {
  return {
    canonical: homePath(locale),
    languages: { es: homePath("es"), en: homePath("en"), "x-default": homePath("es") },
  };
}

export function occurrenceAlternates(locale: Locale, id: string) {
  return {
    canonical: occurrencePath(locale, id),
    languages: {
      es: occurrencePath("es", id),
      en: occurrencePath("en", id),
      "x-default": occurrencePath("es", id),
    },
  };
}

const es = {
  site: {
    description: "Actividades deportivas para participar en Valencia y alrededores, verificadas con su organizador.",
    brandHome: "Sports Events, inicio",
    headerNote: "Deporte para participar",
    footer: "Valencia y alrededores · Horarios en Europe/Madrid",
    switchLabel: "English",
    switchAria: "View this page in English",
    demo: "Datos de prueba locales · No son actividades reales.",
  },
  categories: {
    yoga: "Yoga",
    running: "Running",
    hiking: "Senderismo",
    cycling: "Ciclismo",
    fitness: "Fitness",
    swimming: "Natación",
    dance: "Baile",
    other: "Otros deportes",
  } as Record<string, string>,
  categoryUnknown: "Categoría por confirmar",
  languages: { es: "Español", en: "Inglés", ca: "Valenciano", other: "Otro idioma" } as Record<string, string>,
  languageUnknown: "Idioma por confirmar",
  roles: { activity: "Lugar", meeting_point: "Punto de encuentro", departure: "Salida", destination: "Destino" },
  scopes: {
    per_session: "por sesión",
    first_session_only: "primera sesión",
    per_month: "al mes",
    per_year: "al año",
    membership: "afiliación",
    transport: "transporte",
    other: "otra modalidad",
    unknown: "periodicidad por confirmar",
  },
  price: {
    unknown: "Precio por confirmar",
    free: "Gratis",
    donation: "Donación voluntaria",
    prefixes: {
      from: "Desde ",
      donation: "Donación ",
      trial: "Prueba ",
      early_bird: "Anticipada ",
      membership: "Cuota ",
      subscription: "Suscripción ",
      fixed: "",
    },
    transportIncluded: "Transporte incluido",
    transportExcluded: "Transporte no incluido",
    unknownNotFree: "Sin precio publicado no significa que sea gratuita.",
  },
  place: { label: "Lugar", unknown: "Lugar por confirmar", meetingPoint: "Punto de encuentro" },
  whatsAppMeetingPoint: "Confirma con el organizador por WhatsApp el punto de encuentro exacto antes de acudir.",
  occurrence: {
    upcoming: "Próxima",
    inProgress: "En curso",
    organizerUnknown: "Organizador por confirmar",
    organizes: "Organiza: ",
    localTime: "Hora local · Europe/Madrid",
    priceLabel: "Precio",
    languageLevel: "Idioma / nivel",
    levelUnknown: "Nivel por confirmar",
    verified: "Verificada",
    validUntil: "Vigente hasta",
    updated: "Ficha actualizada",
    viewDetail: "Ver ficha completa",
    viewSource: "Ver convocatoria",
    checkRegistration: "Consultar inscripción",
    when: "Cuándo",
    endUnknown: "Hora de fin por confirmar",
    excursionTitle: "Salida y destino",
    excursionNote: "El destino de la excursión no es el punto de encuentro: acude a la salida indicada.",
    activityLanguage: "Idioma de la actividad",
    level: "Nivel",
    requirements: "Requisitos",
    requirementsUnknown: "Requisitos por confirmar con el organizador",
    translatedTitle: "Título en inglés: ",
    originalTitle: "Título original: ",
    registration: "Inscripción",
    noRegistration: "El organizador no ha publicado una vía de inscripción verificada.",
    registrationNote:
      "La inscripción se gestiona directamente con el organizador. Esta agenda no reserva plazas, no conoce la disponibilidad y no confirma inscripciones.",
    provenance: "Procedencia",
    originalSource: "Ver convocatoria original del organizador",
  },
  registration: {
    openAccess: "Acceso libre · Sin inscripción",
    whatsapp: "Reservar por WhatsApp: ",
    copyAria: "Copiar número de WhatsApp",
    copy: "Copiar número",
    copied: "Número copiado. Abre WhatsApp para contactar con el organizador.",
    copyFailed: "No se pudo copiar. Puedes copiar manualmente el número mostrado.",
    copyNote: "Solo se copia el número publicado. No se abre WhatsApp ni se confirma una reserva.",
    web: "Ir a inscripción",
    phone: "Llamar",
    email: "Enviar correo",
  },
  detail: {
    skip: "Saltar al contenido",
    breadcrumb: "Ruta de navegación",
    back: "Volver a la agenda",
    unavailableTitle: "Actividad no disponible",
    unavailableHeading: "La ficha no está disponible ahora",
    unavailableText: "No hemos podido consultar esta actividad. Vuelve a intentarlo más adelante.",
    notFoundHeading: "Esta actividad no está disponible",
    notFoundText:
      "Puede que ya haya terminado, que el organizador la haya cancelado o retirado, o que el enlace no sea correcto. No mostramos actividades que no estén publicadas y vigentes.",
    notFoundLink: "Ver la agenda de actividades",
  },
  home: {
    skip: "Saltar a las actividades",
    eyebrow: "Valencia y alrededores · Agenda deportiva",
    titleTop: "Tu próximo plan",
    titleBottom: "empieza aquí.",
    intro:
      "Encuentra actividades deportivas a las que puedes apuntarte. Compara horarios, lugares y precios, y elige cómo moverte.",
    explore: "Explorar actividades",
    aside: ["Sal.", "Muévete.", "Comparte."],
    listEyebrow: "Tu agenda, a tu ritmo",
    defaultHeading: "Actividades deportivas",
    periodNav: "Periodo del catálogo",
    today: "Hoy",
    tomorrow: "Mañana",
    weekend: "Fin de semana",
    thisWeekend: "Este fin de semana",
    next7: "Próximos 7 días",
    calendar: "Calendario completo",
    monthNav: "Mes del calendario",
    previousMonth: "← Mes anterior",
    nextMonth: "Mes siguiente →",
    chooseMonth: "Elegir mes",
    viewMonth: "Ver mes",
    activeFiltersAria: "Filtros activos",
    activeFilters: "Filtros activos: ",
    loadingHeading: "Consultando las próximas actividades",
    loadingText: "Estamos cargando el calendario. Enseguida podrás consultar las actividades publicadas.",
    resultCount: (count: number) =>
      `${count} ${count === 1 ? "actividad en esta página" : "actividades en esta página"} · Ordenadas por inicio`,
    emptyPageHeading: "No hay actividades publicadas en esta página",
    emptyFilteredHeading: "No hay actividades que cumplan estos filtros",
    emptyHeading: "No hay actividades publicadas para estas fechas",
    emptyPageText: "Puedes volver al inicio del periodo para consultar la agenda actualizada.",
    emptyFilteredText:
      "Prueba a quitar algún filtro o a consultar otras fechas. Los datos desconocidos no cumplen filtros exactos.",
    emptyText:
      "Estamos actualizando el calendario. Puedes consultar otras fechas para encontrar actividades publicadas.",
    paginationNav: "Paginación de actividades",
    backToStart: "Volver al inicio del periodo",
    more: "Ver más actividades →",
    invalidHeading: "No podemos mostrar esta búsqueda",
    unavailableHeading: "El catálogo no está disponible ahora",
    invalidText:
      "El periodo, los filtros o la página no son válidos. Vuelve al inicio de la agenda para consultar las próximas actividades.",
    unavailableText: "Vuelve a consultar la agenda más adelante para ver actividades confirmadas.",
    invalidLink: "Ver próximas actividades",
    retry: "Volver a consultar",
  },
  filters: {
    toggle: "Filtrar actividades",
    active: (count: number) => (count === 1 ? "1 activo" : `${count} activos`),
    apply: "Aplicar filtros",
    clear: "Limpiar filtros",
    price: "Precio",
    any: "Cualquiera",
    all: "Todas",
    priceSession: "Con precio por sesión publicado (EUR)",
    priceNoSession: "Sin precio por sesión publicado",
    priceHint: "«Sin precio por sesión» no significa gratis: incluye cuotas, donaciones y precios por confirmar.",
    category: "Categoría",
    municipality: "Municipio",
    municipalityPlaceholder: "Ej.: València",
    municipalityHint:
      "Nombre exacto, tal como aparece en las fichas. Incluye lugar, salida o punto de encuentro, no el destino.",
    activityLanguage: "Idioma de la actividad",
    search: "Buscar",
    searchPlaceholder: "Actividad, organizador o lugar",
    searchHint: "Hasta 6 palabras de al menos 2 letras; deben aparecer todas. No distingue mayúsculas ni tildes.",
    languageHint: "Es el idioma en que se imparte, no el de esta web. Las fichas sin idioma publicado no aparecen.",
    municipalitiesPlaceholder: "Ej.: València, Alboraia",
    municipalitiesHint:
      "Separa varios con comas. Lugar, salida o punto de encuentro; nunca el destino de una excursión.",
    neighborhood: "Barrio",
    neighborhoodPlaceholder: "Ej.: Benimaclet",
    neighborhoodHint: "Solo aparecen fichas que publican su barrio; no se deduce de la dirección.",
    level: "Nivel",
    levelPlaceholder: "Ej.: Iniciación",
    levelHint: "Tal como lo publica la ficha. Las fichas sin nivel publicado no aparecen.",
    maxPrice: "Precio máximo por sesión (EUR)",
    maxPriceHint: "Solo cuenta un precio fijo por sesión en euros o la entrada gratuita. «Desde», cuotas y bonos no.",
    freeOnly: "Solo gratis por sesión",
    freeHint: "Pruebas gratuitas, donaciones o fichas sin precio no cuentan como gratis.",
    or: " o ",
    text: (q: string) => `Texto: «${q}»`,
    municipalityLabel: "Municipio: ",
    neighborhoodLabel: "Barrio: ",
    languageLabel: "Idioma: ",
    levelLabel: "Nivel: ",
    free: "Gratis por sesión",
    upTo: (amount: string) => `Hasta ${amount} por sesión`,
  },
};

export type Messages = typeof es;

const en: Messages = {
  site: {
    description: "Sports activities to join in and around Valencia, verified with their organisers.",
    brandHome: "Sports Events, home",
    headerNote: "Sport to take part in",
    footer: "Valencia and surroundings · Times in Europe/Madrid",
    switchLabel: "Español",
    switchAria: "Ver esta página en español",
    demo: "Local test data · These are not real activities.",
  },
  categories: {
    yoga: "Yoga",
    running: "Running",
    hiking: "Hiking",
    cycling: "Cycling",
    fitness: "Fitness",
    swimming: "Swimming",
    dance: "Dance",
    other: "Other sports",
  },
  categoryUnknown: "Category to be confirmed",
  languages: { es: "Spanish", en: "English", ca: "Valencian", other: "Other language" },
  languageUnknown: "Language to be confirmed",
  roles: { activity: "Place", meeting_point: "Meeting point", departure: "Departure", destination: "Destination" },
  scopes: {
    per_session: "per session",
    first_session_only: "first session",
    per_month: "per month",
    per_year: "per year",
    membership: "membership",
    transport: "transport",
    other: "other terms",
    unknown: "frequency to be confirmed",
  },
  price: {
    unknown: "Price to be confirmed",
    free: "Free",
    donation: "Voluntary donation",
    prefixes: {
      from: "From ",
      donation: "Donation ",
      trial: "Trial ",
      early_bird: "Early bird ",
      membership: "Fee ",
      subscription: "Subscription ",
      fixed: "",
    },
    transportIncluded: "Transport included",
    transportExcluded: "Transport not included",
    unknownNotFree: "No published price does not mean it is free.",
  },
  place: { label: "Place", unknown: "Place to be confirmed", meetingPoint: "Meeting point" },
  whatsAppMeetingPoint: "Confirm the exact meeting point with the organiser on WhatsApp before you go.",
  occurrence: {
    upcoming: "Upcoming",
    inProgress: "In progress",
    organizerUnknown: "Organiser to be confirmed",
    organizes: "Organised by: ",
    localTime: "Local time · Europe/Madrid",
    priceLabel: "Price",
    languageLevel: "Language / level",
    levelUnknown: "Level to be confirmed",
    verified: "Verified",
    validUntil: "Valid until",
    updated: "Listing updated",
    viewDetail: "View full details",
    viewSource: "View announcement",
    checkRegistration: "Check registration",
    when: "When",
    endUnknown: "End time to be confirmed",
    excursionTitle: "Departure and destination",
    excursionNote: "The excursion destination is not the meeting point: go to the stated departure.",
    activityLanguage: "Language of the activity",
    level: "Level",
    requirements: "Requirements",
    requirementsUnknown: "Requirements to be confirmed with the organiser",
    translatedTitle: "English title: ",
    originalTitle: "Original title: ",
    registration: "Registration",
    noRegistration: "The organiser has not published a verified way to register.",
    registrationNote:
      "Registration is handled directly by the organiser. This calendar does not book places, does not know availability and does not confirm registrations.",
    provenance: "Source",
    originalSource: "View the organiser's original announcement",
  },
  registration: {
    openAccess: "Open access · No registration required",
    whatsapp: "Book via WhatsApp: ",
    copyAria: "Copy WhatsApp number",
    copy: "Copy number",
    copied: "Number copied. Open WhatsApp to contact the organiser.",
    copyFailed: "Could not copy. You can copy the number shown manually.",
    copyNote: "Only the published number is copied. WhatsApp is not opened and no booking is confirmed.",
    web: "Go to registration",
    phone: "Call",
    email: "Send email",
  },
  detail: {
    skip: "Skip to content",
    breadcrumb: "Breadcrumb",
    back: "Back to the calendar",
    unavailableTitle: "Activity unavailable",
    unavailableHeading: "This listing is not available right now",
    unavailableText: "We could not load this activity. Please try again later.",
    notFoundHeading: "This activity is not available",
    notFoundText:
      "It may have finished, been cancelled or withdrawn by the organiser, or the link may be wrong. We only show activities that are published and current.",
    notFoundLink: "See the activity calendar",
  },
  home: {
    skip: "Skip to activities",
    eyebrow: "Valencia and surroundings · Sports calendar",
    titleTop: "Your next plan",
    titleBottom: "starts here.",
    intro: "Find sports activities you can sign up for. Compare times, places and prices, and choose how to get there.",
    explore: "Explore activities",
    aside: ["Go out.", "Move.", "Share."],
    listEyebrow: "Your calendar, your pace",
    defaultHeading: "Sports activities",
    periodNav: "Catalogue period",
    today: "Today",
    tomorrow: "Tomorrow",
    weekend: "Weekend",
    thisWeekend: "This weekend",
    next7: "Next 7 days",
    calendar: "Full calendar",
    monthNav: "Calendar month",
    previousMonth: "← Previous month",
    nextMonth: "Next month →",
    chooseMonth: "Choose month",
    viewMonth: "View month",
    activeFiltersAria: "Active filters",
    activeFilters: "Active filters: ",
    loadingHeading: "Loading upcoming activities",
    loadingText: "We are loading the calendar. You will see the published activities in a moment.",
    resultCount: (count: number) =>
      `${count} ${count === 1 ? "activity on this page" : "activities on this page"} · Sorted by start`,
    emptyPageHeading: "No published activities on this page",
    emptyFilteredHeading: "No activities match these filters",
    emptyHeading: "No published activities for these dates",
    emptyPageText: "Go back to the start of the period to see the updated calendar.",
    emptyFilteredText: "Try removing a filter or checking other dates. Unknown data never matches exact filters.",
    emptyText: "We are updating the calendar. Check other dates to find published activities.",
    paginationNav: "Activity pagination",
    backToStart: "Back to the start of the period",
    more: "More activities →",
    invalidHeading: "We cannot show this search",
    unavailableHeading: "The catalogue is not available right now",
    invalidText:
      "The period, filters or page are not valid. Go back to the start of the calendar to see upcoming activities.",
    unavailableText: "Check the calendar again later to see confirmed activities.",
    invalidLink: "See upcoming activities",
    retry: "Try again",
  },
  filters: {
    toggle: "Filter activities",
    active: (count: number) => `${count} active`,
    apply: "Apply filters",
    clear: "Clear filters",
    price: "Price",
    any: "Any",
    all: "All",
    priceSession: "With a published per-session price (EUR)",
    priceNoSession: "Without a published per-session price",
    priceHint: "“Without a per-session price” does not mean free: it includes fees, donations and prices to confirm.",
    category: "Category",
    municipality: "Municipality",
    municipalityPlaceholder: "E.g. València",
    municipalityHint: "Exact name as shown on the listings. Place, departure or meeting point, not the destination.",
    activityLanguage: "Language of the activity",
    search: "Search",
    searchPlaceholder: "Activity, organiser or place",
    searchHint: "Up to 6 words of at least 2 letters; all must appear. Case and accents are ignored.",
    languageHint:
      "The language the activity is taught in, not the language of this website. Listings without a language are not shown.",
    municipalitiesPlaceholder: "E.g. València, Alboraia",
    municipalitiesHint:
      "Separate several with commas. Place, departure or meeting point; never an excursion destination.",
    neighborhood: "Neighbourhood",
    neighborhoodPlaceholder: "E.g. Benimaclet",
    neighborhoodHint: "Only listings that publish their neighbourhood appear; it is never guessed from the address.",
    level: "Level",
    levelPlaceholder: "E.g. Iniciación",
    levelHint: "As published on the listing (usually in Spanish). Listings without a level are not shown.",
    maxPrice: "Maximum price per session (EUR)",
    maxPriceHint: "Only a fixed per-session price in euros or free entry counts. “From”, fees and passes do not.",
    freeOnly: "Free per session only",
    freeHint: "Free trials, donations or listings without a price do not count as free.",
    or: " or ",
    text: (q: string) => `Text: “${q}”`,
    municipalityLabel: "Municipality: ",
    neighborhoodLabel: "Neighbourhood: ",
    languageLabel: "Language: ",
    levelLabel: "Level: ",
    free: "Free per session",
    upTo: (amount: string) => `Up to ${amount} per session`,
  },
};

const dictionaries: Record<Locale, Messages> = { es, en };

export function messages(locale: Locale = defaultLocale): Messages {
  return dictionaries[locale];
}

export function isLocale(value: unknown): value is Locale {
  return value === "es" || value === "en";
}
