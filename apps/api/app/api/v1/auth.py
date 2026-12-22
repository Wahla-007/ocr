"""Production-grade Authentication & Session Management Router (OWASP ASVS L2 / NIST SP 800-63B)."""

import base64
import hashlib
import hmac
import json
import secrets
import time
from datetime import timedelta
from urllib.parse import urlencode

import httpx
from app.billing.ledger import get_user_credit_balance
from app.config import settings
from app.db.models import OneTimeToken, UsageLedger, User, ensure_utc, utc_now
from app.db.models import Session as DbSession
from app.db.session import get_db
from app.logging import logger
from app.schemas.auth import (
    AuthUserResponse,
    ForgotPasswordRequest,
    GenericSuccessResponse,
    LoginRequest,
    ResendVerificationRequest,
    ResetPasswordRequest,
    SessionInfoResponse,
    SettingsUpdateRequest,
    SignupRequest,
    SignupResponse,
    VerifyEmailRequest,
    VerifyEmailResponse,
)
from app.security.cookies import (
    clear_session_cookie,
    extract_session_token,
    set_csrf_cookie,
    set_session_cookie,
)
from app.security.password import (
    check_haveibeenpwned_breach,
    dummy_verify,
    hash_password,
    normalize_email,
    validate_nist_password,
    verify_password,
)
from app.security.tokens import (
    generate_secure_token,
    hash_token,
)
from app.services.email import EmailService, mask_email
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(prefix="/auth", tags=["Authentication"])

SESSION_IDLE_TIMEOUT = timedelta(hours=2)


def _add_signup_credits_entry(db: AsyncSession, user_id: str, reason: str) -> None:
    """Appends starter free credits to the usage ledger once on new account creation."""
    starter_credits = max(0, int(getattr(settings, "SIGNUP_FREE_CREDITS", 20)))
    if starter_credits <= 0:
        return
    db.add(
        UsageLedger(
            user_id=user_id,
            credits=-starter_credits,
            entry_type="signup_grant",
            reason=reason,
            pages=starter_credits,
        )
    )


async def _build_auth_user_response(db: AsyncSession, user: User) -> AuthUserResponse:
    """Builds the canonical authenticated user payload with real DB credit balance."""
    is_admin = (
        user.email.lower() == getattr(settings, "ADMIN_EMAIL", "admin@openocr.org").strip().lower()
        or user.plan.lower() == "admin"
    )
    credit_balance = await get_user_credit_balance(db, user.id)
    return AuthUserResponse(
        id=user.id,
        email=user.email,
        plan=user.plan,
        email_verified=bool(user.email_verified_at),
        is_admin=is_admin,
        third_party_processing_allowed=user.third_party_processing_allowed,
        credit_balance=credit_balance,
        created_at=user.created_at,
        last_login_at=user.last_login_at,
    )
SESSION_DEFAULT_LIFETIME = timedelta(hours=24)
SESSION_REMEMBER_LIFETIME = timedelta(days=14)
LOCKOUT_DURATION = timedelta(minutes=15)
MAX_FAILED_ATTEMPTS = 5


async def get_current_user_and_session(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> tuple[User, DbSession]:
    """Dependency extracting and validating the active authenticated session."""
    raw_token = extract_session_token(request)
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHENTICATED", "message": "Authentication session required."},
        )

    token_hash = hash_token(raw_token)
    stmt = (
        select(DbSession, User)
        .join(User, DbSession.user_id == User.id)
        .where(
            DbSession.session_hash == token_hash,
            DbSession.revoked_at.is_(None),
            DbSession.expires_at > utc_now(),
        )
    )
    result = await db.execute(stmt)
    row = result.first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "SESSION_EXPIRED", "message": "Session has expired or was revoked."},
        )

    db_session, user = row

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "ACCOUNT_DISABLED", "message": "Account has been deactivated."},
        )

    # Idle timeout check
    now = utc_now()
    last_seen = ensure_utc(db_session.last_seen_at) or now
    if now - last_seen > SESSION_IDLE_TIMEOUT:
        db_session.revoked_at = now
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "code": "SESSION_IDLE_TIMEOUT",
                "message": "Session expired due to inactivity.",
            },
        )

    # Touch last_seen_at
    db_session.last_seen_at = now
    await db.commit()

    request.state.user_id = user.id
    request.state.user_email = user.email
    request.state.user_plan = user.plan

    return user, db_session


async def get_current_user(
    auth_data: tuple[User, DbSession] = Depends(get_current_user_and_session),
) -> User:
    """Convenience dependency returning only the authenticated user."""
    return auth_data[0]


