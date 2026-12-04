import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getAuthConfig } from "@/config/env";
import { localeHeader } from "@/presentation/public/i18n";

const englishPath = /^\/en(?:\/|$)/;

export async function proxy(request: NextRequest) {
  // Interface language for the root layout's `<html lang>`; a client-sent value is never trusted.
  request.headers.delete(localeHeader);
  const { pathname } = request.nextUrl;
  if (englishPath.test(pathname)) request.headers.set(localeHeader, "en");
  if (!/^\/(admin|admin-access|auth)(?:\/|$)/.test(pathname)) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const config = getAuthConfig();
  if (config) {
    const client = createServerClient(config.url, config.key, {
      cookieOptions: { httpOnly: true, sameSite: "lax", secure: config.origin.startsWith("https://"), path: "/" },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (values, headers) => {
          values.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
        },
      },
    });
    try {
      await client.auth.getClaims();
    } catch {
      /* Protected resources independently fail closed. */
    }
  }
  response.headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate, max-age=0");
  response.headers.set("Expires", "0");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}
export const config = {
  matcher: [
    "/admin/:path*",
    "/admin-access/:path*",
    "/auth/:path*",
    // Public pages only need the interface-language header (no session, no private cache headers).
    "/",
    "/actividades/:path*",
    "/en",
    "/en/:path*",
  ],
};
