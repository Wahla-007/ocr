import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Header } from "@/components/Header";
import { CodeBlock } from "@/components/ui/CodeBlock";
import { getSolutionBySlug, SOLUTIONS_CATALOG } from "@/lib/solutionsCatalog";
import { buildPageMetadata, SITE_URL } from "@/lib/seo";
import { ArrowRight, CheckCircle2, ChevronDown, ShieldCheck } from "lucide-react";

export function generateStaticParams() {
  return SOLUTIONS_CATALOG.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const spec = getSolutionBySlug(slug);
  if (!spec) {
    return buildPageMetadata({
      title: "OCR Solution Not Found",
      description: "Explore OpenOCR extraction workflows.",
      path: "/solutions",
      noIndex: true,
    });
  }
  return buildPageMetadata({
    title: spec.title,
    description: spec.metaDescription,
    path: `/solutions/${spec.slug}`,
    keywords: spec.keywords,
  });
}

export default async function SolutionDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const spec = getSolutionBySlug(slug);
  if (!spec) {
    notFound();
  }

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: "Solutions", item: `${SITE_URL}/solutions` },
      {
        "@type": "ListItem",
        position: 3,
        name: spec.shortTitle,
        item: `${SITE_URL}/solutions/${spec.slug}`,
      },
    ],
  };

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: spec.faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };

  const howToJsonLd = {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: `How to automate ${spec.shortTitle} with OpenOCR`,
    description: spec.directAnswer,
    step: spec.howItWorksSteps.map((s, idx) => ({
      "@type": "HowToStep",
      position: idx + 1,
      name: s.name,
      text: s.text,
    })),
  };

  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: spec.h1,
    description: spec.metaDescription,
    url: `${SITE_URL}/solutions/${spec.slug}`,
    author: { "@type": "Organization", name: "OpenOCR Engineering", url: `${SITE_URL}/` },
    publisher: { "@type": "Organization", name: "OpenOCR", url: `${SITE_URL}/` },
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
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(howToJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd) }}
      />

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="text-xs font-mono text-[var(--ink-muted)] flex items-center gap-2">
          <Link href="/" className="hover:text-[var(--ink-primary)]">Home</Link>
          <span>/</span>
          <Link href="/solutions" className="hover:text-[var(--ink-primary)]">Solutions</Link>
          <span>/</span>
          <span className="text-[var(--signal)]">{spec.shortTitle}</span>
        </nav>

        {/* Hero & Direct Answer Summary */}
        <header className="space-y-4">
          <div className="text-xs font-mono uppercase tracking-widest text-[var(--signal)] font-bold">
            {spec.categoryLabel}
          </div>
          <h1 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight leading-tight">
            {spec.h1}
          </h1>

          <div className="p-4 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface-subtle)] space-y-1.5">
            <h2 className="font-serif text-sm font-bold text-[var(--ink-primary)]">
              {spec.definitionQuestion}
            </h2>
            <p data-aeo-answer="true" className="text-xs sm:text-sm text-[var(--ink-secondary)] leading-relaxed">
              {spec.directAnswer}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/"
              className="px-4 py-2 rounded-[6px] bg-[var(--signal)] text-white font-mono text-xs font-bold hover:opacity-90 inline-flex items-center gap-1.5"
            >
              Try {spec.shortTitle} Live <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href="/api"
              className="px-4 py-2 rounded-[6px] border border-[var(--line-strong)] font-mono text-xs font-bold hover:bg-[var(--surface-subtle)]"
            >
              Get API Key
            </Link>
            <Link
              href="/pricing"
              className="px-4 py-2 rounded-[6px] border border-[var(--line-hairline)] font-mono text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              Pricing ($0.001/page)
            </Link>
          </div>
        </header>

        {/* 3-Step Extraction Pipeline */}
        <section className="space-y-3">
          <h2 className="font-serif text-xl font-bold">
            How OpenOCR Processes {spec.shortTitle}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {spec.howItWorksSteps.map((step, i) => (
              <div
                key={step.name}
                className="p-4 rounded-[10px] border border-[var(--line-hairline)] bg-[var(--surface-subtle)] space-y-1.5"
              >
                <div className="text-xs font-mono font-bold text-[var(--signal)]">
                  0{i + 1}
                </div>
                <h3 className="font-serif text-sm font-bold">{step.name}</h3>
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                  {step.text}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Extracted Fields + Deterministic Rule */}
        <section className="space-y-3">
          <h2 className="font-serif text-xl font-bold">
            Schema Fields &amp; Validation
          </h2>
          <div className="p-4 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface-subtle)] space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {spec.extractedFields.map((field) => (
                <span
                  key={field}
                  className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded bg-[var(--surface-base)] border border-[var(--line-hairline)]"
                >
                  <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                  {field}
                </span>
              ))}
            </div>
            <div className="pt-3 border-t border-[var(--line-hairline)] flex items-start gap-2 text-xs font-mono text-[var(--ink-secondary)]">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                <strong className="text-[var(--ink-primary)]">Rule:</strong>{" "}
                {spec.validationRule}
              </span>
            </div>
          </div>
        </section>

        {/* Sample Request & Response */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-2 min-w-0">
            <h2 className="font-serif text-lg font-bold">REST API Quickstart</h2>
            <CodeBlock code={spec.curlExample} language="bash" filename="curl.sh" />
          </div>
          <div className="space-y-2 min-w-0">
            <h2 className="font-serif text-lg font-bold">Validated JSON Output</h2>
            <CodeBlock code={spec.sampleJson} language="json" filename="response.json" />
          </div>
        </section>

        {/* Expandable FAQs */}
        <section className="space-y-3">
          <h2 className="font-serif text-xl font-bold">
            Frequently Asked Questions
          </h2>
          <div className="space-y-2">
            {spec.faqs.map((faq) => (
              <details
                key={faq.question}
                className="group rounded-[8px] border border-[var(--line-strong)] bg-[var(--surface-subtle)] overflow-hidden"
              >
                <summary className="cursor-pointer list-none px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-[13px] font-medium text-[var(--ink-primary)] hover:text-[var(--signal)] transition-colors select-none">
                  <span>{faq.question}</span>
                  <ChevronDown className="w-4 h-4 text-[var(--ink-muted)] shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <div className="px-4 pb-3.5 pt-2 border-t border-[var(--line-hairline)] text-xs text-[var(--ink-secondary)] leading-relaxed">
                  {faq.answer}
                </div>
              </details>
            ))}
          </div>
        </section>

        {/* Cross-links to sibling solutions */}
        <section className="pt-6 border-t border-[var(--line-hairline)] space-y-3">
          <div className="text-xs font-mono uppercase text-[var(--ink-muted)] font-bold">
            Other OpenOCR Workflows
          </div>
          <div className="flex flex-wrap gap-2">
            {SOLUTIONS_CATALOG.filter((s) => s.slug !== spec.slug).map((s) => (
              <Link
                key={s.slug}
                href={`/solutions/${s.slug}`}
                className="px-3 py-1.5 rounded-[6px] border border-[var(--line-hairline)] hover:border-[var(--signal)] text-xs font-mono transition-colors"
              >
                {s.shortTitle}
              </Link>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
