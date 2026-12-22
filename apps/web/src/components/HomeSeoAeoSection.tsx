import React from "react";
import Link from "next/link";
import { SOLUTIONS_CATALOG } from "@/lib/solutionsCatalog";
import { ArrowRight } from "lucide-react";

const HOME_FAQS = [
  {
    q: "What is OpenOCR and how does it differ from traditional OCR?",
    a: "OpenOCR converts PDFs, scans, and photos directly into validated JSON, Markdown, and CSV tables with bounding boxes and zero template setup.",
  },
  {
    q: "Which document types does OpenOCR extract automatically?",
    a: "Invoices, multi-page bank statements, receipts, passports (ICAO 9303 MRZ), ID cards, driver's licences, contracts, and multi-page PDFs.",
  },
  {
    q: "How much does OpenOCR cost?",
    a: "Pay-as-you-go processing starts at $0.0010 per page with Starter packs ($10 / PKR 2,800), Developer plans ($29/mo), and Pro Scale ($49/mo).",
  },
  {
    q: "Can OpenOCR self-host in an air-gapped environment?",
    a: "Yes. Docker Compose runs FastAPI, PostgreSQL, Redis, S3 storage, and Ollama locally with zero outbound calls.",
  },
];

const HOME_HOWTO_STEPS = [
  {
    step: "01",
    name: "Upload, Ctrl+V, or POST /v1/extract",
    text: "Drop a PDF or image onto the studio canvas, paste a screenshot, or send multipart uploads to /v1/extract.",
  },
  {
    step: "02",
    name: "Auto-classify & validate totals",
    text: "OpenOCR detects the schema, processes multi-page chunks, snaps bounding boxes, and validates math and MRZ digits.",
  },
  {
    step: "03",
    name: "Download JSON, CSV, or Markdown",
    text: "Export filename-matched .json, .csv, .md, and .txt results immediately.",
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
    name: "Extract structured JSON, CSV, and Markdown from documents with OpenOCR",
    step: HOME_HOWTO_STEPS.map((s, idx) => ({
      "@type": "HowToStep",
      position: idx + 1,
      name: s.name,
      text: s.text,
    })),
  };

  return (
    <section
      aria-label="Quick Actions and Supported Workflows"
      className="w-full max-w-[1600px] mx-auto px-2 sm:px-4 pt-5 pb-8 space-y-4 border-t border-[var(--line-hairline)]"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(howToJsonLd) }}
      />

      {/* Minimal Header + One-Line Summary */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-serif text-lg sm:text-xl font-bold tracking-tight text-[var(--ink-primary)]">
            AI OCR API &amp; Structured Document Extraction with Deterministic Validation
          </h1>
          <p
            data-aeo-answer="true"
            className="text-xs text-[var(--ink-secondary)]"
          >
            Zero-template extraction to JSON, CSV, and Markdown with bounding boxes and math/MRZ checks.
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
      <footer className="pt-2 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-[11px] font-mono">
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
        </nav>
      </footer>
    </section>
  );
}
