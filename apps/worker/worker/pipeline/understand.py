"""Understand Pipeline Stage.

Implements Stage 3 (CLASSIFY), Stage 4 (EXTRACT), and Stage 5 (VALIDATE + FIELD-TO-BBOX MAPPING).
Rule 3: Auto-detect flow: classify first.
If known, run schema extractor; else run generic DISCOVERY.
Rule 11: Prompt-injection defense delimiters.
"""

from __future__ import annotations

import json
import re
from collections.abc import Sequence
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from worker.pipeline.escalation import EscalationPolicy

from app.config import settings
from app.logging import logger

from providers.base import (
    BoundingBox,
    ClassificationResult,
    ExtractedField,
    ExtractionResult,
    LLMProvider,
    ParsedBlock,
    RasterPage,
    ValidationIssue,
    VisionProvider,
    VisionResult,
)
from providers.llm.factory import get_llm_provider

ROOT_DIR = Path(__file__).resolve().parent.parent.parent.parent.parent
PROMPTS_DIR = ROOT_DIR / "prompts"
SCHEMAS_DIR = ROOT_DIR / "schemas"


def load_prompt_template(filename: str) -> str:
    path = PROMPTS_DIR / filename
    if path.exists():
        with open(path, encoding="utf-8") as f:
            return f.read()
    logger.warning(f"Prompt template {filename} not found at {path}, using fallback.")
    return (
        "Extract document details:\n"
        "<UNTRUSTED_DOCUMENT_CONTENT>\n{{DOCUMENT_TEXT}}\n</UNTRUSTED_DOCUMENT_CONTENT>"
    )


def load_json_schema(doc_type: str) -> dict[str, Any] | None:
    path = SCHEMAS_DIR / f"{doc_type}.json"
    if path.exists():
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return None


def map_fields_to_bboxes(
    fields: list[ExtractedField],
    blocks: list[ParsedBlock],
) -> list[ExtractedField]:
    """Maps extracted semantic field values back to parsed layout blocks to attach

    pixel-accurate bounding boxes and page numbers.
    """
    for field in fields:
        if field.bbox is not None:
            continue

        val_str = str(field.value).strip().lower()
        if not val_str or len(val_str) < 2:
            continue

        # Look for matching block containing the value
        matched_block: ParsedBlock | None = None

        # Clean string for comparison (remove punctuation/spaces)
        val_clean = re.sub(r"[^\w]", "", val_str)

        for block in blocks:
            block_text_lower = block.text.lower()
            block_clean = re.sub(r"[^\w]", "", block_text_lower)

            # Substring match on text or sanitized text
            if val_str in block_text_lower or (val_clean and val_clean in block_clean):
                matched_block = block
                break

        if matched_block and matched_block.bbox:
            field.page = matched_block.page
            field.bbox = BoundingBox(
                x=matched_block.bbox.x,
                y=matched_block.bbox.y,
                width=matched_block.bbox.width,
                height=matched_block.bbox.height,
            )

    return fields


async def classify_and_extract(
    parsed_text: str,
    blocks: list[ParsedBlock],
    llm_provider: LLMProvider | None = None,
) -> tuple[ClassificationResult, ExtractionResult]:
    """Runs complete Understand stage: Classify -> Extract -> Map bboxes."""
    provider = llm_provider or get_llm_provider(settings.LLM_PROVIDER)

    # 1. CLASSIFY
    classify_prompt = load_prompt_template("classify.v1.md")
    classification = await provider.classify(
        compact_text=parsed_text[:8000],
        prompt_template=classify_prompt,
    )
    doc_type = classification.doc_type
    logger.info(f"Classified document as '{doc_type}' with confidence {classification.confidence}")

    # 2. EXTRACT (Known schema extractor vs Discovery extractor)
    schema = load_json_schema(doc_type)

    if schema is not None:
        prompt_filename = f"extract.{doc_type}.v1.md"
        extract_prompt = load_prompt_template(prompt_filename)
        logger.info(
            f"Running specialized schema extractor for '{doc_type}' using {prompt_filename}"
        )
    else:
        extract_prompt = load_prompt_template("discover.v1.md")
        schema = {"type": "object", "properties": {}}
        logger.info(f"Running generic discovery extractor for unknown document type '{doc_type}'")

    extraction = await provider.extract(
        doc_type=doc_type,
        parsed_text=parsed_text,
        schema_definition=schema,
        prompt_template=extract_prompt,
    )

    # Filter out missing/empty fields across all document types
    extraction.fields = [
        f for f in extraction.fields if f.value is not None and str(f.value).strip() != ""
    ]

    # 3. FIELD-TO-BBOX MAPPING
    extraction.fields = map_fields_to_bboxes(extraction.fields, blocks)

    return classification, extraction


