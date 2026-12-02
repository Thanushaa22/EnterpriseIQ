import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { SafeMarkdown } from '../components/ui/SafeMarkdown';
import { Check, Copy, Download, FileText, Play } from 'lucide-react';
import { extractApiErrorMessage } from '../api/client';
import {
  fetchDocumentsApi,
  fetchKnowledgeBasesApi,
  runMultiDocApi,
  type CitationItem,
  type MultiDocOperation,
} from '../api/enterprise.api';
import { AppShell } from '../components/layout/AppShell';
import { DocumentPreviewModal } from '../components/rag/DocumentPreviewModal';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { SectionHeader } from '../components/ui/SectionHeader';

const OPERATIONS: Array<{
  id: MultiDocOperation;
  label: string;
  summary: string;
  placeholder: string;
}> = [
  {
    id: 'summarize',
    label: 'Long Document Summary',
    summary: 'Executive overview, key takeaways, action items, and risk notes.',
    placeholder: 'Summarize the core requirements, scope, and deadlines across the selected documents.',
  },
  {
    id: 'compare_documents',
    label: 'Document Comparison',
    summary: 'Side-by-side analysis highlighting shared rules, divergences, and gaps.',
    placeholder: 'Compare the key provisions and operational differences between these documents.',
  },
  {
    id: 'compare_policies',
    label: 'Policy Comparison',
    summary: 'Compliance-oriented comparison of eligibility, limits, exceptions, and approvals.',
    placeholder: 'Compare approval workflows, spending caps, and exceptions across these policies.',
  },
  {
    id: 'cross_doc_qa',
    label: 'Cross-Document Q&A',
    summary: 'Synthesize an answer that spans multiple teams, handbooks, or specs.',
    placeholder: 'How do our engineering security rules align with the remote work HR policy?',
  },
  {
    id: 'extract_info',
    label: 'Structured Extraction',
    summary: 'Extract obligations, thresholds, SLAs, owners, and dates into structured tables.',
    placeholder: 'Extract all SLA response times, escalation owners, and compliance deadlines into a table.',
  },
  {
    id: 'meeting_summary',
    label: 'Meeting Notes Summary',
    summary: 'Distill decisions, action owners, blockers, and follow-up dates.',
    placeholder: 'Summarize the decisions reached, open risks, and assigned action owners.',
  },
  {
    id: 'technical_search',
    label: 'Technical Docs Search',
    summary: 'Locate architecture specs, API contracts, auth flows, and runbook procedures.',
    placeholder: 'Explain the authentication flow, token expiration rules, and rotation procedure.',
  },
  {
    id: 'structured_report',
    label: 'Structured Report',
    summary: 'Produce an executive brief with findings, evidence, and recommendations.',
    placeholder: 'Generate an executive readiness report covering compliance controls and identified gaps.',
  },
];

