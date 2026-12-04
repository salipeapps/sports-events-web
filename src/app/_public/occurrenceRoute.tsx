import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

import { getPublicCatalogConfig } from "@/config/publicCatalog";
import { publicMetricsEnabled } from "@/config/publicMetrics";
import { indexableOrigin } from "@/config/seo";
import { loadPublicOccurrenceOnce } from "@/data/publicCatalogProvider";
import { recordDetailView, requestTraits } from "@/integrations/metrics/publicMetrics";
import { BackToCatalog } from "@/presentation/public/BackToCatalog";
import {
  OccurrenceDetail,
  occurrenceStructuredData,
  serializeStructuredData,
} from "@/presentation/public/OccurrenceDetail";
import { PublicFooter, PublicHeader } from "@/presentation/public/PublicChrome";
import {
  homePath,
  messages,
  occurrenceAlternates,
  occurrencePath,
  otherLocale,
  type Locale,
} from "@/presentation/public/i18n";
import { categoryLabel, displayTitle, madridFormat } from "@/presentation/public/occurrencePresentation";
import { OutboundTracker } from "./OutboundTracker";

export async function occurrenceMetadata(locale: Locale, id: string): Promise<Metadata> {
  const result = await loadPublicOccurrenceOnce(id);
  const text = messages(locale);
  if (result.status !== "ready")
    return { title: text.detail.unavailableTitle, robots: { index: false, follow: false } };
  const { occurrence } = result;
  const place = occurrence.locations.find((location) => location.role !== "destination")?.municipality;
  return {
    title: displayTitle(occurrence, locale),
    description: [
      categoryLabel(occurrence.category, locale),
      `${madridFormat(locale).start.format(new Date(occurrence.startInstant))} h`,
      place,
    ]
      .filter(Boolean)
      .join(" · "),
    // Canonical and hreflang only on the authorized production origin (metadataBase comes from the root layout).
    ...(indexableOrigin() ? { alternates: occurrenceAlternates(locale, occurrence.id) } : {}),
  };
}

export async function OccurrenceRoute({ locale, id }: { locale: Locale; id: string }) {
  const result = await loadPublicOccurrenceOnce(id);
  recordDetailView(locale, id, result, requestTraits(await headers()));
  // Unknown, withdrawn, suspended, cancelled and expired occurrences are indistinguishable: HTTP 404.
  if (result.status === "not_found") notFound();
  const text = messages(locale);
  const demo = process.env.PUBLIC_CATALOG_MODE === "local-rpc" && getPublicCatalogConfig() !== null;
  return (
    <div className="public-catalog">
      <a className="public-skip" href="#content">
        {text.detail.skip}
      </a>
      <PublicHeader locale={locale} alternate={occurrencePath(otherLocale(locale), id)} />
      <main className="public-detail-page" id="content" tabIndex={-1}>
        <nav aria-label={text.detail.breadcrumb}>
          <BackToCatalog locale={locale} />
        </nav>
        {demo && (
          <p className="public-demo" role="status">
            {text.site.demo}
          </p>
        )}
        {result.status === "ready" ? (
          <>
            <OccurrenceDetail occurrence={result.occurrence} locale={locale} />
            {!demo && (
              <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                  __html: serializeStructuredData(occurrenceStructuredData(result.occurrence, locale)),
                }}
              />
            )}
          </>
        ) : (
          <div className="public-empty" role="status">
            <span aria-hidden="true">○</span>
            <h1>{text.detail.unavailableHeading}</h1>
            <p>{text.detail.unavailableText}</p>
          </div>
        )}
      </main>
      <PublicFooter locale={locale} />
      {publicMetricsEnabled() && <OutboundTracker locale={locale} />}
    </div>
  );
}

export function occurrenceNotFoundMetadata(locale: Locale): Metadata {
  return { title: messages(locale).detail.unavailableTitle, robots: { index: false, follow: false } };
}

export function OccurrenceNotFound({ locale }: { locale: Locale }) {
  const text = messages(locale).detail;
  return (
    <div className="public-catalog">
      <PublicHeader locale={locale} />
      <main className="public-detail-page">
        <div className="public-empty" role="status">
          <span aria-hidden="true">○</span>
          <h1>{text.notFoundHeading}</h1>
          <p>{text.notFoundText}</p>
          <Link href={`${homePath(locale)}#activities`} prefetch={false}>
            {text.notFoundLink}
          </Link>
        </div>
      </main>
      <PublicFooter locale={locale} />
    </div>
  );
}
