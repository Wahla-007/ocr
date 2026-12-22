import React from "react";
import Link from "next/link";
import { SOLUTIONS_CATALOG } from "@/lib/solutionsCatalog";
import { SITE_URL } from "@/lib/seo";
import {
  ArrowRight,
  Check,
  ChevronDown,
  CreditCard,
  FileCode2,
  FileDown,
  FileText,
  Landmark,
  Receipt,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";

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
    name: "Upload, Paste, or Call API",
    text: "Drop any PDF or image onto the Light Table, press Ctrl+V, or send files directly to POST /v1/extract.",
    icon: UploadCloud,
  },
  {
    step: "02",
    name: "Auto-Classify & Validate",
    text: "Detects schemas automatically, processes multi-page chunks, snaps bounding boxes, and verifies math & MRZ digits.",
    icon: ShieldCheck,
  },
  {
    step: "03",
    name: "Export Clean Structured Data",
    text: "Download filename-matched .json, .csv, .md, and .txt results or receive HMAC-signed webhook callbacks.",
    icon: FileDown,
  },
];

const WORKFLOW_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "invoice-ocr": FileText,
  "bank-statement-ocr": Landmark,
  "receipt-ocr": Receipt,
  "passport-mrz-ocr": ShieldCheck,
  "pdf-to-markdown-ocr": FileCode2,
  "id-card-ocr": CreditCard,
};

