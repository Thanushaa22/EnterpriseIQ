import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, FileText, Moon, Shield, Sun } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const HERO_IMAGE_SRC = '/src/assets/images/hero_enterprise_knowledge_1796152651070.jpg';
const WORKSPACE_IMAGE_SRC = '/src/assets/images/editorial_rag_workspace_1796152649878.jpg';

interface PreviewScenario {
  id: string;
  label: string;
  question: string;
  scope: string;
  grounded: boolean;
  answer: string;
  citations: Array<{
    index: number;
    document: string;
    page: string;
    relevance: string;
    excerpt: string;
  }>;
}

const PREVIEW_SCENARIOS: PreviewScenario[] = [
  {
    id: 'leave',
    label: 'HR Leave Policy',
    question: 'How many annual leave days roll over into Q1 and who approves extended requests?',
    scope: 'HR Policies · Organization-wide',
    grounded: true,
    answer:
      'Full-time employees accrue 22 days of paid annual leave per calendar year, with up to 5 unused days eligible to roll over into Q1 of the next year [1, p. 4]. Leave requests exceeding 3 consecutive business days require direct manager approval at least 10 days in advance [1, p. 5].',
    citations: [
      {
        index: 1,
        document: 'Global Employee Handbook 2026.pdf',
        page: 'Pages 4–5',
        relevance: '96%',
        excerpt:
          'Unused paid annual leave up to five (5) business days carries forward through March 31. Consecutive leave above three days requires manager sign-off ten days prior.',
      },
    ],
  },
  {
    id: 'security',
    label: 'Security Incident SLA',
    question: 'What is the escalation window for a confirmed production credential leak?',
    scope: 'Security & Legal · Manager+',
    grounded: true,
    answer:
      'Confirmed production credential exposures are classified as Severity 1 incidents and must be escalated to the Security Operations lead within 15 minutes of detection [1, p. 9]. Token revocation and audit log preservation must begin within 30 minutes [2, p. 3].',
    citations: [
      {
        index: 1,
        document: 'Incident Response Runbook v4.md',
        page: 'Page 9',
        relevance: '94%',
        excerpt:
          'Sev-1 credential exposure requires SecOps notification <= 15 minutes and immediate incident commander assignment.',
      },
      {
        index: 2,
        document: 'Cloud IAM Key Rotation Standard.docx',
        page: 'Page 3',
        relevance: '89%',
        excerpt:
          'All compromised service tokens and refresh hashes must be revoked within 30 minutes with immutable audit trail export.',
      },
    ],
  },
  {
    id: 'fallback',
    label: 'Unsupported Query',
    question: 'What is the executive bonus multiplier for Project Orion?',
    scope: 'Employee Role · Restricted Vault Excluded',
    grounded: false,
    answer:
      'I could not find supporting evidence for this question in the accessible knowledge base. Restricted documents outside your assigned role are excluded before retrieval runs.',
    citations: [],
  },
];

const PIPELINE_STAGES = [
  {
    step: '01',
    title: 'Pre-Retrieval Access Control',
    detail:
      'Organization boundaries and 4-tier RBAC rules filter eligible knowledge bases and documents before any vector or lexical query executes.',
  },
  {
    step: '02',
    title: 'Query Rewriting & Expansion',
    detail:
      'Follow-up pronouns are resolved against conversation history and expanded into targeted enterprise search variants.',
  },
  {
    step: '03',
    title: 'Hybrid pgvector + BM25 Search',
    detail:
      '768-dimensional semantic embeddings and Okapi BM25 lexical scoring run in parallel over indexed document chunks.',
  },
  {
    step: '04',
    title: 'Reciprocal Rank Fusion & Reranking',
    detail:
      'Dense and lexical candidate lists are fused via RRF, scored by semantic reranking, and compressed to high-signal passages.',
  },
  {
    step: '05',
    title: 'Grounded Synthesis with Citations',
    detail:
      'Retrieved text is wrapped as untrusted source data so answers cite exact pages—or explicitly state when evidence is unavailable.',
  },
];

const RBAC_TIERS = [
  {
    tier: 'Super Admin',
    scope: 'Platform & Tenant Root',
    access: 'Full multi-organization governance, AI retrieval defaults, evaluation lab, and audit oversight.',
  },
  {
    tier: 'Organization Admin',
    scope: 'Organization Workspace',
    access: 'Manage workspace members, assign roles, govern all departmental knowledge bases, and configure RAG defaults.',
  },
  {
    tier: 'Manager',
    scope: 'Department & Restricted KBs',
    access: 'Create and update knowledge bases, upload and re-index documents, and run RAG benchmarks.',
  },
  {
    tier: 'Employee',
    scope: 'Authorized Knowledge Scope',
    access: 'Query permitted documents, inspect source passages, run multi-document synthesis, and submit answer feedback.',
  },
];

