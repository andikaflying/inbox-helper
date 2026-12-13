"""Inbox Helper API.

POST /api/process takes a candidate_messages.csv upload and streams one JSON event per
line (NDJSON), so the UI can fill in while Claude works.

Form fields:
  fresh = "true" to ignore saved results and call the AI again

The final "done" event carries total_seconds: the time from upload to the last result.
"""

import asyncio
import json
import os
import time

import anthropic
from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from .data import ROOT, load_knowledge_base, parse_messages_csv

# The API key and settings can live in the shell or in a .env file (project root or working_file/).
# Load them before importing assistant, which reads its settings at import time.
load_dotenv(ROOT / ".env")
load_dotenv(ROOT / "working_file" / ".env")

from . import assistant, cache  # noqa: E402

MAX_CONCURRENCY = int(os.getenv("MAX_CONCURRENCY", "5"))

app = FastAPI(title="Inbox Helper API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _line(event: dict) -> str:
    return json.dumps(event) + "\n"


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "model": assistant.MODEL,
        "effort": assistant.EFFORT,
        "mock": assistant.MOCK_AI,
        "api_key_configured": bool(os.getenv("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_AUTH_TOKEN")),
        "categories": assistant.CATEGORIES,
    }


@app.post("/api/process")
async def process(file: UploadFile = File(...), fresh: bool = Form(False)):
    started = time.perf_counter()
    try:
        messages = parse_messages_csv(await file.read())
    except (ValueError, UnicodeDecodeError) as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not messages:
        raise HTTPException(status_code=400, detail="The CSV has no messages.")

    # Reload on every upload so edits to the directive or data files apply without a restart.
    try:
        kb = load_knowledge_base()
    except FileNotFoundError as e:
        raise HTTPException(status_code=500, detail=f"Data file not found: {e.filename}")

    system = assistant.build_system_prompt(kb)
    client = anthropic.AsyncAnthropic()

    async def stream():
        yield _line({
            "type": "start", "total": len(messages), "model": assistant.MODEL,
            "effort": assistant.EFFORT, "mock": assistant.MOCK_AI,
            "messages": [assistant.base_fields(m) for m in messages],
        })

        # 1. Mock mode or saved results: answered right away, no API cost.
        pending = {}  # custom_id -> (message, params, cache key)
        for i, msg in enumerate(messages):
            base = assistant.base_fields(msg)
            if assistant.MOCK_AI:
                yield _line({"type": "result", "result": {**base, **assistant.mock_result(msg)}})
                continue
            params = assistant.build_params(kb, system, msg)
            key = cache.cache_key(params)
            saved = None if fresh else cache.get(key)
            if saved:
                yield _line({"type": "result", "result": {
                    **base, **saved, "source": "saved",
                    "original_cost_usd": saved.get("cost_usd", 0), "cost_usd": 0.0,
                }})
            else:
                pending[f"msg-{i}"] = (msg, params, key)

        def finish(cid: str, result: dict) -> str:
            msg, _, key = pending[cid]
            if "error" not in result:
                cache.put(key, result)
            return _line({"type": "result", "result": {**assistant.base_fields(msg), **result}})

        # 2. Everything else goes to the AI, a few at a time.
        if pending:
            semaphore = asyncio.Semaphore(MAX_CONCURRENCY)

            async def run(cid, params):
                async with semaphore:
                    return cid, await assistant.process_live(client, params)

            for task in asyncio.as_completed([run(cid, p) for cid, (_, p, _) in pending.items()]):
                cid, result = await task
                yield finish(cid, result)

        yield _line({
            "type": "done",
            "total_seconds": round(time.perf_counter() - started, 2),
            "ai_calls": len(pending),
        })

    return StreamingResponse(stream(), media_type="application/x-ndjson")
