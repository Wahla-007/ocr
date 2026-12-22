import React from "react";
import Link from "next/link";
import { Header } from "@/components/Header";
import { Badge } from "@/components/ui/Badge";
import { SITE_URL } from "@/lib/seo";
import { FileText, ArrowRight } from "lucide-react";

const LAST_UPDATED = "December 22, 2026";

export default function TermsOfServicePage() {
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: "Terms of Service", item: `${SITE_URL}/terms` },
    ],
  };

  return (
    <div className="min-h-screen bg-[var(--surface-base)] text-[var(--ink-primary)] transition-colors">
      <Header />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        <div className="border-b border-[var(--line-strong)] pb-6 space-y-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-[var(--signal)] font-bold tracking-wider uppercase flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5" />
              Terms &amp; Conditions
            </span>
            <Badge variant="outline">UPDATED {LAST_UPDATED.toUpperCase()}</Badge>
          </div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight">
            OpenOCR Terms of Service
          </h1>
          <p className="text-xs sm:text-sm text-[var(--ink-secondary)] leading-relaxed">
            By accessing or using OpenOCR at{" "}
            <Link href="/" className="underline text-[var(--ink-primary)]">
              openocr.pro
            </Link>
            , you agree to these Terms of Service and our{" "}
            <Link href="/privacy" className="underline text-[var(--ink-primary)]">
              Privacy Policy
            </Link>
            .
          </p>
        </div>

        <article className="space-y-6 text-sm text-[var(--ink-secondary)] leading-relaxed">
          <section className="space-y-2">
            <h2 className="text-lg font-serif font-bold text-[var(--ink-primary)]">
              1. Service Description &amp; Accounts
            </h2>
            <p>
              OpenOCR provides structured document extraction tools, REST APIs, and validation workflows. You are responsible for maintaining the confidentiality of your password, session cookies, and any issued <code>ocr_live_*</code> API keys. You must provide a valid email address and verify ownership prior to accessing authenticated account features.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-serif font-bold text-[var(--ink-primary)]">
              2. Credits, Free Trial &amp; Billing
            </h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong className="text-[var(--ink-primary)]">1 Credit = 1 Page:</strong> Each extracted document page consumes one credit.
              </li>
              <li>
                <strong className="text-[var(--ink-primary)]">Guest &amp; Free Accounts:</strong> Unauthenticated guests receive up to 10 trial credits. Verified new accounts receive 20 starter credits on the Free plan. Creating duplicate accounts or bypassing technical quota restrictions to claim repeated free credits is prohibited.
              </li>
              <li>
                <strong className="text-[var(--ink-primary)]">Paid Plans &amp; Maintenance:</strong> Paid packs and subscriptions are governed by the active tariff on{" "}
                <Link href="/pricing" className="underline text-[var(--ink-primary)]">
                  /pricing
                </Link>{" "}
                when billing checkout is active. During temporary payment gateway maintenance, only Free plan access is available.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-serif font-bold text-[var(--ink-primary)]">
              3. Acceptable Use
            </h2>
            <p>You agree not to use OpenOCR to:</p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>Upload illegal content, malware, or documents you do not have lawful authority to process.</li>
              <li>Circumvent rate limits, IP/cookie/device trial protections, authentication controls, or probe platform infrastructure.</li>
              <li>Resell, scrape, or mirror the hosted Light Table interface in violation of fair-usage limits.</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-serif font-bold text-[var(--ink-primary)]">
              4. Ownership of Content
            </h2>
            <p>
              You retain full ownership and intellectual property rights in all documents you submit and all structured data (JSON, CSV, Markdown, text) generated from your submissions.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-serif font-bold text-[var(--ink-primary)]">
              5. Disclaimer &amp; Limitation of Liability
            </h2>
            <p>
              OpenOCR is provided &ldquo;as is&rdquo; and &ldquo;as available.&rdquo; While deterministic checks (line-item arithmetic, bank statement reconciliation, ICAO MRZ check digits) improve extraction accuracy, you are responsible for verifying extracted outputs before making financial, accounting, legal, or identity decisions. To the maximum extent permitted by law, OpenOCR shall not be liable for indirect, incidental, or consequential damages arising from use of the service.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-serif font-bold text-[var(--ink-primary)]">
              6. Contact
            </h2>
            <p>
              Questions regarding these terms may be sent to{" "}
              <a
                href="mailto:abdulrehmanwahla845@gmail.com"
                className="underline text-[var(--ink-primary)]"
              >
                abdulrehmanwahla845@gmail.com
              </a>{" "}
              or submitted via{" "}
              <a
                href="https://support.openocr.pro"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-[var(--ink-primary)]"
              >
                Support
              </a>
              .
            </p>
          </section>
        </article>

        <div className="pt-6 border-t border-[var(--line-hairline)] flex flex-wrap items-center justify-between gap-4 text-xs font-mono">
          <Link
            href="/privacy"
            className="inline-flex items-center gap-1.5 text-[var(--signal)] hover:underline"
          >
            <span>Read Privacy Policy</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link href="/" className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)]">
            Back to Light Table Studio
          </Link>
        </div>
      </main>
    </div>
  );
}