const ACTION_NAV = [
  { href: "/solutions", label: "Solutions" },
  { href: "/api", label: "API Keys" },
  { href: "/docs", label: "Docs" },
  { href: "/pricing", label: "Pricing" },
  { href: "/self-hosted", label: "Self-Hosted" },
  { href: "https://support.openocr.pro", label: "Support" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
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
      aria-label="OpenOCR Platform Overview, Workflows, and Technical Reference"
      className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 pt-12 pb-16 mt-6 space-y-14 border-t border-zinc-200 dark:border-[#292d30]"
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

      {/* 1. Spacious Hero Overview + Key Specs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-zinc-200 dark:border-[#292d30] bg-zinc-50 dark:bg-[#08080a] text-[11px] font-mono text-zinc-600 dark:text-[#a1a4a5]">
            <span className="w-2 h-2 rounded-full bg-[#9281f7]" />
            <span>ZERO-TEMPLATE DOCUMENT INTELLIGENCE</span>
          </div>

          <h1 className="font-serif text-2xl sm:text-3xl lg:text-[34px] font-bold tracking-tight text-zinc-900 dark:text-white leading-[1.2]">
            AI OCR API &amp; Structured Document Extraction with Deterministic Validation
          </h1>

          <p
            data-aeo-answer="true"
            className="text-sm sm:text-[15px] text-zinc-600 dark:text-[#a1a4a5] leading-relaxed max-w-2xl"
          >
            Convert invoices, bank statements, receipts, passports, and multi-page PDFs directly
            into validated JSON, CSV, and Markdown tables—complete with bounding boxes and
            deterministic math or MRZ verification.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/api"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-purple-600 hover:bg-purple-700 dark:bg-[#9281f7] dark:hover:bg-[#baa7ff] text-white dark:text-black text-xs font-mono font-semibold transition-colors"
            >
              <span>Get API Key</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href="/docs"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] border border-zinc-200 dark:border-[#292d30] hover:border-zinc-900 dark:hover:border-white text-zinc-700 dark:text-[#f0f0f0] text-xs font-mono font-medium transition-colors"
            >
              <span>Read API Docs</span>
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5 grid grid-cols-2 gap-3.5">
          <div className="p-4 rounded-[10px] border border-zinc-200 dark:border-[#292d30] bg-white dark:bg-[#08080a] space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 dark:text-[#6e727a]">
              Pricing
            </div>
            <div className="text-base sm:text-lg font-mono font-bold text-zinc-900 dark:text-white tabular-nums">
              $0.0010 / page
            </div>
            <div className="text-xs text-zinc-500 dark:text-[#a1a4a5]">
              Packs from $10 / PKR 2,800
            </div>
          </div>

          <div className="p-4 rounded-[10px] border border-zinc-200 dark:border-[#292d30] bg-white dark:bg-[#08080a] space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 dark:text-[#6e727a]">
              Multi-Page Scale
            </div>
            <div className="text-base sm:text-lg font-mono font-bold text-zinc-900 dark:text-white tabular-nums">
              Up to 500 pages
            </div>
            <div className="text-xs text-zinc-500 dark:text-[#a1a4a5]">
              Parallel chunk merge
            </div>
          </div>

          <div className="p-4 rounded-[10px] border border-zinc-200 dark:border-[#292d30] bg-white dark:bg-[#08080a] space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 dark:text-[#6e727a]">
              Output Formats
            </div>
            <div className="text-base sm:text-lg font-mono font-bold text-zinc-900 dark:text-white">
              JSON · CSV · MD
            </div>
            <div className="text-xs text-zinc-500 dark:text-[#a1a4a5]">
              With pixel bounding boxes
            </div>
          </div>

          <div className="p-4 rounded-[10px] border border-zinc-200 dark:border-[#292d30] bg-white dark:bg-[#08080a] space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 dark:text-[#6e727a]">
              Deployment
            </div>
            <div className="text-base sm:text-lg font-mono font-bold text-zinc-900 dark:text-white">
              Cloud or Air-Gap
            </div>
            <div className="text-xs text-zinc-500 dark:text-[#a1a4a5]">
              Docker + local Ollama
            </div>
          </div>
        </div>
      </div>

      {/* 2. Three-Step Pipeline Cards */}
      <div className="space-y-4">
        <div className="text-[11px] font-mono uppercase tracking-widest text-zinc-500 dark:text-[#6e727a]">
          How It Works
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {HOME_HOWTO_STEPS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="p-5 rounded-[12px] border border-zinc-200 dark:border-[#292d30] bg-white dark:bg-[#08080a] space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="px-2 py-0.5 rounded-[5px] bg-purple-500/10 text-purple-600 dark:text-[#9281f7] font-mono text-xs font-bold">
                    {item.step}
                  </span>
                  <Icon className="w-4 h-4 text-zinc-400 dark:text-[#6e727a]" />
                </div>
                <h2 className="font-sans text-sm font-semibold text-zinc-900 dark:text-white">
                  {item.name}
                </h2>
                <p className="text-xs text-zinc-600 dark:text-[#a1a4a5] leading-relaxed">
                  {item.text}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Document Workflow Cards */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white">
              Document Workflows
            </h2>
            <p className="text-xs text-zinc-500 dark:text-[#a1a4a5]">
              Pre-validated schemas and API endpoints tailored to each document type.
            </p>
          </div>
          <Link
            href="/solutions"
            className="text-xs font-mono text-purple-600 dark:text-[#9281f7] hover:underline inline-flex items-center gap-1.5 shrink-0"
          >
            <span>View all solutions</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {SOLUTIONS_CATALOG.map((sol) => {
            const Icon = WORKFLOW_ICONS[sol.slug] || FileText;
            return (
              <Link
                key={sol.slug}
                href={`/solutions/${sol.slug}`}
                className="group p-4 rounded-[10px] border border-zinc-200 dark:border-[#292d30] hover:border-purple-500 dark:hover:border-[#9281f7] bg-white dark:bg-[#08080a] transition-colors flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 dark:text-[#6e727a]">
                      {sol.categoryLabel}
                    </span>
                    <Icon className="w-4 h-4 text-purple-600 dark:text-[#9281f7] shrink-0" />
                  </div>
                  <h3 className="font-serif text-base font-bold text-zinc-900 dark:text-white group-hover:text-purple-600 dark:group-hover:text-[#baa7ff] transition-colors">
                    {sol.shortTitle}
                  </h3>
                  <p className="text-xs text-zinc-600 dark:text-[#a1a4a5] leading-relaxed line-clamp-2">
                    {sol.metaDescription}
                  </p>
                </div>

                <div className="pt-2 border-t border-zinc-100 dark:border-[#292d30]/70 flex items-center justify-between text-[11px] font-mono text-zinc-500 dark:text-[#a1a4a5] group-hover:text-purple-600 dark:group-hover:text-[#9281f7] transition-colors">
                  <span>Inspect schema &amp; code</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {/* 4. Clean Platform Comparison & Individual Expandable FAQs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-6 space-y-4">
          <h2 className="font-serif text-xl font-bold text-zinc-900 dark:text-white">
            How OpenOCR Compares
          </h2>
          <div className="overflow-x-auto rounded-[12px] border border-zinc-200 dark:border-[#292d30] bg-white dark:bg-[#08080a]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-[#292d30] bg-zinc-50 dark:bg-[#0f1014] font-mono text-[10px] uppercase tracking-wider text-zinc-500 dark:text-[#6e727a]">
                  <th className="px-4 py-3">Capability</th>
                  <th className="px-4 py-3 text-purple-600 dark:text-[#9281f7] font-bold">
                    OpenOCR v1.2
                  </th>
                  <th className="px-4 py-3">Tesseract</th>
                  <th className="px-4 py-3">Textract / Doc AI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-[#292d30]/70 text-zinc-600 dark:text-[#a1a4a5]">
                <tr>
                  <td className="px-4 py-3.5 font-medium text-zinc-900 dark:text-white">
                    Zero-Template Schemas
                  </td>
                  <td className="px-4 py-3.5 font-mono text-emerald-600 dark:text-[#3ad389]">
                    <span className="inline-flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      Auto JSON + boxes
                    </span>
                  </td>
                  <td className="px-4 py-3.5">Raw text only</td>
                  <td className="px-4 py-3.5">Per-doc templates</td>
                </tr>
                <tr>
                  <td className="px-4 py-3.5 font-medium text-zinc-900 dark:text-white">
                    Math &amp; MRZ Checks
                  </td>
                  <td className="px-4 py-3.5 font-mono text-emerald-600 dark:text-[#3ad389]">
                    <span className="inline-flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      Built-in validators
                    </span>
                  </td>
                  <td className="px-4 py-3.5">None</td>
                  <td className="px-4 py-3.5">Manual code</td>
                </tr>
                <tr>
                  <td className="px-4 py-3.5 font-medium text-zinc-900 dark:text-white">
                    Starting Cost
                  </td>
                  <td className="px-4 py-3.5 font-mono font-semibold text-zinc-900 dark:text-white">
                    $0.0010 / page
                  </td>
                  <td className="px-4 py-3.5">Self-managed</td>
                  <td className="px-4 py-3.5">$0.015 – $0.065 / pg</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-6 space-y-4">
          <h2 className="font-serif text-xl font-bold text-zinc-900 dark:text-white">
            Frequently Asked Questions
          </h2>
          <div className="space-y-2.5">
            {HOME_FAQS.map((item) => (
              <details
                key={item.q}
                className="group rounded-[10px] border border-zinc-200 dark:border-[#292d30] bg-white dark:bg-[#08080a] overflow-hidden"
              >
                <summary className="cursor-pointer list-none px-4 py-3.5 flex items-center justify-between gap-3 text-xs sm:text-[13px] font-medium text-zinc-900 dark:text-white hover:text-purple-600 dark:hover:text-[#baa7ff] transition-colors select-none">
                  <span>{item.q}</span>
                  <ChevronDown className="w-4 h-4 text-zinc-400 dark:text-[#6e727a] shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <div className="px-4 pb-4 pt-2.5 border-t border-zinc-100 dark:border-[#292d30]/70 text-xs text-zinc-600 dark:text-[#a1a4a5] leading-relaxed">
                  {item.a}
                </div>
              </details>
            ))}
          </div>
        </div>
      </div>

      {/* 5. Clean Spaced Footer */}
      <footer className="pt-8 border-t border-zinc-200 dark:border-[#292d30] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-mono text-zinc-500 dark:text-[#a1a4a5]">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-zinc-900 dark:text-white">OpenOCR</span>
          <span className="text-zinc-400 dark:text-[#6e727a]">•</span>
          <span>Light Table Studio</span>
        </div>

        <nav
          aria-label="Platform links"
          className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2"
        >
          {ACTION_NAV.map((item) =>
            item.href.startsWith("http") ? (
              <a
                key={item.href}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-zinc-900 dark:hover:text-white transition-colors"
              >
                {item.label}
              </a>
            ) : (
              <Link
                key={item.href}
                href={item.href}
                className="hover:text-zinc-900 dark:hover:text-white transition-colors"
              >
                {item.label}
              </Link>
            )
          )}
          <a
            href="/llms.txt"
            className="hover:text-zinc-900 dark:hover:text-white transition-colors"
          >
            llms.txt
          </a>
        </nav>
      </footer>
    </section>
  );
}
