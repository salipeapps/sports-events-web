import { RegistrationAction } from "./RegistrationAction";
import type { PublicOccurrence } from "@/domain/publicCatalog";
import { outboundAttributes } from "@/domain/publicMetrics";
import { messages, type Locale } from "./i18n";
import {
  categoryLabel,
  currentPrices,
  displayTitle,
  displayTitleLang,
  languageLabel,
  localizedText,
  locationRoleLabel,
  locationText,
  madridFormat,
  needsWhatsAppMeetingPointConfirmation,
  orderedLocations,
  priceLabel,
  sameMadridDay,
  transportLabel,
} from "./occurrencePresentation";

type DetailOccurrence = PublicOccurrence & { status: "upcoming" | "in_progress" };

/**
 * schema.org Event built only from verified public fields. It deliberately omits `offers`,
 * availability and capacity: the catalogue never knows or promises real-time places.
 */
export function occurrenceStructuredData(occurrence: DetailOccurrence, locale: Locale = "es") {
  const place = orderedLocations(occurrence.locations).find((location) => location.role !== "destination");
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: displayTitle(occurrence, locale),
    startDate: occurrence.startInstant,
    ...(occurrence.endInstant ? { endDate: occurrence.endInstant } : {}),
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    ...(occurrence.activityLanguage && occurrence.activityLanguage !== "other"
      ? { inLanguage: occurrence.activityLanguage }
      : {}),
    ...(place
      ? {
          location: {
            "@type": "Place",
            name: place.pointName ?? place.municipality ?? locationText(place, locale),
            address: {
              "@type": "PostalAddress",
              ...(place.address ? { streetAddress: place.address } : {}),
              ...(place.municipality ? { addressLocality: place.municipality } : {}),
              addressCountry: "ES",
            },
          },
        }
      : {}),
    ...(occurrence.organizerName ? { organizer: { "@type": "Organization", name: occurrence.organizerName } } : {}),
  };
}

