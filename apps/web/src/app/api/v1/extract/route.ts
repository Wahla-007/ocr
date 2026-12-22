import { NextRequest, NextResponse } from "next/server";
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import os from "os";
import { validateApiKey, deductCredits, enforcePageLimits, DEFAULT_COST_PER_PAGE_USD } from "@/lib/keys";

export const dynamic = "force-dynamic";
export const maxDuration = 600;

async function reportServerErrorToDlq(params: {
  fastApiUrl: string;
  httpStatus: number;
  errorCode: string;
  errorMessage: string;
  sessionUser?: { id?: string; email?: string; plan?: string; credit_balance?: number } | null;
  filename?: string;
  debugConsole?: string;
}) {
  try {
    await fetch(`${params.fastApiUrl}/v1/internal/dlq`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "OpenOCR-Web",
        "X-Internal-Secret": process.env.API_SECRET_KEY || "",
      },
      body: JSON.stringify({
        source: "web_api",
        endpoint: "POST /api/v1/extract",
        http_status: params.httpStatus,
        error_code: params.errorCode,
        error_message: params.errorMessage.slice(0, 1500),
        user_id: params.sessionUser?.id || null,
        user_email: params.sessionUser?.email || null,
        user_plan: params.sessionUser?.plan || null,
        filename: params.filename || null,
        debug_console: (params.debugConsole || "").slice(-6000),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // Never mask primary HTTP response if DLQ reporting itself fails
  }
}

interface GuestQuotaPayload {
  allowed: boolean;
  guest_limit: number;
  credits_used: number;
  credits_remaining: number;
  limit_reached: boolean;
  signup_bonus_credits: number;
  guest_cookie_value: string;
}

function formatCreditShortfall(params: {
  requiredPages?: number;
  remainingCredits: number;
  isGuest?: boolean;
  guestLimit?: number;
  signupBonus?: number;
  billingMaintenance?: boolean;
}): string {
  const {
    requiredPages,
    remainingCredits,
    isGuest = false,
    guestLimit = 10,
    signupBonus = 20,
    billingMaintenance = false,
  } = params;

  if (requiredPages && requiredPages > remainingCredits) {
    const shortBy = requiredPages - remainingCredits;
    const pageWord = requiredPages === 1 ? "1 page" : `${requiredPages} pages`;
    const leftWord = remainingCredits === 1 ? "1 credit" : `${remainingCredits} credits`;
    const shortWord = shortBy === 1 ? "1 credit short" : `${shortBy} credits short`;
    const base = `This document has ${pageWord} (1 credit = 1 page). You have ${leftWord} left, so you're ${shortWord}.`;
    return isGuest ? `${base} Sign in free to get ${signupBonus} credits.` : base;
  }

  if (isGuest) {
    return `You've used all ${guestLimit} free guest credits (1 credit = 1 page). Sign in free to get ${signupBonus} credits.`;
  }

  return billingMaintenance
    ? "You have 0 credits left (1 credit = 1 page). Paid top-ups are temporarily under maintenance."
    : "You have 0 credits left (1 credit = 1 page). Top up credits in Billing to continue.";
}

function getClientIp(req: NextRequest): string {
  const realIp = req.headers.get("x-real-ip") || req.headers.get("X-Real-IP");
  if (realIp?.trim()) return realIp.trim();
  const fwdFor = req.headers.get("x-forwarded-for") || req.headers.get("X-Forwarded-For");
  if (fwdFor?.trim()) return fwdFor.split(",")[0].trim();
  return "127.0.0.1";
}

function applyGuestCookie(res: NextResponse, cookieValue: string | undefined, req: NextRequest): NextResponse {
  if (!cookieValue) return res;
  const proto = (req.headers.get("x-forwarded-proto") || req.nextUrl.protocol || "").toLowerCase();
  const isHttps = proto.includes("https") || process.env.ENV === "production";
  res.cookies.set("openocr_guest_id", cookieValue, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 30 * 24 * 3600,
  });
  return res;
}

export async function POST(req: NextRequest) {
  const startTime = Date.now();

  // 1. Session Cookie Billing (signed-in web users) OR API Key Authentication
  const cookieHeader = req.headers.get("cookie") || "";
  const hasSessionCookie = Boolean(
    req.cookies.get("openocr_session")?.value ||
      req.cookies.get("__Host-openocr_session")?.value
  );
  const fastApiUrl = (process.env.FASTAPI_INTERNAL_URL || "http://127.0.0.1:8001").replace(/\/$/, "");

  let sessionBilling: { user_plan: string; credit_balance: number } | null = null;
  let sessionUser: { id?: string; email?: string; plan?: string; credit_balance?: number } | null = null;
  if (hasSessionCookie && cookieHeader) {
    try {
      const [statusRes, meRes] = await Promise.all([
        fetch(`${fastApiUrl}/v1/billing/status`, {
          method: "GET",
          headers: { cookie: cookieHeader },
          cache: "no-store",
        }),
        fetch(`${fastApiUrl}/v1/auth/me`, {
          method: "GET",
          headers: { cookie: cookieHeader },
          cache: "no-store",
        }).catch(() => null),
      ]);
      if (meRes && meRes.ok) {
        sessionUser = await meRes.json().catch(() => null);
      }
      if (statusRes.ok) {
        sessionBilling = await statusRes.json();
        if ((sessionBilling?.credit_balance ?? 0) <= 0) {
          const isBillingMaintenance =
            process.env.BILLING_MAINTENANCE === "true" ||
            process.env.NEXT_PUBLIC_BILLING_MAINTENANCE === "true";
          return NextResponse.json(
            {
              error: {
                code: "INSUFFICIENT_CREDITS",
                message: formatCreditShortfall({
                  remainingCredits: 0,
                  isGuest: false,
                  billingMaintenance: isBillingMaintenance,
                }),
                credits_remaining: 0,
                upgrade_url: "/billing",
              },
            },
            {
              status: 402,
              headers: {
                "Content-Type": "application/json",
                "X-OpenOCR-Plan": sessionBilling?.user_plan || "free",
                "X-OpenOCR-Credits-Used": "0",
                "X-OpenOCR-Credits-Remaining": "0",
                "X-OpenOCR-Cost-USD": "0.0000",
              },
            }
          );
        }
      }
    } catch {
      // Fall through to API key validation if session check fails transiently
    }
  }

  const apiKeyHeader =
    req.headers.get("x-api-key") ||
    req.headers.get("X-API-Key") ||
    req.headers.get("authorization") ||
    req.headers.get("Authorization");

  const rawApiKey = (apiKeyHeader || "").replace(/^Bearer\s+/i, "").trim();
  const isGuestRequest =
    !sessionBilling &&
    (!rawApiKey ||
      rawApiKey === "ocr_free_trial12345" ||
      rawApiKey.startsWith("ocr_free_") ||
      rawApiKey === "sk_live_demo1234567890");

  const guestIp = getClientIp(req);
  const guestCookieIn = req.cookies.get("openocr_guest_id")?.value || null;
  const guestFp = req.headers.get("x-openocr-fp") || req.headers.get("X-OpenOCR-FP") || null;
  const guestUa = req.headers.get("user-agent") || null;

  let guestQuota: GuestQuotaPayload | null = null;
  if (isGuestRequest) {
    try {
      const checkRes = await fetch(`${fastApiUrl}/v1/guest/check`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "OpenOCR-Web",
          "X-Internal-Secret": process.env.API_SECRET_KEY || "",
        },
        body: JSON.stringify({
          pages: 1,
          client_ip: guestIp,
          guest_cookie: guestCookieIn,
          fingerprint: guestFp,
          user_agent: guestUa,
        }),
        cache: "no-store",
      });
      if (checkRes.ok) {
        guestQuota = await checkRes.json();
        if (guestQuota && (!guestQuota.allowed || guestQuota.credits_remaining <= 0)) {
          const deniedRes = NextResponse.json(
            {
              error: {
                code: "GUEST_CREDIT_LIMIT_REACHED",
                message: formatCreditShortfall({
                  remainingCredits: 0,
                  isGuest: true,
                  guestLimit: guestQuota.guest_limit,
                  signupBonus: guestQuota.signup_bonus_credits,
                }),
                credits_remaining: 0,
                guest_limit: guestQuota.guest_limit,
                signup_bonus_credits: guestQuota.signup_bonus_credits,
                upgrade_url: "/signup?next=/",
              },
            },
            {
              status: 402,
              headers: {
                "Content-Type": "application/json",
                "X-OpenOCR-Plan": "guest",
                "X-OpenOCR-Credits-Used": "0",
                "X-OpenOCR-Credits-Remaining": "0",
                "X-OpenOCR-Guest-Limit": String(guestQuota.guest_limit),
                "X-OpenOCR-Cost-USD": "0.0000",
              },
            }
          );
          return applyGuestCookie(deniedRes, guestQuota.guest_cookie_value, req);
        }
      }
    } catch {
      // Fall back to static key quota if internal FastAPI guest service is unreachable
    }
  }

  const auth = sessionBilling || guestQuota ? null : validateApiKey(apiKeyHeader);
  if (auth && !auth.valid) {
    const status = auth.statusCode || 401;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-OpenOCR-Cost-USD": "0.000",
      "X-OpenOCR-Plan": auth.record?.plan || "none",
      "X-OpenOCR-Items-Used": String(auth.record?.itemsProcessed || 0),
      "X-OpenOCR-Items-Max": String(auth.record?.maxItems || 0),
    };
    if (status === 429 && auth.rateLimitResetSeconds) {
      headers["Retry-After"] = String(auth.rateLimitResetSeconds);
      headers["X-RateLimit-Reset"] = String(auth.rateLimitResetSeconds);
      headers["X-RateLimit-Limit"] = String(auth.record?.rateLimitPerMinute || 10);
      headers["X-RateLimit-Remaining"] = "0";
    }
    return NextResponse.json(
      {
        error: {
          code: auth.errorCode || (status === 429 ? "RATE_LIMIT_EXCEEDED" : status === 402 ? "FREE_TIER_LIMIT_REACHED" : "UNAUTHORIZED"),
          message: auth.error,
          plan: auth.record?.plan || "none",
          items_processed: auth.record?.itemsProcessed || 0,
          max_items_allowed: auth.record?.maxItems || 0,
          upgrade_url: "/pricing",
          pricing_info: {
            cost_per_page: `$${DEFAULT_COST_PER_PAGE_USD} USD`,
            pro_plan_monthly: "$9.00 USD/mo (unlimited items, 500 pages/doc, 300 req/min)",
          },
        },
      },
      {
        status,
        headers,
      }
    );
  }

  let originalFileName = "document.jpg";
  try {
    const contentType = req.headers.get("content-type") || "";
    let tempFilePath = "";
    let fileBuffer: Buffer | null = null;
    let format = req.nextUrl.searchParams.get("format") || "json";

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file") as File | null;
      if (!file) {
        return NextResponse.json({ error: "No file provided in 'file' field" }, { status: 400 });
      }
      originalFileName = file.name;
      fileBuffer = Buffer.from(await file.arrayBuffer());
    } else if (contentType.includes("application/json")) {
      const body = await req.json();
      if (body.format) format = body.format;

      if (body.image_base64) {
        const cleanBase64 = body.image_base64.replace(/^data:[^;]+;base64,/, "");
        fileBuffer = Buffer.from(cleanBase64, "base64");
        originalFileName = body.filename || "document.jpg";
      } else if (body.url) {
        const fetchRes = await fetch(body.url);
        if (!fetchRes.ok) {
          return NextResponse.json({ error: `Failed to download file from URL: HTTP ${fetchRes.status}` }, { status: 400 });
        }
        fileBuffer = Buffer.from(await fetchRes.arrayBuffer());
        originalFileName = path.basename(new URL(body.url).pathname) || "document.jpg";
      } else {
        return NextResponse.json({ error: "JSON body must provide 'image_base64' or 'url'" }, { status: 400 });
      }
    } else {
      return NextResponse.json(
        { error: "Unsupported Content-Type. Use 'multipart/form-data' or 'application/json'" },
        { status: 400 }
      );
    }

    // Save temporary file for inference
    const tempDir = os.tmpdir();
    const tempFileName = `openocr_api_${Date.now()}_${originalFileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    tempFilePath = path.join(tempDir, tempFileName);
    fs.writeFileSync(tempFilePath, fileBuffer);

    // Resolve python environment and CLI script
    let rootDir = process.cwd();
    const candidates = [
      rootDir,
      path.resolve(rootDir, ".."),
      path.resolve(rootDir, "..", ".."),
      "D:\\openocr",
    ];
    let resolvedRoot = rootDir;
    for (const c of candidates) {
      if (fs.existsSync(path.join(c, "extract_cli.py"))) {
        resolvedRoot = c;
        break;
      }
    }

    let pythonExe = path.join(resolvedRoot, ".venv", "Scripts", "python.exe");
    if (!fs.existsSync(pythonExe)) {
      pythonExe = path.join(resolvedRoot, ".venv", "bin", "python");
    }
    if (!fs.existsSync(pythonExe)) {
      pythonExe = "python";
    }
    const cliScript = path.join(resolvedRoot, "extract_cli.py");
    const maxPages = sessionBilling
      ? Math.min(500, Math.max(1, sessionBilling.credit_balance))
      : guestQuota
        ? Math.min(10, Math.max(1, guestQuota.credits_remaining))
        : auth?.record?.maxPagesPerItem || 2;

    const result = await new Promise<{ stdout: string; stderr: string; code: number; aborted?: boolean }>((resolve) => {
      let stdout = "";
      let stderr = "";
      let settled = false;
      const finish = (res: { stdout: string; stderr: string; code: number; aborted?: boolean }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutHandle);
        req.signal?.removeEventListener("abort", onAbort);
        resolve(res);
      };

      let proc: ReturnType<typeof spawn> | null = null;
      const onAbort = () => {
        try {
          proc?.kill("SIGTERM");
        } catch {}
        finish({ stdout, stderr: "Client aborted request before extraction completed.", code: 1, aborted: true });
      };
      req.signal?.addEventListener("abort", onAbort, { once: true });

      const timeoutHandle = setTimeout(() => {
        try {
          proc?.kill("SIGKILL");
        } catch {}
        finish({ stdout, stderr: "Extraction timed out.", code: 1, aborted: true });
      }, 540_000);

      try {
        const pythonPath = [
          resolvedRoot,
          path.join(resolvedRoot, "apps", "worker"),
          path.join(resolvedRoot, "providers"),
        ].join(path.delimiter);

        proc = spawn(pythonExe, [cliScript, tempFilePath, "--max-pages", String(maxPages)], {
          cwd: resolvedRoot,
          env: {
            ...process.env,
            PYTHONPATH: pythonPath,
          },
        });

        proc.stdout?.on("data", (d) => {
          stdout += d.toString();
        });

        proc.stderr?.on("data", (d) => {
          stderr += d.toString();
        });

        proc.on("error", (err) => {
          finish({ stdout, stderr: err.message, code: 1 });
        });

        proc.on("close", (code) => {
          finish({ stdout, stderr, code: code ?? 0 });
        });
      } catch (err: any) {
        finish({ stdout: "", stderr: err?.message || "Spawn failed", code: 1 });
      }
    });

    // Cleanup temp file
    try {
      if (tempFilePath && fs.existsSync(tempFilePath)) {
        fs.unlinkSync(tempFilePath);
      }
    } catch {}

    if (result.aborted || req.signal?.aborted) {
      await reportServerErrorToDlq({
        fastApiUrl,
        httpStatus: 504,
        errorCode: "GATEWAY_TIMEOUT",
        errorMessage: "Document extraction timed out or client disconnected before completion.",
        sessionUser: sessionUser || (sessionBilling ? { plan: sessionBilling.user_plan } : null),
        filename: originalFileName,
        debugConsole: [result.stderr, result.stdout.slice(-1500)].filter(Boolean).join("\n"),
      });
      return NextResponse.json(
        {
          error: {
            code: "GATEWAY_TIMEOUT",
            message: "Document extraction timed out before completing. No credits were charged.",
          },
        },
        { status: 504 }
      );
    }

    if (result.code !== 0) {
      await reportServerErrorToDlq({
        fastApiUrl,
        httpStatus: 500,
        errorCode: "CLI_EXTRACTION_FAILED",
        errorMessage: `extract_cli.py exited with code ${result.code}`,
        sessionUser: sessionUser || (sessionBilling ? { plan: sessionBilling.user_plan } : null),
        filename: originalFileName,
        debugConsole: [result.stderr, result.stdout.slice(-1500)].filter(Boolean).join("\n"),
      });
      return NextResponse.json(
        { error: "Document extraction failed", details: result.stderr },
        { status: 500 }
      );
    }

    // Extract demarcated JSON payload
    let jsonStr = "";
    const startTag = "===OPENOCR_JSON_START===";
    const endTag = "===OPENOCR_JSON_END===";
    const startIndex = result.stdout.indexOf(startTag);
    const endIndex = result.stdout.indexOf(endTag);

    if (startIndex !== -1 && endIndex !== -1) {
      jsonStr = result.stdout.slice(startIndex + startTag.length, endIndex).trim();
    } else {
      const docTypeStart = result.stdout.indexOf('"doc_type"');
      if (docTypeStart !== -1) {
        const braceBefore = result.stdout.lastIndexOf("{", docTypeStart);
        const braceAfter = result.stdout.lastIndexOf("}");
        if (braceBefore !== -1 && braceAfter !== -1) {
          jsonStr = result.stdout.slice(braceBefore, braceAfter + 1).trim();
        }
      }
    }

    if (!jsonStr) {
      await reportServerErrorToDlq({
        fastApiUrl,
        httpStatus: 500,
        errorCode: "INVALID_CLI_OUTPUT",
        errorMessage: "extract_cli.py did not return demarcated JSON output",
        sessionUser: sessionUser || (sessionBilling ? { plan: sessionBilling.user_plan } : null),
        filename: originalFileName,
        debugConsole: [result.stderr, result.stdout.slice(-1500)].filter(Boolean).join("\n"),
      });
      return NextResponse.json(
        { error: "Invalid CLI JSON output", raw: result.stdout, stderr: result.stderr },
        { status: 500 }
      );
    }

    const payload = JSON.parse(jsonStr);

    // Check if CLI returned page limit error
    if (payload.error === "TOO_MANY_PAGES") {
      if (guestQuota) {
        const limitRes = NextResponse.json(
          {
            error: {
              code: "GUEST_CREDIT_LIMIT_REACHED",
              message: formatCreditShortfall({
                requiredPages: payload.pages,
                remainingCredits: guestQuota.credits_remaining,
                isGuest: true,
                guestLimit: guestQuota.guest_limit,
                signupBonus: guestQuota.signup_bonus_credits,
              }),
              pages_found: payload.pages,
              max_pages_allowed: maxPages,
              credits_remaining: guestQuota.credits_remaining,
              required: payload.pages,
              guest_limit: guestQuota.guest_limit,
              signup_bonus_credits: guestQuota.signup_bonus_credits,
              plan: "guest",
              upgrade_url: "/signup?next=/",
            },
          },
          {
            status: 402,
            headers: {
              "Content-Type": "application/json",
              "X-OpenOCR-Plan": "guest",
              "X-OpenOCR-Credits-Used": "0",
              "X-OpenOCR-Credits-Remaining": String(guestQuota.credits_remaining),
              "X-OpenOCR-Guest-Limit": String(guestQuota.guest_limit),
              "X-OpenOCR-Cost-USD": "0.0000",
            },
          }
        );
        return applyGuestCookie(limitRes, guestQuota.guest_cookie_value, req);
      }

      if (sessionBilling) {
        return NextResponse.json(
          {
            error: {
              code: "INSUFFICIENT_CREDITS",
              message: formatCreditShortfall({
                requiredPages: payload.pages,
                remainingCredits: sessionBilling.credit_balance,
                isGuest: false,
                billingMaintenance:
                  process.env.BILLING_MAINTENANCE === "true" ||
                  process.env.NEXT_PUBLIC_BILLING_MAINTENANCE === "true",
              }),
              pages_found: payload.pages,
              required: payload.pages,
              max_pages_allowed: maxPages,
              credits_remaining: sessionBilling.credit_balance,
              plan: sessionBilling.user_plan,
              upgrade_url: "/billing",
            },
          },
          {
            status: 402,
            headers: {
              "Content-Type": "application/json",
              "X-OpenOCR-Plan": sessionBilling.user_plan,
              "X-OpenOCR-Credits-Used": "0",
              "X-OpenOCR-Credits-Remaining": String(sessionBilling.credit_balance),
              "X-OpenOCR-Cost-USD": "0.000",
            },
          }
        );
      }

      return NextResponse.json(
        {
          error: {
            code: "FREE_TIER_PAGE_LIMIT",
            message: payload.message || `Free plan is limited to ${auth!.record!.maxPagesPerItem} pages max per document (document has ${payload.pages} pages). Please upgrade to the Pro plan ($9/mo) to process multi-page documents.`,
            pages_found: payload.pages,
            max_pages_allowed: auth!.record!.maxPagesPerItem,
            plan: auth!.record!.plan,
            upgrade_url: "/pricing",
          },
        },
        {
          status: 402,
          headers: {
            "Content-Type": "application/json",
            "X-OpenOCR-Plan": auth!.record!.plan,
            "X-OpenOCR-Cost-USD": "0.000",
            "X-OpenOCR-Items-Used": String(auth!.record!.itemsProcessed),
            "X-OpenOCR-Items-Max": String(auth!.record!.maxItems),
          },
        }
      );
    }

    const pagesCount = payload.pages || payload.page_count || 1;
    const latencyMs = Date.now() - startTime;
    let responseHeaders: Record<string, string>;

    if (sessionBilling) {
      const consumeRes = await fetch(`${fastApiUrl}/v1/billing/consume`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: cookieHeader,
          "X-Requested-With": "OpenOCR-Web",
          "X-Internal-Secret": process.env.API_SECRET_KEY || "",
        },
        body: JSON.stringify({
          pages: pagesCount,
          filename: originalFileName,
        }),
        cache: "no-store",
      });

      if (!consumeRes.ok) {
        const errPayload = await consumeRes.json().catch(() => ({}));
        const errObj = errPayload.error || errPayload.detail || {};
        if (consumeRes.status >= 500) {
          await reportServerErrorToDlq({
            fastApiUrl,
            httpStatus: consumeRes.status,
            errorCode: errObj.code || "BILLING_CONSUME_5XX",
            errorMessage: errObj.message || `Billing consume returned HTTP ${consumeRes.status}`,
            sessionUser: sessionUser || (sessionBilling ? { plan: sessionBilling.user_plan } : null),
            filename: originalFileName,
            debugConsole: JSON.stringify(errPayload),
          });
        }
        return NextResponse.json(
          {
            error: {
              code: errObj.code || (consumeRes.status === 402 ? "INSUFFICIENT_CREDITS" : "CREDIT_CONSUMPTION_FAILED"),
              message: errObj.message || "Unable to deduct credits for extraction.",
              credits_remaining: errObj.credit_balance ?? 0,
              required: errObj.required ?? pagesCount,
              upgrade_url: "/billing",
            },
          },
          { status: consumeRes.status }
        );
      }

      const consumeData = await consumeRes.json();
      const chargedCredits = consumeData.charged ?? pagesCount;
      const remainingCredits = consumeData.credit_balance ?? 0;
      const costUsd = chargedCredits * DEFAULT_COST_PER_PAGE_USD;

      responseHeaders = {
        "X-OpenOCR-Plan": sessionBilling.user_plan,
        "X-OpenOCR-Credits-Used": String(chargedCredits),
        "X-OpenOCR-Credits-Remaining": String(remainingCredits),
        "X-OpenOCR-Cost-USD": costUsd.toFixed(4),
        "X-OpenOCR-Latency-Ms": String(latencyMs),
      };

      payload.credits_charged = chargedCredits;
      payload.billing = {
        plan: sessionBilling.user_plan,
        pages_billed: chargedCredits,
        cost_usd: Number(costUsd.toFixed(4)),
        credits_remaining: remainingCredits,
        rate: `$${DEFAULT_COST_PER_PAGE_USD} / page`,
      };
    } else if (guestQuota) {
      const consumeRes = await fetch(`${fastApiUrl}/v1/guest/consume`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "OpenOCR-Web",
          "X-Internal-Secret": process.env.API_SECRET_KEY || "",
        },
        body: JSON.stringify({
          pages: pagesCount,
          client_ip: guestIp,
          guest_cookie: guestQuota.guest_cookie_value || guestCookieIn,
          fingerprint: guestFp,
          user_agent: guestUa,
        }),
        cache: "no-store",
      });

      const consumeData: GuestQuotaPayload = consumeRes.ok
        ? await consumeRes.json()
        : { ...guestQuota, allowed: true, credits_remaining: Math.max(0, guestQuota.credits_remaining - pagesCount) };

      if (!consumeData.allowed) {
        const deniedRes = NextResponse.json(
          {
            error: {
              code: "GUEST_CREDIT_LIMIT_REACHED",
              message: formatCreditShortfall({
                requiredPages: pagesCount,
                remainingCredits: consumeData.credits_remaining,
                isGuest: true,
                guestLimit: consumeData.guest_limit,
                signupBonus: consumeData.signup_bonus_credits,
              }),
              credits_remaining: consumeData.credits_remaining,
              required: pagesCount,
              guest_limit: consumeData.guest_limit,
              signup_bonus_credits: consumeData.signup_bonus_credits,
              upgrade_url: "/signup?next=/",
            },
          },
          { status: 402 }
        );
        return applyGuestCookie(deniedRes, consumeData.guest_cookie_value, req);
      }

      responseHeaders = {
        "X-OpenOCR-Plan": "guest",
        "X-OpenOCR-Credits-Used": String(pagesCount),
        "X-OpenOCR-Credits-Remaining": String(consumeData.credits_remaining),
        "X-OpenOCR-Guest-Limit": String(consumeData.guest_limit),
        "X-OpenOCR-Cost-USD": "0.0000",
        "X-OpenOCR-Latency-Ms": String(latencyMs),
      };

      payload.credits_charged = pagesCount;
      payload.billing = {
        plan: "guest",
        pages_billed: pagesCount,
        cost_usd: 0,
        credits_remaining: consumeData.credits_remaining,
        guest_limit: consumeData.guest_limit,
        signup_bonus_credits: consumeData.signup_bonus_credits,
        rate: "Free Guest Trial (10 credits)",
      };

      const respondWithCookie = (body: any, initHeaders: Record<string, string>) => {
        const res =
          typeof body === "string"
            ? new NextResponse(body, { headers: initHeaders })
            : NextResponse.json(body, { headers: initHeaders });
        return applyGuestCookie(res, consumeData.guest_cookie_value, req);
      };

      if (format === "markdown") {
        return respondWithCookie(payload.markdown || "", {
          ...responseHeaders,
          "Content-Type": "text/markdown; charset=utf-8",
        });
      }
      if (format === "text" || format === "plain_text") {
        return respondWithCookie(payload.text || "", {
          ...responseHeaders,
          "Content-Type": "text/plain; charset=utf-8",
        });
      }
      return respondWithCookie(payload, responseHeaders);
    } else {
      // Strict page limit enforcement
      const pageCheck = enforcePageLimits(auth!.record!, pagesCount);
      if (!pageCheck.allowed) {
        return NextResponse.json(
          {
            error: {
              code: pageCheck.errorCode || "FREE_TIER_PAGE_LIMIT",
              message: pageCheck.error,
              pages_found: pagesCount,
              max_pages_allowed: auth!.record!.maxPagesPerItem,
              plan: auth!.record!.plan,
              upgrade_url: "/pricing",
            },
          },
          {
            status: 402,
            headers: {
              "Content-Type": "application/json",
              "X-OpenOCR-Plan": auth!.record!.plan,
              "X-OpenOCR-Cost-USD": "0.000",
              "X-OpenOCR-Items-Used": String(auth!.record!.itemsProcessed),
              "X-OpenOCR-Items-Max": String(auth!.record!.maxItems),
            },
          }
        );
      }

      // 2. Deduct Credits & Record Cost
      const debit = deductCredits(auth!.record!.key, pagesCount);

      // Standard commercial response headers
      responseHeaders = {
        "X-OpenOCR-Plan": auth!.record!.plan,
        "X-OpenOCR-Items-Used": String(debit.itemsProcessed),
        "X-OpenOCR-Items-Max": String(debit.maxItems === Number.POSITIVE_INFINITY ? "unlimited" : debit.maxItems),
        "X-OpenOCR-Credits-Used": String(debit.charged),
        "X-OpenOCR-Credits-Remaining": String(debit.remaining),
        "X-OpenOCR-Cost-USD": debit.costUsd.toFixed(4),
        "X-OpenOCR-Latency-Ms": String(latencyMs),
        "X-RateLimit-Limit": String(auth!.record?.rateLimitPerMinute || 120),
        "X-RateLimit-Remaining": String(Math.max(0, (auth!.record?.rateLimitPerMinute || 120) - (auth!.record?.requestsThisMinute || 1))),
        "X-RateLimit-Reset": String(auth!.rateLimitResetSeconds || 60),
      };

      // Inject usage and plan info into payload
      payload.billing = {
        plan: auth!.record!.plan,
        items_processed: debit.itemsProcessed,
        max_items: debit.maxItems === Number.POSITIVE_INFINITY ? "unlimited" : debit.maxItems,
        pages_billed: debit.charged,
        cost_usd: debit.costUsd,
        credits_remaining: debit.remaining,
        rate: `$${auth!.record?.costPerCreditUsd || DEFAULT_COST_PER_PAGE_USD} / page`,
      };
    }

    if (format === "markdown") {
      return new NextResponse(payload.markdown || "", {
        headers: {
          ...responseHeaders,
          "Content-Type": "text/markdown; charset=utf-8",
        },
      });
    }

    if (format === "text" || format === "plain_text") {
      return new NextResponse(payload.text || "", {
        headers: {
          ...responseHeaders,
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
    }

    return NextResponse.json(payload, { headers: responseHeaders });
  } catch (err: any) {
    await reportServerErrorToDlq({
      fastApiUrl,
      httpStatus: 500,
      errorCode: "WEB_ROUTE_UNHANDLED_ERROR",
      errorMessage: err?.message || "Unhandled exception in /api/v1/extract",
      sessionUser: sessionUser || (sessionBilling ? { plan: sessionBilling.user_plan } : null),
      filename: originalFileName,
      debugConsole: err?.stack || String(err),
    });
    return NextResponse.json(
      { error: err.message || "Internal server error" },
      { status: 500 }
    );
  }
}
