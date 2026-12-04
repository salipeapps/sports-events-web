import Link from "next/link";
import { homePath, messages, otherLocale, type Locale } from "./i18n";

/**
 * `alternate`: the same page in the other interface language. Switching changes only the
 * interface; the activity language and its published texts stay as they are.
 */
export function PublicHeader({ locale = "es", alternate }: { locale?: Locale; alternate?: string }) {
  const text = messages(locale).site;
  const target = otherLocale(locale);
  return (
    <header className="public-header">
      <Link className="public-brand" href={homePath(locale)} prefetch={false} aria-label={text.brandHome}>
        <span aria-hidden="true" className="public-brand-mark">
          ↗
        </span>{" "}
        Sports Events
      </Link>
      <span className="public-header-note">{text.headerNote}</span>
      <a
        className="public-language"
        href={alternate ?? homePath(target)}
        hrefLang={target}
        lang={target}
        aria-label={text.switchAria}
      >
        {text.switchLabel}
      </a>
    </header>
  );
}

export function PublicFooter({ locale = "es" }: { locale?: Locale }) {
  return (
    <footer className="public-footer">
      <strong>Sports Events</strong>
      <span>{messages(locale).site.footer}</span>
    </footer>
  );
}
