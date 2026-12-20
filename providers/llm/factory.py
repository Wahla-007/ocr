"""LLM Provider factory for vendor isolation.

Rule 4: All LLM vendors sit behind LLMProvider inside /providers.
Switching vendors must be an env/config change.
"""

import logging
import os

from providers.base import LLMProvider, VisionProvider
from providers.llm.gemini_provider import GeminiLLMProvider
from providers.llm.mock_provider import MockLLMProvider
from providers.llm.ollama import OllamaVisionProvider
from providers.llm.omniroute import OmniRouteVisionProvider
from providers.llm.omniroute_llm import FallbackLLMProvider, OmniRouteLLMProvider

logger = logging.getLogger("openocr.providers.llm")


def _get_setting(key: str, default: str = "") -> str:
    """Reads setting from os.environ first (preserving monkeypatch), then worker/app settings."""
    if key in os.environ:
        return os.environ[key]
    for mod_name, attr_name in (
        ("worker.config", "worker_settings"),
        ("app.config", "settings"),
    ):
        try:
            mod = __import__(mod_name, fromlist=[attr_name])
            cfg = getattr(mod, attr_name, None)
            if cfg is not None and hasattr(cfg, key):
                val = getattr(cfg, key)
                if val is not None:
                    return str(val)
        except Exception:
            continue
    return default


_PROVIDER_REGISTRY: dict[str, type[LLMProvider]] = {
    "gemini": GeminiLLMProvider,
    "omniroute": OmniRouteLLMProvider,
    "mock": MockLLMProvider,
}


def is_gemini_fallback_enabled(primary_base_url: str | None = None) -> bool:
    """Returns True when Gemini fallback should run if OmniRoute fails."""
    flag = _get_setting("OMNIROUTE_FALLBACK_TO_GEMINI", "true").strip().lower()
    if flag not in {"1", "true", "yes", "on"}:
        return False
    provider_mode = _get_setting("PROVIDER", "omniroute").strip().lower()
    if provider_mode not in {"omniroute", "openai", ""}:
        return False
    gemini_key = _get_setting("GEMINI_API_KEY", "").strip()
    if not gemini_key:
        return False
    base = (
        primary_base_url or _get_setting("OMNIROUTE_BASE_URL", "http://127.0.0.1:20128/v1")
    ).lower()
    return "generativelanguage.googleapis.com" not in base


def get_gemini_fallback_vision_provider(
    max_pages_per_chunk: int | None = None,
) -> tuple[OmniRouteVisionProvider, list[str]] | None:
    """Builds a direct Gemini OpenAI-compat VisionProvider strictly as fallback."""
    if not is_gemini_fallback_enabled():
        return None
    gemini_key = _get_setting("GEMINI_API_KEY", "").strip()
    fallback_base = _get_setting(
        "OMNIROUTE_FALLBACK_BASE_URL",
        "https://generativelanguage.googleapis.com/v1beta/openai/",
    ).strip()
    gemini_model = _get_setting("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
    raw_chain = _get_setting(
        "OMNIROUTE_FALLBACK_MODEL_CHAIN",
        f"{gemini_model},gemini-2.5-pro",
    )
    chain = [m.strip() for m in raw_chain.split(",") if m.strip()] or [gemini_model]
    chunk_size = int(max_pages_per_chunk or _get_setting("VISION_MAX_PAGES_PER_CHUNK", "6") or 6)
    provider = OmniRouteVisionProvider(
        base_url=fallback_base,
        api_key=gemini_key,
        default_model=chain[0],
        max_pages_per_chunk=chunk_size,
    )
    return provider, chain


def get_llm_provider(provider_name: str | None = None) -> LLMProvider:
    """Instantiates text LLMProvider based on configuration name."""
    name = (provider_name or _get_setting("LLM_PROVIDER", "omniroute")).lower().strip()
    if name == "gemini" and not _get_setting("GEMINI_API_KEY", ""):
        logger.info("GEMINI_API_KEY not set. Using MockLLMProvider for local dev/testing.")
        return MockLLMProvider()

    if name == "omniroute":
        primary = OmniRouteLLMProvider()
        if is_gemini_fallback_enabled(primary.base_url):
            gemini_key = _get_setting("GEMINI_API_KEY", "").strip()
            gemini_model = _get_setting("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
            return FallbackLLMProvider(
                primary=primary,
                fallback=GeminiLLMProvider(api_key=gemini_key, model=gemini_model),
            )
        return primary

    provider_cls = _PROVIDER_REGISTRY.get(name, MockLLMProvider)
    return provider_cls()


def get_vision_provider(
    provider_name: str | None = None,
    base_url: str | None = None,
    api_key: str | None = None,
    default_model: str | None = None,
    max_pages_per_chunk: int | None = None,
) -> VisionProvider:
    """Instantiates multimodal VisionProvider based on configuration."""
    name = (provider_name or _get_setting("PROVIDER", "omniroute")).lower().strip()

    resolved_base_url = (
        base_url or _get_setting("OMNIROUTE_BASE_URL", "http://127.0.0.1:20128/v1")
    )
    resolved_api_key = (
        api_key or _get_setting("OMNIROUTE_API_KEY", "sk-openocr-worker-live-2026")
    )
    resolved_model = (
        default_model
        or (
            _get_setting("OMNIROUTE_MODEL_CHAIN", "openocr-vision").split(",")[0].strip()
        )
        or "openocr-vision"
    )
    resolved_chunk_size = int(
        max_pages_per_chunk or _get_setting("VISION_MAX_PAGES_PER_CHUNK", "6") or 6
    )

    if name in ("omniroute", "openai"):
        return OmniRouteVisionProvider(
            base_url=resolved_base_url,
            api_key=resolved_api_key,
            default_model=resolved_model,
            max_pages_per_chunk=resolved_chunk_size,
        )
    elif name == "ollama":
        ollama_url = base_url or os.environ.get("OLLAMA_BASE_URL") or "http://127.0.0.1:11434/v1"
        ollama_model = default_model or os.environ.get("OLLAMA_MODEL", "qwen2.5vl")
        return OllamaVisionProvider(
            base_url=ollama_url,
            api_key="ollama",
            default_model=ollama_model,
            max_pages_per_chunk=resolved_chunk_size,
        )

    # Default to OmniRoute
    return OmniRouteVisionProvider(
        base_url=resolved_base_url,
        api_key=resolved_api_key,
        default_model=resolved_model,
        max_pages_per_chunk=resolved_chunk_size,
    )