async def get_optional_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User | None:
    """Extracts authenticated user if session token or Authorization header is present, else None."""
    try:
        raw_token = extract_session_token(request)
        auth_header = request.headers.get("Authorization")
        if not raw_token and auth_header and auth_header.startswith("Bearer "):
            raw_token = auth_header[7:].strip()

        if not raw_token:
            return None

        token_hash = hash_token(raw_token)
        stmt = (
            select(DbSession, User)
            .join(User, DbSession.user_id == User.id)
            .where(
                DbSession.session_hash == token_hash,
                DbSession.revoked_at.is_(None),
                DbSession.expires_at > utc_now(),
            )
        )
        res = await db.execute(stmt)
        row = res.first()
        if row and row[1].is_active:
            u = row[1]
            request.state.user_id = u.id
            request.state.user_email = u.email
            request.state.user_plan = u.plan
            return u

        # Check API key if not a session
        from app.db.models import ApiKey
        from sqlalchemy.orm import selectinload

        key_stmt = (
            select(ApiKey)
            .options(selectinload(ApiKey.user))
            .where(ApiKey.key_hash == token_hash, ApiKey.revoked_at.is_(None))
        )
        key_res = await db.execute(key_stmt)
        api_key_obj = key_res.scalars().first()
        if api_key_obj and api_key_obj.user and api_key_obj.user.is_active:
            u = api_key_obj.user
            request.state.user_id = u.id
            request.state.user_email = u.email
            request.state.user_plan = u.plan
            return u
    except Exception:
        pass
    return None


@router.post("/signup", response_model=SignupResponse)
async def signup(
    payload: SignupRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """
    Production-grade user registration:
    - Normalizes email (NFKC, lowercase, control characters rejected)
    - Validates NIST SP 800-63B password rules (length, Unicode, no truncation)
    - Checks HaveIBeenPwned k-anonymity breach database (fails open with logging)
    - Honeypot bot trapping
    - Anti-enumeration defense (identical response and timing on existing email)
    - Race condition handling with database unique constraint
    - Cryptographically random single-use verification token (256-bit CSPRNG)
    """
    # 1. Honeypot Trap
    if payload.honeypot:
        logger.warning(
            f"Bot detected via honeypot signup attempt from IP: {request.client.host if request.client else 'unknown'}"
        )
        return SignupResponse()

    # 2. Email Normalization
    try:
        clean_email = normalize_email(payload.email)
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "INVALID_EMAIL", "message": str(err)},
        ) from None

    # 3. NIST Password Policy Validation
    try:
        validate_nist_password(payload.password, user_email=clean_email)
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "WEAK_PASSWORD", "message": str(err)},
        ) from None

    # 4. HaveIBeenPwned k-anonymity breach check
    is_breached = await check_haveibeenpwned_breach(payload.password)
    if is_breached:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "BREACHED_PASSWORD",
                "message": "This password has appeared in a known public data breach. Please choose a different, unique password.",
            },
        )

    # 5. Check Existing Account (Anti-Enumeration)
    stmt = select(User).where(User.email == clean_email)
    res = await db.execute(stmt)
    existing_user = res.scalar_one_or_none()

    if existing_user:
        # User already exists: send notification to existing email, run dummy hash, return identical response
        dummy_verify()
        await EmailService.send_existing_account_notification(clean_email)
        return SignupResponse()

    # 6. Create User & Token with Race Condition Protection
    password_hash = hash_password(payload.password)
    new_user = User(
        email=clean_email,
        password_hash=password_hash,
        plan="free",
        email_verified_at=None,
    )
    db.add(new_user)

    try:
        await db.flush()  # Flushes and assigns user.id or triggers IntegrityError if race occurred
    except IntegrityError:
        await db.rollback()
        # Simultaneous duplicate signup caught by DB unique constraint
        dummy_verify()
        await EmailService.send_existing_account_notification(clean_email)
        return SignupResponse()

    # 7. Generate Verification Token (256-bit CSPRNG)
    raw_token = generate_secure_token(32)
    token_hash = hash_token(raw_token)
    verify_token_entry = OneTimeToken(
        user_id=new_user.id,
        token_type="email_verify",
        token_hash=token_hash,
        expires_at=utc_now() + timedelta(hours=24),
    )
    db.add(verify_token_entry)

    # Grant configured starter credits (20 by default) once upon account creation.
    _add_signup_credits_entry(db, new_user.id, "Starter credits on signup")
    await db.commit()

    # 8. Send Verification Email
    await EmailService.send_verification_email(clean_email, raw_token)

    logger.info(
        f"User signup completed successfully for user_id={new_user.id} ({mask_email(clean_email)})",
        extra={"user_id": new_user.id, "action": "signup_success"},
    )
    return SignupResponse()


