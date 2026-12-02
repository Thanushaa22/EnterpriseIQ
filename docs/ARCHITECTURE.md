# EnterpriseIQ — System Architecture Blueprint (Phase 1)

## 1. Executive Summary

EnterpriseIQ is a multi-tenant enterprise knowledge management and Advanced Retrieval-Augmented Generation (RAG) platform. It centralizes organizational documentation into role-governed Knowledge Bases, indexes content into dense vector and lexical search structures, and delivers strictly grounded answers with verifiable document and page citations.

## 2. Runtime & Technology Choices

To guarantee a live, runnable full-stack application inside this preview environment (single Node.js 22 service on port 3000 with managed Cloud SQL PostgreSQL + server-side Gemini API), the backend is implemented in **TypeScript + Express** with the exact REST API contract, validation rigor, database normalization, and modular RAG pipeline specified for the platform:

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| **Frontend** | React 19, Vite 8, TypeScript, Tailwind CSS v4 | Fast SPA builds, strict typing, dual Light/Dark design system |
| **Client State & Routing** | React Router, TanStack React Query, Axios | Declarative routes, cache invalidation, typed API client with in-memory auth tokens |
| **Visualization & Motion** | Recharts, Motion, Lucide React | Real backend-driven analytics charts and subtle (<200ms) UI transitions |
| **Backend API** | Node.js 22, Express, TypeScript (ESM), Zod | Live port-3000 server with Vite middleware in dev and static serving in prod; Zod enforces strict request/response schemas |
| **Database & Vectors** | PostgreSQL (Cloud SQL) + `pgvector` + Drizzle ORM | Provisioned in Phase 2; relational integrity across 14 normalized tables plus dense vector similarity indexing |
| **AI & Embeddings** | `@google/genai` (server-side only) | `gemini-embedding-2` for chunk/query embeddings; `gemini-4-hydrogen` for streaming grounded synthesis |
| **Testing** | Vitest + Supertest | Fast TypeScript unit, API integration, permission isolation, and RAG evaluation suites |

## 3. End-to-End Data Flow

### A. Document Ingestion Flow (Phases 3–4)
1. **Authenticated Upload**: User uploads PDF, DOCX, PPTX, CSV, TXT, or Markdown to an authorized Knowledge Base (`POST /api/documents/upload`).
2. **Validation & Deduplication**: Server validates MIME type, magic bytes, file size limit (`MAX_UPLOAD_FILE_SIZE_MB`), and SHA-256 checksum to detect duplicates or create a new `document_versions` row.
3. **Extraction & OCR**: Format-specific parsers extract clean text while preserving page numbers and heading hierarchy; scanned PDFs invoke server-side multimodal OCR when needed.
4. **Chunking**: Configurable chunker (Fixed, Recursive Character, Semantic, or Structure-Aware) splits normalized text into parent/child chunks with page anchors.
5. **Embedding & Vector Persistence**: Server batches chunks through `gemini-embedding-2`, persists vectors into `document_chunks` (`pgvector`), and transitions status `uploaded -> processing -> indexed` (or `failed`).

### B. Permission-First RAG Query Flow (Phases 5–6)
1. **Identity & RBAC Gate**: Auth middleware resolves `user_id`, `organization_id`, and role (`super_admin`, `org_admin`, `manager`, `employee`).
2. **Pre-Retrieval Filtering**: Server computes the exact set of `knowledge_base_id`s and `document_id`s the caller is permitted to read **before** running any vector or keyword query. Unauthorized chunks never enter retrieval or the LLM prompt.
3. **Query Optimization**: Conversational history is condensed into a standalone query; optional multi-query expansion generates complementary search phrasings.
4. **Hybrid Search + Reranking**: Dense `pgvector` cosine search + lexical BM25 search are merged via Reciprocal Rank Fusion (RRF), then reranked and compressed to high-signal passages.
5. **Prompt-Injection Defense & Grounded Generation**: Retrieved chunks are wrapped in explicit untrusted-data delimiters. `gemini-4-hydrogen` streams an SSE response citing exact `[Doc Title, p. X]` references, highlighting conflicts between documents, or explicitly stating when accessible documents do not contain the answer.
6. **Observability**: Latency, token usage, retrieved chunk IDs, and citations are persisted to `messages`, `citations`, and `usage_analytics`.

## 4. Security Architecture

- **Tenant & Document Isolation**: Every database query filters by `organization_id` and pre-computed RBAC permissions.
- **Prompt Injection Defense**: Retrieved text is strictly sandboxed as untrusted evidence, never concatenated into system instructions.
- **Zero Client Secrets**: `GEMINI_API_KEY` and database credentials live strictly in server-side `process.env`.
- **In-Memory Session Tokens**: Client Axios interceptors hold access tokens in memory only (never `localStorage`/`sessionStorage`).
- **Hardened HTTP Surface**: Sliding-window rate limiting, 1MB JSON payload cap, request correlation IDs, sanitized error responses, and iframe-safe security headers.

## 5. Planned 14-Table PostgreSQL Schema (Phase 2)

- **Tenancy & Identity**: `organizations`, `users`, `roles`, `permissions`
- **Knowledge Corpus & Vector Index**: `knowledge_bases`, `documents`, `document_versions`, `document_chunks` (`vector(768)`)
- **RAG Conversations**: `conversations`, `messages`, `citations`
- **Governance & Analytics**: `feedback`, `audit_logs`, `usage_analytics`
