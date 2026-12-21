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
  occurrenceHref,
  orderedLocations,
  priceLabel,
} from "./occurrencePresentation";

export { priceLabel } from "./occurrencePresentation";

export function OccurrenceCard({ occurrence, locale = "es" }: { occurrence: PublicOccurrence; locale?: Locale }) {
  const text = messages(locale);
  const t = text.occurrence;
  const format = madridFormat(locale);
  const start = new Date(occurrence.startInstant);
  const prices = currentPrices(occurrence);
  const href = occurrenceHref(occurrence.id, locale);
  const title = displayTitle(occurrence, locale);
  const titleLang = displayTitleLang(occurrence, locale);
  const level = localizedText(occurrence.level, locale);
  return (
    <article className="public-occurrence" aria-labelledby={`activity-${occurrence.id}`}>
      <div className="public-card-top">
        <span>{categoryLabel(occurrence.category, locale)}</span>
        <span className="public-freshness">{t.upcoming}</span>
      </div>
      <h3 id={`activity-${occurrence.id}`}>
        <a className="public-card-title" href={href} lang={titleLang === locale ? undefined : titleLang}>
          {title}
        </a>
      </h3>
      <p className="public-organizer">{occurrence.organizerName ?? t.organizerUnknown}</p>
      <time className="public-start" dateTime={occurrence.startInstant}>
        {format.start.format(start)} h
      </time>
      <p className="public-timezone">{t.localTime}</p>
      <dl className="public-card-facts">
        {occurrence.locations.length ? (
          orderedLocations(occurrence.locations).map((location, index) => (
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
        {needsWhatsAppMeetingPointConfirmation(occurrence) && (
          <div>
            <dt>{text.place.meetingPoint}</dt>
            <dd>{text.whatsAppMeetingPoint}</dd>
          </div>
        )}
        <div>
          <dt>{t.priceLabel}</dt>
          <dd>
            {prices.length
              ? prices.map((price, index) => (
                  <span className="public-price-option" key={index}>
                    {priceLabel(price, locale)}
                    {price.conditions && <small>{price.conditions}</small>}
                  </span>
                ))
              : text.price.unknown}
          </dd>
        </div>
        <div>
          <dt>{t.languageLevel}</dt>
          <dd>
            {languageLabel(occurrence.activityLanguage, locale)} ·{" "}
            {level ? <span lang={level.lang === locale ? undefined : level.lang}>{level.text}</span> : t.levelUnknown}
          </dd>
        </div>
      </dl>
      <div className="public-card-footer">
        {occurrence.lastVerifiedAt && occurrence.verifiedUntil && (
          <small>
            {t.verified}{" "}
            <time dateTime={occurrence.lastVerifiedAt}>{format.start.format(new Date(occurrence.lastVerifiedAt))}</time>
            {" · "}
            {t.validUntil}{" "}
            <time dateTime={occurrence.verifiedUntil}>{format.start.format(new Date(occurrence.verifiedUntil))}</time>
          </small>
        )}
        <small>
          {t.updated}{" "}
          <time dateTime={occurrence.updatedAt}>{format.shortDate.format(new Date(occurrence.updatedAt))}</time>
        </small>
        <a href={href} aria-label={`${t.viewDetail}: ${title}`}>
          {t.viewDetail} <span aria-hidden="true">→</span>
        </a>
        {occurrence.sourceUrl && (
          <a
            href={occurrence.sourceUrl}
            rel="noreferrer"
            {...outboundAttributes(occurrence.id, "source", "LINK", "card")}
          >
            {t.viewSource}
          </a>
        )}
        {occurrence.registration && (
          <RegistrationAction
            registration={occurrence.registration}
            title={title}
            locale={locale}
            tracking={
              occurrence.registration.method === "OPEN_ACCESS"
                ? {}
                : outboundAttributes(occurrence.id, "registration", occurrence.registration.method, "card")
            }
          />
        )}
        {!occurrence.registration && occurrence.registrationUrl && (
          <a
            href={occurrence.registrationUrl}
            rel="noreferrer"
            aria-label={`${t.checkRegistration}: ${title}`}
            {...outboundAttributes(occurrence.id, "registration", "LINK", "card")}
          >
            {t.checkRegistration} <span aria-hidden="true">↗</span>
          </a>
        )}
      </div>
    </article>
  );
}
