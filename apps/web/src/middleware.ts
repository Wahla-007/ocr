import { NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const indexNowKey = (process.env.INDEXNOW_KEY || "").trim();
  if (indexNowKey && path === `/${indexNowKey}.txt`) {
    return new NextResponse(indexNowKey, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
      },
    });
  }

  // 1. Generate cryptographic per-request nonce (CSPRNG)
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");

  // Next.js standalone SSR & static chunks require unsafe-inline & unsafe-eval for client hydration
  const scriptSrc = `'self' 'unsafe-eval' 'unsafe-inline' https://cdn.jsdelivr.net https://www.googletagmanager.com https://www.google-analytics.com https://www.clarity.ms`;

  const imgSrc = `'self' data: blob: https://www.google-analytics.com https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://c.clarity.ms`;

  const connectSrc = `'self' ws: wss: http: https: data: blob: https://sandbox.api.getsafepay.com https://api.getsafepay.com https://cdn.jsdelivr.net https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://region1.google-analytics.com https://*.clarity.ms`;

  // 2. Strict Content Security Policy (Level 2/3)
  const cspHeader = [
    `default-src 'self'`,
    `script-src ${scriptSrc}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src ${imgSrc}`,
    `font-src 'self' data:`,
    `connect-src ${connectSrc}`,
    `frame-ancestors 'none'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self' https://sandbox.api.getsafepay.com https://getsafepay.com`,
  ].join("; ");

  // 3. Clone request headers and inject nonce for layout consumption
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", cspHeader);

  const reqHost = (
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    ""
  )
    .split(":")[0]
    .toLowerCase();

  if (reqHost !== "support.openocr.pro" && path === "/support") {
    return NextResponse.redirect(new URL("https://support.openocr.pro"), 301);
  }

  if (reqHost === "support.openocr.pro") {
    const isSupportAsset =
      path.startsWith("/_next") ||
      path.startsWith("/api/") ||
      path.startsWith("/v1/") ||
      path === "/icon" ||
      path === "/apple-icon" ||
      path === "/opengraph-image" ||
      path === "/manifest.webmanifest" ||
      path === "/favicon.ico" ||
      path === "/robots.txt" ||
      path === "/sitemap.xml";

    if (path === "/support") {
      return NextResponse.redirect(new URL("https://support.openocr.pro/"), 301);
    }

    if (path !== "/" && !isSupportAsset) {
      const target = new URL(`https://openocr.pro${path}${request.nextUrl.search}`);
      return NextResponse.redirect(target, 301);
    }
  }

  const response =
    reqHost === "support.openocr.pro" && path === "/"
      ? NextResponse.rewrite(new URL("/support", request.url), {
          request: {
            headers: requestHeaders,
          },
        })
      : NextResponse.next({
          request: {
            headers: requestHeaders,
          },
        });

  // 4. Set security response headers
  response.headers.set("Content-Security-Policy", cspHeader);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=()"
  );

  // 5. Prevent caching on authenticated or sensitive ledger routes
  if (
    path.startsWith("/registry") ||
    path.startsWith("/billing") ||
    path.startsWith("/auth")
  ) {
    response.headers.set(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0"
    );
    response.headers.set("Pragma", "no-cache");
    response.headers.set("Expires", "0");
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, sitemap.xml, robots.txt
     */
    {
      source:
        "/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
