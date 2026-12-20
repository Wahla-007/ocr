import React from "react";
import Link from "next/link";
import { SOLUTIONS_CATALOG } from "@/lib/solutionsCatalog";
import { ArrowRight, Check, FileCheck2, Layers, Lock, Terminal } from "lucide-react";

const HOME_FAQS = [
  {
    q: "What is OpenOCR and how does it differ from traditional OCR?",
    a: "OpenOCR is a zero-template document extraction platform that turns PDFs, scans, and photos directly into validated JSON, Markdown, and CSV tables with interactive bounding boxes—without fragile regex rules or per-vendor templates.",
  },
  {
    q: "Which document types does OpenOCR classify and extract automatically?",
    a: "OpenOCR auto-detects and structures commercial invoices, multi-page bank statements, retail receipts, passports (with ICAO 9303 MRZ check digits), national ID cards, driver's licences, resumes, and general multi-page PDF reports.",
  },
  {
    q: "How much does OpenOCR cost compared to AWS Textract or Google Document AI?",
    a: "Pay-as-you-go processing starts at $0.0010 per page with Starter packs from $10 (PKR 2,800) for 3,000 credits, Developer plans at $29/month (PKR 8,000) for 10,000 pages, and Pro Scale at $49/month (PKR 13,700) for 60,000 pages—making multi-page extraction up to 10x–50x lower cost than legacy cloud suites.",
  },
  {
    q: "Can OpenOCR validate extracted financial numbers and IDs automatically?",
    a: "Yes. Built-in deterministic validators verify invoice line items and tax totals, reconcile bank statement opening + deposits - withdrawals = closing balance across multi-page chunks, and verify passport ICAO Mod-10 MRZ check digits.",
  },
  {
    q: "Does OpenOCR support multi-page PDF extraction?",
    a: "Yes. Multi-page PDFs are chunked and merged deterministically so every page, line item, transaction row, and table is preserved (up to 500 pages per document on Developer/Pro plans and unlimited pages in Self-Hosted mode).",
  },
  {
    q: "Can I self-host OpenOCR in a private VPC or air-gapped environment?",
    a: "Yes. OpenOCR deploys cleanly via Docker Compose with FastAPI, PostgreSQL, Redis, S3/MinIO-compatible object storage, and local Ollama vision models so zero bytes leave your internal network.",
  },
];

