"""Regression tests for multi-page general document schema, chunk merge, and markdown assembly."""

import json

import httpx
import pytest
from worker.pipeline.bbox import enrich_fields_with_boxes
from worker.pipeline.understand import build_vision_markdown, extract_vision_tables

from providers.base import RasterPage
from providers.llm.omniroute import OmniRouteVisionProvider
from providers.llm.schema_generator import get_extraction_json_schema


def _make_page(page_num: int) -> RasterPage:
    return RasterPage(
        page_number=page_num,
        width_px=800,
        height_px=1000,
        image_bytes=b"GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff\x00\x00\x00!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;",
        mime_type="image/jpeg",
    )


def test_document_schema_is_distinct_from_invoice():
    """Verify general `document` doc_type loads document.json rather than falling back to invoice.json."""
    schema_def = get_extraction_json_schema("document", with_boxes=True)
    fields_props = schema_def["json_schema"]["schema"]["properties"]["fields"]["properties"]
    assert "page_contents" in fields_props
    assert "key_points" in fields_props
    assert "tables" in fields_props
    assert "invoice_number" not in fields_props


@pytest.mark.asyncio
async def test_multipage_document_merges_all_chunks_and_builds_markdown():
    """Verify 8-page document splits cleanly into <=3-page chunks and preserves pages 1 through 8."""
    chunks_payloads = [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8],
    ]
    responses = []
    for chunk_pages in chunks_payloads:
        content = {
            "fields": {
                "title": "Phenolic Resole Resin Assignment" if chunk_pages[0] == 1 else None,
                "summary": f"Covers pages {chunk_pages[0]}-{chunk_pages[-1]}.",
                "page_contents": [
                    {
                        "page": p,
                        "heading": f"Section {p}",
                        "markdown": f"Full content for page {p}.",
                    }
                    for p in chunk_pages
                ],
                "key_points": [
                    {
                        "page": p,
                        "key": f"Topic {p}",
                        "value": f"Synthesis parameter {p * 110} C",
                    }
                    for p in chunk_pages
                ],
                "tables": (
                    [
                        {
                            "page": chunk_pages[0],
                            "title": f"Table Page {chunk_pages[0]}",
                            "markdown": f"| Param | Value |\n| --- | --- |\n| Step {chunk_pages[0]} | {chunk_pages[0] * 10} |",
                        }
                    ]
                    if chunk_pages[0] in (4, 7)
                    else []
                ),
                "additional_fields": [
                    {"key": f"note_p{p}", "value": f"Note {p}", "page": p} for p in chunk_pages
                ],
            },
            "boxes": [],
        }
        responses.append(
            httpx.Response(
                200,
                json={
                    "id": f"chunk-{chunk_pages[0]}",
                    "object": "chat.completion",
                    "choices": [
                        {
                            "index": 0,
                            "message": {"role": "assistant", "content": json.dumps(content)},
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {"prompt_tokens": 100, "completion_tokens": 50},
                },
            )
        )

    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        resp = responses[call_count]
        call_count += 1
        return resp

    provider = OmniRouteVisionProvider(
        base_url="http://127.0.0.1:20128/v1",
        api_key="test-key",
        max_pages_per_chunk=6,
        http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )

    pages = [_make_page(i) for i in range(1, 9)]
    res = await provider.extract(pages=pages, doc_type="document")

    assert call_count == 3
    assert res.attempts == 3

    merged_fields = res.extracted_data["fields"]
    assert merged_fields["title"] == "Phenolic Resole Resin Assignment"
    assert [p["page"] for p in merged_fields["page_contents"]] == list(range(1, 9))
    assert [kp["page"] for kp in merged_fields["key_points"]] == list(range(1, 9))
    assert len(merged_fields["additional_fields"]) == 8

    enriched = enrich_fields_with_boxes(merged_fields, res.extracted_data["boxes"], pages)
    pages_in_fields = {f["page"] for f in enriched}
    assert set(range(1, 9)).issubset(pages_in_fields)

    tables = extract_vision_tables(res.extracted_data)
    assert [t["page"] for t in tables] == [4, 7]

    md = build_vision_markdown("document", enriched, res.extracted_data, tables, pages=pages)
    for p in range(1, 9):
        assert f"## Page {p}" in md
        assert f"Full content for page {p}." in md


def test_bank_statement_multichunk_reconciles_deposits_and_withdrawals():
    """Verify chunked bank statement subtotals sum cleanly to match closing balance."""
    from worker.validators import validate_document_fields

    prov = OmniRouteVisionProvider()
    chunk1 = {
        "fields": {
            "bank_name": "Example Bank",
            "opening_balance": 13634.53,
            "total_deposits": 788999.0,
            "total_withdrawals": 687946.0,
            "closing_balance": 114687.53,
            "transactions": [{"date": "2026-12-01", "description": "Tx 1"}],
        },
        "boxes": [],
    }
    chunk2 = {
        "fields": {
            "opening_balance": 114687.53,
            "total_deposits": 3000.0,
            "total_withdrawals": 18000.0,
            "closing_balance": 99687.53,
            "transactions": [{"date": "2026-12-20", "description": "Tx 2"}],
        },
        "boxes": [],
    }
    merged = prov._merge_chunk_results([chunk1, chunk2], "bank_statement")
    f = merged["fields"]
    assert f["opening_balance"] == 13634.53
    assert f["total_deposits"] == 791999.0
    assert f["total_withdrawals"] == 705946.0
    assert f["closing_balance"] == 99687.53
    assert len(f["transactions"]) == 2
    assert validate_document_fields("bank_statement", f) == []


def test_bank_statement_repeated_grand_total_is_preserved():
    """Verify repeated statement-wide totals on each chunk are NOT double-counted."""
    from worker.validators import validate_document_fields

    prov = OmniRouteVisionProvider()
    chunk1 = {
        "fields": {
            "opening_balance": 1000.0,
            "total_deposits": 500.0,
            "total_withdrawals": 200.0,
            "closing_balance": 1300.0,
        },
        "boxes": [],
    }
    chunk2 = {
        "fields": {
            "opening_balance": 1000.0,
            "total_deposits": 500.0,
            "total_withdrawals": 200.0,
            "closing_balance": 1300.0,
        },
        "boxes": [],
    }
    merged = prov._merge_chunk_results([chunk1, chunk2], "bank_statement")
    assert merged["fields"]["total_deposits"] == 500.0
    assert merged["fields"]["total_withdrawals"] == 200.0
    assert validate_document_fields("bank_statement", merged["fields"]) == []

