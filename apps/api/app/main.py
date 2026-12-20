"""FastAPI Main Application entry point for OpenOCR API."""

import os
import sys
import time
import traceback
import uuid
from pathlib import Path

# Ensure repo root and apps/worker are in sys.path for worker & provider imports
_repo_root = Path(__file__).resolve().parent.parent.parent
if str(_repo_root) not in sys.path:
    sys.path.insert(0, str(_repo_root))
_worker_dir = _repo_root / "apps" / "worker"
if str(_worker_dir) not in sys.path:
    sys.path.insert(0, str(_worker_dir))

from app.api.v1 import api_v1_router
from app.api.v1.health import router as health_router
from app.config import settings
from app.errors import APIError, api_error_handler
from app.logging import logger
from app.middleware.security import CSRFProtectionMiddleware, SecurityHeadersMiddleware
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

app = FastAPI(
    title="OpenOCR API",
    description="Universal Zero-Selection Document Extraction Platform",
    version="1.0.0",
    docs_url="/docs" if not settings.is_production else None,
    redoc_url="/redoc" if not settings.is_production else None,
)

app.add_exception_handler(APIError, api_error_handler)


async def _record_server_error_dlq(
    request: Request,
    status_code: int,
    error_code: str,
    message: str,
    debug_console: str = "",
) -> None:
    """Persists API server-side 5xx errors to DLQ and sends admin alert with user + console."""
    if status_code < 500:
        return
    if request.url.path.rstrip("/").endswith("/internal/dlq"):
        return
    if getattr(request.state, "dlq_recorded", False):
        return
    if "pytest" in sys.modules and os.environ.get("OPENOCR_ENABLE_DLQ_IN_TESTS") != "1":
        return

    request.state.dlq_recorded = True
    try:
        from worker.dlq import DeadLetterEntry, push_to_dlq

        request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
        entry = DeadLetterEntry(
            job_id=f"api_{request_id[:12]}",
            user_id=getattr(request.state, "user_id", None),
            user_email=getattr(request.state, "user_email", None),
            user_plan=getattr(request.state, "user_plan", None),
            error_code=error_code,
            error_message=message,
            attempts=1,
            max_attempts=1,
            source="api",
            endpoint=f"{request.method} {request.url.path}",
            http_status=status_code,
            request_id=request_id,
            debug_console=debug_console,
        )
        await push_to_dlq(entry, notify=True)
    except Exception as dlq_exc:
        logger.warning(f"Failed recording server 5xx to DLQ: {dlq_exc!r}")


@app.exception_handler(HTTPException)
async def generic_http_exception_handler(request: Request, exc: HTTPException):
    request_id = getattr(request.state, "request_id", "unknown")
    code = "HTTP_ERROR"
    message = str(exc.detail)
    if isinstance(exc.detail, dict):
        code = exc.detail.get("code", "HTTP_ERROR")
        message = exc.detail.get("message", str(exc.detail))
    if exc.status_code >= 500:
        await _record_server_error_dlq(
            request=request,
            status_code=exc.status_code,
            error_code=code,
            message=message,
            debug_console=traceback.format_exc(),
        )
    headers = exc.headers or {}
    headers["X-Request-ID"] = request_id
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": {"code": code, "message": message, "request_id": request_id}},
        headers=headers,
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    request_id = getattr(request.state, "request_id", "unknown")
    errors = []
    for err in exc.errors():
        loc = ".".join(str(x) for x in err.get("loc", []) if x != "body")
        msg = err.get("msg", "Invalid input")
        errors.append(f"{loc}: {msg}" if loc else msg)
    message = "; ".join(errors) or "Validation error on submitted form"
    return JSONResponse(
        status_code=422,
        content={
            "error": {"code": "VALIDATION_ERROR", "message": message, "request_id": request_id}
        },
        headers={"X-Request-ID": request_id},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    request_id = getattr(request.state, "request_id", "unknown")
    if isinstance(exc, RequestValidationError):
        errors = []
        for err in exc.errors():
            loc = ".".join(str(x) for x in err.get("loc", []) if x != "body")
            msg = err.get("msg", "Invalid input")
            errors.append(f"{loc}: {msg}" if loc else msg)
        message = "; ".join(errors) or "Validation error on submitted form"
        return JSONResponse(
            status_code=422,
            content={
                "error": {"code": "VALIDATION_ERROR", "message": message, "request_id": request_id}
            },
            headers={"X-Request-ID": request_id},
        )
    logger.error(f"Unhandled server error: {exc!r}", exc_info=True)
    await _record_server_error_dlq(
        request=request,
        status_code=500,
        error_code="INTERNAL_SERVER_ERROR",
        message=str(exc),
        debug_console=traceback.format_exc(),
    )
    return JSONResponse(
        status_code=500,
        content={
            "error": {
                "code": "INTERNAL_SERVER_ERROR",
                "message": "An internal server error occurred.",
                "request_id": request_id,
            }
        },
        headers={"X-Request-ID": request_id},
    )


# 1. Security Headers (CSP, HSTS, X-Content-Type-Options, Frame-Options)
app.add_middleware(SecurityHeadersMiddleware)

# 2. CSRF Defense Middleware
app.add_middleware(CSRFProtectionMiddleware)

# 3. CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=[
        "X-RateLimit-Limit",
        "X-RateLimit-Remaining",
        "X-Quota-Limit",
        "X-Quota-Remaining",
        "X-Quota-Reset",
        "X-Request-ID",
    ],
)


@app.middleware("http")
async def request_context_and_logging_middleware(request: Request, call_next):
    """Enforces request tracking, timing, and structured metadata logging."""
    request_id = request.headers.get("X-Request-ID", str(uuid.uuid4()))
    start_time = time.time()

    # Pass request_id via state
    request.state.request_id = request_id

    try:
        response = await call_next(request)
        latency_ms = round((time.time() - start_time) * 1000, 2)
        response.headers["X-Request-ID"] = request_id

        # Log request metadata without body content
        extra = {
            "request_id": request_id,
            "latency_ms": latency_ms,
            "status_code": response.status_code,
            "method": request.method,
            "path": request.url.path,
        }
        logger.info(
            f"{request.method} {request.url.path} -> {response.status_code} ({latency_ms}ms)",
            extra=extra,
        )
        if response.status_code >= 500:
            await _record_server_error_dlq(
                request=request,
                status_code=response.status_code,
                error_code=f"HTTP_{response.status_code}",
                message=f"Endpoint returned HTTP {response.status_code}",
            )
        return response
    except Exception as exc:
        latency_ms = round((time.time() - start_time) * 1000, 2)
        logger.exception(
            f"Unhandled exception processing {request.method} {request.url.path}",
            extra={
                "request_id": request_id,
                "latency_ms": latency_ms,
                "error_code": "INTERNAL_SERVER_ERROR",
            },
        )
        await _record_server_error_dlq(
            request=request,
            status_code=500,
            error_code="INTERNAL_SERVER_ERROR",
            message=str(exc),
            debug_console=traceback.format_exc(),
        )
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "An unexpected error occurred processing your request.",
                    "request_id": request_id,
                }
            },
            headers={"X-Request-ID": request_id},
        )


# Direct /health endpoint at root for orchestrators (docker/k8s)
app.include_router(health_router, tags=["Health"])

# Mounted /v1 router
app.include_router(api_v1_router, prefix="/v1")


@app.get("/")
async def root():
    return {
        "name": "OpenOCR API",
        "status": "online",
        "version": "1.0.0",
        "docs": "/docs" if not settings.is_production else None,
    }
