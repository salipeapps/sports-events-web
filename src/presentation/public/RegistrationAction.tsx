"use client";
import { useState } from "react";
import type { PublicRegistration } from "@/domain/registration";
import { messages, type Locale } from "./i18n";

export function RegistrationAction({
  registration,
  title,
  locale = "es",
  tracking = {},
}: {
  registration: PublicRegistration;
  title: string;
  locale?: Locale;
  /** Outbound metric attributes (`data-outbound-*`); they carry no destination or contact data. */
  tracking?: Record<string, string>;
}) {
  const [message, setMessage] = useState("");
  const text = messages(locale).registration;
  if (registration.method === "OPEN_ACCESS") return <span className="public-open-access">{text.openAccess}</span>;
  if (registration.method === "WHATSAPP")
    return (
      <div>
        <span>
          {text.whatsapp}
          {registration.destination}
        </span>
        <button
          type="button"
          aria-label={`${text.copyAria}: ${title}`}
          {...tracking}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(registration.destination);
              setMessage(text.copied);
            } catch {
              setMessage(text.copyFailed);
            }
          }}
        >
          {text.copy}
        </button>
        <small>{text.copyNote}</small>
        <p role="status">{message}</p>
      </div>
    );
  const href =
    registration.method === "WEB"
      ? registration.destination
      : registration.method === "PHONE"
        ? `tel:${registration.destination}`
        : `mailto:${registration.destination}`;
  const label = registration.method === "WEB" ? text.web : registration.method === "PHONE" ? text.phone : text.email;
  return (
    <a href={href} rel="noreferrer" aria-label={`${label}: ${title}`} {...tracking}>
      {label}
    </a>
  );
}
