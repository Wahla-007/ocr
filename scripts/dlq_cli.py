#!/usr/bin/env python3
"""Operational CLI for inspecting and replaying OpenOCR Dead-Letter Queue jobs."""

import argparse
import asyncio
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
for p in (ROOT, ROOT / "apps" / "api", ROOT / "apps" / "worker", ROOT / "providers"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")

from worker.dlq import dlq_depth, list_dlq, replay_all_dlq, replay_dlq_job  # noqa: E402


async def _main() -> int:
    parser = argparse.ArgumentParser(description="OpenOCR DLQ management CLI")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_list = sub.add_parser("list", help="List dead-lettered jobs")
    p_list.add_argument("--limit", type=int, default=50)

    sub.add_parser("count", help="Print unresolved DLQ count")

    p_replay = sub.add_parser("replay", help="Replay a dead-lettered job or all jobs")
    p_replay.add_argument("--job-id", help="Specific job_id to replay")
    p_replay.add_argument("--all", action="store_true", help="Replay up to --limit jobs")
    p_replay.add_argument("--limit", type=int, default=25)

    args = parser.parse_args()
    if args.cmd == "count":
        print(await dlq_depth())
        return 0
    if args.cmd == "list":
        entries = await list_dlq(limit=args.limit)
        print(json.dumps([e.model_dump() for e in entries], indent=2))
        return 0
    if args.cmd == "replay":
        if args.job_id:
            ok = await replay_dlq_job(args.job_id)
            print(json.dumps({"replayed": [args.job_id] if ok else [], "ok": ok}))
            return 0 if ok else 1
        if args.all:
            replayed = await replay_all_dlq(limit=args.limit)
            print(json.dumps({"replayed": replayed, "count": len(replayed)}))
            return 0
        parser.error("Specify --job-id <id> or --all")
    return 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(_main()))
