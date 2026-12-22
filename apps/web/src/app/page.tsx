"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Header } from "../components/Header";
import { DropZone } from "../components/DropZone";
import { DocumentViewer } from "../components/DocumentViewer";
import { ResultsPanel } from "../components/ResultsPanel";
import { DocumentProcessingLoader } from "../components/DocumentProcessingLoader";
import { HomeSeoAeoSection } from "../components/HomeSeoAeoSection";
import { ExtractionResult } from "../lib/types";
import { uploadAndExtract } from "../lib/api";
import { trackEvent } from "../lib/analytics";
import { authApi } from "../lib/auth";
import { billingApi } from "../lib/billing";
import { SAMPLE_DOCUMENTS } from "../lib/samples";
import { CreditCard, Lock, ShieldCheck, UploadCloud, X } from "lucide-react";

export default function PlaygroundPage() {
  const [isUploadedDoc, setIsUploadedDoc] = useState(false);
  const [activeSampleId, setActiveSampleId] = useState<string>("clean-invoice");
  const [activeFileName, setActiveFileName] = useState<string>("NS-1042_Northstar_Studio.pdf");
  const [result, setResult] = useState<ExtractionResult | null>(SAMPLE_DOCUMENTS[0].result as any);
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string | null>(null);

  // Bidirectional Highlighting State
  const [selectedFieldKey, setSelectedFieldKey] = useState<string | null>(null);
  const [hoveredFieldKey, setHoveredFieldKey] = useState<string | null>(null);

  // Pipeline Execution State
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [outputFormat, setOutputFormat] = useState<"json" | "markdown" | "text">("json");
  const [creditsBalance, setCreditsBalance] = useState<number | undefined>(undefined);
  const [userPlan, setUserPlan] = useState<string>("free");
  const [itemsProcessed, setItemsProcessed] = useState(1);
  const [paywallError, setPaywallError] = useState<{
    message: string;
    code?: string;
    creditsRemaining?: number;
    required?: number;
  } | null>(null);
  const [paywallCurrency, setPaywallCurrency] = useState<"USD" | "PKR">("USD");
  const [paywallCheckoutLoading, setPaywallCheckoutLoading] = useState<string | null>(null);
  const [paywallCheckoutError, setPaywallCheckoutError] = useState<string | null>(null);

  // Sync credit balance with backend user session
  useEffect(() => {
    const syncCredits = () => {
      authApi
        .getCurrentUser()
        .then((u) => {
          if (u) {
            setCreditsBalance(u.credit_balance);
            setUserPlan(u.plan);
          } else {
            setCreditsBalance(undefined);
            setUserPlan("free");
          }
        })
        .catch(() => {});
    };
    syncCredits();
    window.addEventListener("openocr-credits-updated", syncCredits);
    return () => window.removeEventListener("openocr-credits-updated", syncCredits);
  }, []);

  // Keyboard shortcut: ESC to clear selection
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedFieldKey(null);
        setHoveredFieldKey(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Handle uploaded files (drag, drop, file picker, paste)
  const handleFileSelected = async (file: File) => {
    // 1. Instantly switch to uploaded doc mode: demo cases disappear!
    setIsUploadedDoc(true);
    setActiveSampleId("");
    setActiveFileName(file.name);

    // 2. Clear old test preview demo result immediately: only show loader!
    setIsProcessing(true);
    setErrorMessage(null);
    setErrorStatus(null);
    setResult(null);
    setUploadedPreviewUrl(null);
    setSelectedFieldKey(null);
    setHoveredFieldKey(null);

    let localObjUrl: string | null = null;
    if (file.type.startsWith("image/")) {
      try {
        localObjUrl = URL.createObjectURL(file);
      } catch {}
    }

    try {
      const extracted = await uploadAndExtract(file, "ocr_free_trial12345", "", true, outputFormat);
      setResult(extracted);
      if (localObjUrl) {
        setUploadedPreviewUrl(localObjUrl);
      } else if (extracted.preview_image) {
        setUploadedPreviewUrl(extracted.preview_image);
      }
      if (typeof extracted.billing?.credits_remaining === "number") {
        setCreditsBalance(extracted.billing.credits_remaining);
        window.dispatchEvent(new Event("openocr-credits-updated"));
      } else if (typeof extracted.credits_charged === "number") {
        setCreditsBalance((c) =>
          typeof c === "number" ? Math.max(0, c - (extracted.credits_charged || 0)) : c
        );
      }
      setItemsProcessed((p) => p + 1);
      trackEvent("extract_completed", {
        doc_type: String(extracted?.doc_type || "unknown"),
        pages: Number(extracted?.page_count || extracted?.pages || 1),
      });
    } catch (err: any) {
      if (localObjUrl) {
        URL.revokeObjectURL(localObjUrl);
      }
      setIsUploadedDoc(false);
      const status = typeof err?.status === "number" ? err.status : null;
      setErrorStatus(status);
      setErrorMessage(
        status === 504
          ? "HTTP 504 — Extraction timed out before finishing. No credits were deducted; please try again."
          : err?.message || "Document extraction failed."
      );
      if (err?.status === 402) {
        setPaywallCheckoutError(null);
        setPaywallError({
          message: err?.message || "Credits exhausted. Upgrade or top up via Safepay.",
          code: err?.code,
          creditsRemaining:
            typeof err?.credits_remaining === "number" ? err.credits_remaining : creditsBalance,
          required: err?.required,
        });
      }
      setResult(SAMPLE_DOCUMENTS[0].result as any);
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePaywallCheckout = async (planCode: string) => {
    setPaywallCheckoutError(null);
    setPaywallCheckoutLoading(planCode);
    try {
      const res = await billingApi.checkout(planCode);
      if (res?.checkout_url) {
        window.location.href = res.checkout_url;
      } else {
        throw new Error("Missing Safepay checkout URL.");
      }
    } catch (err: any) {
      setPaywallCheckoutError(err?.message || "Unable to start Safepay checkout.");
      setPaywallCheckoutLoading(null);
    }
  };

  // Handle demo specimen selection (only active before an upload is given)
  const handleSampleSelected = (sample: any) => {
    setIsUploadedDoc(false);
    setErrorMessage(null);
    setErrorStatus(null);
    setActiveSampleId(sample.id);
    setActiveFileName(sample.fileName || sample.title);
    setIsProcessing(true);
    setResult(null);
    setUploadedPreviewUrl(null);
    setSelectedFieldKey(null);
    setHoveredFieldKey(null);

    setTimeout(() => {
      setResult(JSON.parse(JSON.stringify(sample.result)));
      setIsProcessing(false);
    }, 450);
  };

  const handleResetToDemo = () => {
    setIsUploadedDoc(false);
    handleSampleSelected(SAMPLE_DOCUMENTS[0]);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--surface-base)] text-[var(--ink-primary)] transition-colors">
      <Header
        creditsBalance={creditsBalance}
        itemsProcessed={itemsProcessed}
        maxItems={5}
        plan={userPlan}
      />

      <main className="flex-1 w-full">
        <div className="w-full max-w-[1600px] mx-auto p-2 sm:p-2.5 space-y-2 flex flex-col h-[calc(100vh-56px)] min-h-[600px] max-h-[920px] overflow-hidden">
        {errorMessage && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-[6px] border border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300 text-xs font-mono shrink-0"
          >
            <span className="truncate">{errorMessage}</span>
            <div className="flex items-center gap-3 shrink-0">
              {errorStatus === 402 ? (
                typeof creditsBalance === "number" ? (
                  <button
                    type="button"
                    onClick={() =>
                      setPaywallError({
                        message: errorMessage,
                        creditsRemaining: creditsBalance,
                      })
                    }
                    className="underline font-semibold hover:opacity-80"
                  >
                    Buy Credits (Safepay)
                  </button>
                ) : (
                  <Link href="/pricing" className="underline font-semibold hover:opacity-80">
                    Upgrade Plan
                  </Link>
                )
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setErrorStatus(null);
                }}
                className="opacity-70 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
        {paywallError && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Credits & Plan Paywall"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          >
            <div className="w-full max-w-md rounded-sm border border-[var(--line-strong)] bg-[var(--surface-base)] text-[var(--ink-primary)] shadow-2xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-sm bg-purple-500/10 text-purple-600 dark:text-[#9281f7]">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="font-serif text-lg font-bold">Credits Required</h2>
                    <p className="font-mono text-[11px] text-[var(--ink-muted)]">
                      {typeof paywallError.creditsRemaining === "number"
                        ? `${paywallError.creditsRemaining.toLocaleString()} credits remaining`
                        : "Free trial limit reached"}
                      {paywallError.required ? ` • ${paywallError.required} required` : ""}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPaywallError(null)}
                  className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  aria-label="Close paywall modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                {paywallError.message}
              </p>

              {paywallCheckoutError && (
                <div className="p-2.5 rounded-sm border border-red-500/40 bg-red-500/10 text-xs text-red-600 dark:text-red-300 font-mono">
                  {paywallCheckoutError}
                </div>
              )}

              {typeof creditsBalance === "number" ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--ink-muted)]">
                      Safepay Instant Checkout
                    </span>
                    <div className="flex items-center rounded-sm border border-[var(--line-strong)] bg-[var(--surface-subtle)] p-0.5 text-[11px] font-mono">
                      <button
                        type="button"
                        onClick={() => setPaywallCurrency("USD")}
                        className={`px-2 py-0.5 rounded-sm ${
                          paywallCurrency === "USD"
                            ? "bg-[var(--surface-base)] font-bold text-[var(--ink-primary)]"
                            : "text-[var(--ink-muted)]"
                        }`}
                      >
                        USD ($)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaywallCurrency("PKR")}
                        className={`px-2 py-0.5 rounded-sm ${
                          paywallCurrency === "PKR"
                            ? "bg-[var(--surface-base)] font-bold text-[var(--ink-primary)]"
                            : "text-[var(--ink-muted)]"
                        }`}
                      >
                        PKR (₨)
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={paywallCheckoutLoading !== null}
                    onClick={() =>
                      handlePaywallCheckout(
                        paywallCurrency === "PKR" ? "pack_starter_pkr" : "pack_starter_usd"
                      )
                    }
                    className="w-full flex items-center justify-between px-4 py-3 rounded-sm border border-[var(--line-strong)] hover:border-[#9281f7] bg-[var(--surface-subtle)] text-left transition-colors disabled:opacity-60"
                  >
                    <div>
                      <div className="text-sm font-bold flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5 text-[#9281f7]" />
                        Starter Pack — 3,000 Credits
                      </div>
                      <div className="text-[11px] font-mono text-[var(--ink-muted)]">
                        One-time top-up • Credits never expire
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold">
                      {paywallCheckoutLoading?.startsWith("pack_starter")
                        ? "Redirecting..."
                        : paywallCurrency === "PKR"
                          ? "₨ 2,800"
                          : "$10.00"}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={paywallCheckoutLoading !== null}
                    onClick={() =>
                      handlePaywallCheckout(
                        paywallCurrency === "PKR" ? "sub_pro_monthly_pkr" : "sub_pro_monthly_usd"
                      )
                    }
                    className="w-full flex items-center justify-between px-4 py-3 rounded-sm border-2 border-[#9281f7] bg-purple-500/10 text-left transition-colors disabled:opacity-60"
                  >
                    <div>
                      <div className="text-sm font-bold">Pro Scale — 60,000 Credits / mo</div>
                      <div className="text-[11px] font-mono text-[var(--ink-muted)]">
                        Priority queue • Full API & Light Table
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold text-purple-600 dark:text-[#baa7ff]">
                      {paywallCheckoutLoading?.startsWith("sub_pro")
                        ? "Redirecting..."
                        : paywallCurrency === "PKR"
                          ? "₨ 13,700/mo"
                          : "$49/mo"}
                    </span>
                  </button>

                  <div className="flex items-center justify-between pt-1 text-xs font-mono">
                    <Link
                      href="/billing"
                      onClick={() => setPaywallError(null)}
                      className="underline text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    >
                      View All Packs & Ledger
                    </Link>
                    <Link
                      href="/pricing"
                      onClick={() => setPaywallError(null)}
                      className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    >
                      Compare Plans
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <Link
                    href="/signup"
                    className="flex-1 text-center px-4 py-2.5 rounded-sm bg-[#9281f7] text-black font-mono text-xs font-bold hover:opacity-90"
                  >
                    Sign Up Free (+10 Credits)
                  </Link>
                  <Link
                    href="/login"
                    className="flex-1 text-center px-4 py-2.5 rounded-sm border border-[var(--line-strong)] font-mono text-xs font-bold hover:bg-[var(--surface-subtle)]"
                  >
                    Sign In
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
        {isProcessing ? (
          /* State 1: Processing / Extracting -> Only the smooth scanning loader is shown */
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <DocumentProcessingLoader fileName={activeFileName} />
          </div>
        ) : isUploadedDoc && result ? (
          /* State 2: Uploaded Document Mode -> Sleek Top Action Bar + Full-Height Spacious Split Workspace */
          <>
            <div className="flex items-center justify-between px-3.5 py-1.5 border border-zinc-200 dark:border-[#292d30] rounded-[6px] bg-white dark:bg-[#000000] text-xs font-mono select-none shrink-0">
              <div className="flex items-center gap-2.5 truncate min-w-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[#3ad389] shrink-0" />
                <span className="text-zinc-500 dark:text-[#a1a4a5] shrink-0">Active File:</span>
                <span className="text-zinc-900 dark:text-white font-medium truncate">{activeFileName}</span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border border-zinc-200 dark:border-[#292d30] hover:border-zinc-900 dark:hover:border-white text-xs text-zinc-600 dark:text-[#a1a4a5] hover:text-zinc-900 dark:hover:text-white cursor-pointer transition-colors">
                  <UploadCloud className="w-3 h-3 text-purple-600 dark:text-[#9281f7]" />
                  <span>Upload New</span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.tiff,image/*,application/pdf"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        handleFileSelected(e.target.files[0]);
                      }
                    }}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleResetToDemo}
                  className="text-xs text-zinc-500 dark:text-[#6e727a] hover:text-zinc-900 dark:hover:text-white transition-colors px-2 py-1"
                >
                  Demo Cases
                </button>
              </div>
            </div>

            {/* Full-Height Spacious Workspace: Left (7 cols) Data, Right (5 cols) Preview */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0 overflow-hidden">
              <div className="lg:col-span-7 xl:col-span-7 flex-1 min-h-0 flex flex-col overflow-hidden">
                <ResultsPanel
                  result={result}
                  fileName={activeFileName}
                  selectedFieldKey={selectedFieldKey}
                  onSelectField={setSelectedFieldKey}
                  hoveredFieldKey={hoveredFieldKey}
                  onHoverField={setHoveredFieldKey}
                  onReset={undefined}
                />
              </div>

              <div className="lg:col-span-5 xl:col-span-5 flex-1 min-h-0 flex flex-col overflow-hidden">
                <DocumentViewer
                  fileName={activeFileName}
                  result={result}
                  selectedFieldKey={selectedFieldKey}
                  onSelectField={setSelectedFieldKey}
                  hoveredFieldKey={hoveredFieldKey}
                  onHoverField={setHoveredFieldKey}
                  uploadedPreviewUrl={uploadedPreviewUrl}
                  isSample={false}
                />
              </div>
            </div>
          </>
        ) : (
          /* State 3: Initial Demo Exploration Mode -> Big Upload Section on top + Demo Workspace below */
          <>
            <div className="h-[48vh] min-h-[320px] max-h-[440px] shrink-0">
              <DropZone
                onFileSelected={handleFileSelected}
                onSampleSelected={handleSampleSelected}
                isProcessing={isProcessing}
                outputFormat={outputFormat}
                setOutputFormat={setOutputFormat}
                activeSampleId={activeSampleId}
                isUploadedDoc={false}
                onResetDemo={handleResetToDemo}
                uploadedFileName={activeFileName}
              />
            </div>

            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {result && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0 overflow-hidden">
                  <div className="lg:col-span-7 xl:col-span-7 flex-1 min-h-0 flex flex-col overflow-hidden">
                    <ResultsPanel
                      result={result}
                      fileName={activeFileName}
                      selectedFieldKey={selectedFieldKey}
                      onSelectField={setSelectedFieldKey}
                      hoveredFieldKey={hoveredFieldKey}
                      onHoverField={setHoveredFieldKey}
                      onReset={handleResetToDemo}
                    />
                  </div>

                  <div className="lg:col-span-5 xl:col-span-5 flex-1 min-h-0 flex flex-col overflow-hidden">
                    <DocumentViewer
                      fileName={activeFileName}
                      result={result}
                      selectedFieldKey={selectedFieldKey}
                      onSelectField={setSelectedFieldKey}
                      hoveredFieldKey={hoveredFieldKey}
                      onHoverField={setHoveredFieldKey}
                      uploadedPreviewUrl={uploadedPreviewUrl}
                      isSample={true}
                    />
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* Minimal Footer Guarantee Strip */}
        <div className="px-3 py-1 border-t border-zinc-200 dark:border-[#292d30]/50 bg-transparent flex flex-col sm:flex-row items-center justify-between gap-1 text-[11px] font-mono select-none shrink-0">
          <div className="flex items-center gap-2 text-zinc-500 dark:text-[#a1a4a5]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#3ad389] shrink-0" />
            <span>Air-Gap Capable • Pure In-Memory Execution • Zero Data Retention</span>
          </div>

          <div className="flex items-center gap-3 text-zinc-400 dark:text-[#6e727a]">
            <span className="hidden sm:inline">Ctrl+V / ⌘V Paste Screenshot</span>
            <span className="hidden sm:inline">•</span>
            <span>Esc to Deselect</span>
            <span>•</span>
            <Link href="/self-hosted" className="text-purple-600 dark:text-[#9281f7] hover:underline font-medium">
              Self-Hosted
            </Link>
          </div>
        </div>
        </div>

        <HomeSeoAeoSection />
      </main>
    </div>
  );
}
