"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import Script from "next/script";

const SAFE_ID = /^[A-Za-z0-9_-]{4,64}$/;
const GA_ID = SAFE_ID.test(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || "")
  ? process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID!.trim()
  : "";
const GTM_ID = SAFE_ID.test(process.env.NEXT_PUBLIC_GTM_ID?.trim() || "")
  ? process.env.NEXT_PUBLIC_GTM_ID!.trim()
  : "";
const CLARITY_ID = SAFE_ID.test(process.env.NEXT_PUBLIC_CLARITY_ID?.trim() || "")
  ? process.env.NEXT_PUBLIC_CLARITY_ID!.trim()
  : "";

export function Analytics() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (!GA_ID || typeof window === "undefined" || typeof window.gtag !== "function") {
      return;
    }
    const qs = searchParams?.toString();
    const url = qs ? `${pathname}?${qs}` : pathname;
    window.gtag("config", GA_ID, { page_path: url });
  }, [pathname, searchParams]);

  return (
    <>
      {GA_ID ? (
        <>
          <Script
            id="openocr-ga4-loader"
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`}
            strategy="afterInteractive"
          />
          <Script id="openocr-ga4-init" strategy="afterInteractive">
            {`
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              window.gtag = gtag;
              gtag('js', new Date());
              gtag('config', '${GA_ID}', { send_page_view: true, anonymize_ip: true });
            `}
          </Script>
        </>
      ) : null}

      {GTM_ID ? (
        <Script id="openocr-gtm-init" strategy="afterInteractive">
          {`
            (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
            new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
            j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
            'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
            })(window,document,'script','dataLayer','${GTM_ID}');
          `}
        </Script>
      ) : null}

      {CLARITY_ID ? (
        <Script id="openocr-clarity-init" strategy="afterInteractive">
          {`
            (function(c,l,a,r,i,t,y){
                c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
                t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
                y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
            })(window, document, "clarity", "script", "${CLARITY_ID}");
          `}
        </Script>
      ) : null}
    </>
  );
}