async def _run_vision_escalation(
    provider: VisionProvider,
    policy: EscalationPolicy,
    pages: list[RasterPage],
    doc_type: str,
    with_boxes: bool,
    validate_document_fields,
) -> tuple[VisionResult, list[ValidationIssue], dict[str, Any], list[dict[str, Any]]]:
    """Runs bounded model escalation across the configured vision model chain."""
    best_vision_result: VisionResult | None = None
    best_issues: list[ValidationIssue] = []
    best_raw_fields: dict[str, Any] = {}
    best_raw_boxes: list[dict[str, Any]] = []
    best_error_count = 10**9

    for attempt in range(policy.max_attempts):
        model_for_attempt = policy.get_model_for_attempt(attempt)
        logger.info(
            f"Vision extraction attempt {attempt + 1}/{policy.max_attempts} with model '{model_for_attempt}'"
        )

        try:
            vision_result = await provider.extract(
                pages=pages,
                doc_type=doc_type,
                model=model_for_attempt,
                with_boxes=with_boxes,
            )

            extracted_data = vision_result.extracted_data or {}
            raw_fields = extracted_data.get("fields", {})
            raw_boxes = extracted_data.get("boxes", [])

            issues = validate_document_fields(doc_type, raw_fields)
            error_count = sum(1 for i in issues if i.severity == "error")

            if best_vision_result is None or error_count < best_error_count:
                best_vision_result = vision_result
                best_issues = issues
                best_raw_fields = raw_fields
                best_raw_boxes = raw_boxes
                best_error_count = error_count

            if error_count > 0 and policy.can_escalate(attempt):
                next_model = policy.get_next_model(attempt)
                logger.warning(
                    f"Attempt {attempt + 1} with '{model_for_attempt}' produced validation errors; "
                    f"escalating to '{next_model}'."
                )
                continue
            break

        except Exception as exc:
            logger.warning(f"Attempt {attempt + 1} failed with exception: {exc}")
            if policy.can_escalate(attempt):
                continue
            if best_vision_result is not None:
                logger.warning(
                    "Escalation attempt %d failed (%s); preserving completed primary extraction result.",
                    attempt + 1,
                    type(exc).__name__,
                )
                break
            raise

    if best_vision_result is None:
        raise RuntimeError("Vision extraction failed across all escalation attempts.")

    return best_vision_result, best_issues, best_raw_fields, best_raw_boxes


