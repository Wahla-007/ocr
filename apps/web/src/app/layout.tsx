import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { ThemeProvider } from "@/lib/theme";
import { StructuredData } from "@/components/StructuredData";
import { ChatWidget } from "@/components/ChatWidget";
import { Analytics } from "@/components/Analytics";
import { NetworkStatusBanner } from "@/components/NetworkStatusBanner";
import { SITE_NAME, SITE_URL } from "@/lib/seo";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: "#C85A32",
  width: "device-width",
  initialScale: 1,
};

const googleVerify = process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?.trim();
const yandexVerify = process.env.NEXT_PUBLIC_YANDEX_VERIFICATION?.trim();
const bingVerify = process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION?.trim();

const verificationOther: Record<string, string> = {};
if (bingVerify) {
  verificationOther["msvalidate.01"] = bingVerify;
}

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "OpenOCR — AI OCR API & Structured Document Extraction Platform",
    template: "%s | OpenOCR",
  },
  description:
    "Extract structured JSON, Markdown, CSV tables, and bounding boxes from invoices, bank statements, receipts, passports, and multi-page PDFs with zero templates.",
  keywords: [
    "OCR API",
    "AI OCR",
    "document extraction API",
    "PDF to JSON",
    "PDF to Markdown",
    "invoice OCR API",
    "bank statement OCR",
    "receipt OCR parser",
    "passport MRZ OCR",
    "self-hosted OCR",
    "OpenOCR",
  ],
  authors: [{ name: "OpenOCR Engineering", url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  applicationName: SITE_NAME,
  category: "Developer Tools",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32", type: "image/x-icon" },
      { url: "/icon", sizes: "32x32", type: "image/png" },
    ],
    apple: [{ url: "/apple-icon", sizes: "180x180", type: "image/png" }],
  },
  alternates: {
    canonical: `${SITE_URL}/`,
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: `${SITE_URL}/`,
    title: "OpenOCR — AI OCR API & Structured Document Extraction Platform",
    description:
      "Turn PDFs, scans, invoices, bank statements, and IDs into validated JSON & Markdown tables with zero template setup.",
    siteName: SITE_NAME,
    images: [
      {
        url: `${SITE_URL}/opengraph-image`,
        width: 1200,
        height: 630,
        alt: "OpenOCR Light Table Studio — Structured Document Extraction",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "OpenOCR — AI OCR API & Structured Document Extraction Platform",
    description:
      "Extract validated JSON, Markdown tables, and bounding boxes from invoices, bank statements, receipts, and PDFs.",
    images: [`${SITE_URL}/opengraph-image`],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  verification: {
    ...(googleVerify ? { google: googleVerify } : {}),
    ...(yandexVerify ? { yandex: yandexVerify } : {}),
    ...(Object.keys(verificationOther).length ? { other: verificationOther } : {}),
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className="dark" data-theme="dark">
      <head>
        <link rel="sitemap" type="application/xml" title="Sitemap" href="/sitemap.xml" />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var stored=localStorage.getItem('openocr_theme');var isDark=stored?stored==='dark':(stored===null?true:window.matchMedia('(prefers-color-scheme: dark)').matches);if(isDark){document.documentElement.classList.add('dark');document.documentElement.setAttribute('data-theme','dark');document.documentElement.style.colorScheme='dark';}else{document.documentElement.classList.remove('dark');document.documentElement.setAttribute('data-theme','light');document.documentElement.style.colorScheme='light';}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="antialiased font-sans transition-colors duration-200">
        <StructuredData />
        <Suspense fallback={null}>
          <Analytics />
        </Suspense>
        <ThemeProvider>
          <NetworkStatusBanner />
          {children}
          <ChatWidget />
        </ThemeProvider>
      </body>
    </html>
  );
}
