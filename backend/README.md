# BriefReady Backend

FastAPI backend for BriefReady providing authenticated Supabase PostgREST persistence, configurable Qwen3-4B + LoRA inference hosting, grounded requirements analysis, clarification workflows, and project brief generation.

## Setup

From the repository root in PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
Copy-Item backend\.env.example backend\.env
```

Fill in `backend/.env` (keep this file local and never commit secrets), then start the API server:

```powershell
Set-Location backend
..\.venv\Scripts\python.exe -m uvicorn main:app --env-file .env --host 127.0.0.1 --port 8765
```

Interactive OpenAPI documentation is available at `http://127.0.0.1:8765/docs` (raw schema at `/openapi.json`).

## Environment Variables

All configuration variables are documented in [`.env.example`](.env.example):

| Variable | Default | Description |
| --- | --- | --- |
| `SUPABASE_URL` | — | HTTPS Supabase project URL (no path/query/fragment). |
| `SUPABASE_PUBLISHABLE_KEY` | — | Supabase publishable key (`sb_publishable_...`). |
| `FRONTEND_ORIGINS` | `http://localhost:5173` | Comma-separated CORS allowed origins. |
| `AI_INFERENCE_MODE` | `disabled` | `disabled`, `mock`, `local`, or `remote` (`.env.example` sets `mock` for offline local testing). |
| `QWEN_BASE_MODEL` | `Qwen/Qwen3-4B-Instruct-2507` | Base model identifier. |
| `QWEN_LORA_ADAPTER` | `AaravKr002/briefready-qwen3-lora` | Hugging Face LoRA adapter identifier; also used as default remote `model` when `AI_REMOTE_MODEL` is blank. |
| `QWEN_LORA_ADAPTER_PATH` | `""` | Local LoRA adapter path (reserved for `local` mode). |
| `AI_REMOTE_URL` | `""` | HTTP/HTTPS OpenAI-compatible inference endpoint for `remote` mode (supports base URL, `/v1`, `/v1/chat/completions`, or `/generate`). Do **not** use a `huggingface.co` model repo webpage URL. |
| `AI_REMOTE_API_KEY` | `""` | Optional Bearer API key sent as `Authorization: Bearer <key>` to `AI_REMOTE_URL`. |
| `AI_REMOTE_MODEL` | `""` | Optional served model/adapter ID override for remote inference (defaults to `QWEN_LORA_ADAPTER`, then `QWEN_BASE_MODEL`). |
| `AI_DEVICE` | `auto` | Target device for local inference. |
| `AI_DTYPE` | `auto` | Tensor dtype for local inference. |
| `AI_LOAD_IN_4BIT` | `false` | Enable 4-bit quantization for local inference. |
| `AI_LOCAL_FILES_ONLY` | `false` | Restrict local mode to cached model files. |
| `AI_MAX_NEW_TOKENS` | `1536` | Maximum generated tokens (`>= 64`). |
| `AI_TEMPERATURE` | `0.2` | Sampling temperature (`>= 0.0`). |
| `AI_TIMEOUT_SECONDS` | `60` | Remote inference HTTP timeout (`>= 1.0`). |
| `AI_CONCURRENCY_LIMIT` | `1` | Max concurrent inference requests (`>= 1`). |
| `AI_FALLBACK_TO_MOCK` | `true` | Fall back deterministically to mock output on AI error, timeout, or invalid output. |

## Qwen3 + LoRA Remote Inference Contract

When `AI_INFERENCE_MODE=remote`, `RemoteQwenEngine` connects to a live OpenAI-compatible inference server hosting `Qwen/Qwen3-4B-Instruct-2507` with the `AaravKr002/briefready-qwen3-lora` LoRA adapter (for example, vLLM with `--enable-lora --lora-modules briefready-qwen3-lora=AaravKr002/briefready-qwen3-lora`, TGI, or a Colab/GPU worker exposing `/v1/chat/completions`).

