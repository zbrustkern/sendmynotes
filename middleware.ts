import { NextRequest, NextResponse } from "next/server";
import { cardShortcuts, removePrivateCardFields } from "./lib/card-entry-links";

function privateResponse(response: NextResponse) {
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}

export function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const shortcut = cardShortcuts.get(pathname.toLowerCase());
  const builder = /^\/(?:$|new$|send(?:\/|$)|preview(?:\/|$)|thank-you(?:\/|$))/.test(pathname);
  if (builder || shortcut) {
    const target = request.nextUrl.clone();
    const removed = removePrivateCardFields(target.searchParams);
    if (shortcut || removed) {
      if (shortcut) target.pathname = shortcut;
      if (pathname.toLowerCase() === "/occasions/christmas") target.searchParams.set("occasion", "christmas");
      const redirect = NextResponse.redirect(target, 307);
      return privateResponse(redirect);
    }
  }
  const capability = pathname.startsWith("/order/") || pathname.startsWith("/orders/") ||
    pathname.startsWith("/comp-payment/") || ["discount", "code", "promo"].some((name) => searchParams.has(name));
  const response = NextResponse.next();
  return capability ? privateResponse(response) : response;
}

export const config = { matcher: ["/", "/:shortcut", "/occasions/christmas", "/preview/:path*", "/send/:path*", "/thank-you/:path*", "/comp-payment/:path*", "/order/:path*", "/orders/:path*"] };
