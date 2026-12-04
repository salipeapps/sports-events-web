"use client";

import { useEffect } from "react";
import type { Locale } from "@/presentation/public/i18n";

export const metricsEndpoint = "/api/public/metrics";

/**
 * Sends one beacon when a visitor follows a link (or copies a number) towards the organiser. It reads
 * only the `data-outbound-*` attributes: never the destination URL, phone, e-mail, query or referrer.
 * Mounted only when `PUBLIC_METRICS_MODE=log`; navigation never waits for it.
 */
export function OutboundTracker({ locale }: { locale: Locale }) {
  useEffect(() => {
    const send = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-outbound]") : null;
      if (!target) return;
      const body = JSON.stringify({
        event: "outbound_click",
        locale,
        occurrence: target.dataset.outboundOccurrence,
        kind: target.dataset.outbound,
        channel: target.dataset.outboundChannel,
        surface: target.dataset.outboundSurface,
      });
      const blob = new Blob([body], { type: "application/json" });
      if (!navigator.sendBeacon?.(metricsEndpoint, blob))
        void fetch(metricsEndpoint, { method: "POST", body: blob, keepalive: true, credentials: "omit" }).catch(
          () => {},
        );
    };
    document.addEventListener("click", send, { capture: true });
    return () => document.removeEventListener("click", send, { capture: true });
  }, [locale]);
  return null;
}
