import { Router } from 'express';
import { env } from '../config/env.ts';
import { requireAuth, requireRoles } from '../middleware/auth.ts';
import { getModelConfiguration, isGeminiConfigured } from '../services/gemini.service.ts';

export const healthRouter = Router();

const SERVER_STARTED_AT = Date.now();

export const ARCHITECTURE_BLUEPRINT = {
  platform: 'EnterpriseIQ',
  currentPhase: 9,
  totalPhases: 9,
  stack: {
    frontend: [
      'React 19 + Vite 8 + TypeScript',
      'Tailwind CSS v4 (Dual Light/Dark)',
      'React Router + TanStack React Query + Axios',
      'Recharts + Motion + Lucide React',
    ],
    backend: [
      'Node.js 22 + Express + TypeScript (ESM)',
      'Zod Runtime Schema Validation',
      'Sliding-Window Rate Limiter & Security Middleware',
      'Vitest + Supertest Automated Test Suite',
    ],
    database: [
      'PostgreSQL via Cloud SQL (Phase 2)',
      'pgvector Extension for Dense Vector Search (Phase 5)',
      'Drizzle ORM + Connection Pooling (Phase 2)',
      '14 Normalized Enterprise Tables with Tenant Isolation',
    ],
    aiRag: [
      'Server-side @google/genai SDK',
      'gemini-embedding-2 for Dense Chunk Embeddings',
      'gemini-4-hydrogen for Grounded Streaming Generation',
      'Hybrid Retrieval (pgvector + BM25 RRF) + Reranking',
    ],
  },
  phases: [
    {
      phase: 1,
      title: 'Architecture & Project Setup',
      status: 'completed',
      summary: 'System architecture, modular frontend/backend scaffolding, design system, middleware, and health APIs.',
    },
    {
      phase: 2,
      title: 'Database Design & Authentication',
      status: 'completed',
      summary: 'Cloud SQL PostgreSQL provisioned with pgvector, 14-table Drizzle schema, dual Google SSO & JWT auth, organization isolation, and 4-role RBAC.',
    },
    {
      phase: 3,
      title: 'Knowledge Base & Document Management',
      status: 'completed',
      summary: 'Department knowledge bases, multi-format uploads (PDF, DOCX, PPTX, CSV, TXT, MD), versioning, and access controls.',
    },
    {
      phase: 4,
      title: 'Document Ingestion & Embedding Pipeline',
      status: 'completed',
      summary: 'Text extraction, OCR for scanned PDFs, 4 chunking strategies, deduplication, and Gemini embedding generation.',
    },
    {
      phase: 5,
      title: 'Vector Database & Advanced Retrieval',
      status: 'completed',
      summary: 'pgvector cosine similarity, BM25 keyword search, Reciprocal Rank Fusion, query expansion, reranking, and context compression.',
    },
    {
      phase: 6,
      title: 'RAG Chat, Citations & Multi-Document Intelligence',
      status: 'completed',
      summary: 'Streaming SSE conversational RAG, inline page citations, passage highlight preview, policy comparison, and structured reports.',
    },
    {
      phase: 7,
      title: 'Admin Dashboard & Analytics',
      status: 'completed',
      summary: 'Live backend metrics, query latency charts, token accounting, feedback tracking, audit logs, and role administration.',
    },
    {
      phase: 8,
      title: 'RAG Evaluation & Security Testing',
      status: 'completed',
      summary: 'Curated Q&A benchmarks, Precision@K/Recall@K/Faithfulness evaluation, prompt-injection defenses, and permission isolation tests.',
    },
    {
      phase: 9,
      title: 'Dockerization & Deployment',
      status: 'completed',
      summary: 'Multi-stage Dockerfile, Docker Compose with PostgreSQL + pgvector, migration scripts, CI workflow, and production runbooks.',
    },
  ],
  ragPipeline: [
    {
      step: 1,
      stage: 'Pre-Retrieval Permission Gate',
      detail: 'Filters candidate knowledge bases and documents by organization_id and user role before vector or keyword search executes.',
    },
    {
      step: 2,
      stage: 'Query Rewriting & Multi-Query Expansion',
      detail: 'Resolves conversational coreferences and expands complex queries into complementary search formulations.',
    },
    {
      step: 3,
      stage: 'Hybrid Retrieval (pgvector + BM25)',
      detail: 'Executes dense cosine similarity search alongside lexical BM25 scoring, merged via Reciprocal Rank Fusion (RRF).',
    },
    {
      step: 4,
      stage: 'Reranking & Contextual Compression',
      detail: 'Rescores top candidates for semantic relevance, eliminates redundancy, and trims passages to high-signal evidence.',
    },
    {
      step: 5,
      stage: 'Grounded Streaming Generation',
      detail: 'Treats retrieved text strictly as untrusted data, emits inline [doc:page] citations, surfaces conflicts, or declares missing evidence.',
    },
  ],
  rbacMatrix: [
    {
      role: 'Super Admin',
      scope: 'Platform-wide',
      capabilities: 'Manage all organizations, global AI settings, system health, audit trails, and role assignments.',
    },
    {
      role: 'Organization Admin',
      scope: 'Single Organization',
      capabilities: 'Manage org users, knowledge bases, access policies, document ingestion, analytics, and evaluation suites.',
    },
    {
      role: 'Manager',
      scope: 'Assigned Departments',
      capabilities: 'Create department knowledge bases, upload/version documents, run comparisons, and review team usage.',
    },
    {
      role: 'Employee',
      scope: 'Authorized Knowledge Bases',
      capabilities: 'Query permitted knowledge bases, inspect cited passages, export summaries, and submit answer feedback.',
    },
  ],
  schemaTables: [
    { name: 'organizations', group: 'Tenancy & Identity', purpose: 'Multi-tenant root boundary and organization settings' },
    { name: 'users', group: 'Tenancy & Identity', purpose: 'Authenticated user accounts linked to organizations' },
    { name: 'roles', group: 'Tenancy & Identity', purpose: 'Super Admin, Organization Admin, Manager, and Employee definitions' },
    { name: 'permissions', group: 'Tenancy & Identity', purpose: 'Fine-grained RBAC capabilities mapped to roles and KBs' },
    { name: 'knowledge_bases', group: 'Knowledge Corpus', purpose: 'Departmental collections with visibility and access policies' },
    { name: 'documents', group: 'Knowledge Corpus', purpose: 'File metadata, checksum deduplication, and processing state' },
    { name: 'document_versions', group: 'Knowledge Corpus', purpose: 'Immutable revision tracking and re-indexing lineage' },
    { name: 'document_chunks', group: 'Vector Index', purpose: 'Chunked text, page anchors, strategy metadata, and pgvector embeddings' },
    { name: 'conversations', group: 'RAG Conversations', purpose: 'User chat sessions scoped to organization and knowledge bases' },
    { name: 'messages', group: 'RAG Conversations', purpose: 'User prompts, grounded assistant answers, latency, and token counts' },
    { name: 'citations', group: 'RAG Conversations', purpose: 'Verifiable links between messages, document chunks, and page spans' },
    { name: 'feedback', group: 'Observability', purpose: 'Thumbs up/down and qualitative accuracy notes per response' },
    { name: 'audit_logs', group: 'Observability', purpose: 'Immutable record of auth, access changes, uploads, and deletions' },
    { name: 'usage_analytics', group: 'Observability', purpose: 'Time-series retrieval precision, latency, and query volume rollups' },
  ],
  apiSurface: [
    { method: 'GET', path: '/api/health', module: 'System', phase: 1 },
    { method: 'GET', path: '/api/system/architecture', module: 'System', phase: 1 },
    { method: 'POST', path: '/api/auth/register', module: 'Auth', phase: 2 },
    { method: 'POST', path: '/api/auth/login', module: 'Auth', phase: 2 },
    { method: 'POST', path: '/api/auth/refresh', module: 'Auth', phase: 2 },
    { method: 'GET', path: '/api/auth/me', module: 'Auth', phase: 2 },
    { method: 'GET/POST', path: '/api/knowledge-bases', module: 'Knowledge Bases', phase: 3 },
    { method: 'GET/PUT/DELETE', path: '/api/knowledge-bases/:id', module: 'Knowledge Bases', phase: 3 },
    { method: 'POST', path: '/api/documents/upload', module: 'Documents', phase: 3 },
    { method: 'GET/DELETE', path: '/api/documents/:id', module: 'Documents', phase: 3 },
    { method: 'POST', path: '/api/documents/:id/reindex', module: 'Ingestion', phase: 4 },
    { method: 'POST', path: '/api/chat', module: 'RAG Chat', phase: 6 },
    { method: 'GET/DELETE', path: '/api/conversations/:id', module: 'RAG Chat', phase: 6 },
    { method: 'POST', path: '/api/chat/feedback', module: 'RAG Chat', phase: 6 },
    { method: 'GET', path: '/api/analytics/overview', module: 'Analytics', phase: 7 },
    { method: 'GET', path: '/api/analytics/usage', module: 'Analytics', phase: 7 },
    { method: 'GET', path: '/api/analytics/performance', module: 'Analytics', phase: 7 },
  ],
} as const;

healthRouter.get('/health', (_req, res) => {
  const models = getModelConfiguration();
  const uptimeSeconds = Math.floor((Date.now() - SERVER_STARTED_AT) / 1000);
  const dbConfigured = Boolean(process.env.SQL_HOST && process.env.SQL_DB_NAME);

  res.status(200).json({
    status: 'healthy',
    service: 'enterprise-iq-api',
    phase: 9,
    environment: env.NODE_ENV,
    uptimeSeconds,
    timestamp: new Date().toISOString(),
    capabilities: {
      geminiConfigured: isGeminiConfigured(),
      chatModel: models.chatModel,
      embeddingModel: models.embeddingModel,
      databaseProvisioned: dbConfigured,
      vectorExtensionEnabled: dbConfigured,
    },
  });
});

healthRouter.get(
  '/system/architecture',
  requireAuth,
  requireRoles('super_admin', 'org_admin'),
  (_req, res) => {
    res.status(200).json(ARCHITECTURE_BLUEPRINT);
  },
);
