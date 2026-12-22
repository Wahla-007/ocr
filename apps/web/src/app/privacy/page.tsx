import React from "react";
import Link from "next/link";
import { Header } from "@/components/Header";
import { Badge } from "@/components/ui/Badge";
import { SITE_URL } from "@/lib/seo";
import { ShieldCheck, ArrowRight } from "lucide-react";

const LAST_UPDATED = "December 22, 2026";

export default function PrivacyPolicyPage() {
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: "Privacy Policy", item: `${SITE_URL}/privacy` },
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
              <ShieldCheck className="w-3.5 h-3.5" />
              Legal &amp; Data Protection
            </span>
            <Badge variant="outline">UPDATED {LAST_UPDATED.toUpperCase()}</Badge>
          </div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight">
            OpenOCR Privacy Policy
          </h1>
          <p className="text-xs sm:text-sm text-[var(--ink-secondary)] leading-relaxed">
            This Privacy Policy explains how OpenOCR (&ldquo;we&rdquo;, &ldquo;our&rdquo;, or &ldquo;us&rdquo;) handles information when you visit{" "}
            <Link href="/" className="underline text-[var(--ink-primary)]">
              openocr.pro
            </Link>{" "}
            or use our web Light Table Studio and API.
          </p>
        </div>

        <article className="space-y-6 text-sm text-[var(--ink-secondary)] leading-relaxed">
          <section className="space-y-2">
            <h2 className="text-lg font-serif font-bold text-[var(--ink-primary)]">
              1. Information We Collect
            </h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong className="text-[var(--ink-primary)]">Account &amp; Sign-In Data:</strong>{" "}
                When you register or sign in, we collect your email address and store salted Argon2id password hashes. If you choose <em>Continue with Google</em>, we receive your Google-verified email address and Google account identifier via OpenID Connect (<code>openid</code>, <code>email</code>, <code>profile</code> scopes) solely to authenticate your workspace.
              </li>
              <li>
                <strong className="text-[var(--ink-primary)]">Uploaded Documents &amp; Outputs:</strong>{" "}
                Documents you submit (PDFs, images, and scans) are processed to extract structured JSON, CSV, and Markdown outputs. Raw document payloads, base64 image blobs, and API secrets are excluded from operational logs and dead-letter telemetry alerts.
              </li>
              <li>
                <strong className="text-[var(--ink-primary)]">Session &amp; Security Metadata:</strong>{" "}
                We maintain hardened <code>HttpOnly</code> session cookies, CSRF tokens, IP addresses, and user-agent metadata to secure accounts, enforce credit ledgers, and prevent unauthorized access.
              </li>
              <li>
                <strong className="text-[var(--ink-primary)]">Guest Trial Abuse Prevention:</strong>{" "}
                Unauthenticated trial usage (10 free guest credits) is metered server-side using HMAC-SHA256 hashed IP/subnet signals, a signed <code>HttpOnly</code> visitor cookie (<code>openocr_guest_id</code>), and non-invasive browser display/locale traits with rolling 7-day expiration.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-serif font-bold text-[var(--ink-primary)]">
              2. How We Use Information
            </h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>Operate document OCR, schema classification, deterministic validation, and bounding-box extraction.</li>
              <li>Authenticate sessions, manage API keys, enforce credit limits (1 credit = 1 page), and prevent quota abuse.</li>
              <li>Deliver transactional emails (email verification, password resets, payment receipts, and support responses).</li>
              <li>Maintain infrastructure reliability, error diagnostics, and anonymized site analytics (Google Analytics).</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-serif font-bold text-[var(--ink-primary)]">
              3. Third-Party Processors &amp; Self-Hosting
            </h2>
            <p>
              Cloud inference requests may be routed through configured AI model providers (such as OmniRoute or Google Gemini) to perform vision-language extraction unless you disable third-party processing in account settings or deploy OpenOCR inside your own infrastructure using our{" "}
              <Link href="/self-hosted" className="underline text-[var(--ink-primary)]">
                air-gapped Docker / Ollama setup
              </Link>
              . When paid billing is active, checkout is handled by Safepay hosted checkout so payment card details never touch OpenOCR servers.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-serif font-bold text-[var(--ink-primary)]">
              4. Data Retention &amp; Security Controls
            </h2>
            <p>
              Temporary files written during synchronous web extraction are removed immediately after processing completes. Account records, credit ledger entries, and job records are retained while your account remains active or as required for accounting and security auditability.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-serif font-bold text-[var(--ink-primary)]">
              5. Your Rights &amp; Contact
            </h2>
            <p>
              You may request access, correction, or deletion of your account data at any time by contacting{" "}
              <a
                href="mailto:abdulrehmanwahla845@gmail.com"
                className="underline text-[var(--ink-primary)]"
              >
                abdulrehmanwahla845@gmail.com
              </a>{" "}
              or submitting a request through our{" "}
              <a
                href="https://support.openocr.pro"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-[var(--ink-primary)]"
              >
                Support Center
              </a>
              .
            </p>
          </section>
        </article>

        <div className="pt-6 border-t border-[var(--line-hairline)] flex flex-wrap items-center justify-between gap-4 text-xs font-mono">
          <Link
            href="/terms"
            className="inline-flex items-center gap-1.5 text-[var(--signal)] hover:underline"
          >
            <span>Read Terms of Service</span>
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
