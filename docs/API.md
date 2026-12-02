# EnterpriseIQ REST API Reference

Base URL: `/api`

All authenticated routes require an `Authorization: Bearer <access_token>` header (EnterpriseIQ JWT or Firebase ID Token). Responses follow strict JSON contracts and include `X-Request-Id` and rate-limit headers.

---

## Health & System

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Returns service liveness, model configuration, and vector capabilities. |
| `GET` | `/api/system/architecture` | Public | Returns platform architecture metadata, 14-table schema plan, and RBAC matrix. |

---

## Authentication & RBAC (`/api/auth`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | Register a user and create/join an organization. Returns user, role, permissions, and JWT token pair. |
| `POST` | `/api/auth/login` | Public | Authenticate with email/password and receive access + refresh tokens. |
| `POST` | `/api/auth/firebase` | Firebase ID Token | Upsert/link Google SSO account to an organization workspace. |
| `POST` | `/api/auth/refresh` | Public | Rotate refresh token and issue a fresh JWT pair (with replay revocation). |
| `POST` | `/api/auth/logout` | Bearer | Revoke active refresh token hash and audit logout. |
| `POST` | `/api/auth/forgot-password` | Public | Request a single-use password reset token. |
| `POST` | `/api/auth/reset-password` | Public | Reset password with a valid reset token. |
| `GET` | `/api/auth/me` | Bearer | Fetch authenticated user profile, organization, role, and permissions. |
| `PUT` | `/api/auth/me` | Bearer | Update user profile (`fullName`, `department`, `jobTitle`). |
| `POST` | `/api/auth/change-password` | Bearer | Update account password. |
| `GET` | `/api/auth/roles` | Bearer | List all 4 canonical RBAC roles and their permission sets. |
| `GET` | `/api/auth/organization/members` | Admin | List members in the caller's organization. |
| `PATCH` | `/api/auth/organization/members/:userId/role` | Admin | Update a member's canonical role within the same organization. |

---

## Knowledge Bases (`/api/knowledge-bases`)

| Method | Endpoint | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/knowledge-bases` | `knowledge_bases:read` | List knowledge bases accessible to the caller's role in their organization. |
| `POST` | `/api/knowledge-bases` | `knowledge_bases:create` | Create a knowledge base with visibility, allowed roles, tags, and default chunking strategy. |
| `PUT` | `/api/knowledge-bases/:id` | `knowledge_bases:update` | Update knowledge base metadata, access roles, or chunking configuration. |
| `DELETE` | `/api/knowledge-bases/:id` | `knowledge_bases:delete` | Delete knowledge base and cascade-remove associated documents and vectors. |

---

## Documents & Ingestion (`/api/documents`)

| Method | Endpoint | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/documents` | `documents:read` | List authorized documents with optional `knowledgeBaseId`, `category`, `status`, and `search` filters. |
| `GET` | `/api/documents/:id` | `documents:read` | Retrieve full document detail including extracted text, version history, and indexed chunks. |
| `POST` | `/api/documents/upload` | `documents:create` | Multipart upload (`files`, `knowledgeBaseId`, optional `category`, `tags`, `allowedRoles`, `chunkingStrategy`). Parses, deduplicates, chunks, embeds, and indexes into `pgvector`. |
| `POST` | `/api/documents/:id/reindex` | `documents:update` | Re-chunk and re-embed an existing document using a chosen strategy; increments document version. |
| `DELETE` | `/api/documents/:id` | `documents:delete` | Delete document record, versions, and all `document_chunks` embeddings. |

---

## Conversational RAG & Multi-Document Intelligence (`/api/chat`, `/api/conversations`)

| Method | Endpoint | Permission | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/chat` | `chat:query` | Execute permission-scoped hybrid RAG Q&A. Supports JSON (`stream: false`) or Server-Sent Events (`stream: true`) emitting `metadata`, `delta`, and `done` events. |
| `POST` | `/api/chat/multi-doc` | `chat:query` | Run multi-document operations (`summarize`, `cross_doc_qa`, `compare_documents`, `compare_policies`, `extract_info`, `meeting_summary`, `technical_search`, `structured_report`). |
| `POST` | `/api/chat/feedback` | `chat:query` | Record `positive` or `negative` feedback on an assistant message. |
| `GET` | `/api/conversations` | `chat:query` | List caller's saved conversation threads. |
| `GET` | `/api/conversations/:id` | `chat:query` | Load conversation messages, citations, and feedback state. |
| `PATCH` | `/api/conversations/:id` | `chat:query` | Rename a conversation thread. |
| `DELETE` | `/api/conversations/:id` | `chat:query` | Delete a conversation and its messages. |

---

## Analytics, Admin & Evaluation

| Method | Endpoint | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/analytics/overview` | `analytics:read` | Live KPIs, document processing breakdown, most-used KBs, top cited documents, and recent queries. |
| `GET` | `/api/analytics/usage` | `analytics:read` | Daily time series of queries, uploads, fallbacks, latency, and tokens. |
| `GET` | `/api/analytics/performance` | `analytics:read` | Grounding rate, retrieval vs. total latency, token accounting, and evaluation averages. |
| `GET` | `/api/admin/audit-logs` | `audit:read` | Chronological security and governance audit trail for the organization. |
| `GET` | `/api/admin/ai-config` | `organization:manage` | Fetch organizational RAG defaults. |
| `PUT` | `/api/admin/ai-config` | `organization:manage` | Update default search mode, chunking strategy, Top-K, reranking, and compression toggles. |
| `POST` | `/api/evaluation/generate-dataset` | `analytics:read` | Generate grounded Q&A benchmark cases from indexed organizational documents. |
| `POST` | `/api/evaluation/run` | `analytics:read` | Run multi-strategy RAG evaluation comparing Vector, Hybrid, and Hybrid + Rerank pipelines. |
