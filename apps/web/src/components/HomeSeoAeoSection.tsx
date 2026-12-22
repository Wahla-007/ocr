import React from "react";
import Link from "next/link";
import { SOLUTIONS_CATALOG } from "@/lib/solutionsCatalog";
import { SITE_URL } from "@/lib/seo";
import { ArrowRight, ChevronDown } from "lucide-react";

const HOME_FAQS = [
  {
    q: "What is OpenOCR and how does it differ from traditional OCR?",
    a: "OpenOCR converts digital PDFs, scans, and photos directly into schema-validated JSON, Markdown, and CSV tables with interactive bounding boxes—without brittle regex rules or per-vendor templates.",
  },
  {
    q: "Which document types does OpenOCR classify and extract automatically?",
    a: "Commercial invoices, multi-page bank statements, retail receipts, passports (ICAO 9303 MRZ check digits), national ID cards, driver's licences, contracts, and multi-page PDF reports.",
  },
  {
    q: "How much does OpenOCR cost compared to AWS Textract or Google Document AI?",
    a: "Pay-as-you-go processing starts at $0.0010 per page with Starter packs at $10 (PKR 2,800) for 3,000 credits, Developer plans at $29/mo for 10,000 pages, and Pro Scale at $49/mo for 60,000 pages.",
  },
  {
    q: "Can OpenOCR validate extracted financial numbers and IDs automatically?",
    a: "Yes. Built-in deterministic validators verify invoice line items and tax totals, reconcile bank statement opening + deposits - withdrawals = closing balance across multi-page chunks, and verify passport Mod-10 MRZ check digits.",
  },
  {
    q: "Can I self-host OpenOCR in a private VPC or air-gapped environment?",
    a: "Yes. Docker Compose runs FastAPI, PostgreSQL, Redis, S3/MinIO storage, and local Ollama vision models with zero outbound network calls.",
  },
];

const HOME_HOWTO_STEPS = [
  {
    step: "01",
    name: "Upload, Ctrl+V, or POST /v1/extract",
    text: "Drop a PDF or image onto Light Table Studio, paste a screenshot, or send multipart uploads to POST /v1/extract.",
  },
  {
    step: "02",
    name: "Auto-classify & validate math / MRZ",
    text: "OpenOCR detects the document schema, processes up to 500 pages in parallel chunks, snaps bounding boxes, and validates totals.",
  },
  {
    step: "03",
    name: "Download JSON, CSV, or Markdown",
    text: "Export filename-matched .json, .csv, .md, and .txt intelligence results immediately.",
  },
];

const ACTION_NAV = [
  { href: "/solutions", label: "Solutions" },
  { href: "/api", label: "API Keys" },
  { href: "/docs", label: "Docs" },
  { href: "/pricing", label: "Pricing" },
  { href: "/self-hosted", label: "Self-Hosted" },
  { href: "/support", label: "Support" },
];