> Note: `https://huggingface.co/AaravKr002/briefready-qwen3-lora` is a model repository webpage, not an inference endpoint. `Settings.from_env()` rejects `huggingface.co` / `www.huggingface.co` URLs for `AI_REMOTE_URL`.

### Outbound Request (`POST <AI_REMOTE_URL>/v1/chat/completions`)

```json
{
  "model": "briefready-qwen3-lora",
  "messages": [
    {
      "role": "system",
      "content": "You extract project requirements from a client request for a service provider. Respond ONLY with valid JSON matching: ..."
    },
    {
      "role": "user",
      "content": "Project title: Clinic Portal\n\nOriginal request:\nBuild a booking portal with email login..."
    }
  ],
  "max_tokens": 1536,
  "temperature": 0.2
}
```

### Expected Upstream Response

`RemoteQwenEngine` reads `choices[0].message.content` (string or OpenAI text-part list), `choices[0].text`, or top-level `generated_text` / `response` / `output` / `text`. `AIWorkflowService` strips Qwen `<think>...</think>` reasoning blocks and outer Markdown fences, accepts either the canonical backend JSON schema (`items[].{description, status, source_quote}`) or the trained LoRA JSON schema (`items[].{category, topic, note, quote}`), and verifies every `confirmed`/`unclear` `source_quote` as an exact substring of `original_request` (downgrading ungrounded items to `status: "missing", source_quote: null`).

## Deploying on Render

1. Create a Render **Web Service** connected to this repository with:
   * **Root Directory**: `backend`
   * **Build Command**: `pip install -r requirements.txt`
   * **Start Command**: `uvicorn main:app --host 0.0.0.0 --port $PORT`
   * **Health Check Path**: `/health` (use `/ready` once `AI_REMOTE_URL` is configured if you want readiness gated on the remote inference server)
2. Set the required environment variables in the Render dashboard (never commit secrets):
   * `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `FRONTEND_ORIGINS`
   * `AI_INFERENCE_MODE=mock` (until the GPU inference server is live) or `AI_INFERENCE_MODE=remote`
   * `QWEN_BASE_MODEL=Qwen/Qwen3-4B-Instruct-2507`
   * `QWEN_LORA_ADAPTER=AaravKr002/briefready-qwen3-lora`
   * `AI_REMOTE_URL=<your live OpenAI-compatible server URL, e.g. https://your-gpu-host/v1>`
   * `AI_REMOTE_API_KEY=<secret token expected by your inference server>`
   * `AI_REMOTE_MODEL=<served model/adapter name, e.g. briefready-qwen3-lora>`
   * `AI_FALLBACK_TO_MOCK=true` (recommended so temporary GPU downtime falls back safely)

## API Endpoints

All `/projects*` endpoints require `Authorization: Bearer <supabase_access_token>` and enforce Supabase Row-Level Security (`owner_id = auth.uid()`). Missing or unowned projects return `404`.

### Health & Persistence

* `GET /health` — Process liveness check.
* `GET /ready` — Checks Supabase client initialization and configured LLM readiness (`503` if `local`/`remote` is not ready; `200` for `disabled` or ready engines).
* `GET /projects?offset=0` — List authenticated user's projects.
* `POST /projects` — Create a project (`title`, `original_request`).
* `GET /projects/{project_id}` — Fetch project details, ordered `requirements`, and saved `project_briefs`.
* `PUT /projects/{project_id}/requirements` — Atomically replace project requirements via `rpc/replace_project_requirements`.
* `PUT /projects/{project_id}/brief` — Upsert `project_briefs` (`body`, `checklist`).

### AI Workflow Endpoints

All AI workflow write operations default to `persist: false` (preview mode). Pass `"persist": true` to write results to Supabase. Every `confirmed` or `unclear` finding is verified as an exact substring of `original_request`; ungrounded findings are downgraded to `status: "missing"` with `source_quote: null` to preserve Supabase constraints.

#### 1. `POST /projects/{project_id}/analyze`

Request:
```json
{
  "persist": false,
  "include_clarifications": true
}
```

