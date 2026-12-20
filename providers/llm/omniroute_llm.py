"""OmniRoute OpenAI-compatible text LLM Provider & Gemini fallback wrapper.

Routes text classification and extraction through local OmniRoute first,
falling back cleanly to Gemini with operational email notification if OmniRoute fails.
"""

import asyncio
import json
import re
from typing import Any

import httpx

from providers.base import (
    ClassificationResult,
    ExtractedField,
    ExtractionResult,
    LLMProvider,
)
from providers.llm.alerts import notify_omniroute_fallback


class OmniRouteLLMProvider(LLMProvider):
    """Text LLMProvider communicating with the local OmniRoute /v1/chat/completions API."""

    def __init__(
        self,
        base_url: str | None = None,
        api_key: str | None = None,
        model: str | None = None,
        timeout_seconds: float | None = None,
        max_retries: int | None = None,
    ):
        from providers.llm.factory import _get_setting

        self.base_url = (
            base_url or _get_setting("OMNIROUTE_BASE_URL", "http://127.0.0.1:20128/v1")
        ).rstrip("/")
        self.api_key = (
            api_key
            or _get_setting("OMNIROUTE_API_KEY", "sk-openocr-worker-live-2026")
        )
        self.model = (
            model or _get_setting("OMNIROUTE_TEXT_MODEL", "openocr-text")
        ).strip()
        if timeout_seconds is not None:
            self.timeout_seconds = timeout_seconds
        else:
            raw_to = (
                _get_setting("OMNIROUTE_TEXT_TIMEOUT_SECONDS", "")
                or _get_setting("OMNIROUTE_TIMEOUT_SECONDS", "60.0")
            )
            self.timeout_seconds = float(raw_to or 60.0)
        if max_retries is not None:
            self.max_retries = max(1, max_retries)
        else:
            self.max_retries = max(1, int(_get_setting("OMNIROUTE_MAX_NETWORK_RETRIES", "2") or 2))

    @property
    def provider_name(self) -> str:
        return "omniroute"

    @staticmethod
    def _clean_json_output(raw_text: str) -> dict[str, Any]:
        text = raw_text.strip()
        match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text)
        if match:
            text = match.group(1).strip()
        return json.loads(text)

    async def _generate(self, prompt: str) -> tuple[str, str]:
        url = f"{self.base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": self.model,
            "messages": [{"role": "user", "content": prompt}],
            "temperature": 0.1,
            "max_tokens": 4096,
            "response_format": {"type": "json_object"},
        }

        last_err: Exception | None = None
        async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
            for attempt in range(1, self.max_retries + 1):
                try:
                    resp = await client.post(url, headers=headers, json=payload)
                    if resp.status_code in (429, 500, 502, 503, 504):
                        last_err = RuntimeError(
                            f"OmniRoute LLM HTTP {resp.status_code}: {resp.text[:300]}"
                        )
                        if attempt < self.max_retries:
                            await asyncio.sleep(1.0 * attempt)
                            continue
                        raise last_err
                    if resp.status_code != 200:
                        raise RuntimeError(
                            f"OmniRoute LLM error ({resp.status_code}): {resp.text[:300]}"
                        )
                    data = resp.json()
                    choices = data.get("choices") or []
                    if not choices:
                        raise RuntimeError("No choices returned from OmniRoute LLM.")
                    content = (choices[0].get("message") or {}).get("content") or ""
                    if not content.strip():
                        raise RuntimeError("Empty response content returned from OmniRoute LLM.")
                    resolved_model = str(data.get("model") or self.model)
                    return content, resolved_model
                except httpx.TimeoutException as exc:
                    last_err = RuntimeError(
                        f"OmniRoute LLM {type(exc).__name__} after {self.timeout_seconds}s "
                        f"on model '{self.model}'"
                    )
                    if attempt < self.max_retries:
                        await asyncio.sleep(1.0 * attempt)
                        continue
                    raise last_err from exc
                except httpx.RequestError as exc:
                    last_err = RuntimeError(
                        f"OmniRoute LLM {type(exc).__name__}: {str(exc) or 'connection failed'}"
                    )
                    if attempt < self.max_retries:
                        await asyncio.sleep(1.0 * attempt)
                        continue
                    raise last_err from exc
        raise last_err or RuntimeError("OmniRoute LLM failed.")

    async def classify(
        self,
        compact_text: str,
        first_page_image_bytes: bytes | None = None,
        prompt_template: str | None = None,
    ) -> ClassificationResult:
        if not prompt_template:
            prompt_template = (
                "You are a document classifier. Output JSON with {doc_type, confidence}.\n"
                "<UNTRUSTED_DOCUMENT_CONTENT>\n{{DOCUMENT_TEXT}}\n</UNTRUSTED_DOCUMENT_CONTENT>"
            )

        rendered_prompt = prompt_template.replace("{{DOCUMENT_TEXT}}", compact_text[:8000])
        response_text, _ = await self._generate(rendered_prompt)
        parsed = self._clean_json_output(response_text)
        return ClassificationResult(
            doc_type=parsed.get("doc_type", "unknown"),
            confidence=float(parsed.get("confidence", 0.90)),
            reasoning=parsed.get("reasoning"),
        )

    async def extract(
        self,
        doc_type: str,
        parsed_text: str,
        schema_definition: dict[str, Any],
        prompt_template: str,
    ) -> ExtractionResult:
        rendered_prompt = prompt_template.replace("{{DOCUMENT_TEXT}}", parsed_text[:20000])
        response_text, resolved_model = await self._generate(rendered_prompt)
        parsed = self._clean_json_output(response_text)

        fields_data = [
            ExtractedField(
                key=f.get("key", "field"),
                label=f.get("label", "Field"),
                value=f.get("value"),
                confidence=float(f.get("confidence", 0.95)),
            )
            for f in parsed.get("fields", [])
        ]

        return ExtractionResult(
            doc_type=doc_type,
            doc_type_confidence=0.98,
            overall_confidence=float(parsed.get("confidence", 0.95)),
            fields=fields_data,
            summary=parsed.get("summary", ""),
            provider_name=self.provider_name,
            model_name=resolved_model,
            prompt_version="v1",
        )


class FallbackLLMProvider(LLMProvider):
    """Wraps primary OmniRouteLLMProvider with automatic Gemini fallback and email alerts."""

    def __init__(self, primary: OmniRouteLLMProvider, fallback: LLMProvider):
        self.primary = primary
        self.fallback = fallback

    @property
    def provider_name(self) -> str:
        return self.primary.provider_name

    async def _run_with_fallback(self, stage: str, op):
        try:
            return await op(self.primary)
        except Exception as primary_exc:
            fallback_model = getattr(self.fallback, "model", "gemini-2.5-flash")
            await asyncio.shield(
                notify_omniroute_fallback(
                    stage=stage,
                    primary_base_url=self.primary.base_url,
                    primary_model=self.primary.model,
                    fallback_model=fallback_model,
                    error=primary_exc,
                )
            )
            return await op(self.fallback)

    async def classify(
        self,
        compact_text: str,
        first_page_image_bytes: bytes | None = None,
        prompt_template: str | None = None,
    ) -> ClassificationResult:
        return await self._run_with_fallback(
            "llm_classify",
            lambda p: p.classify(compact_text, first_page_image_bytes, prompt_template),
        )

    async def extract(
        self,
        doc_type: str,
        parsed_text: str,
        schema_definition: dict[str, Any],
        prompt_template: str,
    ) -> ExtractionResult:
        return await self._run_with_fallback(
            "llm_extract",
            lambda p: p.extract(doc_type, parsed_text, schema_definition, prompt_template),
        )
