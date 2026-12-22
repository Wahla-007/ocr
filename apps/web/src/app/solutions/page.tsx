import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/Header";
import { SOLUTIONS_CATALOG } from "@/lib/solutionsCatalog";
import { buildPageMetadata, SITE_URL } from "@/lib/seo";
import { ArrowRight, CheckCircle2 } from "lucide-react";

export const metadata: Metadata = buildPageMetadata({
  title: "OCR Solutions — Invoice, Bank Statement, Receipt, Passport & PDF OCR",
  description:
    "Explore OpenOCR structured extraction solutions for commercial invoices, multi-page bank statements, thermal receipts, ICAO passports, national IDs, and RAG-ready Markdown.",
  path: "/solutions",
  keywords: [
    "OCR solutions",
    "invoice OCR API",
    "bank statement OCR",
    "receipt OCR API",
    "passport MRZ OCR",
    "PDF to Markdown OCR",
  ],
});

export default function SolutionsHubPage() {
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: "Solutions", item: `${SITE_URL}/solutions` },
    ],
  };

  const itemListJsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "OpenOCR Document Extraction Workflows",
    itemListElement: SOLUTIONS_CATALOG.map((s, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: s.shortTitle,
      url: `${SITE_URL}/solutions/${s.slug}`,
    })),
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--surface-base)] text-[var(--ink-primary)]">
      <Header />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListJsonLd) }}
      />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
        <div className="space-y-3 border-b border-[var(--line-hairline)] pb-6">
          <div className="text-xs font-mono uppercase tracking-widest text-[var(--signal)] font-bold">
            Extraction Workflows // openocr.pro
          </div>
          <h1 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight">
            Structured Document Extraction Solutions
          </h1>
          <p data-aeo-answer="true" className="text-xs sm:text-sm text-[var(--ink-secondary)] max-w-2xl">
            Turn invoices, bank statements, receipts, passports, IDs, and PDFs into schema-validated JSON, CSV, and Markdown with deterministic math checks.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {SOLUTIONS_CATALOG.map((sol) => (
            <Link
              key={sol.slug}
              href={`/solutions/${sol.slug}`}
              className="group p-5 rounded-[10px] border border-[var(--line-strong)] hover:border-[var(--signal)] bg-[var(--surface-subtle)] flex flex-col justify-between gap-4 transition-colors"
            >
              <div className="space-y-2">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-muted)]">
                  {sol.categoryLabel}
                </div>
                <h2 className="font-serif text-lg font-bold group-hover:text-[var(--signal)] transition-colors">
                  {sol.shortTitle}
                </h2>
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed line-clamp-2">
                  {sol.metaDescription}
                </p>
                <div className="pt-1.5 flex flex-wrap items-center gap-1.5">
                  {sol.extractedFields.slice(0, 3).map((f) => (
                    <span
                      key={f}
                      className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--surface-base)] border border-[var(--line-hairline)] text-[var(--ink-muted)]"
                    >
                      {f}
                    </span>
                  ))}
                  {sol.extractedFields.length > 3 && (
                    <span className="text-[10px] font-mono text-[var(--ink-muted)]">
                      +{sol.extractedFields.length - 3} more
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-[var(--line-hairline)] text-xs font-mono text-[var(--signal)]">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Validated Schema
                </span>
                <span className="inline-flex items-center gap-1">
                  Open Guide <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </Link>
          ))}
        </div>

        <div className="p-5 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface-subtle)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-serif text-lg font-bold">Test your document now</h2>
            <p className="text-xs text-[var(--ink-secondary)]">
              Upload any invoice, statement, receipt, or PDF in Light Table Studio.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <Link
              href="/"
              className="px-4 py-2 rounded-[6px] bg-[var(--signal)] text-white font-mono text-xs font-bold hover:opacity-90"
            >
              Open Live Playground
            </Link>
            <Link
              href="/api"
              className="px-4 py-2 rounded-[6px] border border-[var(--line-strong)] font-mono text-xs font-bold hover:bg-[var(--surface-base)]"
            >
              Get API Key
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