async def _issue_auth_session(
    *,
    user: User,
    request: Request,
    response: Response,
    db: AsyncSession,
    remember_me: bool = False,
) -> AuthUserResponse:
    """Creates a persisted session row and sets hardened session + CSRF cookies."""
    now = utc_now()
    client_ip = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent", "")[:500]

    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = now

    raw_session_token = generate_secure_token(32)
    session_hash = hash_token(raw_session_token)

    lifetime = SESSION_REMEMBER_LIFETIME if remember_me else SESSION_DEFAULT_LIFETIME
    expires_at = now + lifetime

    db_session = DbSession(
        session_hash=session_hash,
        user_id=user.id,
        ip_address=client_ip,
        user_agent=user_agent,
        expires_at=expires_at,
        created_at=now,
        last_seen_at=now,
    )
    db.add(db_session)
    await db.commit()

    is_https = request.url.scheme == "https" or settings.is_production
    set_session_cookie(
        response=response,
        session_token=raw_session_token,
        max_age_seconds=int(lifetime.total_seconds()),
        is_secure=is_https,
    )

    csrf_token = generate_secure_token(24)
    set_csrf_cookie(response=response, csrf_token=csrf_token, is_secure=is_https)

    return await _build_auth_user_response(db, user)


@router.post("/verify-email", response_model=VerifyEmailResponse)
async def verify_email(
    payload: VerifyEmailRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """
    Validates single-use email verification token and immediately creates an authenticated session:
    - Single-use consumption
    - Expiration verification (24h)
    - Active account verification
    - Automatic session creation and hardened HttpOnly cookie issuance
    """
    token_hash = hash_token(payload.token)
    stmt = select(OneTimeToken).where(
        OneTimeToken.token_hash == token_hash,
        OneTimeToken.token_type == "email_verify",
        OneTimeToken.used_at.is_(None),
        OneTimeToken.expires_at > utc_now(),
    )
    res = await db.execute(stmt)
    token_obj = res.scalar_one_or_none()

    if not token_obj:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "INVALID_TOKEN",
                "message": "Verification token is invalid, expired, or already used.",
            },
        )

    user_stmt = select(User).where(User.id == token_obj.user_id)
    user_res = await db.execute(user_stmt)
    user = user_res.scalar_one()

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "ACCOUNT_DISABLED", "message": "Account has been deactivated."},
        )

    now = utc_now()
    token_obj.used_at = now
    user.email_verified_at = now

    auth_user = await _issue_auth_session(
        user=user,
        request=request,
        response=response,
        db=db,
        remember_me=False,
    )

    logger.info(
        f"Email verified and session issued for user_id={user.id} ({mask_email(user.email)})",
        extra={"user_id": user.id, "action": "verify_and_login_success"},
    )
    return VerifyEmailResponse(
        message="Email address verified successfully. You are now signed in.",
        user=auth_user,
    )


@router.post("/resend-verification", response_model=GenericSuccessResponse)
async def resend_verification(
    payload: ResendVerificationRequest,
    db: AsyncSession = Depends(get_db),
):
    """Resends a verification email while preventing account enumeration."""
    try:
        clean_email = normalize_email(payload.email)
    except ValueError:
        dummy_verify()
        return GenericSuccessResponse(
            message="If an unverified account exists for this email, a verification link has been dispatched."
        )

    stmt = select(User).where(User.email == clean_email)
    res = await db.execute(stmt)
    user = res.scalar_one_or_none()

    if user and user.email_verified_at is None:
        # Invalidate old unused verification tokens
        await db.execute(
            update(OneTimeToken)
            .where(
                OneTimeToken.user_id == user.id,
                OneTimeToken.token_type == "email_verify",
                OneTimeToken.used_at.is_(None),
            )
            .values(used_at=utc_now())
        )

        raw_token = generate_secure_token(32)
        token_hash = hash_token(raw_token)
        new_token = OneTimeToken(
            user_id=user.id,
            token_type="email_verify",
            token_hash=token_hash,
            expires_at=utc_now() + timedelta(hours=24),
        )
        db.add(new_token)
        await db.commit()
        await EmailService.send_verification_email(clean_email, raw_token)
    else:
        dummy_verify()

    return GenericSuccessResponse(
        message="If an unverified account exists for this email, a verification link has been dispatched."
    )


