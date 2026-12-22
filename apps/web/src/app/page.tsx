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
import { billingApi, BILLING_MAINTENANCE_FALLBACK } from "../lib/billing";
import { guestApi } from "../lib/guest";
import { SAMPLE_DOCUMENTS } from "../lib/samples";
import { ArrowRight, CreditCard, Lock, ShieldCheck, Sparkles, UploadCloud, Wrench, X } from "lucide-react";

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
  const [guestStatus, setGuestStatus] = useState<{
    remaining: number;
    limit: number;
    bonus: number;
  } | null>(null);
  const [paywallError, setPaywallError] = useState<{
    message: string;
    code?: string;
    creditsRemaining?: number;
    required?: number;
    guestLimit?: number;
    signupBonusCredits?: number;
  } | null>(null);
  const [paywallCurrency, setPaywallCurrency] = useState<"USD" | "PKR">("USD");
  const [paywallCheckoutLoading, setPaywallCheckoutLoading] = useState<string | null>(null);
  const [paywallCheckoutError, setPaywallCheckoutError] = useState<string | null>(null);
  const [billingMaintenance, setBillingMaintenance] = useState<boolean>(BILLING_MAINTENANCE_FALLBACK);

  // Sync credit balance with backend user session or anonymous guest quota
  useEffect(() => {
    const syncCredits = () => {
      authApi
        .getCurrentUser()
        .then((u) => {
          if (u) {
            setCreditsBalance(u.credit_balance);
            setUserPlan(u.plan);
            setGuestStatus(null);
          } else {
            setCreditsBalance(undefined);
            setUserPlan("free");
            guestApi
              .getStatus()
              .then((gs) => {
                setGuestStatus({
                  remaining: gs.credits_remaining,
                  limit: gs.guest_limit || 10,
                  bonus: gs.signup_bonus_credits || 20,
                });
              })
              .catch(() => {});
          }
        })
        .catch(() => {});
    };
    syncCredits();
    billingApi
      .getCatalog()
      .then((res) => {
        if (typeof res?.billing_maintenance === "boolean") {
          setBillingMaintenance(res.billing_maintenance || BILLING_MAINTENANCE_FALLBACK);
        }
      })
      .catch(() => {});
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
    // Fast pre-check for exhausted anonymous guests: immediately open the Sign-In (+20 Credits) prompt
    if (
      typeof creditsBalance !== "number" &&
      guestStatus !== null &&
      guestStatus.remaining <= 0
    ) {
      setPaywallCheckoutError(null);
      setPaywallError({
        code: "GUEST_CREDIT_LIMIT_REACHED",
        message: `You've used all ${guestStatus.limit} free guest credits (1 credit = 1 page). Sign in free to unlock ${guestStatus.bonus} credits right away.`,
        creditsRemaining: 0,
        guestLimit: guestStatus.limit,
        signupBonusCredits: guestStatus.bonus,
      });
      return;
    }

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
        if (extracted.billing.plan === "guest" && typeof creditsBalance !== "number") {
          setGuestStatus({
            remaining: extracted.billing.credits_remaining,
            limit: extracted.billing.guest_limit || 10,
            bonus: extracted.billing.signup_bonus_credits || 20,
          });
        } else {
          setCreditsBalance(extracted.billing.credits_remaining);
        }
        window.dispatchEvent(new Event("openocr-credits-updated"));
      } else if (typeof extracted.credits_charged === "number") {
        if (typeof creditsBalance === "number") {
          setCreditsBalance((c) =>
            typeof c === "number" ? Math.max(0, c - (extracted.credits_charged || 0)) : c
          );
        } else {
          setGuestStatus((gs) =>
            gs
              ? {
                  ...gs,
                  remaining: Math.max(0, gs.remaining - (extracted.credits_charged || 0)),
                }
              : gs
          );
        }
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
        const rem =
          typeof err?.credits_remaining === "number"
            ? err.credits_remaining
            : typeof creditsBalance === "number"
              ? creditsBalance
              : guestStatus?.remaining;
        if (err?.code === "GUEST_CREDIT_LIMIT_REACHED" && typeof creditsBalance !== "number") {
          setGuestStatus({
            remaining: typeof rem === "number" ? rem : 0,
            limit: err?.guest_limit || guestStatus?.limit || 10,
            bonus: err?.signup_bonus_credits || guestStatus?.bonus || 20,
          });
          window.dispatchEvent(new Event("openocr-credits-updated"));
        }
        setPaywallError({
          message:
            err?.message ||
            (typeof creditsBalance === "number"
              ? "Credits exhausted. Please use the Free plan or check Billing."
              : "You've reached your 10 free guest credits. Sign in to unlock 20 free credits."),
          code: err?.code,
          creditsRemaining: rem,
          required: err?.required,
          guestLimit: err?.guest_limit || guestStatus?.limit || 10,
          signupBonusCredits: err?.signup_bonus_credits || guestStatus?.bonus || 20,
        });
      }
      setResult(SAMPLE_DOCUMENTS[0].result as any);
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePaywallCheckout = async (planCode: string) => {
    if (billingMaintenance) {
      setPaywallCheckoutError(
        "Billing is temporarily under maintenance. Only the Free plan is currently available."
      );
      return;
    }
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
        guestCredits={guestStatus?.remaining ?? null}
        guestLimit={guestStatus?.limit ?? 10}
        itemsProcessed={itemsProcessed}
        maxItems={5}
        plan={userPlan}
      />

      <main className="flex-1 w-full">
        <div className="w-full max-w-[1600px] mx-auto p-2 sm:p-3 space-y-3 flex flex-col">
        {typeof creditsBalance !== "number" && guestStatus !== null && guestStatus.remaining <= 0 && (
          <div
            role="region"
            aria-label="Sign in for 20 free credits"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-[8px] border border-purple-500/40 dark:border-[#9281f7]/50 bg-purple-50/90 dark:bg-[#9281f7]/10 text-zinc-900 dark:text-white shadow-sm shrink-0"
          >
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div className="p-2 rounded-[6px] bg-purple-600/10 dark:bg-[#9281f7]/20 text-purple-600 dark:text-[#baa7ff] shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-[4px] bg-purple-600 text-white dark:bg-[#9281f7] dark:text-black">
                    10 / {guestStatus.limit} Guest Credits Used
                  </span>
                  <h2 className="text-xs sm:text-sm font-semibold tracking-tight">
                    Sign in to get {guestStatus.bonus} free credits
                  </h2>
                </div>
                <p className="text-xs text-zinc-600 dark:text-[#c4c7cc]">
                  You&apos;ve reached the {guestStatus.limit}-credit guest trial limit. Sign in or create a free account (Google or email) to immediately unlock {guestStatus.bonus} free extraction credits.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Link
                href="/signup?next=/"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-purple-600 hover:bg-purple-700 dark:bg-[#9281f7] dark:hover:bg-[#baa7ff] text-white dark:text-black font-mono text-xs font-bold transition-colors whitespace-nowrap"
              >
                <span>Get {guestStatus.bonus} Free Credits</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                href="/login?next=/"
                className="inline-flex items-center px-3 py-2 rounded-[6px] border border-zinc-300 dark:border-[#292d30] bg-white dark:bg-[#08080a] hover:border-zinc-900 dark:hover:border-white text-zinc-800 dark:text-white font-mono text-xs font-medium transition-colors whitespace-nowrap"
              >
                Sign In
              </Link>
            </div>
          </div>
        )}
        {errorMessage && !(paywallError && errorStatus === 402) && (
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
                    {billingMaintenance ? "Billing Status" : "Buy Credits (Safepay)"}
                  </button>
                ) : (
                  <Link href="/signup?next=/" className="underline font-semibold hover:opacity-80">
                    Sign In (+{guestStatus?.bonus ?? 20} Credits)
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
        {paywallError && (() => {
          const isSignedIn = typeof creditsBalance === "number";
          const remCredits =
            typeof paywallError.creditsRemaining === "number"
              ? paywallError.creditsRemaining
              : isSignedIn
                ? creditsBalance
                : (guestStatus?.remaining ?? 0);
          const reqPages = paywallError.required;
          const shortBy =
            typeof reqPages === "number" && reqPages > remCredits ? reqPages - remCredits : 0;
          const guestCap = paywallError.guestLimit ?? 10;
          const bonusCredits = paywallError.signupBonusCredits ?? 20;

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Credits & Plan Paywall"
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-4 animate-in fade-in duration-150"
            >
              <div className="relative w-full max-w-[430px] rounded-2xl border border-zinc-200/80 dark:border-white/10 bg-white dark:bg-[#0b0c10] text-zinc-900 dark:text-white shadow-[0_24px_60px_rgba(0,0,0,0.45)] p-6 sm:p-7 space-y-5 overflow-hidden">
                <div className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-72 h-36 rounded-full bg-purple-500/15 dark:bg-[#9281f7]/15 blur-3xl" />

                {/* Top pill bar + close button */}
                <div className="relative flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-purple-50 dark:bg-[#9281f7]/15 text-purple-700 dark:text-[#baa7ff]">
                      <Sparkles className="w-3 h-3" />
                      1 credit = 1 page
                    </span>
                    {shortBy > 0 && (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300">
                        {shortBy === 1 ? "1 credit short" : `${shortBy} credits short`}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPaywallError(null)}
                    className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
                    aria-label="Close paywall modal"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Friendly headline + explanation */}
                <div className="relative space-y-1.5">
                  <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-zinc-900 dark:text-white">
                    {isSignedIn
                      ? shortBy > 0
                        ? `You're ${shortBy === 1 ? "1 credit" : `${shortBy} credits`} short`
                        : "You're out of credits"
                      : shortBy > 0
                        ? `Sign in to get ${bonusCredits} free credits`
                        : `Unlock ${bonusCredits} free credits`}
                  </h2>
                  <p className="text-[13px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {paywallError.message}
                  </p>
                </div>

                {/* Quiet summary bar */}
                <div className="relative flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-white/[0.04] border border-zinc-200/70 dark:border-white/[0.07] text-xs">
                  {typeof reqPages === "number" ? (
                    <>
                      <span className="text-zinc-500 dark:text-zinc-400">
                        Document:{" "}
                        <strong className="font-semibold text-zinc-900 dark:text-white tabular-nums">
                          {reqPages} {reqPages === 1 ? "page" : "pages"}
                        </strong>
                      </span>
                      <span className="text-zinc-500 dark:text-zinc-400">
                        Available:{" "}
                        <strong className="font-semibold text-zinc-900 dark:text-white tabular-nums">
                          {remCredits.toLocaleString()} {!isSignedIn ? `/ ${guestCap}` : ""} credits
                        </strong>
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-zinc-500 dark:text-zinc-400">
                        Remaining:{" "}
                        <strong className="font-semibold text-zinc-900 dark:text-white tabular-nums">
                          {remCredits.toLocaleString()} {!isSignedIn ? `/ ${guestCap}` : ""} credits
                        </strong>
                      </span>
                      <span className="text-zinc-500 dark:text-zinc-400">
                        Rate: <strong className="font-medium text-zinc-900 dark:text-white">1 credit / page</strong>
                      </span>
                    </>
                  )}
                </div>

                {paywallCheckoutError && (
                  <div className="p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-600 dark:text-red-300">
                    {paywallCheckoutError}
                  </div>
                )}

                {isSignedIn ? (
                  billingMaintenance ? (
                    <div className="space-y-3">
                      <div className="p-3.5 rounded-xl border border-amber-500/25 bg-amber-50/70 dark:bg-amber-500/10 space-y-1">
                        <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                          <Wrench className="w-3.5 h-3.5 shrink-0" />
                          <span>Billing Temporarily Under Maintenance</span>
                        </div>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                          Credit top-ups and paid plans are paused while we finalize our payment gateway.
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-1 text-xs">
                        <Link
                          href="/billing"
                          onClick={() => setPaywallError(null)}
                          className="font-medium text-purple-600 dark:text-[#baa7ff] hover:underline"
                        >
                          View Credit Ledger
                        </Link>
                        <button
                          type="button"
                          onClick={() => setPaywallError(null)}
                          className="px-3.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-white/10 text-zinc-700 dark:text-zinc-200 font-medium hover:bg-zinc-200 dark:hover:bg-white/15 transition-colors"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                          Instant Checkout
                        </span>
                        <div className="flex items-center rounded-lg border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-white/5 p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setPaywallCurrency("USD")}
                            className={`px-2 py-0.5 rounded-md ${
                              paywallCurrency === "USD"
                                ? "bg-white dark:bg-zinc-800 font-semibold text-zinc-900 dark:text-white shadow-sm"
                                : "text-zinc-500 dark:text-zinc-400"
                            }`}
                          >
                            USD ($)
                          </button>
                          <button
                            type="button"
                            onClick={() => setPaywallCurrency("PKR")}
                            className={`px-2 py-0.5 rounded-md ${
                              paywallCurrency === "PKR"
                                ? "bg-white dark:bg-zinc-800 font-semibold text-zinc-900 dark:text-white shadow-sm"
                                : "text-zinc-500 dark:text-zinc-400"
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
                        className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-zinc-200 dark:border-white/10 hover:border-purple-500 dark:hover:border-[#9281f7] bg-zinc-50 dark:bg-white/[0.03] text-left transition-colors disabled:opacity-60"
                      >
                        <div>
                          <div className="text-sm font-semibold flex items-center gap-1.5">
                            <CreditCard className="w-3.5 h-3.5 text-[#9281f7]" />
                            Starter Pack — 3,000 Credits
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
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
                        className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-purple-500/60 dark:border-[#9281f7]/70 bg-purple-50/70 dark:bg-[#9281f7]/10 text-left transition-colors disabled:opacity-60"
                      >
                        <div>
                          <div className="text-sm font-semibold">Pro Scale — 60,000 Credits / mo</div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Priority queue • Full API &amp; Light Table
                          </div>
                        </div>
                        <span className="font-mono text-sm font-bold text-purple-700 dark:text-[#baa7ff]">
                          {paywallCheckoutLoading?.startsWith("sub_pro")
                            ? "Redirecting..."
                            : paywallCurrency === "PKR"
                              ? "₨ 13,700/mo"
                              : "$49/mo"}
                        </span>
                      </button>

                      <div className="flex items-center justify-between pt-1 text-xs">
                        <Link
                          href="/billing"
                          onClick={() => setPaywallError(null)}
                          className="underline text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white"
                        >
                          View All Packs &amp; Ledger
                        </Link>
                        <Link
                          href="/pricing"
                          onClick={() => setPaywallError(null)}
                          className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                        >
                          Compare Plans
                        </Link>
                      </div>
                    </div>
                  )
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-purple-50/80 dark:bg-[#9281f7]/10 border border-purple-200/70 dark:border-[#9281f7]/25 text-xs">
                      <span className="text-zinc-700 dark:text-zinc-200 font-medium">
                        Free account welcome bonus
                      </span>
                      <span className="font-semibold text-purple-700 dark:text-[#baa7ff]">
                        +{bonusCredits} credits
                      </span>
                    </div>

                    <div className="space-y-2 pt-0.5">
                      <Link
                        href="/signup?next=/"
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 dark:bg-[#9281f7] dark:hover:bg-[#baa7ff] text-white dark:text-black text-xs font-semibold transition-colors shadow-sm"
                      >
                        <span>Sign up free to get {bonusCredits} credits</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                      <Link
                        href="/login?next=/"
                        className="w-full block text-center px-4 py-2 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.05] transition-colors"
                      >
                        Already have an account? Sign in
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
        {isProcessing ? (
          /* State 1: Processing / Extracting -> Only the smooth scanning loader is shown */
          <div className="h-[calc(100vh-140px)] min-h-[520px] flex flex-col">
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
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:h-[calc(100vh-145px)] lg:min-h-[700px] lg:max-h-[980px]">
              <div className="lg:col-span-7 xl:col-span-7 min-w-0 h-[620px] lg:h-full min-h-0 flex flex-col">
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

              <div className="lg:col-span-5 xl:col-span-5 min-w-0 h-[640px] lg:h-full min-h-0 flex flex-col">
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
          /* State 3: Initial Demo Exploration Mode -> Compact Upload Dropzone + Full-Length Workspace */
          <>
            <div className="min-h-[245px] sm:h-[268px] shrink-0">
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

            <div className="flex flex-col">
              {result && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:h-[740px]">
                  <div className="lg:col-span-7 xl:col-span-7 min-w-0 h-[620px] lg:h-full min-h-0 flex flex-col">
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

                  <div className="lg:col-span-5 xl:col-span-5 min-w-0 h-[640px] lg:h-full min-h-0 flex flex-col">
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
