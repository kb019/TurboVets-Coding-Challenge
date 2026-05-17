# TurboVets — AI-Powered Secure Task Management

A full-stack task management system built as an NX monorepo. It combines a **NestJS API** with JWT + RBAC auth, a **Angular 18 signals-based dashboard**, and a **RAG-powered AI chat assistant** backed by OpenAI and ChromaDB.

---

## Table of Contents

1. [Quick Start](#quick-start)
2. [Architecture Overview](#architecture-overview)
3. [AI Architecture](#ai-architecture)
4. [Vector Store Schema](#vector-store-schema)
5. [RBAC in the AI Layer](#rbac-in-the-ai-layer)
6. [Prompt Engineering](#prompt-engineering)
7. [Advanced AI Features](#advanced-ai-features)
8. [AI Trade-offs & Limitations](#ai-trade-offs--limitations)
9. [Base Challenge Coverage](#base-challenge-coverage)
10. [Running Tests](#running-tests)

---

## Quick Start

**Prerequisites:** Node 20+, Python 3.9+ (for ChromaDB), an OpenAI API key.

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp apps/api/.env.example apps/api/.env
# Edit apps/api/.env — set OPENAI_API_KEY, JWT_SECRET

# 3. Start ChromaDB (choose one)
npm run chroma:start          # via Python pip install
npm run chroma:docker:start   # via Docker

# 4. Start API (port 3000)
npm run api:start

# 5. Start Dashboard (port 4200)
npm run dashboard:start
```

The API seeds a default owner account on first run. Check the API console output for credentials.

### Environment variables

| Variable | Default | Description |
|---|---|---|
| `JWT_SECRET` | — | Required. Secret used to sign JWTs. |
| `OPENAI_API_KEY` | — | Required for AI features. Falls back to local mode if absent. |
| `OPENAI_MODEL` | `gpt-5.5` | Chat completion model. |
| `OPENAI_EMBEDDING_MODEL` | `text-embedding-3-small` | Embedding model. |
| `OPENAI_EMBEDDING_DIMENSIONS` | _(model default)_ | Optional dimension override. |
| `CHROMA_URL` | `http://localhost:8000` | ChromaDB base URL. |
| `CHROMA_COLLECTION_NAME` | `tasks_openai_v1` | ChromaDB collection name. |

---

## Architecture Overview

```
┌──────────────────────────────────────────────────────────────────┐
│  NX Monorepo                                                     │
│                                                                  │
│  libs/data      — shared DTOs, enums (Role, TaskStatus, …)      │
│  libs/auth      — roleInherits(), hasPermission() helpers        │
│                                                                  │
│  apps/api       — NestJS 10, SQLite (TypeORM), JWT, RBAC        │
│    ├── auth          JWT strategy + guards                       │
│    ├── rbac          RbacGuard + decorators (@Roles, @Permissions)│
│    ├── tasks         CRUD + duplicate detection                  │
│    ├── users         User management (Admin+)                    │
│    ├── organizations Hierarchy (parent/child orgs)               │
│    ├── audit-log     Immutable action log                        │
│    ├── openai        OpenAI Responses API + Embeddings client    │
│    ├── ai-search     ChromaDB + local fallback search            │
│    └── chat          RAG chat, SSE streaming, tool execution     │
│                                                                  │
│  apps/dashboard — Angular 18, standalone components, signals     │
│    ├── core/         HTTP services (tasks, chat, users, orgs)    │
│    └── pages/        dashboard-page (board, chat panel, modals)  │
└──────────────────────────────────────────────────────────────────┘
```

---

## AI Architecture

### RAG Pipeline — End to End

```
User message (natural language)
        │
        ▼
┌───────────────────┐
│  ChatController   │  POST /chat/stream  (SSE)
│  JWT + RbacGuard  │
└────────┬──────────┘
         │ authenticated user
         ▼
┌───────────────────────────────────────────────────────────────┐
│  ChatService.streamAsk()                                      │
│                                                               │
│  1. Save user message to chat_messages table                  │
│  2. Load last 10 conversation turns (multi-turn context)      │
│  3. Detect intent (regex fallback)                            │
│  4. Load accessible tasks for this user (RBAC-scoped)        │
│                                                               │
│  ┌─── OpenAI tool-calling loop (max 3 steps) ──────────────┐  │
│  │                                                          │  │
│  │  POST /v1/responses  ←── system prompt + conversation   │  │
│  │         │                                                │  │
│  │         ▼  tool_call in output?                         │  │
│  │    ┌─────────────────────────────────────────────────┐  │  │
│  │    │  search_tasks    → AiSearchService              │  │  │
│  │    │  create_task     → TasksService.create()        │  │  │
│  │    │  update_task     → TasksService.update()        │  │  │
│  │    │  prepare_delete_task → PendingChatAction table  │  │  │
│  │    └─────────────────────────────────────────────────┘  │  │
│  │         │  tool result injected back into input          │  │
│  │         └──────────────────────────────────────────────┘  │
│  │                                                            │
│  │  No tool call → final text response                       │
│  └────────────────────────────────────────────────────────┘  │
│                                                               │
│  5. Strip leaked <tool_call> XML from output_text             │
│  6. Save assistant message (with sources, draftTask, …)       │
│  7. Emit word-by-word SSE deltas to Angular client            │
└───────────────────────────────────────────────────────────────┘
        │
        ▼
Angular SSE consumer → renders tokens live in chat bubble
```

**Fallback path (no OpenAI key):** regex-based `detectIntent()` → local handlers (`handleCreateTask`, `handleQuery`, etc.) → local ChromaDB / token-weight cosine search.

---

### How Embeddings Are Generated and Indexed

Every task is converted into a structured text document before embedding:

```
[Title] Review the authentication module
[Description] Audit the JWT strategy and expiry handling
[Category] Engineering
[Status] TODO
[Created] 2025-05-14T10:00:00.000Z
[Assignee] Jane Smith (ADMIN)
```

**OpenAI path** (`text-embedding-3-small`):
- Input document sent to `POST /v1/embeddings`
- Returns a dense float vector (default 1536 dims, configurable via `OPENAI_EMBEDDING_DIMENSIONS`)
- Vector stored in SQLite `task_embeddings.embedding` (JSON column) and upserted into ChromaDB

**Local fallback path** (no OpenAI key):
- Token-frequency vector: tokenise → count → normalize to unit length
- Fixed 256-dimensional sparse hash vector
- Similarity computed via dot product (equivalent to cosine on unit vectors)

**Index lifecycle:**
- `AiSearchService.onModuleInit()` — indexes all existing tasks on API boot
- `TasksService.create()` → `aiSearchService.indexTask()` — new tasks indexed immediately
- `TasksService.remove()` → `aiSearchService.removeTask()` — deletes entry from both SQLite and ChromaDB

---

## Vector Store Schema

### SQLite — `task_embeddings` table

| Column | Type | Description |
|---|---|---|
| `taskId` | `varchar` PK | FK to `tasks.id` |
| `organizationId` | `varchar` | Organization that owns the task |
| `ownerId` | `varchar` | User who created the task |
| `content` | `text` | Structured document string used to generate the embedding |
| `embedding` | `simple-json` (float[]) | Dense embedding vector (OpenAI) or 256-dim sparse vector (local) |
| `tokenWeights` | `simple-json` (Record<string, number>) | Token-frequency map for local cosine fallback |
| `updatedAt` | `datetime` | Auto-updated timestamp |

### ChromaDB collection — `tasks_openai_v1`

| Field | Description |
|---|---|
| `id` | Task UUID (same as `taskId`) |
| `embedding` | Dense float vector from `text-embedding-3-small` |
| `document` | Same structured text as `task_embeddings.content` |
| `metadata.organizationId` | Used to filter results to authorized orgs |
| `metadata.ownerId` | Task creator UUID |
| `metadata.status` | `TODO` / `IN_PROGRESS` / `DONE` |
| `metadata.category` | Task category string |
| `metadata.title` | Task title (for debugging / Chroma UI) |

### Similarity metric

Both paths use **cosine similarity**:
- ChromaDB: L2 distance returned by `collection.query()`, converted via `similarity = 1 / (1 + distance)`
- Local: direct cosine from dot product of unit-length vectors
- **Deduplication threshold:** `0.52` — tasks scoring ≥ 52% similarity to a new draft are surfaced as candidates
- **Search top-K:** default 5, configurable per call (1–10) via `search_tasks` tool argument

---

## RBAC in the AI Layer

### Retrieval scoping

The model only ever sees tasks the authenticated user is allowed to access. Retrieval is scoped **before** the embedding search runs:

```typescript
// ChatService.streamAsk()
let tasks = await this.tasksService.getAccessibleTaskDtos(user);
// → TasksService.listAccessible() filters by org hierarchy:
//   Owner/Admin: own org + all descendant orgs
//   Viewer:      own org only
```

The `search_tasks` tool receives this pre-filtered task list. The model cannot retrieve tasks outside this set regardless of what query it crafts.

### Mutation permission checks

Each tool that mutates data re-validates RBAC server-side:

| Tool | Permission check |
|---|---|
| `create_task` | `TasksService.create()` → asserts org access; Viewer role throws `ForbiddenException` |
| `update_task` | `TasksService.update()` → asserts org access + task ownership or Admin/Owner role |
| `prepare_delete_task` | `TasksService.findTaskForChat()` scoped to user; enqueues confirmation action only |
| Confirmed delete | `TasksService.remove()` → asserts ownership / Admin role before executing |

The prompt also contains an explicit instruction — _"Never claim access to tasks outside tool results"_ — as a **soft guardrail** at the model layer, complementing the hard API-level checks.

### Delete confirmation gate

Deletes are **never executed directly** by the model:

```
Model calls prepare_delete_task
  → API saves PendingChatAction (userId, taskId, action='delete_task')
  → Model response shown with "Confirm delete" button
  → User clicks button → POST /chat/confirm/:id
  → API re-validates ownership, then executes delete
```

This prevents accidental or prompt-injected deletions.

---

## Prompt Engineering

### Active prompt — v1

Location: `prompts/v1-system-prompt.md`

```
You are a secure task management assistant.
Use only the provided tools and their outputs for task facts.
For task-specific questions, call search_tasks before answering.
When answering with task facts, cite task ids directly in the response.
Never claim access to tasks outside tool results.
Use create_task, update_task, and prepare_delete_task when the user asks to mutate tasks.
Never delete a task directly. Always use prepare_delete_task so the application can require confirmation.
When creating or updating a task with an assignee, pass the person's name as assigneeName.
The current user is {firstName} {lastName} ({role}) in organization {organizationId}.
[Team members: {firstName lastName (id: uuid, role: ROLE)}; ...]
Keep responses concise and practical.
```

**Key design choices:**

| Instruction | Why |
|---|---|
| "Use only provided tools" | Forces RAG grounding; eliminates hallucinated task data from parametric memory |
| "call search_tasks before answering" | Ensures every factual response is evidence-backed |
| "Never claim access outside tool results" | Prompt-layer RBAC boundary (defense in depth) |
| "Always use prepare_delete_task" | Two-step confirmation prevents irreversible side effects |
| User identity + team list injected at runtime | Enables name-based assignee resolution without embedding user data into the model weights |
| "Keep responses concise" | Reduces output tokens → lower cost and faster SSE delivery |

### Tool schemas — strict mode

All tools use OpenAI strict mode (`strict: true`). This requires every property to appear in `required`. Optional fields use nullable types:

```typescript
const nullable = (schema) => ({ anyOf: [schema, { type: 'null' }] });

// Example: create_task
{
  required: ['title', 'description', 'category', 'status', 'assigneeName'],
  properties: {
    title:        { type: 'string' },
    description:  nullable({ type: 'string' }),
    category:     nullable({ type: 'string' }),
    status:       nullable({ type: 'string' }),
    assigneeName: nullable({ type: 'string' }),
  }
}
```

### Versioning strategy

Prompts are versioned as `prompts/vN-system-prompt.md`. Each file documents the prompt text, design rationale, and the date it was introduced. The active version is wired in `ChatService.buildOpenAiInstructions()`. When a material change is needed:

1. Copy the current file to `prompts/vN-system-prompt.md` (increment N)
2. Edit the new file and update the `buildOpenAiInstructions()` return value
3. Commit with message: `chore(prompts): bump system prompt to vN — <reason>`

---

## Advanced AI Features

### A. Intent Detection & Conversational Task CRUD

The `detectIntent()` method maps natural language to one of five intents using regex patterns:

| Pattern | Intent |
|---|---|
| `create\|add\|new task\|remind me to` | `create_task` |
| `delete\|remove\|drop` | `delete_task` |
| `update\|move\|mark\|set\|change\|rename` | `update_task` |
| `summary\|summarize\|standup\|progress` | `status_report` |
| `?\|show\|what\|which\|list\|find\|search` | `query` |

When OpenAI is configured the intent is also reinforced via tool selection — the model picks the right tool autonomously. The regex intent serves as a routing hint and fallback.

**Test it:** Open AI chat → type _"Create a task to review the auth module"_ → task appears on the board immediately after the AI responds.

### B. Semantic Task Deduplication

Before any task is persisted, the embedding of the draft is compared against all accessible tasks:

```
draft text → embed → cosine similarity vs. all task embeddings
                        ↓
similarity ≥ 0.52   → return as duplicate candidates (HTTP 409)
similarity < 0.52   → create the task normally
```

In the chat flow, duplicate candidates are rendered as cards with "Merge" and "Create anyway" buttons. Buttons are disabled after one is selected (preventing double-submission). In the modal flow, the same 409 response surfaces a merge UI inline.

**Test it:** Create a task "Review authentication". Then in the AI chat ask _"Create a task to audit the auth system"_ — the deduplication card should appear.

### C. Streaming Responses with Visible Token Rendering

The `/chat/stream` endpoint returns Server-Sent Events. The API runs the tool-calling loop synchronously (to maintain structured output), then emits the final assistant text **word-by-word** via `observer.next({ type: 'delta', text: word + ' ' })`.

The Angular client appends each delta to the streaming message signal:

```typescript
if (event.type === 'delta') {
  this.chatMessages.update(msgs =>
    msgs.map(m => m.id === streamingId ? { ...m, content: m.content + event.text } : m)
  );
}
```

A blinking cursor (`|`) is rendered after the last character while `chatStreaming()` is true. The composer is disabled with a spinner during the entire request lifecycle.

### D. Multi-Turn Conversation Memory

The last 10 messages for the authenticated user are loaded from `chat_messages` and passed as `input` to the OpenAI Responses API. This allows the model to reference prior context — e.g. "mark that as done" after previously mentioning a task name.

An `expandMessageWithMemory()` helper also injects recent message content when the user's message contains pronouns (_"that", "it", "them"_), improving local-fallback search recall.

---

## AI Trade-offs & Limitations

### Known failure modes

| Failure | Condition | Mitigation |
|---|---|---|
| Hallucinated task facts | Model answers without calling `search_tasks` | Prompt instruction + observed tool forcing; strict-mode tools make non-tool responses less likely |
| Wrong task matched | Two tasks with similar titles | `search_tasks` returns top-K with similarity scores; user can view source links and correct |
| Assignee not resolved | Name in model output doesn't match any user (typo, nick-name) | `resolveAssigneeName()` tries full name → first name → last name; returns `null` (unassigned) if no match |
| Tool call XML leaking into chat | OpenAI echoes `<tool_call>` XML in `output_text` | `stripToolCallXml()` regex strips it from all response paths |
| Stale embeddings | Task updated after indexing | `indexTask()` uses `upsert`; re-indexes on every update operation |
| ChromaDB down | Network error connecting to Chroma | Graceful fallback to local SQLite cosine search with a single logged warning |
| Max tool steps exceeded | > 3 tool calls needed | Buffered streaming fallback — model synthesises response from accumulated tool outputs |

### Latency considerations

| Stage | Typical latency | Mitigation |
|---|---|---|
| Embedding (OpenAI) | 150–300 ms | Cached in SQLite; only re-embedded on create/update |
| Tool-calling round-trip | 800–1500 ms per step | Max 3 steps; single-step search is the common case |
| Streaming synthesis | Starts at ~500 ms | SSE tokens render as they arrive; blinking cursor gives immediate feedback |
| Local embedding fallback | < 5 ms | Pure in-process math, no network call |
| ChromaDB query | 10–50 ms | Co-located process; falls back to SQLite if unreachable |

Total perceived latency for a typical "Create task X" request: **1–3 seconds** end-to-end.

### Cost estimation at scale

Assumptions: 100 active users, 50 chat messages/user/day, 10 tasks created/day total.

| Operation | Model | Tokens/call | Calls/day | Cost/day (est.) |
|---|---|---|---|---|
| Search + synthesis | gpt-4o | ~1 200 in + 200 out | 5 000 | ~$3.50 |
| Task embedding (create/update) | text-embedding-3-small | ~60 | 10 | < $0.01 |
| Query embedding (search) | text-embedding-3-small | ~20 | 5 000 | ~$0.15 |
| **Daily total** | | | | **~$3.65** |
| **Monthly total** | | | | **~$110** |

Cost levers:
- Switch embedding model to `text-embedding-3-small` with `dimensions=256` — ~80% cheaper per call
- Cap `max_output_tokens` at 400 (currently 700) for routine queries
- Cache embeddings aggressively (current behaviour — only re-embed on mutation)

---

## Base Challenge Coverage

### JWT Authentication

- `POST /auth/login` returns a signed JWT (HS256, configurable expiry)
- `JwtAuthGuard` validates the token on every protected route
- `CurrentUser()` decorator extracts the authenticated user from `request.user`

### RBAC

Three roles with strict hierarchy: `OWNER > ADMIN > VIEWER`

| Permission | VIEWER | ADMIN | OWNER |
|---|---|---|---|
| Read tasks | ✓ | ✓ | ✓ |
| Create tasks | ✗ | ✓ | ✓ |
| Update tasks | own only | ✓ | ✓ |
| Delete tasks | own only | ✓ | ✓ |
| Read audit logs | ✗ | ✓ | ✓ |
| Manage users | ✗ | ✓ | ✓ |
| Create Owner-role users | ✗ | ✗ | ✓ |

`RbacGuard` uses `roleInherits()` and `hasPermission()` from `libs/auth`. Guards are applied per-route via `@Roles()` and `@Permissions()` decorators.

### Organization Hierarchy

Organizations can have parent/child relationships. The `listAccessible()` scope rule:

- **Admin / Owner** — sees own org + all descendant orgs (downward visibility)
- **Viewer** — sees own org's parent org only (upward visibility, for context)

This mirrors Jira's project/organization access model.

### NX Monorepo

```
apps/api        NestJS backend
apps/dashboard  Angular 18 frontend
libs/auth       Shared RBAC logic
libs/data       Shared DTOs, enums, interfaces
```

Shared types eliminate `any` casts across the API ↔ frontend boundary. `@turbovets/data` is imported directly in both apps.

### Angular Dashboard

- Standalone components (no NgModule)
- Signal-based reactivity: `signal()`, `computed()`, `update()`
- Jira-like kanban board with drag-and-drop reordering
- Task create/edit modal with duplicate detection UI
- Real-time AI chat panel with SSE streaming, duplicate merge UI, confirm-delete flow
- Organization hierarchy tree with member roster
- Audit log with pagination and action filters
- Assignee management: assign-to-me, unassign, assignee dropdown in modal

---

## Running Tests

Unit and integration tests are configured via Jest with `@nx/jest`.

```bash
# API tests
npm run api:test

# Dashboard tests
npm run dashboard:test

# All tests
npm test
```

> Note: the test suites cover service and guard unit tests. E2E coverage for the AI pipeline requires a live OpenAI key and is excluded from CI by default.
