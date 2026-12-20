#!/usr/bin/env python3
"""Submit all sitemap URLs to IndexNow (Bing, Yandex, Naver, Seznam, IndexNow API)."""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

INDEXNOW_ENDPOINTS = (
    "https://api.indexnow.org/indexnow",
    "https://www.bing.com/indexnow",
    "https://yandex.com/indexnow",
)


def fetch_sitemap_urls(sitemap_url: str) -> list[str]:
    req = urllib.request.Request(sitemap_url, headers={"User-Agent": "OpenOCR-IndexNow/1.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        xml_bytes = resp.read()
    root = ET.fromstring(xml_bytes)
    ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    urls = [el.text.strip() for el in root.findall("sm:url/sm:loc", ns) if el.text]
    if not urls:
        urls = [el.text.strip() for el in root.findall(".//loc") if el.text]
    return urls


def submit_indexnow(site_url: str, key: str, urls: list[str]) -> dict[str, dict[str, object]]:
    host = urllib.request.urlparse(site_url).netloc
    key_location = f"{site_url.rstrip('/')}/{key}.txt"
    payload = json.dumps(
        {
            "host": host,
            "key": key,
            "keyLocation": key_location,
            "urlList": urls,
        }
    ).encode("utf-8")

    results: dict[str, dict[str, object]] = {}
    for endpoint in INDEXNOW_ENDPOINTS:
        req = urllib.request.Request(
            endpoint,
            data=payload,
            method="POST",
            headers={
                "Content-Type": "application/json; charset=utf-8",
                "User-Agent": "OpenOCR-IndexNow/1.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                results[endpoint] = {
                    "ok": 200 <= resp.status < 300,
                    "status": resp.status,
                    "body": resp.read().decode(errors="replace")[:200],
                }
        except urllib.error.HTTPError as exc:
            results[endpoint] = {
                "ok": False,
                "status": exc.code,
                "body": exc.read().decode(errors="replace")[:200],
            }
        except Exception as exc:
            results[endpoint] = {"ok": False, "status": None, "body": repr(exc)}
    return results


def main() -> int:
    parser = argparse.ArgumentParser(description="Submit OpenOCR sitemap URLs via IndexNow.")
    parser.add_argument(
        "--site-url",
        default=os.environ.get("NEXT_PUBLIC_SITE_URL", "https://openocr.pro").rstrip("/"),
    )
    args = parser.parse_args()

    key = os.environ.get("INDEXNOW_KEY", "").strip()
    if not key:
        print("INDEXNOW_KEY is not set in .env", file=sys.stderr)
        return 1

    sitemap_url = f"{args.site_url}/sitemap.xml"
    urls = fetch_sitemap_urls(sitemap_url)
    if not urls:
        print(f"No URLs found in {sitemap_url}", file=sys.stderr)
        return 1

    results = submit_indexnow(args.site_url, key, urls)
    print(json.dumps({"site_url": args.site_url, "submitted_urls": urls, "results": results}, indent=2))
    return 0 if any(r.get("ok") for r in results.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