/** JSON inside <script> must not be able to close the element or start markup. */
export function serializeStructuredData(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function Schedule({ occurrence, locale }: { occurrence: DetailOccurrence; locale: Locale }) {
  const format = madridFormat(locale);
  const start = format.start.format(new Date(occurrence.startInstant));
  if (!occurrence.endInstant)
    return (
      <>
        {start} h · {messages(locale).occurrence.endUnknown}
      </>
    );
  const end = sameMadridDay(occurrence.startInstant, occurrence.endInstant)
    ? format.time.format(new Date(occurrence.endInstant))
    : format.start.format(new Date(occurrence.endInstant));
  return (
    <>
      <time dateTime={occurrence.startInstant}>{start}</time> – <time dateTime={occurrence.endInstant}>{end}</time> h
    </>
  );
}

function Registration({ occurrence, locale, title }: { occurrence: DetailOccurrence; locale: Locale; title: string }) {
  const t = messages(locale).occurrence;
  if (occurrence.registration)
    return (
      <RegistrationAction
        registration={occurrence.registration}
        title={title}
        locale={locale}
        tracking={
          occurrence.registration.method === "OPEN_ACCESS"
            ? {}
            : outboundAttributes(occurrence.id, "registration", occurrence.registration.method, "detail")
        }
      />
    );
  if (occurrence.registrationUrl)
    return (
      <a
        href={occurrence.registrationUrl}
        rel="noreferrer"
        aria-label={`${t.checkRegistration}: ${title}`}
        {...outboundAttributes(occurrence.id, "registration", "LINK", "detail")}
      >
        {t.checkRegistration} <span aria-hidden="true">↗</span>
      </a>
    );
  return <p>{t.noRegistration}</p>;
}

/** Text whose language may differ from the interface (editorial fallback) keeps its own `lang`. */
function Localized({
  value,
  locale,
  fallback,
}: {
  value: ReturnType<typeof localizedText>;
  locale: Locale;
  fallback: string;
}) {
  if (!value) return <>{fallback}</>;
  return value.lang === locale ? <>{value.text}</> : <span lang={value.lang}>{value.text}</span>;
}

export function OccurrenceDetail({ occurrence, locale = "es" }: { occurrence: DetailOccurrence; locale?: Locale }) {
  const text = messages(locale);
  const t = text.occurrence;
  const format = madridFormat(locale);
  const prices = currentPrices(occurrence);
  const locations = orderedLocations(occurrence.locations);
  const excursion = locations.some((location) => location.role === "destination");
  const title = displayTitle(occurrence, locale);
  const titleLang = displayTitleLang(occurrence, locale);
  const english = occurrence.titleTranslations?.en;
  return (
    <article className="public-detail" aria-labelledby="occurrence-title">
      <div className="public-card-top">
        <span>{categoryLabel(occurrence.category, locale)}</span>
        <span className="public-freshness">{occurrence.status === "in_progress" ? t.inProgress : t.upcoming}</span>
      </div>
      <h1 id="occurrence-title" lang={titleLang === locale ? undefined : titleLang}>
        {title}
      </h1>
      {locale === "es" && english && english !== occurrence.title && (
        <p className="public-detail-translation">
          {t.translatedTitle}
          <span lang="en">{english}</span>
        </p>
      )}
      {locale === "en" && title !== occurrence.title && (
        <p className="public-detail-translation">
          {t.originalTitle}
          <span lang="es">{occurrence.title}</span>
        </p>
      )}
      <p className="public-organizer">
        {t.organizes}
        {occurrence.organizerName ?? t.organizerUnknown}
      </p>

      <dl className="public-detail-facts">
        <div>
          <dt>{t.when}</dt>
          <dd>
            <Schedule occurrence={occurrence} locale={locale} />
            <small>{t.localTime}</small>
          </dd>
        </div>
        {locations.length ? (
          locations.map((location, index) => (
            <div key={index}>
              <dt>{locationRoleLabel(location.role, locale)}</dt>
              <dd>{locationText(location, locale)}</dd>
            </div>
          ))
        ) : (
          <div>
            <dt>{text.place.label}</dt>
            <dd>{text.place.unknown}</dd>
          </div>
        )}
        {excursion && (
          <div>
            <dt>{t.excursionTitle}</dt>
            <dd>{t.excursionNote}</dd>
          </div>
        )}
        {needsWhatsAppMeetingPointConfirmation(occurrence) && (
          <div>
            <dt>{text.place.meetingPoint}</dt>
            <dd>{text.whatsAppMeetingPoint}</dd>
          </div>
        )}
        <div>
          <dt>{t.priceLabel}</dt>
          <dd>
            {prices.length ? (
              prices.map((price, index) => (
                <span className="public-price-option" key={index}>
                  {priceLabel(price, locale)}
                  {transportLabel(price, locale) && <small>{transportLabel(price, locale)}</small>}
                  {price.conditions && <small>{price.conditions}</small>}
                </span>
              ))
            ) : (
              <>
                {text.price.unknown}
                <small>{text.price.unknownNotFree}</small>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>{t.activityLanguage}</dt>
          <dd>{languageLabel(occurrence.activityLanguage, locale)}</dd>
        </div>
        <div>
          <dt>{t.level}</dt>
          <dd>
            <Localized value={localizedText(occurrence.level, locale)} locale={locale} fallback={t.levelUnknown} />
          </dd>
        </div>
        <div>
          <dt>{t.requirements}</dt>
          <dd>
            <Localized
              value={localizedText(occurrence.requirements, locale)}
              locale={locale}
              fallback={t.requirementsUnknown}
            />
          </dd>
        </div>
      </dl>

      <section className="public-detail-section" aria-labelledby="registration-title">
        <h2 id="registration-title">{t.registration}</h2>
        <Registration occurrence={occurrence} locale={locale} title={title} />
        {occurrence.registration?.method !== "OPEN_ACCESS" && (
          <p className="public-detail-note">{t.registrationNote}</p>
        )}
      </section>

      <section className="public-detail-section" aria-labelledby="provenance-title">
        <h2 id="provenance-title">{t.provenance}</h2>
        <p>
          {occurrence.lastVerifiedAt && occurrence.verifiedUntil && (
            <>
              {t.verified}{" "}
              <time dateTime={occurrence.lastVerifiedAt}>
                {format.start.format(new Date(occurrence.lastVerifiedAt))}
              </time>
              {" · "}
              {t.validUntil}{" "}
              <time dateTime={occurrence.verifiedUntil}>{format.start.format(new Date(occurrence.verifiedUntil))}</time>
              {" · "}
            </>
          )}
          {t.updated}{" "}
          <time dateTime={occurrence.updatedAt}>{format.shortDate.format(new Date(occurrence.updatedAt))}</time>
        </p>
        {occurrence.sourceUrl && (
          <a
            href={occurrence.sourceUrl}
            rel="noreferrer"
            {...outboundAttributes(occurrence.id, "source", "LINK", "detail")}
          >
            {t.originalSource} <span aria-hidden="true">↗</span>
          </a>
        )}
      </section>
    </article>
  );
}
