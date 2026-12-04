import type { CatalogResult } from "@/domain/publicCatalog";
import {
  catalogCategories,
  catalogHref,
  catalogLanguages,
  emptyFilters,
  filterEntries,
  hasFilters,
  type CatalogFilters,
  type CatalogScope,
  type CatalogSelection,
} from "./catalogQuery";
import { CleanGetForm } from "./CleanGetForm";
import { OccurrenceCard } from "./OccurrenceCard";
import { PublicFooter, PublicHeader } from "./PublicChrome";
import { homePath, intlLocale, messages, type Locale } from "./i18n";
import { categoryLabel, languageLabel } from "./occurrencePresentation";

type Localized = { locale: Locale };

function priceFilterLabels(locale: Locale) {
  const text = messages(locale).filters;
  return { sesion: text.priceSession, "sin-sesion": text.priceNoSession };
}

function activeFilterLabels(filters: CatalogFilters, locale: Locale): string[] {
  const text = messages(locale).filters;
  const either = (values: string[]) => values.join(text.or);
  const euros = new Intl.NumberFormat(intlLocale[locale], {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 2,
  });
  return [
    filters.q && text.text(filters.q),
    filters.categorias.length > 0 && either(filters.categorias.map((value) => categoryLabel(value, locale))),
    filters.municipios.length > 0 && `${text.municipalityLabel}${either(filters.municipios)}`,
    filters.barrios.length > 0 && `${text.neighborhoodLabel}${either(filters.barrios)}`,
    filters.idiomas.length > 0 &&
      `${text.languageLabel}${either(filters.idiomas.map((value) => languageLabel(value, locale)))}`,
    filters.niveles.length > 0 && `${text.levelLabel}${either(filters.niveles)}`,
    filters.gratis && text.free,
    filters.precioMax !== null && text.upTo(euros.format(filters.precioMax)),
    filters.precio && priceFilterLabels(locale)[filters.precio],
  ].filter((label): label is string => Boolean(label));
}

function FilterForm({ selection, advanced, locale }: { selection: CatalogSelection; advanced: boolean } & Localized) {
  const { filters } = selection;
  const text = messages(locale).filters;
  const active = activeFilterLabels(filters, locale).length;
  // Collapsed on phones so results start on the first screen; always expanded on wider screens (catalog.css).
  return (
    <details className="public-filter-panel">
      <summary>
        {text.toggle}
        {active > 0 && <span className="public-filter-count">{text.active(active)}</span>}
      </summary>
      {advanced ? (
        <AdvancedFilterFields selection={selection} locale={locale} />
      ) : (
        <FilterFields selection={selection} locale={locale} />
      )}
    </details>
  );
}

function ScopeFields({ selection }: { selection: CatalogSelection }) {
  return (
    <>
      {selection.month && <input type="hidden" name="month" value={selection.month} />}
      {selection.period && <input type="hidden" name="periodo" value={selection.period} />}
    </>
  );
}

function FilterActions({ selection, locale }: { selection: CatalogSelection } & Localized) {
  const text = messages(locale).filters;
  return (
    <div className="public-filter-actions">
      <button type="submit">{text.apply}</button>
      {hasFilters(selection.filters) && (
        <a href={catalogHref({ month: selection.month, period: selection.period, locale })}>{text.clear}</a>
      )}
    </div>
  );
}

function PriceSelect({ filters, locale }: { filters: CatalogFilters } & Localized) {
  const text = messages(locale).filters;
  const labels = priceFilterLabels(locale);
  return (
    <div>
      <label htmlFor="filter-price">{text.price}</label>
      <select id="filter-price" name="precio" defaultValue={filters.precio ?? ""} aria-describedby="filter-price-hint">
        <option value="">{text.any}</option>
        <option value="sesion">{labels.sesion}</option>
        <option value="sin-sesion">{labels["sin-sesion"]}</option>
      </select>
      <small id="filter-price-hint">{text.priceHint}</small>
    </div>
  );
}