export function LandingPage() {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [activeScenarioId, setActiveScenarioId] = useState<string>('leave');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [workspaceImgFailed, setWorkspaceImgFailed] = useState(false);

  const activeScenario =
    PREVIEW_SCENARIOS.find((s) => s.id === activeScenarioId) ?? PREVIEW_SCENARIOS[0];

  const primaryDestination = isAuthenticated ? '/dashboard' : '/auth';
  const primaryLabel = isAuthenticated ? 'Open Dashboard' : 'Sign in';

  return (
    <div className="min-h-screen bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Single-element brand wordmark */}
          <Link
            to="/"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
          >
            EnterpriseIQ
          </Link>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav
            aria-label="Landing navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <a
              href="#capabilities"
              className="transition-colors hover:text-slate-900 dark:hover:text-slate-50 whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#architecture"
              className="transition-colors hover:text-slate-900 dark:hover:text-slate-50 whitespace-nowrap shrink-0"
            >
              Architecture
            </a>
            <a
              href="#governance"
              className="transition-colors hover:text-slate-900 dark:hover:text-slate-50 whitespace-nowrap shrink-0"
            >
              Governance
            </a>
            <a
              href="#evaluation"
              className="transition-colors hover:text-slate-900 dark:hover:text-slate-50 whitespace-nowrap shrink-0"
            >
              Evaluation
            </a>
          </nav>

          {/* Zone 3: Theme toggle + primary action */}
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-4 w-4" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate(primaryDestination)}
            >
              <span>{primaryLabel}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </header>

      <main>
        {/* Hero Section: Balanced 2-column split + Full-Width Proof Strip below */}
        <section className="border-b border-slate-200 bg-slate-50/70 dark:border-slate-800/80 dark:bg-slate-900/30">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
            <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
              <div className="flex flex-col justify-center lg:col-span-6">
                <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  Enterprise Knowledge & Retrieval Platform
                </p>
                <h1
                  className="mt-3 font-display font-semibold tracking-tight text-slate-900 dark:text-slate-50"
                  style={{
                    fontSize: 'clamp(2.25rem, 4vw, 3.35rem)',
                    lineHeight: 1.08,
                    textWrap: 'balance',
                  }}
                >
                  Internal company knowledge, answered with verifiable page citations.
                </h1>
                <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-300">
                  Centralize HR policies, technical specifications, financial reports, and legal
                  handbooks in one role-governed platform. Retrieve grounded answers via hybrid
                  vector and keyword search—never unsupported guesses.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => navigate(primaryDestination)}
                  >
                    <span>
                      {isAuthenticated ? 'Go to Dashboard' : 'Sign in to workspace'}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                  {!isAuthenticated && (
                    <Link
                      to="/auth?mode=register"
                      className="text-sm font-medium text-slate-700 underline-offset-4 transition-colors hover:text-slate-900 hover:underline dark:text-slate-300 dark:hover:text-slate-50 whitespace-nowrap"
                    >
                      Create organization workspace
                    </Link>
                  )}
                </div>

                <p className="mt-6 text-xs text-slate-500 dark:text-slate-400">
                  Google Workspace SSO · Email & Password Auth · Organization Tenant Isolation
                </p>
              </div>

              <div className="lg:col-span-6">
                <div className="relative h-full min-h-[300px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-900">
                  {!heroImgFailed ? (
                    <img
                      src={HERO_IMAGE_SRC}
                      alt="Modern enterprise research headquarters atrium bathed in natural light"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="h-full w-full object-cover lg:h-full"
                    />
                  ) : (
                    <div className="flex h-full min-h-[300px] flex-col items-center justify-center bg-slate-100 p-8 text-center dark:bg-slate-900">
                      <FileText className="h-8 w-8 text-slate-400" />
                      <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
                        EnterpriseIQ Knowledge Architecture
                      </p>
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent px-5 pb-4 pt-12">
                    <p className="text-xs font-medium text-white">
                      Centralized Document Intelligence · Hybrid pgvector + BM25
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Full-Width 4-Column Capability & Specification Strip below Hero Split */}
            <div className="mt-12 grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              <div className="p-5">
                <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-50">
                  6 File Formats
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  PDF with OCR, DOCX, PPTX, CSV, TXT, and Markdown with checksum deduplication.
                </p>
              </div>
              <div className="p-5">
                <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-50">
                  4 Chunking Modes
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Fixed-size, recursive character, semantic, and structure-aware splitting with re-indexing.
                </p>
              </div>
              <div className="p-5">
                <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-50">
                  Hybrid RRF + Rerank
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Combines 768-dim pgvector similarity, Okapi BM25 lexical ranking, and semantic reranking.
                </p>
              </div>
              <div className="p-5">
                <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-50">
                  4-Tier RBAC
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Pre-retrieval permission boundaries from Super Admin to Employee with full audit logs.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Asymmetric Bento Capabilities with Interactive Retrieval Preview */}
        <section id="capabilities" className="py-16 lg:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                Platform Capabilities
              </p>
              <h2
                className="mt-2 font-display text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50"
                style={{ textWrap: 'balance' }}
              >
                Built for measurable accuracy across every department
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Every workflow connects directly to your organization&apos;s indexed corpus—from
                streaming Q&A and cross-document policy diffs to retrieval benchmarking.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* 01: Wide col-span-2 Interactive Grounded Retrieval Preview */}
              <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-baseline justify-between gap-4">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                      01. Citation-Backed Conversational RAG
                    </h3>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      Inspect how answers trace directly back to authorized source passages—or
                      refuse cleanly when evidence is absent.
                    </p>
                  </div>
                </div>

                {/* Interactive Scenario Selector */}
                <div
                  role="tablist"
                  aria-label="Example retrieval scenarios"
                  className="mt-5 inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950"
                >
                  {PREVIEW_SCENARIOS.map((scenario) => (
                    <button
                      key={scenario.id}
                      type="button"
                      role="tab"
                      aria-selected={activeScenario.id === scenario.id}
                      onClick={() => setActiveScenarioId(scenario.id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        activeScenario.id === scenario.id
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      {scenario.label}
                    </button>
                  ))}
                </div>

                <div className="mt-5 space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>Scope: {activeScenario.scope}</span>
                    <span className="font-mono tabular-nums">
                      {activeScenario.grounded ? 'Grounded answer' : 'No accessible evidence'}
                    </span>
                  </div>

                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Q: {activeScenario.question}
                  </p>

                  <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    {activeScenario.answer}
                  </p>

                  {activeScenario.citations.length > 0 && (
                    <div className="divide-y divide-slate-200 border-t border-slate-200 pt-3 dark:divide-slate-800 dark:border-slate-800">
                      {activeScenario.citations.map((c) => (
                        <div key={c.index} className="py-2.5 first:pt-0 last:pb-0">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-900 dark:text-slate-100">
                              [{c.index}] {c.document} · {c.page}
                            </span>
                            <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">
                              Relevance {c.relevance}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                            {c.excerpt}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* 02: Department Knowledge Bases */}
              <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                    02. Departmental Knowledge Bases
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    Organize company policies, architecture docs, financial controls, and support
                    runbooks into isolated repositories with version tracking and one-click
                    re-indexing.
                  </p>
                </div>

                <dl className="mt-6 divide-y divide-slate-200 border-t border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">Visibility Scopes</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100">
                      Org · Restricted · Private
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">Deduplication</dt>
                    <dd className="font-mono text-slate-900 dark:text-slate-100">SHA-256</dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">Deletion Hygiene</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100">
                      Immediate vector cleanup
                    </dd>
                  </div>
                </dl>
              </div>

              {/* 03: Multi-Document Intelligence */}
              <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  03. Multi-Document Intelligence
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Execute 8 structured synthesis workflows across multiple files simultaneously and
                  export citation-backed Markdown reports.
                </p>
                <ul className="mt-5 space-y-2 border-t border-slate-200 pt-4 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Side-by-side policy and version diff tables</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Long-document and meeting notes summarization</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Structured SLA, obligation, and deadline extraction</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Technical runbook search and executive briefings</span>
                  </li>
                </ul>
              </div>

              {/* 04: Wide col-span-2 Evaluation & Analytics */}
              <div
                id="evaluation"
                className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-2 dark:border-slate-800 dark:bg-slate-900"
              >
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  04. RAG Evaluation Lab & Live Usage Analytics
                </h3>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Measure retrieval and generation quality directly against your uploaded documents.
                  Generate Q&A test sets from your corpus, compare Vector vs. Hybrid vs. Reranked
                  pipelines side by side, and track live organizational latency and grounding rates.
                </p>

                <div className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-200 pt-5 sm:grid-cols-3 dark:border-slate-800">
                  <div>
                    <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-50">
                      Precision@K &amp; Recall@K
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Document and chunk hit rates across top-K passages
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-50">
                      Context Precision / Recall
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Rank-weighted average precision and expected keyword coverage
                    </p>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-50">
                      Faithfulness &amp; Relevancy
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Automated verification that every claim matches retrieved evidence
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: 5-Stage Retrieval Architecture + Editorial Studio Visual */}
        <section
          id="architecture"
          className="border-y border-slate-200 bg-slate-50/70 py-16 lg:py-24 dark:border-slate-800/80 dark:bg-slate-900/30"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 items-stretch gap-12 lg:grid-cols-12">
              <div className="flex flex-col justify-between lg:col-span-6">
                <div>
                  <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                    Advanced RAG Pipeline
                  </p>
                  <h2
                    className="mt-2 font-display text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50"
                    style={{ textWrap: 'balance' }}
                  >
                    Five deterministic stages from question to cited answer
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    Instead of stuffing raw PDF text into a prompt, EnterpriseIQ enforces access
                    control first, fuses semantic and lexical signals, and verifies grounding.
                  </p>
                </div>

                <div className="mt-8 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-900">
                  {!workspaceImgFailed ? (
                    <img
                      src={WORKSPACE_IMAGE_SRC}
                      alt="Minimalist enterprise strategy studio with architectural oak table and cool skylight"
                      referrerPolicy="no-referrer"
                      onError={() => setWorkspaceImgFailed(true)}
                      className="aspect-[16/9] w-full object-cover"
                    />
                  ) : (
                    <div className="flex aspect-[16/9] items-center justify-center p-6 text-xs text-slate-500">
                      EnterpriseIQ Retrieval Architecture
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col justify-center lg:col-span-6">
                <ol className="divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {PIPELINE_STAGES.map((stage) => (
                    <li key={stage.step} className="flex items-start gap-4 py-4">
                      <span className="font-mono text-xs font-semibold text-blue-600 tabular-nums pt-0.5 dark:text-blue-400">
                        {stage.step}
                      </span>
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {stage.title}
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          {stage.detail}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: Governance, RBAC & Final Conversion */}
        <section id="governance" className="py-16 lg:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  Security &amp; Governance
                </p>
                <h2
                  className="mt-2 font-display text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50"
                  style={{ textWrap: 'balance' }}
                >
                  Role-governed access enforced before retrieval runs
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Every tenant workspace is strictly isolated in PostgreSQL. Prompt-injection
                  defenses isolate retrieved content as untrusted data, and all sensitive
                  operations are written to an immutable organizational audit log.
                </p>

                <div className="mt-8 divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {RBAC_TIERS.map((item) => (
                    <div key={item.tier} className="py-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.tier}
                        </h3>
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                          {item.scope}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {item.access}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-col justify-center lg:col-span-5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-7 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                    <Shield className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <span>Ready for your organization</span>
                  </div>
                  <h3 className="mt-3 font-display text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                    Launch your EnterpriseIQ workspace
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    Sign in with Google Workspace SSO or create an organization account to upload
                    documents, configure role permissions, and query your knowledge base.
                  </p>

                  <div className="mt-6 flex flex-col gap-3">
                    <Button
                      variant="primary"
                      size="md"
                      className="w-full"
                      onClick={() => navigate(primaryDestination)}
                    >
                      <span>
                        {isAuthenticated ? 'Open Enterprise Dashboard' : 'Sign in to workspace'}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                    {!isAuthenticated && (
                      <Button
                        variant="secondary"
                        size="md"
                        className="w-full"
                        onClick={() => navigate('/auth?mode=register')}
                      >
                        Create new organization
                      </Button>
                    )}
                  </div>

                  <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
                    Includes Knowledge Chat · Multi-Doc Analysis · Live Analytics · RAG Evaluation Lab
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-8 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-slate-50">
              EnterpriseIQ
            </span>
            <span aria-hidden="true">·</span>
            <span>Enterprise Knowledge &amp; Retrieval Platform</span>
            <span aria-hidden="true">·</span>
            <span>
              Developed by <span className="font-medium text-slate-700 dark:text-slate-300">Thanusha</span> (
              <a
                href="mailto:thanusham2233@gmail.com"
                className="underline-offset-2 hover:text-slate-900 hover:underline dark:hover:text-slate-100"
              >
                thanusham2233@gmail.com
              </a>
              )
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-600 dark:text-slate-400">
            <a href="#capabilities" className="hover:text-slate-900 dark:hover:text-slate-100">
              Capabilities
            </a>
            <a href="#architecture" className="hover:text-slate-900 dark:hover:text-slate-100">
              Architecture
            </a>
            <a href="#governance" className="hover:text-slate-900 dark:hover:text-slate-100">
              Governance
            </a>
            <Link
              to={primaryDestination}
              className="text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400"
            >
              {primaryLabel}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
