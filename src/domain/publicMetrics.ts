/**
 * Privacy-first public usage metrics (#53). Every field is an enumeration, a bucket, a boolean or a
 * public occurrence UUID: no IP, user agent, cookie, session, JWT, free text, URL or query value is
 * ever accepted or written. An outbound click is a visit to the organiser, never a lead or booking.
 */
export const outboundKinds = ["registration", "source"] as const;
export const outboundChannels = ["WEB", "WHATSAPP", "PHONE", "EMAIL", "LINK"] as const;
export const outboundSurfaces = ["card", "detail"] as const;

export type OutboundKind = (typeof outboundKinds)[number];
export type OutboundChannel = (typeof outboundChannels)[number];
export type OutboundSurface = (typeof outboundSurfaces)[number];

export interface OutboundClick {
  event: "outbound_click";
  locale: "es" | "en";
  occurrence: string;
  kind: OutboundKind;
  channel: OutboundChannel;
  surface: OutboundSurface;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fields = ["event", "locale", "occurrence", "kind", "channel", "surface"];

/** Strict allowlist: any extra field, unknown value or non-UUID occurrence rejects the beacon. */
export function parseOutboundClick(value: unknown): OutboundClick | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (Object.keys(data).length !== fields.length || !fields.every((field) => typeof data[field] === "string"))
    return null;
  if (data.event !== "outbound_click") return null;
  if (data.locale !== "es" && data.locale !== "en") return null;
  if (!uuid.test(data.occurrence as string)) return null;
  if (!(outboundKinds as readonly unknown[]).includes(data.kind)) return null;
  if (!(outboundChannels as readonly unknown[]).includes(data.channel)) return null;
  if (!(outboundSurfaces as readonly unknown[]).includes(data.surface)) return null;
  return {
    event: "outbound_click",
    locale: data.locale,
    occurrence: (data.occurrence as string).toLowerCase(),
    kind: data.kind as OutboundKind,
    channel: data.channel as OutboundChannel,
    surface: data.surface as OutboundSurface,
  };
}

/** `data-*` attributes read by the outbound tracker; spread onto the organiser link or copy button. */
export function outboundAttributes(
  occurrence: string,
  kind: OutboundKind,
  channel: OutboundChannel,
  surface: OutboundSurface,
): Record<string, string> {
  return {
    "data-outbound": kind,
    "data-outbound-channel": channel,
    "data-outbound-occurrence": occurrence,
    "data-outbound-surface": surface,
  };
}