export function MultiDocAnalysisPage() {
  const [operation, setOperation] = useState<MultiDocOperation>('compare_policies');
  const [selectedKbIds, setSelectedKbIds] = useState<string[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [prompt, setPrompt] = useState(
    'Compare approval workflows, spending caps, and exceptions across the selected documents.',
  );
  const [topK, setTopK] = useState<number>(8);
  const [copied, setCopied] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<{
    documentId: string;
    chunkId?: string | null;
    pageNumber?: number | null;
  } | null>(null);

  const kbsQuery = useQuery({
    queryKey: ['knowledge-bases'],
    queryFn: fetchKnowledgeBasesApi,
  });

  const docsQuery = useQuery({
    queryKey: ['documents', 'indexed-only'],
    queryFn: () => fetchDocumentsApi({ status: 'indexed' }),
  });

  const runMutation = useMutation({
    mutationFn: () =>
      runMultiDocApi({
        operation,
        prompt: prompt.trim(),
        knowledgeBaseIds: selectedKbIds.length > 0 ? selectedKbIds : undefined,
        documentIds: selectedDocIds.length > 0 ? selectedDocIds : undefined,
        topK,
      }),
  });

  const currentOp = OPERATIONS.find((o) => o.id === operation) ?? OPERATIONS[0];

  const toggleItem = (id: string, list: string[], setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleCopy = async () => {
    if (!runMutation.data?.output) return;
    try {
      await navigator.clipboard.writeText(runMutation.data.output);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadMarkdown = () => {
    if (!runMutation.data?.output) return;
    const blob = new Blob([runMutation.data.output], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `enterpriseiq-${operation}-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const openCitation = (c: CitationItem) => {
    setPreviewTarget({
      documentId: c.documentId,
      chunkId: c.chunkId,
      pageNumber: c.pageNumber,
    });
  };

  return (
    <AppShell>
      <div className="space-y-8">
        <SectionHeader
          meta="Multi-Document Intelligence"
          title="Cross-Document Analysis & Synthesis"
          description="Run specialized summarization, policy comparison, structured extraction, and executive reporting workflows across authorized documents with verifiable citations."
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Configuration Column */}
          <div className="space-y-6 lg:col-span-5">
            <Card padding="md">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                1. Select Workflow
              </h2>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                {OPERATIONS.map((op) => {
                  const active = op.id === operation;
                  return (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => {
                        setOperation(op.id);
                        setPrompt(op.placeholder);
                      }}
                      className={`rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40'
                          : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
                      }`}
                    >
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {op.label}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {op.summary}
                      </p>
                    </button>
                  );
                })}
              </div>
            </Card>

            <Card padding="md">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  2. Document & Knowledge Base Scope
                </h2>
                {(selectedKbIds.length > 0 || selectedDocIds.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedKbIds([]);
                      setSelectedDocIds([]);
                    }}
                    className="text-xs text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                  >
                    Clear selection
                  </button>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Optional: restrict synthesis to specific knowledge bases or indexed files.
              </p>

              <div className="mt-4 space-y-4">
                <div>
                  <p className="mb-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                    Knowledge Bases
                  </p>
                  {(kbsQuery.data ?? []).length === 0 ? (
                    <p className="text-xs text-slate-400">No knowledge bases found.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {(kbsQuery.data ?? []).map((kb) => {
                        const selected = selectedKbIds.includes(kb.id);
                        return (
                          <button
                            key={kb.id}
                            type="button"
                            onClick={() => toggleItem(kb.id, selectedKbIds, setSelectedKbIds)}
                            className={`rounded-md border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
                              selected
                                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-200'
                                : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {kb.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <p className="mb-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                    Indexed Documents ({(docsQuery.data ?? []).length})
                  </p>
                  {(docsQuery.data ?? []).length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Upload and index documents to target specific files here.
                    </p>
                  ) : (
                    <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                      {(docsQuery.data ?? []).map((doc) => {
                        const checked = selectedDocIds.includes(doc.id);
                        return (
                          <label
                            key={doc.id}
                            className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleItem(doc.id, selectedDocIds, setSelectedDocIds)}
                              className="rounded border-slate-300 text-blue-600"
                            />
                            <span className="min-w-0 flex-1 truncate font-medium text-slate-800 dark:text-slate-200">
                              {doc.title}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {doc.chunkCount} chunks
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          </div>

          {/* Right Prompt + Synthesized Output Column */}
          <div className="space-y-6 lg:col-span-7">
            <Card padding="md">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  3. Analysis Prompt · {currentOp.label}
                </h2>
                <select
                  aria-label="Retrieved passage depth"
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value))}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <option value={6}>6 passages</option>
                  <option value={8}>8 passages</option>
                  <option value={12}>12 passages</option>
                  <option value={16}>16 passages</option>
                </select>
              </div>

              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={currentOp.placeholder}
                className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />

              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Permission-scoped hybrid retrieval + reranking enforced automatically.
                </span>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => runMutation.mutate()}
                  disabled={runMutation.isPending || !prompt.trim()}
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{runMutation.isPending ? 'Synthesizing...' : 'Run Analysis'}</span>
                </Button>
              </div>

              {runMutation.isError && (
                <p className="mt-3 text-xs text-red-600 dark:text-red-400">
                  {extractApiErrorMessage(runMutation.error)}
                </p>
              )}
            </Card>

            <Card padding="md">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                    Synthesized Output
                  </h3>
                  {runMutation.data && (
                    <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      Retrieval {runMutation.data.metrics.retrievalLatencyMs} ms · Generation{' '}
                      {runMutation.data.metrics.responseLatencyMs} ms ·{' '}
                      {runMutation.data.metrics.totalTokens} tokens
                    </p>
                  )}
                </div>
                {runMutation.data && (
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => void handleCopy()}>
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </Button>
                    <Button variant="secondary" size="sm" onClick={handleDownloadMarkdown}>
                      <Download className="h-3.5 w-3.5" />
                      <span>Export .md</span>
                    </Button>
                  </div>
                )}
              </div>

              {runMutation.isPending ? (
                <div className="space-y-3 py-4">
                  <div className="h-4 w-3/4 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                  <div className="h-4 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                  <div className="h-4 w-5/6 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                </div>
              ) : !runMutation.data ? (
                <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  Configure a workflow and click <strong className="font-medium">Run Analysis</strong>{' '}
                  to generate a citation-backed synthesis.
                </p>
              ) : (
                <div className="space-y-6">
                  <div className="prose prose-sm max-w-none text-slate-800 dark:prose-invert dark:text-slate-200">
                    <SafeMarkdown>{runMutation.data.output}</SafeMarkdown>
                  </div>

                  {runMutation.data.citations.length > 0 && (
                    <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                      <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                        <FileText className="h-3.5 w-3.5" />
                        <span>Supporting Sources ({runMutation.data.citations.length})</span>
                      </p>
                      <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                        {runMutation.data.citations.map((c) => (
                          <button
                            key={`md-c-${c.citationIndex}`}
                            type="button"
                            onClick={() => openCitation(c)}
                            className="block w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-slate-900 dark:text-slate-100">
                                [{c.citationIndex}] {c.documentTitle}
                                {c.pageNumber ? ` · Page ${c.pageNumber}` : ''}
                              </span>
                              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                {(c.relevanceScore * 100).toFixed(0)}%
                              </span>
                            </div>
                            <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                              {c.excerpt}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Card>
          </div>
        </div>
      </div>

      <DocumentPreviewModal
        documentId={previewTarget?.documentId ?? null}
        highlightChunkId={previewTarget?.chunkId}
        highlightPage={previewTarget?.pageNumber}
        onClose={() => setPreviewTarget(null)}
      />
    </AppShell>
  );
}