@router.post("/login", response_model=AuthUserResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """
    Production-grade login:
    - Generic error message and strict constant-timing parity for unknown users
    - Brute force protection (temporary 15m lockout after 5 consecutive failures)
    - Email lockout alert notification
    - Verifies email confirmation status
    - Transparent Argon2id rehash on parameter upgrades
    - Session rotation (prevents session fixation)
    - Hardened HttpOnly SameSite=Lax cookie issuance
    """
    client_ip = request.client.host if request.client else None

    # Honeypot detection
    if payload.honeypot:
        dummy_verify()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_CREDENTIALS", "message": "Invalid email or password."},
        )

    try:
        clean_email = normalize_email(payload.email)
    except ValueError:
        dummy_verify()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_CREDENTIALS", "message": "Invalid email or password."},
        ) from None

    stmt = select(User).where(User.email == clean_email)
    res = await db.execute(stmt)
    user = res.scalar_one_or_none()

    if not user:
        # Run dummy Argon2id verification to equalize timing with valid users
        dummy_verify()
        logger.warning(f"Failed login attempt for non-existent email from IP {client_ip}")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_CREDENTIALS", "message": "Invalid email or password."},
        )

    now = utc_now()

    # Check account active status
    if not user.is_active:
        dummy_verify()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_CREDENTIALS", "message": "Invalid email or password."},
        )

    # Check account lockout
    locked_until = ensure_utc(user.locked_until)
    if locked_until and locked_until > now:
        remaining_secs = int((locked_until - now).total_seconds())
        remaining_mins = max(1, remaining_secs // 60)
        logger.warning(f"Login attempted on locked user_id={user.id} ({mask_email(user.email)})")
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail={
                "code": "ACCOUNT_LOCKED",
                "message": f"Account temporarily locked due to consecutive failed attempts. Try again in {remaining_mins} minutes or reset your password.",
            },
        )

    # If lockout expired, reset counter
    if locked_until and locked_until <= now:
        user.locked_until = None
        user.failed_login_count = 0

    # Verify credentials
    is_valid, needs_rehash = verify_password(payload.password, user.password_hash)

    if not is_valid:
        user.failed_login_count += 1
        if user.failed_login_count >= MAX_FAILED_ATTEMPTS:
            user.locked_until = now + LOCKOUT_DURATION
            logger.warning(
                f"User {user.id} locked out for 15 minutes after {user.failed_login_count} failures."
            )
            await EmailService.send_lockout_warning_email(user.email, user.locked_until.isoformat())

        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_CREDENTIALS", "message": "Invalid email or password."},
        )

    # Check email verification status
    if user.email_verified_at is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "EMAIL_NOT_VERIFIED",
                "message": "Please verify your email address before logging in. Check your inbox for the activation link.",
            },
        )

    # Transparent rehash if Argon2id parameters changed
    if needs_rehash:
        user.password_hash = hash_password(payload.password)

    # Create new session (Session Fixation Prevention: new token on every login)
    auth_user = await _issue_auth_session(
        user=user,
        request=request,
        response=response,
        db=db,
        remember_me=payload.remember_me,
    )

    logger.info(
        f"User logged in: user_id={user.id} ({mask_email(user.email)}) from IP {client_ip}",
        extra={"user_id": user.id, "action": "login_success"},
    )

    return auth_user


@router.post("/logout", response_model=GenericSuccessResponse)
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """Server-side session invalidation and cookie clearing."""
    raw_token = extract_session_token(request)
    if raw_token:
        token_hash = hash_token(raw_token)
        await db.execute(
            update(DbSession)
            .where(DbSession.session_hash == token_hash, DbSession.revoked_at.is_(None))
            .values(revoked_at=utc_now())
        )
        await db.commit()

    is_https = request.url.scheme == "https" or settings.is_production
    clear_session_cookie(response=response, is_secure=is_https)

    return GenericSuccessResponse(message="Successfully logged out.")


@router.get("/me", response_model=AuthUserResponse)
async def get_me(
    user_and_session: tuple[User, DbSession] = Depends(get_current_user_and_session),
    db: AsyncSession = Depends(get_db),
):
    """Fetches details of the currently authenticated user."""
    user, _ = user_and_session
    return await _build_auth_user_response(db, user)


@router.get("/settings")
async def get_settings(
    user_and_session: tuple[User, DbSession] = Depends(get_current_user_and_session),
):
    """Fetches user account settings, including AI provider permissions."""
    user, _ = user_and_session
    return {
        "third_party_processing_allowed": user.third_party_processing_allowed,
    }