/** Contracts v1/v2: one value per dimension, exactly what those RPCs can filter server-side. */
function FilterFields({ selection, locale }: { selection: CatalogSelection } & Localized) {
  const { filters } = selection;
  const text = messages(locale).filters;
  return (
    <CleanGetForm className="public-filters" action={`${homePath(locale)}#activities`} aria-label={text.toggle}>
      <ScopeFields selection={selection} />
      <div>
        <label htmlFor="filter-category">{text.category}</label>
        <select id="filter-category" name="categoria" defaultValue={filters.categorias[0] ?? ""}>
          <option value="">{text.all}</option>
          {catalogCategories.map((category) => (
            <option key={category} value={category}>
              {categoryLabel(category, locale)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="filter-municipality">{text.municipality}</label>
        <input
          id="filter-municipality"
          name="municipio"
          type="text"
          maxLength={100}
          defaultValue={filters.municipios[0] ?? ""}
          placeholder={text.municipalityPlaceholder}
          aria-describedby="filter-municipality-hint"
          autoComplete="off"
        />
        <small id="filter-municipality-hint">{text.municipalityHint}</small>
      </div>
      <div>
        <label htmlFor="filter-language">{text.activityLanguage}</label>
        <select id="filter-language" name="idioma" defaultValue={filters.idiomas[0] ?? ""}>
          <option value="">{text.any}</option>
          {catalogLanguages.map((language) => (
            <option key={language} value={language}>
              {languageLabel(language, locale)}
            </option>
          ))}
        </select>
      </div>
      <PriceSelect filters={filters} locale={locale} />
      <FilterActions selection={selection} locale={locale} />
    </CleanGetForm>
  );
}

function TextListField(props: {
  id: string;
  name: string;
  label: string;
  values: string[];
  placeholder: string;
  hint: string;
}) {
  return (
    <div>
      <label htmlFor={props.id}>{props.label}</label>
      <input
        id={props.id}
        name={props.name}
        type="text"
        maxLength={1100}
        defaultValue={props.values.join(", ")}
        placeholder={props.placeholder}
        aria-describedby={`${props.id}-hint`}
        autoComplete="off"
      />
      <small id={`${props.id}-hint`}>{props.hint}</small>
    </div>
  );
}

/**
 * Contract v3: free text, several options per dimension (OR) and dimensions combined with AND.
 * Every value travels in the URL, so the same search can be shared, reloaded and paginated.
 */
function AdvancedFilterFields({ selection, locale }: { selection: CatalogSelection } & Localized) {
  const { filters } = selection;
  const text = messages(locale).filters;
  return (
    <CleanGetForm className="public-filters" action={`${homePath(locale)}#activities`} aria-label={text.toggle}>
      <ScopeFields selection={selection} />
      <div className="public-filter-search">
        <label htmlFor="filter-q">{text.search}</label>
        <input
          id="filter-q"
          name="q"
          type="search"
          minLength={2}
          maxLength={100}
          defaultValue={filters.q ?? ""}
          placeholder={text.searchPlaceholder}
          aria-describedby="filter-q-hint"
          autoComplete="off"
        />
        <small id="filter-q-hint">{text.searchHint}</small>
      </div>
      <fieldset className="public-filter-options">
        <legend>{text.category}</legend>
        {catalogCategories.map((category) => (
          <label key={category}>
            <input
              type="checkbox"
              name="categoria"
              value={category}
              defaultChecked={filters.categorias.includes(category)}
            />
            {categoryLabel(category, locale)}
          </label>
        ))}
      </fieldset>
      <fieldset className="public-filter-options">
        <legend>{text.activityLanguage}</legend>
        {catalogLanguages.map((language) => (
          <label key={language}>
            <input type="checkbox" name="idioma" value={language} defaultChecked={filters.idiomas.includes(language)} />
            {languageLabel(language, locale)}
          </label>
        ))}
        <small>{text.languageHint}</small>
      </fieldset>
      <TextListField
        id="filter-municipality"
        name="municipio"
        label={text.municipality}
        values={filters.municipios}
        placeholder={text.municipalitiesPlaceholder}
        hint={text.municipalitiesHint}
      />
      <TextListField
        id="filter-neighborhood"
        name="barrio"
        label={text.neighborhood}
        values={filters.barrios}
        placeholder={text.neighborhoodPlaceholder}
        hint={text.neighborhoodHint}
      />
      <TextListField
        id="filter-level"
        name="nivel"
        label={text.level}
        values={filters.niveles}
        placeholder={text.levelPlaceholder}
        hint={text.levelHint}
      />
      <div>
        <label htmlFor="filter-max-price">{text.maxPrice}</label>
        <input
          id="filter-max-price"
          name="precio-max"
          type="number"
          inputMode="decimal"
          min={0}
          max={10000}
          step={0.01}
          defaultValue={filters.precioMax ?? ""}
          aria-describedby="filter-max-price-hint"
        />
        <small id="filter-max-price-hint">{text.maxPriceHint}</small>
      </div>
      <div className="public-filter-check">
        <label>
          <input type="checkbox" name="gratis" value="1" defaultChecked={filters.gratis} />
          {text.freeOnly}
        </label>
        <small>{text.freeHint}</small>
      </div>
      <PriceSelect filters={filters} locale={locale} />
      <FilterActions selection={selection} locale={locale} />
    </CleanGetForm>
  );
}

export function PublicHome({
  result,
  selection,
  demo = false,
  advanced = false,
  locale = "es",
}: {
  result: CatalogResult | { status: "loading" };
  selection: CatalogSelection | null;
  demo?: boolean;
  /** The configured contract is v3: offer text search, multi-select and the new filters. */
  advanced?: boolean;
  locale?: Locale;
}) {
  const text = messages(locale);
  const t = text.home;
  const calendarMonth = selection?.month ?? selection?.currentMonth ?? null;
  const filters = selection?.filters ?? emptyFilters;
  const filtered = hasFilters(filters);
  // Period, month and filters travel together so a shared URL reproduces exactly the same search.
  const scope: CatalogScope = { month: selection?.month ?? null, period: selection?.period ?? null, filters, locale };
  const href = (value: CatalogScope) => catalogHref({ ...value, locale });
  const nextPage =
    result.status === "ready" && selection
      ? result.nextCursor
        ? catalogHref(scope, result.nextCursor, selection.at, selection.tail)
        : selection.hasTail && !selection.tail
          ? catalogHref(scope, null, selection.at, true)
          : null
      : null;
  const tab = (period: CatalogSelection["period"]) =>
    selection && !selection.month && selection.period === period ? "page" : undefined;
  // The same search in the other interface language (no cursor: pages are re-read from the start).
  const alternate = catalogHref({ ...scope, locale: locale === "en" ? "es" : "en" });
  return (
    <div className="public-catalog">
      <a className="public-skip" href="#activities">
        {t.skip}
      </a>
      <PublicHeader locale={locale} alternate={alternate} />
      <main>
        <section className="public-hero" aria-labelledby="public-title">
          <div className="public-hero-inner">
            <p className="public-eyebrow">{t.eyebrow}</p>
            <h1 id="public-title">
              {t.titleTop}
              <br />
              {t.titleBottom}
            </h1>
            <p>{t.intro}</p>
            <a className="public-primary-link" href="#activities">
              {t.explore} <span aria-hidden="true">↓</span>
            </a>
          </div>
          <div className="public-hero-aside" aria-hidden="true">
            <span>
              {t.aside[0]}
              <br />
              {t.aside[1]}
              <br />
              {t.aside[2]}
            </span>
            <span className="public-hero-orbit" />
          </div>
        </section>
        <section className="public-listing" id="activities" aria-labelledby="activities-title" tabIndex={-1}>
          {demo && (
            <p className="public-demo" role="status">
              {text.site.demo}
            </p>
          )}
          <div className="public-list-heading">
            <div>
              <p className="public-eyebrow">{t.listEyebrow}</p>
              <h2 id="activities-title">{selection?.label ?? t.defaultHeading}</h2>
            </div>
            {selection && (
              <nav className="public-tabs" aria-label={t.periodNav}>
                <a href={href({ period: "hoy", filters })} aria-current={tab("hoy")}>
                  {t.today}
                </a>
                <a href={href({ period: "manana", filters })} aria-current={tab("manana")}>
                  {t.tomorrow}
                </a>
                <a href={href({ period: "finde", filters })} aria-current={tab("finde")}>
                  {t.weekend}
                </a>
                <a href={href({ filters })} aria-current={tab(null)}>
                  {t.next7}
                </a>
                <a href={href({ month: calendarMonth, filters })} aria-current={selection?.month ? "page" : undefined}>
                  {t.calendar}
                </a>
              </nav>
            )}
          </div>
          {selection && <FilterForm selection={selection} advanced={advanced} locale={locale} />}
          {selection?.month && (
            <nav className="public-month-nav" aria-label={t.monthNav}>
              {selection.previousMonth ? (
                <a href={href({ month: selection.previousMonth, filters })}>{t.previousMonth}</a>
              ) : (
                <span />
              )}
              <form method="get" action={`${homePath(locale)}#activities`}>
                {filterEntries(filters).map(([name, value]) => (
                  <input key={`${name}=${value}`} type="hidden" name={name} value={value} />
                ))}
                <label htmlFor="catalog-month">{t.chooseMonth}</label>
                <input
                  id="catalog-month"
                  name="month"
                  type="month"
                  defaultValue={selection.month}
                  min={selection.currentMonth}
                  max="2099-12"
                  required
                />
                <button type="submit">{t.viewMonth}</button>
              </form>
              {selection.nextMonth && <a href={href({ month: selection.nextMonth, filters })}>{t.nextMonth}</a>}
            </nav>
          )}
          {filtered && (
            <p className="public-active-filters" aria-label={t.activeFiltersAria}>
              {t.activeFilters}
              {activeFilterLabels(filters, locale).join(" · ")}
            </p>
          )}
          {result.status === "loading" ? (
            <div className="public-empty" role="status" aria-busy="true">
              <span aria-hidden="true">○</span>
              <h3>{t.loadingHeading}</h3>
              <p>{t.loadingText}</p>
            </div>
          ) : result.status === "ready" ? (
            <>
              <p className="public-result-note">{t.resultCount(result.items.length)}</p>
              {result.items.length ? (
                <div className="public-cards">
                  {result.items.map((item) => (
                    <OccurrenceCard key={item.id} occurrence={item} locale={locale} />
                  ))}
                </div>
              ) : (
                <div className="public-empty" role="status">
                  <span aria-hidden="true">○</span>
                  <h3>
                    {selection?.query.cursor || selection?.tail
                      ? t.emptyPageHeading
                      : filtered
                        ? t.emptyFilteredHeading
                        : t.emptyHeading}
                  </h3>
                  <p>
                    {selection?.query.cursor || selection?.tail
                      ? t.emptyPageText
                      : filtered
                        ? t.emptyFilteredText
                        : t.emptyText}
                  </p>
                  {filtered && !selection?.query.cursor && !selection?.tail && (
                    <a href={href({ month: selection?.month ?? null, period: selection?.period ?? null })}>
                      {text.filters.clear}
                    </a>
                  )}
                </div>
              )}
              <nav className="public-pagination" aria-label={t.paginationNav}>
                {(selection?.query.cursor || selection?.tail) && <a href={catalogHref(scope)}>{t.backToStart}</a>}
                {nextPage && <a href={nextPage}>{t.more}</a>}
              </nav>
            </>
          ) : (
            <div className="public-empty" role="status">
              <span aria-hidden="true">○</span>
              <h3>{result.status === "invalid" ? t.invalidHeading : t.unavailableHeading}</h3>
              <p>{result.status === "invalid" ? t.invalidText : t.unavailableText}</p>
              <a href={result.status === "invalid" ? href({}) : catalogHref(scope)}>
                {result.status === "invalid" ? t.invalidLink : t.retry}
              </a>
            </div>
          )}
        </section>
      </main>
      <PublicFooter locale={locale} />
    </div>
  );
}
