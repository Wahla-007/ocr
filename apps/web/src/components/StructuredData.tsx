import React from "react";
import { SITE_URL } from "@/lib/seo";

export function StructuredData() {
  const baseUrl = SITE_URL;

  const organizationSchema = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${baseUrl}/#organization`,
    name: "OpenOCR",
    url: `${baseUrl}/`,
    logo: {
      "@type": "ImageObject",
      url: `${baseUrl}/apple-icon`,
    },
    sameAs: ["https://github.com/Wahla-007/ocr"],
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      email: "support@openocr.pro",
      url: `${baseUrl}/support`,
    },
  };

  const softwareSchema = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": `${baseUrl}/#software`,
    name: "OpenOCR — Light Table Studio & OCR API",
    applicationCategory: "DeveloperApplication, BusinessApplication",
    operatingSystem: "Web, Linux, Windows, macOS, Docker",
    url: `${baseUrl}/`,
    screenshot: `${baseUrl}/opengraph-image`,
    featureList: [
      "Zero-template automatic document classification",
      "Invoice, bank statement, receipt, passport MRZ, ID card, and PDF-to-Markdown extraction",
      "Deterministic mathematical balance and line-item reconciliation",
      "Interactive Light Table bounding-box coordinate inspection",
      "REST API with HMAC-SHA256 webhooks and self-hosted air-gapped Docker deployment",
    ],
    offers: [
      {
        "@type": "Offer",
        name: "Free Trial",
        price: "0.00",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        url: `${baseUrl}/pricing`,
      },
      {
        "@type": "Offer",
        name: "Starter Credit Pack (3,000 Credits)",
        price: "10.00",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        url: `${baseUrl}/pricing`,
      },
      {
        "@type": "Offer",
        name: "Developer Platform (Monthly — 10,000 Pages)",
        price: "29.00",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        url: `${baseUrl}/pricing`,
      },
      {
        "@type": "Offer",
        name: "Pro Scale (Monthly — 60,000 Pages)",
        price: "49.00",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        url: `${baseUrl}/pricing`,
      },
    ],
    publisher: {
      "@type": "Organization",
      "@id": `${baseUrl}/#organization`,
    },
  };

  const websiteSchema = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${baseUrl}/#website`,
    url: `${baseUrl}/`,
    name: "OpenOCR",
    description:
      "Research-grade AI OCR API and structured document extraction platform for invoices, bank statements, receipts, identity documents, and multi-page PDFs.",
    publisher: {
      "@type": "Organization",
      "@id": `${baseUrl}/#organization`,
    },
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${baseUrl}/docs?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
    speakable: {
      "@type": "SpeakableSpecification",
      cssSelector: ["h1", "[data-aeo-answer]"],
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteSchema) }}
      />
    </>
  );
}