@router.patch("/settings")
async def update_settings(
    body: SettingsUpdateRequest,
    user_and_session: tuple[User, DbSession] = Depends(get_current_user_and_session),
    db: AsyncSession = Depends(get_db),
):
    """Updates user account settings."""
    user, _ = user_and_session
    if body.third_party_processing_allowed is not None:
        user.third_party_processing_allowed = body.third_party_processing_allowed
        await db.commit()
        await db.refresh(user)

    return {
        "third_party_processing_allowed": user.third_party_processing_allowed,
    }


@router.get("/sessions", response_model=list[SessionInfoResponse])
async def list_active_sessions(
    user_and_session: tuple[User, DbSession] = Depends(get_current_user_and_session),
    db: AsyncSession = Depends(get_db),
):
    """Lists all active device sessions for the authenticated user."""
    user, current_session = user_and_session

    stmt = (
        select(DbSession)
        .where(
            DbSession.user_id == user.id,
            DbSession.revoked_at.is_(None),
            DbSession.expires_at > utc_now(),
        )
        .order_by(DbSession.last_seen_at.desc())
    )
    res = await db.execute(stmt)
    sessions = res.scalars().all()

    return [
        SessionInfoResponse(
            id=s.id,
            ip_address=s.ip_address,
            user_agent=s.user_agent,
            created_at=s.created_at,
            last_seen_at=s.last_seen_at,
            expires_at=s.expires_at,
            is_current=(s.id == current_session.id),
        )
        for s in sessions
    ]


