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
          return NextResponse.json(
            {
              error: {
                code: "INSUFFICIENT_CREDITS",
                message: "You have 0 credits remaining. Top up credits in Billing to continue.",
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

  const auth = sessionBilling ? null : validateApiKey(apiKeyHeader);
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
      if (sessionBilling) {
        return NextResponse.json(
          {
            error: {
              code: "INSUFFICIENT_CREDITS",
              message: `Insufficient credits: your account has ${sessionBilling.credit_balance} credit(s), but this document has ${payload.pages} page(s).`,
              pages_found: payload.pages,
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