const HOME_HOWTO_STEPS = [
  {
    step: "01",
    name: "Upload or POST any document",
    text: "Drag-and-drop a PDF/image on Light Table Studio, paste a screenshot (Ctrl+V), or call POST /v1/extract with no template configuration.",
  },
  {
    step: "02",
    name: "Auto-classify & extract multi-page structure",
    text: "OpenOCR auto-detects the document schema, handles rotation, extracts all pages in parallel chunks, and snaps bounding boxes to coordinates.",
  },
  {
    step: "03",
    name: "Validate math & export JSON, CSV, or Markdown",
    text: "Deterministic financial and MRZ rules verify totals while results stream as clean JSON, copy-ready CSV tables, or Markdown.",
  },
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
    name: "How to extract structured JSON and Markdown tables from PDFs with OpenOCR",
    description:
      "Convert commercial invoices, bank statements, receipts, and multi-page PDFs into validated structured data in three steps.",
    step: HOME_HOWTO_STEPS.map((s, idx) => ({
      "@type": "HowToStep",
      position: idx + 1,
      name: s.name,
      text: s.text,
    })),
  };

  return (
    <section
      aria-label="Platform Overview, Capabilities, Comparison & FAQ"
      className="w-full max-w-[1600px] mx-auto px-2 sm:px-4 pt-8 pb-14 space-y-12 border-t border-[var(--line-hairline)]"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(howToJsonLd) }}
      />

      {/* Primary H1 & Direct AEO Definition Block */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-3">
          <div className="text-[11px] font-mono uppercase tracking-widest text-[var(--signal)] font-bold">
            OpenOCR Light Table Studio // Zero-Template Document AI
          </div>
          <h1 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight text-[var(--ink-primary)] leading-tight">
            AI OCR API &amp; Structured Document Extraction with Deterministic Validation
          </h1>
          <p
            data-aeo-answer="true"
            className="text-sm sm:text-base text-[var(--ink-secondary)] leading-relaxed max-w-3xl"
          >
            <strong>OpenOCR</strong> is a developer-first document intelligence platform that converts
            digital PDFs, scanned documents, and mobile captures directly into schema-validated JSON,
            clean Markdown, and CSV tables—with zero manual template training, interactive
            pixel-accurate bounding boxes, and automatic math/MRZ verification.
          </p>
        </div>

        <div className="lg:col-span-5 grid grid-cols-2 gap-3 font-mono text-xs">
          <div className="p-3.5 rounded-[6px] border border-[var(--line-strong)] bg-[var(--surface-subtle)] space-y-1">
            <div className="text-[var(--ink-muted)] uppercase text-[10px]">Cost Per Page</div>
            <div className="text-lg font-bold text-[var(--ink-primary)]">$0.0010 / page</div>
            <div className="text-[11px] text-[var(--ink-secondary)]">USD &amp; PKR Safepay packs</div>
          </div>
          <div className="p-3.5 rounded-[6px] border border-[var(--line-strong)] bg-[var(--surface-subtle)] space-y-1">
            <div className="text-[var(--ink-muted)] uppercase text-[10px]">Page Scale</div>
            <div className="text-lg font-bold text-[var(--ink-primary)]">Up to 500 Pages</div>
            <div className="text-[11px] text-[var(--ink-secondary)]">Multi-chunk merge + reconciliation</div>
          </div>
          <div className="p-3.5 rounded-[6px] border border-[var(--line-strong)] bg-[var(--surface-subtle)] space-y-1">
            <div className="text-[var(--ink-muted)] uppercase text-[10px]">Outputs</div>
            <div className="text-lg font-bold text-[var(--ink-primary)]">JSON · MD · CSV</div>
            <div className="text-[11px] text-[var(--ink-secondary)]">With box_2d field coordinates</div>
          </div>
          <div className="p-3.5 rounded-[6px] border border-[var(--line-strong)] bg-[var(--surface-subtle)] space-y-1">
            <div className="text-[var(--ink-muted)] uppercase text-[10px]">Deployment</div>
            <div className="text-lg font-bold text-[var(--ink-primary)]">Cloud &amp; Air-Gap</div>
            <div className="text-[11px] text-[var(--ink-secondary)]">Docker Compose / Ollama ready</div>
          </div>
        </div>
      </div>

      {/* How It Works (AEO Step Sequence) */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-[var(--ink-primary)]">
            How does OpenOCR extract structured data in 3 steps?
          </h2>
          <Link
            href="/docs"
            className="text-xs font-mono text-[var(--signal)] hover:underline inline-flex items-center gap-1"
          >
            Read API Specification <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {HOME_HOWTO_STEPS.map((item) => (
            <div
              key={item.step}
              className="p-4 rounded-[6px] border border-[var(--line-hairline)] bg-[var(--surface-subtle)] space-y-2"
            >
              <div className="text-xs font-mono font-bold text-[var(--signal)]">
                STEP {item.step}
              </div>
              <h3 className="font-serif text-base font-bold text-[var(--ink-primary)]">
                {item.name}
              </h3>
              <p className="text-xs sm:text-sm text-[var(--ink-secondary)] leading-relaxed">
                {item.text}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Specialized Document Extraction Hubs (Internal Linking Architecture) */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-[var(--ink-primary)]">
              Document Extraction Solutions &amp; Pre-Validated Schemas
            </h2>
            <p className="text-xs sm:text-sm text-[var(--ink-secondary)]">
              Dedicated vertical workflows with deterministic business-rule validators.
            </p>
          </div>
          <Link
            href="/solutions"
            className="text-xs font-mono text-[var(--signal)] hover:underline inline-flex items-center gap-1"
          >
            Explore All Solutions <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {SOLUTIONS_CATALOG.map((sol) => (
            <Link
              key={sol.slug}
              href={`/solutions/${sol.slug}`}
              className="group p-4 rounded-[6px] border border-[var(--line-hairline)] hover:border-[var(--signal)] bg-[var(--surface-subtle)] transition-colors flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-muted)]">
                  {sol.categoryLabel}
                </div>
                <h3 className="font-serif text-base font-bold text-[var(--ink-primary)] group-hover:text-[var(--signal)] transition-colors">
                  {sol.shortTitle}
                </h3>
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed line-clamp-3">
                  {sol.metaDescription}
                </p>
              </div>
              <div className="text-[11px] font-mono text-[var(--signal)] flex items-center gap-1">
                <span>View Schema &amp; Code</span>
                <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
              </div>
            </Link>
          ))}
        </div>
      </div>

      {/* Featured-Snippet Comparison Table */}
      <div className="space-y-4">
        <h2 className="font-serif text-xl sm:text-2xl font-bold text-[var(--ink-primary)]">
          How does OpenOCR compare to Tesseract, AWS Textract, and Google Document AI?
        </h2>
        <div className="overflow-x-auto rounded-[6px] border border-[var(--line-strong)] bg-[var(--surface-subtle)]">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[var(--line-strong)] font-mono text-[11px] uppercase text-[var(--ink-muted)]">
                <th className="p-3">Capability</th>
                <th className="p-3 text-[var(--signal)] font-bold">OpenOCR v1.2</th>
                <th className="p-3">Tesseract OCR</th>
                <th className="p-3">AWS Textract / Google Doc AI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line-hairline)] text-[var(--ink-secondary)]">
              <tr>
                <td className="p-3 font-medium text-[var(--ink-primary)]">Zero-Template Classification</td>
                <td className="p-3 font-mono text-emerald-600 dark:text-emerald-400">Built-in Auto-Schema</td>
                <td className="p-3">Raw text only (no JSON schema)</td>
                <td className="p-3">Separate processors per doc type</td>
              </tr>
              <tr>
                <td className="p-3 font-medium text-[var(--ink-primary)]">Multi-Page Math Reconciliation</td>
                <td className="p-3 font-mono text-emerald-600 dark:text-emerald-400">Invoice, Bank &amp; MRZ Validators</td>
                <td className="p-3">None</td>
                <td className="p-3">Manual post-processing required</td>
              </tr>
              <tr>
                <td className="p-3 font-medium text-[var(--ink-primary)]">Clean Markdown &amp; CSV Tables</td>
                <td className="p-3 font-mono text-emerald-600 dark:text-emerald-400">Native GFM + CSV + JSON</td>
                <td className="p-3">Plain text / hOCR</td>
                <td className="p-3">Complex nested blocks</td>
              </tr>
              <tr>
                <td className="p-3 font-medium text-[var(--ink-primary)]">Self-Hosted / Air-Gapped VPC</td>
                <td className="p-3 font-mono text-emerald-600 dark:text-emerald-400">Docker Compose + Local Ollama</td>
                <td className="p-3">Local binary</td>
                <td className="p-3">Cloud vendor lock-in</td>
              </tr>
              <tr>
                <td className="p-3 font-medium text-[var(--ink-primary)]">Starting Cost</td>
                <td className="p-3 font-mono text-[var(--ink-primary)] font-semibold">$0.0010 / page ($10 / Rs 2,800 packs)</td>
                <td className="p-3">Open source (high custom eng cost)</td>
                <td className="p-3">$0.015 – $0.065 / page</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Technical AEO FAQ */}
      <div className="space-y-4">
        <h2 className="font-serif text-xl sm:text-2xl font-bold text-[var(--ink-primary)]">
          Frequently Asked Questions About OpenOCR
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {HOME_FAQS.map((item) => (
            <div
              key={item.q}
              className="p-4 rounded-[6px] border border-[var(--line-hairline)] bg-[var(--surface-subtle)] space-y-1.5"
            >
              <h3 className="font-serif text-sm sm:text-base font-bold text-[var(--ink-primary)]">
                {item.q}
              </h3>
              <p className="text-xs sm:text-sm text-[var(--ink-secondary)] leading-relaxed">
                {item.a}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Semantic Crawl Footer */}
      <footer className="pt-8 border-t border-[var(--line-hairline)] grid grid-cols-2 sm:grid-cols-4 gap-6 text-xs">
        <div className="space-y-2">
          <div className="font-mono font-bold uppercase text-[var(--ink-primary)] flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[var(--signal)]" /> Solutions
          </div>
          <ul className="space-y-1.5 text-[var(--ink-secondary)]">
            {SOLUTIONS_CATALOG.map((s) => (
              <li key={s.slug}>
                <Link href={`/solutions/${s.slug}`} className="hover:text-[var(--signal)]">
                  {s.shortTitle}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-2">
          <div className="font-mono font-bold uppercase text-[var(--ink-primary)] flex items-center gap-1.5">
            <Terminal className="w-3.5 h-3.5 text-[var(--signal)]" /> Developers
          </div>
          <ul className="space-y-1.5 text-[var(--ink-secondary)]">
            <li><Link href="/api" className="hover:text-[var(--signal)]">API Keys &amp; Quickstart</Link></li>
            <li><Link href="/docs" className="hover:text-[var(--signal)]">API Documentation</Link></li>
            <li><Link href="/self-hosted" className="hover:text-[var(--signal)]">Self-Hosted Docker</Link></li>
            <li><a href="/llms.txt" className="hover:text-[var(--signal)]">llms.txt (AI Search)</a></li>
          </ul>
        </div>
        <div className="space-y-2">
          <div className="font-mono font-bold uppercase text-[var(--ink-primary)] flex items-center gap-1.5">
            <FileCheck2 className="w-3.5 h-3.5 text-[var(--signal)]" /> Platform
          </div>
          <ul className="space-y-1.5 text-[var(--ink-secondary)]">
            <li><Link href="/solutions" className="hover:text-[var(--signal)]">All Document Workflows</Link></li>
            <li><Link href="/pricing" className="hover:text-[var(--signal)]">Pricing &amp; Credit Packs</Link></li>
            <li><Link href="/support" className="hover:text-[var(--signal)]">Engineering Support</Link></li>
            <li><a href="/sitemap.xml" className="hover:text-[var(--signal)]">XML Sitemap</a></li>
          </ul>
        </div>
        <div className="space-y-2">
          <div className="font-mono font-bold uppercase text-[var(--ink-primary)] flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[var(--signal)]" /> Trust &amp; Security
          </div>
          <p className="text-[var(--ink-muted)] leading-relaxed">
            Zero document payload logging, Argon2id API keys, HMAC-SHA256 webhooks, and optional
            fully air-gapped deployment at openocr.pro.
          </p>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
            <Check className="w-3.5 h-3.5" /> Live on https://openocr.pro
          </div>
        </div>
      </footer>
    </section>
  );
}
