"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Header } from "@/components/Header";
import { authApi, AuthUser } from "@/lib/auth";
import { billingApi, BILLING_MAINTENANCE_FALLBACK } from "@/lib/billing";
import { SITE_URL } from "@/lib/seo";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import {
  ArrowRight,
  Sliders,
  AlertCircle,
  ChevronDown,
  Check,
  Wrench,
} from "lucide-react";

export default function PricingPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [monthlyPages, setMonthlyPages] = useState<number>(25000);
  const [currency, setCurrency] = useState<"USD" | "PKR">("USD");
  const [loadingCode, setLoadingCode] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isMaintenance, setIsMaintenance] = useState<boolean>(BILLING_MAINTENANCE_FALLBACK);

  useEffect(() => {
    authApi.getCurrentUser().then(setUser).catch(() => setUser(null));
    billingApi
      .getCatalog()
      .then((res) => {
        if (typeof res?.billing_maintenance === "boolean") {
          setIsMaintenance(res.billing_maintenance || BILLING_MAINTENANCE_FALLBACK);
        }
      })
      .catch(() => {});
  }, []);

  const ratePerPageUSD = 0.001;
  const calculatedCostUSD = (monthlyPages * ratePerPageUSD).toFixed(2);
  const calculatedCostPKR = Math.round(monthlyPages * 0.28).toLocaleString();

  const handleCheckout = async (planCode: string) => {
    setErrorMsg(null);
    if (isMaintenance) {
      setErrorMsg(
        "Billing and paid plan purchases are temporarily under maintenance. Only the Free plan is currently active."
      );
      return;
    }
    if (!user) {
      router.push(`/login?next=/pricing`);
      return;
    }

    if (!user.email_verified) {
      setErrorMsg("Please verify your email address before initiating checkout.");
      return;
    }

    setLoadingCode(planCode);
    try {
      const res = await billingApi.checkout(planCode);
      if (res?.checkout_url) {
        window.location.href = res.checkout_url;
      } else {
        throw new Error("Invalid response from payment gateway.");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Checkout session failed. Please try again.");
      setLoadingCode(null);
    }
  };

  const faqItems = [
    {
      q: "How does OpenOCR achieve $0.0010/page compared to AWS Textract ($0.015) and Google ($0.05)?",
      a: "OpenOCR pairs lightweight model-free rasterization with multimodal vision routing through OmniRoute, eliminating legacy OCR engine overhead and cloud markups.",
    },
    {
      q: "What happens when I exceed my included monthly volume?",
      a: "On Developer Pay-As-You-Go you pay $0.0010 per extra page without interruption; Free Trial pauses after 5 uploads until upgraded.",
    },
    {
      q: "Are documents retained or used for model training?",
      a: "No. Zero raw document bytes are written to operational logs, and requests use zero-retention routing (or 100% local Ollama in air-gapped mode).",
    },
    {
      q: "Can I deploy OpenOCR offline in an air-gapped network?",
      a: "Yes. Self-Hosted Enterprise ships Docker Compose and Helm configurations for local Ollama vision models with zero outbound egress.",
    },
  ];

  const pricingFaqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqItems.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: "Pricing", item: `${SITE_URL}/pricing` },
    ],
  };

  return (
    <div className="min-h-screen bg-[var(--surface-base)] text-[var(--ink-primary)] transition-colors">
      <Header />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(pricingFaqJsonLd) }}
      />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--line-strong)] pb-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-[var(--signal)] font-bold tracking-wider uppercase">
                Pricing
              </span>
              <Badge variant="outline">OFFICIAL TARIFF</Badge>
            </div>
            <h1 className="text-2xl sm:text-3xl font-serif font-bold text-[var(--ink-primary)] tracking-tight">
              Simple, Volume-Based OCR Pricing
            </h1>
            <p data-aeo-answer="true" className="text-xs sm:text-sm text-[var(--ink-secondary)]">
              Start at $0.0010/page PAYG, Pro Scale at $49/mo (60,000 pages) via USD/PKR Safepay, or air-gapped Docker self-hosting.
            </p>
          </div>

          <div className="flex items-center self-start sm:self-auto rounded-sm border border-[var(--line-strong)] bg-[var(--surface-subtle)] p-0.5 text-xs font-mono shrink-0">
            <button
              type="button"
              onClick={() => setCurrency("USD")}
              className={`px-3 py-1 rounded-sm transition-colors ${
                currency === "USD"
                  ? "bg-[var(--surface-base)] text-[var(--ink-primary)] font-bold shadow-subtle"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              USD ($)
            </button>
            <button
              type="button"
              onClick={() => setCurrency("PKR")}
              className={`px-3 py-1 rounded-sm transition-colors ${
                currency === "PKR"
                  ? "bg-[var(--surface-base)] text-[var(--ink-primary)] font-bold shadow-subtle"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              PKR (₨)
            </button>
          </div>
        </div>

        {isMaintenance && (
          <div
            role="status"
            className="p-4 border border-amber-500/40 bg-amber-500/10 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <Wrench className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-mono text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                  Billing Under Temporary Maintenance
                </p>
                <p className="text-xs text-[var(--ink-secondary)]">
                  Paid plan subscriptions and credit packs are paused while we finalize our payment gateway. Sign up for the Free plan to get 20 starter credits immediately.
                </p>
              </div>
            </div>
            <Link href={user ? "/" : "/signup"} className="shrink-0">
              <Button variant="primary" size="xs" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                {user ? "Use Free Plan" : "Sign Up Free (+20 Credits)"}
              </Button>
            </Link>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 bg-[var(--semantic-error-subtle)] border border-[var(--semantic-error)] rounded-sm text-xs text-[var(--semantic-error)] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Tier Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Free Plan */}
          <div className="p-5 border border-[var(--line-strong)] rounded-[10px] bg-[var(--surface-base)] flex flex-col justify-between space-y-5">
            <div className="space-y-2.5">
              <span className="font-mono text-[11px] uppercase text-[var(--ink-muted)] font-bold">
                Trial
              </span>
              <h2 className="font-serif text-xl font-bold text-[var(--ink-primary)]">Free Trial</h2>
              <div className="text-2xl font-mono font-bold text-[var(--ink-primary)]">$0</div>
              <p className="text-xs text-[var(--ink-secondary)]">In-browser Light Table testing.</p>
              <ul className="text-xs font-mono space-y-1.5 pt-2 text-[var(--ink-secondary)]">
                <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-[#3ad389]" />20 free credits on signup</li>
                <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-[#3ad389]" />JSON, CSV &amp; Markdown</li>
                <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-[#3ad389]" />In-browser Light Table</li>
              </ul>
            </div>
            <Link href={user ? "/" : "/signup"}>
              <Button variant="outline" size="sm" className="w-full">
                {user ? "Try Light Table" : "Start Free (+20 Credits)"}
              </Button>
            </Link>
          </div>

          {/* Developer PAYG */}
          <div className="p-5 border-2 border-[var(--signal)] rounded-[10px] bg-[var(--surface-base)] flex flex-col justify-between space-y-5">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase text-[var(--signal)] font-bold">
                  Pay-As-You-Go
                </span>
                <Badge variant="signal" className="text-[10px]">POPULAR</Badge>
              </div>
              <h2 className="font-serif text-xl font-bold text-[var(--ink-primary)]">Developer</h2>
              <div className="text-2xl font-mono font-bold text-[var(--ink-primary)]">$0.0010 / pg</div>
              <p className="text-xs text-[var(--ink-secondary)]">Starter packs from $10 (₨ 2,800).</p>
              <ul className="text-xs font-mono space-y-1.5 pt-2 text-[var(--ink-secondary)]">
                <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-[#3ad389]" />REST API + signed URLs</li>
                <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-[#3ad389]" />Up to 500 pages / doc</li>
                <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-[#3ad389]" />120 req/min &amp; webhooks</li>
              </ul>
            </div>
            {isMaintenance ? (
              <Button variant="secondary" size="sm" disabled className="w-full opacity-60 cursor-not-allowed">
                Temporarily Unavailable
              </Button>
            ) : (
              <Link href={user ? "/billing" : "/signup"}>
                <Button variant="primary" size="sm" className="w-full">
                  {user ? "Buy Credits" : "Start Building"}
                </Button>
              </Link>
            )}
          </div>

          {/* Pro Scale */}
          <div className="p-5 border border-[var(--line-strong)] rounded-[10px] bg-[var(--surface-base)] flex flex-col justify-between space-y-5">
            <div className="space-y-2.5">
              <span className="font-mono text-[11px] uppercase text-[var(--ink-muted)] font-bold">
                Production
              </span>
              <h2 className="font-serif text-xl font-bold text-[var(--ink-primary)]">Pro Scale</h2>
              <div className="text-2xl font-mono font-bold text-[var(--ink-primary)]">
                {currency === "PKR" ? "₨ 13,700 / mo" : "$49 / mo"}
              </div>
              <p className="text-xs text-[var(--ink-secondary)]">60,000 pages/mo + priority queue.</p>
              <ul className="text-xs font-mono space-y-1.5 pt-2 text-[var(--ink-secondary)]">
                <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-[#3ad389]" />60,000 pages included</li>
                <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-[#3ad389]" />$0.0008 overage rate</li>
                <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-[#3ad389]" />600 req/min • 4h SLA</li>
              </ul>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={isMaintenance}
              loading={!isMaintenance && loadingCode === (currency === "PKR" ? "sub_pro_monthly_pkr" : "sub_pro_monthly_usd")}
              onClick={() => handleCheckout(currency === "PKR" ? "sub_pro_monthly_pkr" : "sub_pro_monthly_usd")}
              className={`w-full ${isMaintenance ? "opacity-60 cursor-not-allowed" : ""}`}
            >
              {isMaintenance ? "Temporarily Unavailable" : "Subscribe (Safepay)"}
            </Button>
          </div>

          {/* Self-Hosted */}
          <div className="p-5 border border-[var(--line-strong)] rounded-[10px] bg-[var(--surface-base)] flex flex-col justify-between space-y-5">
            <div className="space-y-2.5">
              <span className="font-mono text-[11px] uppercase text-[var(--ink-muted)] font-bold">
                On-Premises
              </span>
              <h2 className="font-serif text-xl font-bold text-[var(--ink-primary)]">Self-Hosted</h2>
              <div className="text-2xl font-mono font-bold text-[var(--ink-primary)]">Custom</div>
              <p className="text-xs text-[var(--ink-secondary)]">Private VPC or air-gapped Docker.</p>
              <ul className="text-xs font-mono space-y-1.5 pt-2 text-[var(--ink-secondary)]">
                <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-[#3ad389]" />Docker Compose &amp; Helm</li>
                <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-[#3ad389]" />Local Ollama / vLLM</li>
                <li className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-[#3ad389]" />Unlimited internal pages</li>
              </ul>
            </div>
            <Link href="/self-hosted">
              <Button variant="outline" size="sm" className="w-full">
                View Deployment Kit
              </Button>
            </Link>
          </div>
        </section>

        {/* Interactive Volume Calculator */}
        <section className="p-5 sm:p-6 border border-[var(--line-strong)] rounded-[10px] bg-[var(--surface-subtle)] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="text-sm font-mono font-bold uppercase tracking-wider text-[var(--ink-primary)] flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[var(--signal)]" />
              Monthly Cost Estimator
            </h2>
            <span className="font-mono text-xs text-[var(--signal)] font-bold">
              {monthlyPages.toLocaleString()} pages × $0.0010
            </span>
          </div>

          <div className="space-y-3">
            <input
              type="range"
              min={1000}
              max={500000}
              step={1000}
              value={monthlyPages}
              onChange={(e) => setMonthlyPages(parseInt(e.target.value, 10))}
              aria-label="Monthly extraction volume slider"
              className="w-full h-2 bg-[var(--surface-base)] rounded-sm appearance-none cursor-pointer accent-[var(--signal)] border border-[var(--line-hairline)]"
            />
            <div className="flex justify-between text-[11px] font-mono text-[var(--ink-muted)]">
              <span>1k pages</span>
              <span>100k pages</span>
              <span>250k pages</span>
              <span>500k pages</span>
            </div>
          </div>

          <div className="p-4 bg-[var(--surface-base)] border border-[var(--line-hairline)] rounded-[8px] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="font-mono text-[10px] text-[var(--ink-muted)] uppercase tracking-wider">
                Estimated Monthly Total
              </span>
              <div className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-[var(--ink-primary)]">
                {currency === "USD" ? `$${calculatedCostUSD} USD` : `₨ ${calculatedCostPKR} PKR`}
              </div>
            </div>

            <div className="flex flex-col sm:items-end gap-2">
              <span className="font-mono text-xs text-[var(--signal)] font-semibold">
                {monthlyPages > 100000 ? "Recommended: Self-Hosted" : "Recommended: Developer PAYG"}
              </span>
              <Link href={monthlyPages > 100000 ? "/self-hosted" : "/signup"}>
                <Button variant="primary" size="sm" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                  {monthlyPages > 100000 ? "Self-Hosted Kit" : "Get Started"}
                </Button>
              </Link>
            </div>
          </div>
        </section>

        {/* Expandable FAQs */}
        <section className="space-y-3 pt-2 border-t border-[var(--line-hairline)]">
          <h2 className="font-serif text-xl font-bold text-[var(--ink-primary)]">
            Pricing &amp; Architecture FAQ
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {faqItems.map((item) => (
              <details
                key={item.q}
                className="group rounded-[8px] border border-[var(--line-strong)] bg-[var(--surface-subtle)] overflow-hidden"
              >
                <summary className="cursor-pointer list-none px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-[13px] font-medium text-[var(--ink-primary)] hover:text-[var(--signal)] transition-colors select-none">
                  <span>{item.q}</span>
                  <ChevronDown className="w-4 h-4 text-[var(--ink-muted)] shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <div className="px-4 pb-3.5 pt-2 border-t border-[var(--line-hairline)] text-xs text-[var(--ink-secondary)] leading-relaxed">
                  {item.a}
                </div>
              </details>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