async def understand_document_vision(
    pages: list[RasterPage],
    schema_type: str | None = None,
    vision_provider: VisionProvider | None = None,
    escalation_policy: EscalationPolicy | None = None,
    with_boxes: bool = True,
    fallback_vision_provider: VisionProvider | None = None,
    fallback_escalation_policy: EscalationPolicy | None = None,
) -> tuple[str, list[dict[str, Any]], VisionResult, list[ValidationIssue], float]:
    """Executes Vision Understanding Pipeline (Stage 3 & Stage 4):

    - Auto-classifies doc_type if not specified.
    - Escalates models according to EscalationPolicy on deterministic errors.
    - Falls back to Gemini (with admin email alert) if primary OmniRoute fails.
    - Validates business rules (MRZ check digits, arithmetic balance).
    - Computes objective quality score.
    - Enriches fields with bounding boxes and digital PDF text-layer snapping.
    """
    import asyncio

    from worker.pipeline.bbox import enrich_fields_with_boxes
    from worker.pipeline.escalation import EscalationPolicy
    from worker.pipeline.quality import calculate_quality_score
    from worker.validators import validate_document_fields

    from providers.llm.alerts import notify_omniroute_fallback
    from providers.llm.factory import get_gemini_fallback_vision_provider, get_vision_provider

    provider = vision_provider or get_vision_provider()
    policy = escalation_policy or EscalationPolicy()

    fallback_pair: tuple[VisionProvider, EscalationPolicy] | None = None
    if fallback_vision_provider is not None:
        fallback_pair = (
            fallback_vision_provider,
            fallback_escalation_policy or EscalationPolicy(chain=["gemini-2.5-flash"]),
        )
    elif vision_provider is None:
        gemini_fb = get_gemini_fallback_vision_provider()
        if gemini_fb is not None:
            fb_provider, fb_chain = gemini_fb
            fallback_pair = (fb_provider, EscalationPolicy(chain=fb_chain))

    # 1. Resolve Document Type
    resolved_type = schema_type
    classify_exc: Exception | None = None
    if not resolved_type or resolved_type.lower() == "auto":
        try:
            classification = await provider.classify(pages)
            resolved_type = classification.doc_type
            logger.info(
                f"Vision model classified document as '{resolved_type}' (confidence={classification.confidence})"
            )
        except Exception as exc:
            classify_exc = exc
            logger.warning(f"Vision classification failed, defaulting to 'invoice': {exc}")
            resolved_type = "invoice"

    # 2. Extraction with Escalation Policy Loop (+ Gemini Fallback if primary OmniRoute fails)
    try:
        best_vision_result, best_issues, raw_fields, raw_boxes = await _run_vision_escalation(
            provider=provider,
            policy=policy,
            pages=pages,
            doc_type=resolved_type,
            with_boxes=with_boxes,
            validate_document_fields=validate_document_fields,
        )
    except Exception as primary_exc:
        if fallback_pair is None:
            raise

        fb_provider, fb_policy = fallback_pair
        fb_model = fb_policy.get_model_for_attempt(0)
        primary_base = getattr(provider, "base_url", "http://127.0.0.1:20128/v1")
        primary_model = policy.get_model_for_attempt(0)
        logger.error(
            f"Primary vision provider failed ({primary_model} @ {primary_base}); "
            f"invoking Gemini fallback ({fb_model}): {primary_exc}"
        )
        await asyncio.shield(
            notify_omniroute_fallback(
                stage="vision_pipeline",
                primary_base_url=primary_base,
                primary_model=primary_model,
                fallback_model=fb_model,
                error=primary_exc,
                extra_details={"Pages": len(pages), "Requested Schema": schema_type or "auto"},
            )
        )

        if classify_exc is not None and (not schema_type or schema_type.lower() == "auto"):
            try:
                fb_class = await fb_provider.classify(pages)
                resolved_type = fb_class.doc_type
                logger.info(f"Fallback vision classified document as '{resolved_type}'")
            except Exception as fb_cls_exc:
                logger.warning(f"Fallback classification failed, keeping '{resolved_type}': {fb_cls_exc}")

        best_vision_result, best_issues, raw_fields, raw_boxes = await _run_vision_escalation(
            provider=fb_provider,
            policy=fb_policy,
            pages=pages,
            doc_type=resolved_type,
            with_boxes=with_boxes,
            validate_document_fields=validate_document_fields,
        )

    # 3. Quality score calculation
    quality_score = calculate_quality_score(raw_fields, best_issues, doc_type=resolved_type)

    # 4. Bounding box coordinate conversion and text-layer snapping
    enriched_fields = enrich_fields_with_boxes(raw_fields, raw_boxes, pages)

    return resolved_type, enriched_fields, best_vision_result, best_issues, quality_score


