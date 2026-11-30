"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { catalogReturnHref } from "./catalogQuery";

const fallback = "/#activities";

// The referrer never changes during the page's life, so there is nothing to subscribe to.
const subscribe = () => () => {};

/**
 * Returns to the exact catalogue search the visitor came from. The server render (and the no-JS
 * fallback) links to the plain agenda; once hydrated, the href itself carries the search, so
 * opening it in a new tab keeps it too.
 */
export function BackToCatalog() {
  const href = useSyncExternalStore(
    subscribe,
    () => catalogReturnHref(document.referrer, window.location.origin) ?? fallback,
    () => fallback,
  );
  return (
    <Link className="public-back" href={href} prefetch={false}>
      <span aria-hidden="true">←</span> Volver a la agenda
    </Link>
  );
}
