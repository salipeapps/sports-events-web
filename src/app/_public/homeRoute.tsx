import type { Metadata } from "next";
import { headers } from "next/headers";

import { getPublicCatalogConfig } from "@/config/publicCatalog";
import { publicMetricsEnabled } from "@/config/publicMetrics";
import { indexableOrigin } from "@/config/seo";
import { contractOf, loadPublicCatalog } from "@/data/publicCatalogProvider";
import { recordCatalogView, requestTraits } from "@/integrations/metrics/publicMetrics";
import { PublicHome } from "@/presentation/public/PublicHome";
import { catalogMetricShape, selectCatalog, type CatalogSearchParams } from "@/presentation/public/catalogQuery";
import { homeAlternates, messages, type Locale } from "@/presentation/public/i18n";
import { OutboundTracker } from "./OutboundTracker";

/**
 * Filter, period, month and cursor combinations are shareable but never indexable (#53). The bare home
 * in each language is canonical, with hreflang alternates, only on the authorized production origin.
 */
export function homeMetadata(locale: Locale, params: CatalogSearchParams): Metadata {
  if (Object.keys(params).length) return { robots: { index: false, follow: true } };
  const text = messages(locale).site;
  return {
    ...(locale === "en" ? { title: { absolute: "Sports Events" }, description: text.description } : {}),
    ...(indexableOrigin() ? { alternates: homeAlternates(locale) } : {}),
  };
}

export async function HomeRoute({ locale, params }: { locale: Locale; params: CatalogSearchParams }) {
  const selection = selectCatalog(params, new Date(), locale);
  const result = await loadPublicCatalog(selection?.query ?? null);
  const config = getPublicCatalogConfig();
  recordCatalogView(locale, catalogMetricShape(selection), result, contractOf(config), requestTraits(await headers()));
  return (
    <>
      <PublicHome
        result={result}
        selection={selection}
        locale={locale}
        demo={process.env.PUBLIC_CATALOG_MODE === "local-rpc" && config !== null}
        advanced={contractOf(config) === 3}
      />
      {publicMetricsEnabled() && <OutboundTracker locale={locale} />}
    </>
  );
}
