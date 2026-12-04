import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import { headers } from "next/headers";
import type { ReactNode } from "react";

import { indexableOrigin } from "@/config/seo";
import { localeHeader, messages } from "@/presentation/public/i18n";
import "./globals.css";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});

/** Evaluated per request so STAGING/preview never inherit production indexability. */
export async function generateMetadata(): Promise<Metadata> {
  const origin = indexableOrigin();
  return {
    title: {
      default: "Sports Events",
      template: "%s | Sports Events",
    },
    description: messages("es").site.description,
    ...(origin ? { metadataBase: new URL(origin) } : { robots: { index: false, follow: false } }),
  };
}

/**
 * `<html lang>` follows the interface language: the proxy marks `/en` routes and strips the header
 * everywhere else, so a visitor cannot relabel a Spanish page. The activity's own language is
 * independent and never derived from it.
 */
export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const lang = (await headers()).get(localeHeader) === "en" ? "en" : "es";
  return (
    <html className={manrope.variable} lang={lang}>
      <body>{children}</body>
    </html>
  );
}