@router.post("/sessions/revoke-all", response_model=GenericSuccessResponse)
async def revoke_all_sessions(
    user_and_session: tuple[User, DbSession] = Depends(get_current_user_and_session),
    db: AsyncSession = Depends(get_db),
):
    """Revokes all active sessions for the user (except current session)."""
    user, current_session = user_and_session
    now = utc_now()

    await db.execute(
        update(DbSession)
        .where(
            DbSession.user_id == user.id,
            DbSession.id != current_session.id,
            DbSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    await db.commit()

    logger.info(f"User {user.id} logged out of all other sessions.")
    return GenericSuccessResponse(message="All other sessions have been successfully revoked.")


@router.post("/forgot-password", response_model=GenericSuccessResponse)
async def forgot_password(
    payload: ForgotPasswordRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Password reset request:
    - Constant response and timing parity whether user exists or not
    - Single-use 256-bit token with 15-minute expiration
    - Invalidates prior unused reset tokens
    """
    if payload.honeypot:
        dummy_verify()
        return GenericSuccessResponse(
            message="If an account matches that email, a password reset link has been dispatched."
        )

    try:
        clean_email = normalize_email(payload.email)
    except ValueError:
        dummy_verify()
        return GenericSuccessResponse(
            message="If an account matches that email, a password reset link has been dispatched."
        )

    stmt = select(User).where(User.email == clean_email)
    res = await db.execute(stmt)
    user = res.scalar_one_or_none()

    if user and user.is_active:
        now = utc_now()
        # Invalidate existing reset tokens
        await db.execute(
            update(OneTimeToken)
            .where(
                OneTimeToken.user_id == user.id,
                OneTimeToken.token_type == "password_reset",
                OneTimeToken.used_at.is_(None),
            )
            .values(used_at=now)
        )

        raw_token = generate_secure_token(32)
        token_hash = hash_token(raw_token)
        reset_token = OneTimeToken(
            user_id=user.id,
            token_type="password_reset",
            token_hash=token_hash,
            expires_at=now + timedelta(minutes=15),
        )
        db.add(reset_token)
        await db.commit()

        await EmailService.send_password_reset_email(clean_email, raw_token)
    else:
        dummy_verify()

    return GenericSuccessResponse(
        message="If an account matches that email, a password reset link has been dispatched."
    )


@router.post("/reset-password", response_model=GenericSuccessResponse)
async def reset_password(
    payload: ResetPasswordRequest,
    response: Response,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """
    Consumes password reset token:
    - Validates token constant-time and single-use
    - Enforces NIST password rules & HIBP check
    - Revokes ALL existing active sessions for user immediately
    - Sends security confirmation email
    """
    token_hash = hash_token(payload.token)
    now = utc_now()

    stmt = select(OneTimeToken).where(
        OneTimeToken.token_hash == token_hash,
        OneTimeToken.token_type == "password_reset",
        OneTimeToken.used_at.is_(None),
        OneTimeToken.expires_at > now,
    )
    res = await db.execute(stmt)
    token_obj = res.scalar_one_or_none()

    if not token_obj:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "INVALID_RESET_TOKEN",
                "message": "Password reset link is invalid or has expired.",
            },
        )

    # Fetch user
    user_stmt = select(User).where(User.id == token_obj.user_id)
    user_res = await db.execute(user_stmt)
    user = user_res.scalar_one()

    # Validate new password
    try:
        validate_nist_password(payload.new_password, user_email=user.email)
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "WEAK_PASSWORD", "message": str(err)},
        ) from None

    is_breached = await check_haveibeenpwned_breach(payload.new_password)
    if is_breached:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "BREACHED_PASSWORD",
                "message": "This password has appeared in a known public data breach. Please choose a different, unique password.",
            },
        )

    # Update password and mark token used
    user.password_hash = hash_password(payload.new_password)
    token_obj.used_at = now

    # Revoke ALL active sessions for this user (critical security rule)
    await db.execute(
        update(DbSession)
        .where(DbSession.user_id == user.id, DbSession.revoked_at.is_(None))
        .values(revoked_at=now)
    )

    await db.commit()

    # Clear any current session cookies
    is_https = request.url.scheme == "https" or settings.is_production
    clear_session_cookie(response=response, is_secure=is_https)

    await EmailService.send_password_changed_notification(user.email)
    logger.info(f"Password reset successful for user_id={user.id} ({mask_email(user.email)})")

    return GenericSuccessResponse(
        message="Password has been reset successfully. Please log in with your new password."
    )


# ---------------------------------------------------------------------------
# Google OAuth 2.0 / OpenID Connect (PKCE + Signed State/Nonce)
# ---------------------------------------------------------------------------

GOOGLE_OAUTH_COOKIE = "openocr_google_oauth"
GOOGLE_OAUTH_TTL_SECONDS = 600
GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"


def _validate_internal_redirect(raw: str | None, fallback: str = "/") -> str:
    """Allows only relative paths starting with a single '/'."""
    if not raw:
        return fallback
    trimmed = raw.strip()
    if (
        not trimmed.startswith("/")
        or trimmed.startswith("//")
        or trimmed.startswith("/\\")
        or "://" in trimmed
    ):
        return fallback
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in trimmed):
        return fallback
    return trimmed


def _get_public_base_url(request: Request) -> str:
    """Resolves canonical public base URL even when running behind reverse proxies."""
    configured = (
        getattr(settings, "APP_PUBLIC_URL", "") or getattr(settings, "NEXT_PUBLIC_APP_URL", "")
    ).strip()
    if configured.startswith("https://") or configured.startswith("http://"):
        if "localhost" not in configured and "127.0.0.1" not in configured:
            return configured.rstrip("/")

    fwd_proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip()
    fwd_host = (
        request.headers.get("x-forwarded-host", "").split(",")[0].strip()
        or request.headers.get("host", "").strip()
    )
    if fwd_host:
        proto = fwd_proto or ("https" if settings.is_production else request.url.scheme)
        return f"{proto}://{fwd_host}".rstrip("/")

    if configured:
        return configured.rstrip("/")
    return str(request.base_url).rstrip("/")


def _get_google_redirect_uri(request: Request) -> str:
    explicit = getattr(settings, "GOOGLE_REDIRECT_URI", "").strip()
    if explicit:
        return explicit
    return f"{_get_public_base_url(request)}/v1/auth/google/callback"


def _is_google_oauth_configured() -> bool:
    return bool(
        getattr(settings, "GOOGLE_CLIENT_ID", "").strip()
        and getattr(settings, "GOOGLE_CLIENT_SECRET", "").strip()
    )


def _pkce_s256(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def _sign_google_oauth_state(payload: dict) -> str:
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")
    sig = hmac.new(
        settings.API_SECRET_KEY.encode("utf-8"),
        b64.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    return f"{b64}.{sig}"


def _verify_google_oauth_state(raw_cookie: str | None) -> dict | None:
    if not raw_cookie or "." not in raw_cookie:
        return None
    b64, sig = raw_cookie.split(".", 1)
    expected_sig = hmac.new(
        settings.API_SECRET_KEY.encode("utf-8"),
        b64.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        return None
    try:
        padded = b64 + "=" * (-len(b64) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(data, dict) or int(data.get("exp", 0)) < int(time.time()):
        return None
    return data


def _decode_jwt_payload(jwt_token: str) -> dict:
    parts = jwt_token.split(".")
    if len(parts) < 2:
        raise ValueError("Invalid Google id_token format.")
    b64 = parts[1] + "=" * (-len(parts[1]) % 4)
    return json.loads(base64.urlsafe_b64decode(b64.encode("ascii")).decode("utf-8"))


async def _exchange_google_code(
    *,
    code: str,
    code_verifier: str,
    redirect_uri: str,
    expected_nonce: str,
) -> dict:
    """
    Exchanges authorization code over TLS with Google's token endpoint and verifies
    id_token claims (iss, aud, exp, nonce, email_verified) + userinfo consistency.
    """
    client_id = settings.GOOGLE_CLIENT_ID.strip()
    client_secret = settings.GOOGLE_CLIENT_SECRET.strip()

    async with httpx.AsyncClient(timeout=12.0) as client:
        token_res = await client.post(
            GOOGLE_TOKEN_URL,
            data={
                "code": code,
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
                "code_verifier": code_verifier,
            },
            headers={"Accept": "application/json"},
        )
        if token_res.status_code != 200:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "GOOGLE_TOKEN_EXCHANGE_FAILED", "message": "Google authorization code exchange failed."},
            )
        token_data = token_res.json()
        access_token = token_data.get("access_token")
        id_token = token_data.get("id_token")
        if not access_token or not id_token:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "GOOGLE_TOKEN_MISSING", "message": "Incomplete token response from Google."},
            )

        claims = _decode_jwt_payload(id_token)
        if claims.get("iss") not in {"https://accounts.google.com", "accounts.google.com"}:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "GOOGLE_INVALID_ISS", "message": "Unexpected identity token issuer."},
            )
        if claims.get("aud") != client_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "GOOGLE_INVALID_AUD", "message": "Google identity token audience mismatch."},
            )
        if int(claims.get("exp", 0)) <= int(time.time()):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "GOOGLE_TOKEN_EXPIRED", "message": "Google identity token has expired."},
            )
        if not expected_nonce or not hmac.compare_digest(str(claims.get("nonce", "")), expected_nonce):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "GOOGLE_INVALID_NONCE", "message": "Google authentication nonce mismatch."},
            )

        userinfo_res = await client.get(
            GOOGLE_USERINFO_URL,
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if userinfo_res.status_code != 200:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "GOOGLE_USERINFO_FAILED", "message": "Could not load verified profile from Google."},
            )
        userinfo = userinfo_res.json()

    email = str(userinfo.get("email") or claims.get("email") or "").strip()
    email_verified = bool(userinfo.get("email_verified") and claims.get("email_verified"))
    if not email or not email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "GOOGLE_EMAIL_UNVERIFIED", "message": "Your Google account email address is not verified."},
        )

    return {"email": email, "sub": userinfo.get("sub") or claims.get("sub")}


@router.get("/google/config")
async def google_oauth_config(request: Request):
    """Reports whether Google Sign-In is configured on this deployment."""
    return {
        "enabled": _is_google_oauth_configured(),
        "provider": "google",
        "redirect_uri": _get_google_redirect_uri(request),
    }


@router.get("/google/start")
async def google_oauth_start(
    request: Request,
    mode: str = "login",
    next: str = "/",
):
    """Starts PKCE + state-protected Google OAuth 2.0 Sign-In / Sign-Up."""
    auth_mode = "signup" if mode == "signup" else "login"
    safe_next = _validate_internal_redirect(next, "/")
    base_url = _get_public_base_url(request)

    if not _is_google_oauth_configured():
        return RedirectResponse(
            url=f"{base_url}/{auth_mode}?google_error=not_configured",
            status_code=status.HTTP_302_FOUND,
        )

    state = generate_secure_token(24)
    nonce = generate_secure_token(24)
    code_verifier = secrets.token_urlsafe(48)
    redirect_uri = _get_google_redirect_uri(request)

    signed_state = _sign_google_oauth_state(
        {
            "state": state,
            "nonce": nonce,
            "code_verifier": code_verifier,
            "next": safe_next,
            "mode": auth_mode,
            "exp": int(time.time()) + GOOGLE_OAUTH_TTL_SECONDS,
        }
    )

    params = urlencode(
        {
            "client_id": settings.GOOGLE_CLIENT_ID.strip(),
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "nonce": nonce,
            "code_challenge": _pkce_s256(code_verifier),
            "code_challenge_method": "S256",
            "prompt": "select_account",
        }
    )

    resp = RedirectResponse(url=f"{GOOGLE_AUTH_URL}?{params}", status_code=status.HTTP_302_FOUND)
    is_https = (
        request.url.scheme == "https"
        or request.headers.get("x-forwarded-proto", "").lower() == "https"
        or settings.is_production
    )
    resp.set_cookie(
        key=GOOGLE_OAUTH_COOKIE,
        value=signed_state,
        max_age=GOOGLE_OAUTH_TTL_SECONDS,
        expires=GOOGLE_OAUTH_TTL_SECONDS,
        path="/",
        secure=is_https,
        httponly=True,
        samesite="lax",
    )
    return resp


@router.get("/google/callback")
async def google_oauth_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Handles Google OAuth 2.0 callback, verifies user identity, and issues session cookies."""
    base_url = _get_public_base_url(request)
    is_https = (
        request.url.scheme == "https"
        or request.headers.get("x-forwarded-proto", "").lower() == "https"
        or settings.is_production
    )

    def _error_redirect(target_mode: str, err_code: str) -> RedirectResponse:
        err_resp = RedirectResponse(
            url=f"{base_url}/{target_mode}?google_error={err_code}",
            status_code=status.HTTP_302_FOUND,
        )
        err_resp.delete_cookie(
            key=GOOGLE_OAUTH_COOKIE,
            path="/",
            httponly=True,
            samesite="lax",
            secure=is_https,
        )
        return err_resp

    state_data = _verify_google_oauth_state(request.cookies.get(GOOGLE_OAUTH_COOKIE))
    auth_mode = "signup" if (state_data and state_data.get("mode") == "signup") else "login"

    if error:
        err_code = "cancelled" if error == "access_denied" else "oauth_failed"
        return _error_redirect(auth_mode, err_code)

    if (
        not state_data
        or not state
        or not hmac.compare_digest(str(state_data.get("state", "")), state)
        or not code
    ):
        return _error_redirect(auth_mode, "invalid_state")

    if not _is_google_oauth_configured():
        return _error_redirect(auth_mode, "not_configured")

    try:
        profile = await _exchange_google_code(
            code=code,
            code_verifier=str(state_data["code_verifier"]),
            redirect_uri=_get_google_redirect_uri(request),
            expected_nonce=str(state_data["nonce"]),
        )
        clean_email = normalize_email(profile["email"])
    except HTTPException as exc:
        logger.warning(f"Google OAuth verification rejected: {exc.detail}")
        return _error_redirect(auth_mode, "verification_failed")
    except Exception as exc:
        logger.error(f"Google OAuth callback failed: {exc!r}")
        return _error_redirect(auth_mode, "oauth_failed")

    stmt = select(User).where(User.email == clean_email)
    res = await db.execute(stmt)
    user = res.scalar_one_or_none()
    now = utc_now()

    if user:
        if not user.is_active:
            return _error_redirect(auth_mode, "account_disabled")
        # Prevent pre-hijack takeover: clear unverified password credentials when claiming via Google
        if user.email_verified_at is None:
            user.password_hash = ""
            user.email_verified_at = now
            await db.execute(
                update(OneTimeToken)
                .where(
                    OneTimeToken.user_id == user.id,
                    OneTimeToken.used_at.is_(None),
                )
                .values(used_at=now)
            )
    else:
        user = User(
            email=clean_email,
            password_hash="",
            plan="free",
            email_verified_at=now,
        )
        db.add(user)
        try:
            await db.flush()
            _add_signup_credits_entry(db, user.id, "Starter credits on Google signup")
        except IntegrityError:
            await db.rollback()
            res = await db.execute(select(User).where(User.email == clean_email))
            user = res.scalar_one_or_none()
            if not user or not user.is_active:
                return _error_redirect(auth_mode, "oauth_failed")

    safe_next = _validate_internal_redirect(state_data.get("next"), "/")
    is_admin = (
        user.email.lower() == getattr(settings, "ADMIN_EMAIL", "admin@openocr.org").strip().lower()
        or user.plan.lower() == "admin"
    )
    destination = "/admin/support" if is_admin else safe_next

    redirect_resp = RedirectResponse(
        url=f"{base_url}{destination}",
        status_code=status.HTTP_302_FOUND,
    )
    redirect_resp.delete_cookie(
        key=GOOGLE_OAUTH_COOKIE,
        path="/",
        httponly=True,
        samesite="lax",
        secure=is_https,
    )

    await _issue_auth_session(
        user=user,
        request=request,
        response=redirect_resp,
        db=db,
        remember_me=True,
    )

    logger.info(
        f"Google OAuth login succeeded for user_id={user.id} ({mask_email(clean_email)})",
        extra={"user_id": user.id, "action": "google_oauth_success"},
    )
    return redirect_resp
