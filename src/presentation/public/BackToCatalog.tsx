"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { catalogReturnHref } from "./catalogQuery";
import { homePath, messages, type Locale } from "./i18n";

// The referrer never changes during the page's life, so there is nothing to subscribe to.
const subscribe = () => () => {};

/**
 * Returns to the exact catalogue search the visitor came from. The server render (and the no-JS
 * fallback) links to the plain agenda; once hydrated, the href itself carries the search, so
 * opening it in a new tab keeps it too.
 */
export function BackToCatalog({ locale = "es" }: { locale?: Locale }) {
  const fallback = `${homePath(locale)}#activities`;
  const href = useSyncExternalStore(
    subscribe,
    () => catalogReturnHref(document.referrer, window.location.origin, locale) ?? fallback,
    () => fallback,
  );
  return (
    <Link className="public-back" href={href} prefetch={false}>
      <span aria-hidden="true">←</span> {messages(locale).detail.back}
    </Link>
  );
}