Response (`200`):
```json
{
  "project_id": "11111111-1111-1111-1111-111111111111",
  "items": [
    {
      "description": "Booking portal with email login",
      "status": "confirmed",
      "source_quote": "booking portal with email login"
    },
    {
      "description": "Scope boundaries, target timeline, and acceptance criteria",
      "status": "missing",
      "source_quote": null
    }
  ],
  "clarification_questions": [
    {
      "id": "q1",
      "question": "Please provide the missing details for: Scope boundaries, target timeline, and acceptance criteria",
      "target": "Scope boundaries, target timeline, and acceptance criteria",
      "status": "missing"
    }
  ],
  "provider_used": "mock_fallback",
  "fallback_reason": "AI inference is disabled",
  "persisted": false
}
```

#### 2. `POST /projects/{project_id}/clarifications/questions`

Request (`items` optional; defaults to stored project requirements):
```json
{
  "items": null
}
```

Response (`200`):
```json
{
  "project_id": "11111111-1111-1111-1111-111111111111",
  "questions": [
    {
      "id": "q1",
      "question": "Which notification channels are required?",
      "target": "SMS reminders",
      "status": "unclear"
    }
  ],
  "provider_used": "ai",
  "fallback_reason": null
}
```

#### 3. `POST /projects/{project_id}/clarifications/resolve`

Request (`answers` required; empty `answer` leaves the item unresolved without inventing facts):
```json
{
  "answers": [
    {
      "question_id": "q1",
      "question": "Which notification channels are required?",
      "answer": "Email confirmations only"
    }
  ],
  "persist": false
}
```

Response (`200`):
```json
{
  "project_id": "11111111-1111-1111-1111-111111111111",
  "items": [
    {
      "description": "Notification support (Clarified: Email confirmations only)",
      "status": "confirmed",
      "source_quote": "Maybe add notifications."
    }
  ],
  "clarification_notes": [
    "Which notification channels are required? -> Email confirmations only"
  ],
  "provider_used": "mock_fallback",
  "fallback_reason": "AI inference is disabled",
  "persisted": false
}
```

#### 4. `POST /projects/{project_id}/brief/generate`

Request:
```json
{
  "clarification_notes": ["Email confirmations only"],
  "clarifications": [],
  "persist": true
}
```

Response (`200`):
```json
{
  "project_id": "11111111-1111-1111-1111-111111111111",
  "brief": {
    "body": "# Clinic Portal\n\n## Request Summary\n...",
    "checklist": [
      {
        "text": "Booking portal with email login",
        "checked": false
      }
    ]
  },
  "provider_used": "ai",
  "fallback_reason": null,
  "persisted": true
}
```

### Error Responses (Fallback Disabled)

When `AI_FALLBACK_TO_MOCK=false`, AI failures return sanitized structured details matching `AIErrorResponse`:
* `503` (`ai_disabled` / `ai_unavailable`)
* `504` (`ai_timeout`)
* `502` (`ai_invalid_output` / `ai_validation_failed`)

## Running Tests

From `backend/`:

```powershell
..\.venv\Scripts\python.exe -m pytest -v
```

Syntax check across all backend Python files:

```powershell
..\.venv\Scripts\python.exe -m compileall -q app main.py tests
```

### Opt-In Live Supabase Integration Test

Live tests in [`tests/test_live_supabase_integration.py`](tests/test_live_supabase_integration.py) are skipped by default so the standard test suite stays offline. To run them against a real Supabase project using two distinct confirmed user access tokens (set locally in your shell, never committed):

```powershell
Set-Location backend
$env:RUN_LIVE_SUPABASE_TESTS = "1"
$env:TEST_USER_A_TOKEN = "<owner-supabase-jwt>"
$env:TEST_USER_B_TOKEN = "<second-user-supabase-jwt>"
..\.venv\Scripts\python.exe -m pytest -m live -v
```

Optionally set `LIVE_API_BASE_URL=http://127.0.0.1:8765` to test against a running local Uvicorn server instead of the in-process FastAPI `TestClient`.