export function HomeSeoAeoSection() {
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: HOME_FAQS.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.a,
      },
    })),
  };

  const howToJsonLd = {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: "How to extract structured JSON, CSV, and Markdown from PDFs with OpenOCR",
    description:
      "Convert commercial invoices, bank statements, receipts, passports, and multi-page PDFs into validated structured data in three steps.",
    step: HOME_HOWTO_STEPS.map((s, idx) => ({
      "@type": "HowToStep",
      position: idx + 1,
      name: s.name,
      text: s.text,
    })),
  };

  const solutionsListJsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "OpenOCR Document Extraction Workflows",
    itemListElement: SOLUTIONS_CATALOG.map((sol, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: sol.shortTitle,
      url: `${SITE_URL}/solutions/${sol.slug}`,
    })),
  };

  return (
    <section
      aria-label="Quick Actions and Supported Workflows"
      className="w-full max-w-[1600px] mx-auto px-2 sm:px-4 pt-5 pb-8 space-y-3.5 border-t border-[var(--line-hairline)]"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(howToJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(solutionsListJsonLd) }}
      />

      {/* Minimal Header + One-Line AEO Summary */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-serif text-lg sm:text-xl font-bold tracking-tight text-[var(--ink-primary)]">
            AI OCR API &amp; Structured Document Extraction with Deterministic Validation
          </h1>
          <p
            data-aeo-answer="true"
            className="text-xs text-[var(--ink-secondary)]"
          >
            Extract schema-validated JSON, CSV, and Markdown tables from invoices, bank statements,
            receipts, passports, and multi-page PDFs with bounding boxes and deterministic math/MRZ checks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href="/api"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--line-strong)] hover:border-[#9281f7] text-xs font-mono text-[var(--ink-primary)] transition-colors"
          >
            Get API Key <ArrowRight className="w-3 h-3" />
          </Link>
          <Link
            href="/docs"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--line-strong)] hover:border-[#9281f7] text-xs font-mono text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors"
          >
            API Docs
          </Link>
        </div>
      </div>

      {/* 3 Compact Points of Action */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
        {HOME_HOWTO_STEPS.map((item) => (
          <div
            key={item.step}
            className="px-3 py-2 rounded-[6px] border border-[var(--line-hairline)] bg-[var(--surface-subtle)] flex items-center gap-2.5"
          >
            <span className="text-[11px] font-bold text-[#9281f7] shrink-0">{item.step}</span>
            <span className="text-[var(--ink-primary)] truncate">{item.name}</span>
          </div>
        ))}
      </div>

      {/* Workflow Chips & Compact Footer Links */}
      <footer className="pt-1 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-[11px] font-mono">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[var(--ink-muted)] mr-1">WORKFLOWS:</span>
          {SOLUTIONS_CATALOG.map((sol) => (
            <Link
              key={sol.slug}
              href={`/solutions/${sol.slug}`}
              className="px-2 py-0.5 rounded-[4px] border border-[var(--line-hairline)] hover:border-[#9281f7] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors"
            >
              {sol.shortTitle}
            </Link>
          ))}
        </div>

        <nav aria-label="Platform links" className="flex flex-wrap items-center gap-3 text-[var(--ink-muted)] shrink-0">
          {ACTION_NAV.map((item) => (
            <Link key={item.href} href={item.href} className="hover:text-[var(--ink-primary)] transition-colors">
              {item.label}
            </Link>
          ))}
          <a href="/llms.txt" className="hover:text-[var(--ink-primary)] transition-colors">
            llms.txt
          </a>
        </nav>
      </footer>

      {/* Expandable Specs & FAQ (Collapsed by default for clean UI, crawler-accessible in SSR HTML) */}
      <details className="group rounded-[6px] border border-[var(--line-hairline)] bg-[var(--surface-subtle)] text-xs">
        <summary className="cursor-pointer list-none px-3 py-2 font-mono text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] flex items-center justify-between select-none">
          <span>Technical Specifications, Comparison (Tesseract / Textract / Document AI) &amp; FAQ</span>
          <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
        </summary>

        <div className="px-3 pb-4 pt-2 border-t border-[var(--line-hairline)] space-y-5">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--line-strong)] font-mono text-[10px] uppercase text-[var(--ink-muted)]">
                  <th className="py-2 pr-3">Capability</th>
                  <th className="py-2 pr-3 text-[#9281f7] font-bold">OpenOCR v1.2</th>
                  <th className="py-2 pr-3">Tesseract OCR</th>
                  <th className="py-2">AWS Textract / Google Doc AI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line-hairline)] text-[var(--ink-secondary)]">
                <tr>
                  <td className="py-2 pr-3 font-medium text-[var(--ink-primary)]">Zero-Template Schemas</td>
                  <td className="py-2 pr-3 font-mono text-emerald-600 dark:text-[#3ad389]">Auto-classified JSON + bounding boxes</td>
                  <td className="py-2 pr-3">Raw text only</td>
                  <td className="py-2">Separate processors per doc type</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 font-medium text-[var(--ink-primary)]">Deterministic Math &amp; MRZ</td>
                  <td className="py-2 pr-3 font-mono text-emerald-600 dark:text-[#3ad389]">Invoice, Bank &amp; ICAO Mod-10 checks</td>
                  <td className="py-2 pr-3">None</td>
                  <td className="py-2">Custom post-processing required</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 font-medium text-[var(--ink-primary)]">Deployment &amp; Starting Cost</td>
                  <td className="py-2 pr-3 font-mono text-[var(--ink-primary)]">$0.0010/page · Cloud or Docker/Ollama</td>
                  <td className="py-2 pr-3">Self-managed binary</td>
                  <td className="py-2">$0.015 – $0.065/page (cloud lock-in)</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {HOME_FAQS.map((item) => (
              <div key={item.q} className="space-y-1">
                <h2 className="font-serif text-xs font-bold text-[var(--ink-primary)]">{item.q}</h2>
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </details>
    </section>
  );
}