def _parse_markdown_table_rows(md: str) -> list[list[str]]:
    """Parses a GitHub-flavored Markdown table string into a 2D list of cells."""
    rows: list[list[str]] = []
    for raw_line in md.splitlines():
        line = raw_line.strip()
        if not line or "|" not in line:
            continue
        cells = [c.strip() for c in line.strip("|").split("|")]
        if cells and all(re.fullmatch(r":?-{2,}:?", c) for c in cells):
            continue
        if cells:
            rows.append(cells)
    return rows


def extract_vision_tables(extracted_data: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Collects structured tables from both top-level extraction data and document fields."""
    if not isinstance(extracted_data, dict):
        return []

    tables: list[dict[str, Any]] = list(extracted_data.get("tables") or [])
    raw_fields = extracted_data.get("fields")
    if isinstance(raw_fields, dict) and isinstance(raw_fields.get("tables"), list):
        for tbl in raw_fields["tables"]:
            if not isinstance(tbl, dict):
                continue
            md = str(tbl.get("markdown") or "").strip()
            rows = tbl.get("rows") or (_parse_markdown_table_rows(md) if md else [])
            if md or rows:
                tables.append(
                    {
                        "page": int(tbl.get("page") or 1),
                        "title": tbl.get("title"),
                        "rows": rows,
                        "markdown": md,
                    }
                )
    return tables


def build_vision_markdown(
    doc_type: str,
    enriched_fields: Sequence[dict[str, Any]],
    extracted_data: dict[str, Any] | None,
    extracted_tables: Sequence[dict[str, Any]],
    pages: Sequence[RasterPage] | None = None,
) -> str:
    """Constructs complete multi-page Markdown from vision page_contents, fields, and text layers."""
    if isinstance(extracted_data, dict) and str(extracted_data.get("markdown") or "").strip():
        return str(extracted_data["markdown"]).strip()

    raw_fields = extracted_data.get("fields") if isinstance(extracted_data, dict) else {}
    raw_fields = raw_fields if isinstance(raw_fields, dict) else {}
    title = str(raw_fields.get("title") or "").strip()
    heading_root = title or doc_type.replace("_", " ").title()

    page_contents = raw_fields.get("page_contents")
    if isinstance(page_contents, list) and page_contents:
        sorted_pages = sorted(
            (pc for pc in page_contents if isinstance(pc, dict)),
            key=lambda pc: int(pc.get("page") or 0),
        )
        parts = [f"# {heading_root}\n"]
        covered_pages: set[int] = set()
        for pc in sorted_pages:
            p_num = int(pc.get("page") or 1)
            covered_pages.add(p_num)
            p_head = str(pc.get("heading") or "").strip()
            p_md = str(pc.get("markdown") or "").strip()
            if p_md:
                hdr = f"## Page {p_num}" + (f" — {p_head}" if p_head else "")
                parts.append(f"{hdr}\n\n{p_md}\n")

        # Supplement any PDF page omitted by vision using extracted digital text layer
        if pages:
            for p_obj in sorted(pages, key=lambda p: p.page_number):
                if p_obj.page_number not in covered_pages and p_obj.text_layer and p_obj.text_layer.words:
                    layer_text = " ".join(w.text for w in p_obj.text_layer.words if w.text).strip()
                    if layer_text:
                        parts.append(f"## Page {p_obj.page_number}\n\n{layer_text}\n")

        return "\n".join(parts).strip()

    lines = [f"# {heading_root}\n"]
    for f in enriched_fields:
        k = f.get("key", "")
        lbl = f.get("label") or k.replace("_", " ").title()
        v = f.get("value")
        if v is not None and str(v).strip():
            lines.append(f"- **{lbl}:** {v}")
    for tbl in extracted_tables:
        if tbl.get("markdown"):
            lines.append(f"\n{tbl['markdown']}\n")
    return "\n".join(lines).strip()
