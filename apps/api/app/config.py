"""Application Configuration and Settings."""

from pydantic import BaseModel
from pydantic_settings import BaseSettings, SettingsConfigDict


class PlanLimits(BaseModel):
    name: str
    credits_per_day: int
    max_file_size_mb: int
    max_pages: int
    max_concurrent: int
    max_api_keys: int
    retention_days: int
    has_webhooks: bool = False
    priority_queue: bool = False


PLAN_CONFIGS: dict[str, PlanLimits] = {
    "anonymous": PlanLimits(
        name="anonymous",
        credits_per_day=500,
        max_file_size_mb=10,
        max_pages=10,
        max_concurrent=1,
        max_api_keys=0,
        retention_days=1,
    ),
    "free": PlanLimits(
        name="free",
        credits_per_day=1000,
        max_file_size_mb=15,
        max_pages=10,
        max_concurrent=1,
        max_api_keys=1,
        retention_days=1,
    ),
    "starter": PlanLimits(
        name="starter",
        credits_per_day=5000,
        max_file_size_mb=25,
        max_pages=50,
        max_concurrent=3,
        max_api_keys=3,
        retention_days=7,
    ),
    "pro": PlanLimits(
        name="pro",
        credits_per_day=25000,
        max_file_size_mb=50,
        max_pages=200,
        max_concurrent=6,
        max_api_keys=10,
        retention_days=14,
        priority_queue=True,
    ),
    "business": PlanLimits(
        name="business",
        credits_per_day=100000,
        max_file_size_mb=100,
        max_pages=500,
        max_concurrent=10,
        max_api_keys=50,
        retention_days=30,
        has_webhooks=True,
        priority_queue=True,
    ),
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ENV: str = "development"
    DEBUG: bool = True
    LOG_LEVEL: str = "INFO"

    API_PORT: int = 8000
    API_HOST: str = "0.0.0.0"
    API_SECRET_KEY: str = "change-me-to-a-secure-random-secret-in-production-32-chars-min"
    AUTH_PASSWORD_PEPPER: str = ""
    ADMIN_EMAIL: str = "admin@openocr.org"
    ADMIN_PASSWORD: str = "Admin@OpenOCR2026!"
    CORS_ORIGINS: list[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
        "http://172.198.152.197:3000",
        "http://172.198.152.197:3001",
        "http://172.198.152.197",
        "https://172.198.152.197",
    ]
    NEXT_PUBLIC_APP_URL: str = "http://localhost:3000"
    APP_PUBLIC_URL: str = ""

    # Google OAuth 2.0 Sign-In / Sign-Up
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GOOGLE_REDIRECT_URI: str = ""

    # Transactional Email / SMTP Settings
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = "noreply@openocr.org"
    SMTP_FROM_NAME: str = "OpenOCR"
    SMTP_USE_TLS: bool = True
    SMTP_USE_SSL: bool = False
    SMTP_TIMEOUT_SECONDS: float = 15.0

    # Billing & Safepay Gateway Settings
    BILLING_ENABLED: bool = True
    BILLING_MAINTENANCE: bool = False
    SIGNUP_FREE_CREDITS: int = 20
    GUEST_FREE_CREDITS: int = 10
    GUEST_QUOTA_TTL_SECONDS: int = 604800
    PAYMENT_PROVIDER: str = "safepay"  # 'safepay' | 'payfast'
    SAFEPAY_ENV: str = "sandbox"  # 'sandbox' | 'production'
    SAFEPAY_API_KEY: str = "sec_sandbox_test_key_openocr"
    SAFEPAY_V1_SECRET: str = "sec_v1_sandbox_openocr"
    SAFEPAY_WEBHOOK_SECRET: str = "whsec_sandbox_openocr_test_secret_12345"

    POSTGRES_USER: str = "openocr"
    POSTGRES_PASSWORD: str = "openocr_secure_pass"
    POSTGRES_DB: str = "openocr"
    POSTGRES_HOST: str = "localhost"
    POSTGRES_PORT: int = 5432
    DATABASE_URL: str = "postgresql+asyncpg://openocr:openocr_secure_pass@localhost:5432/openocr"
    DATABASE_URL_SYNC: str = (
        "postgresql+psycopg2://openocr:openocr_secure_pass@localhost:5432/openocr"
    )

    REDIS_HOST: str = "localhost"
    REDIS_PORT: int = 6379
    REDIS_URL: str = "redis://localhost:6379/0"

    STORAGE_ENDPOINT: str = "http://localhost:9000"
    STORAGE_PUBLIC_ENDPOINT: str = "http://localhost:9000"
    STORAGE_ACCESS_KEY: str = "minioadmin"
    STORAGE_SECRET_KEY: str = "minioadmin"
    STORAGE_BUCKET: str = "documents"
    STORAGE_REGION: str = "us-east-1"
    STORAGE_USE_SSL: bool = False

    PARSE_ENGINE_PRIMARY: str = "docling"
    PARSE_ENGINE_FALLBACK: str = "paddleocr"

    LLM_PROVIDER: str = "omniroute"
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"
    ANTHROPIC_API_KEY: str = ""
    OPENAI_API_KEY: str = ""

    # Vision & OmniRoute Provider Settings
    PROVIDER: str = "omniroute"  # 'omniroute' | 'ollama'
    OMNIROUTE_BASE_URL: str = "http://127.0.0.1:20128/v1"
    OMNIROUTE_API_KEY: str = "sk-openocr-worker-live-2026"
    OMNIROUTE_MODEL_CHAIN: str = "openocr-vision"
    OMNIROUTE_TEXT_MODEL: str = "openocr-text"
    OMNIROUTE_FALLBACK_TO_GEMINI: bool = True
    OMNIROUTE_FALLBACK_BASE_URL: str = "https://generativelanguage.googleapis.com/v1beta/openai/"
    OMNIROUTE_FALLBACK_MODEL_CHAIN: str = "gemini-2.5-flash,gemini-2.5-pro"
    VISION_MAX_PAGES_PER_CHUNK: int = 6
    EXTRACTION_MODE: str = "two_step"  # 'two_step' | 'single'
    PROMPT_VERSION: str = "v1"

    # Operational Alerting & DLQ Settings
    ALERT_EMAIL: str = ""
    OPS_ALERT_ENABLED: bool = True
    DLQ_REDIS_KEY: str = "openocr:dlq"
    DLQ_MAX_RETRIES: int = 3

    # Air-Gapped / Ollama Local Vision Settings
    OLLAMA_BASE_URL: str = "http://127.0.0.1:11434/v1"
    OLLAMA_MODEL: str = "qwen2.5vl"

    SENTRY_DSN: str = ""

    @property
    def is_production(self) -> bool:
        return self.ENV.lower() == "production"

    def get_plan_limits(self, plan_name: str) -> PlanLimits:
        return PLAN_CONFIGS.get(plan_name.lower(), PLAN_CONFIGS["anonymous"])


settings = Settings()
