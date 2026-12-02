# EnterpriseIQ — AI-Powered Enterprise Knowledge Assistant

EnterpriseIQ is a full-stack enterprise knowledge management and Advanced Retrieval-Augmented Generation (RAG) platform. It enables organizations to centralize internal documentation into permission-scoped knowledge bases and answer employee questions with verifiable inline citations and page-level passage inspection.

## Core Capabilities

- **Multi-Tenant Authentication & 4-Tier RBAC**: Email/password (`scrypt` + HS256 JWT access/refresh token rotation) and Google SSO via Firebase Authentication with 4 roles (`super_admin`, `org_admin`, `manager`, `employee`).
- **Knowledge Base & Document Governance**: Organize files by department, visibility (`organization`, `restricted`, `private`), allowed roles, categories, tags, checksum deduplication, version tracking, and vector cleanup on deletion.
- **Multi-Format Document Ingestion & OCR**: Native parsing for PDF (with automatic Gemini OCR fallback for scanned PDFs), DOCX, PPTX, CSV, TXT, and Markdown.
- **4 Configurable Chunking Strategies**: `fixed_size`, `recursive_character`, `semantic`, and `structure_aware`.
- **Advanced Hybrid Retrieval Pipeline**:
  1. Pre-retrieval RBAC and organization isolation
  2. Query rewriting and multi-query expansion
  3. Dual retrieval: `pgvector` cosine similarity (768-dim `gemini-embedding-2`) + Okapi BM25 lexical scoring
  4. Reciprocal Rank Fusion (RRF)
  5. Semantic reranking and contextual compression
- **Grounded Conversational RAG & Multi-Document Intelligence**: Real-time SSE streaming responses, clickable `[N]` source citations opening passage-highlighted previews, follow-up questions, feedback, plus 8 multi-document workflows (summaries, policy comparisons, structured extraction, reports).
- **Live Analytics & RAG Evaluation Lab**: Real PostgreSQL-backed KPIs, Recharts telemetry, corpus Q&A dataset generation, and side-by-side benchmarking (`Precision@K`, `Recall@K`, `Context Precision`, `Context Recall`, `Answer Relevancy`, `Faithfulness`).

## Quick Start

### 1. Local Development

```bash
npm install
cp .env.example .env
# Populate SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME, GEMINI_API_KEY
npm run dev
```

The server listens on `http://localhost:3000`.

### 2. Docker Compose (PostgreSQL + pgvector + Redis)

```bash
docker compose up --build
```

### 3. Verification & Test Suite

```bash
npm run lint     # TypeScript strict type-checking
npm run build    # Production Vite frontend bundle
npm test         # Vitest unit, security, RBAC, and RAG pipeline integration suite
```

## Documentation

- [System Architecture & Schema Blueprint](./docs/ARCHITECTURE.md)
- [REST API Reference](./docs/API.md)

## Developer

- **Name:** Thanusha
- **Email:** [thanusham2233@gmail.com](mailto:thanusham2233@gmail.com)
