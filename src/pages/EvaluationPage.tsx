import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronDown, ChevronUp, Play, Plus, Sparkles, Trash2 } from 'lucide-react';
import { extractApiErrorMessage } from '../api/client';
import {
  fetchDocumentsApi,
  fetchKnowledgeBasesApi,
  generateEvalDatasetApi,
  runRagEvaluationApi,
  type EvaluationReport,
  type EvaluationTestCase,
} from '../api/enterprise.api';
import { AppShell } from '../components/layout/AppShell';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { SectionHeader } from '../components/ui/SectionHeader';

export function EvaluationPage() {
  const [selectedKbIds, setSelectedKbIds] = useState<string[]>([]);
  const [topK, setTopK] = useState<number>(5);
  const [compareStrategies, setCompareStrategies] = useState<boolean>(true);
  const [testCases, setTestCases] = useState<EvaluationTestCase[]>([]);
  const [report, setReport] = useState<EvaluationReport | null>(null);
  const [expandedStrategyIdx, setExpandedStrategyIdx] = useState<number | null>(0);

  // Manual case composer
  const [newQuestion, setNewQuestion] = useState('');
  const [newDocId, setNewDocId] = useState('');
  const [newKeywords, setNewKeywords] = useState('');

  const kbsQuery = useQuery({
    queryKey: ['knowledge-bases'],
    queryFn: fetchKnowledgeBasesApi,
  });

  const docsQuery = useQuery({
    queryKey: ['documents', 'indexed-eval'],
    queryFn: () => fetchDocumentsApi({ status: 'indexed' }),
  });

  const generateMutation = useMutation({
    mutationFn: () =>
      generateEvalDatasetApi({
        knowledgeBaseIds: selectedKbIds.length > 0 ? selectedKbIds : undefined,
        maxCases: 4,
      }),
    onSuccess: (cases) => {
      setTestCases(cases);
    },
  });

  const runEvalMutation = useMutation({
    mutationFn: () =>
      runRagEvaluationApi({
        testCases,
        knowledgeBaseIds: selectedKbIds.length > 0 ? selectedKbIds : undefined,
        topK,
        compareStrategies,
      }),
    onSuccess: (data) => {
      setReport(data);
      setExpandedStrategyIdx(0);
    },
  });

  const handleAddCase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuestion.trim() || !newDocId) return;
    const keywords = newKeywords
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
    setTestCases((prev) => [
      ...prev,
      {
        question: newQuestion.trim(),
        expectedDocumentIds: [newDocId],
        expectedKeywords: keywords.length > 0 ? keywords : undefined,
      },
    ]);
    setNewQuestion('');
    setNewKeywords('');
  };

  const docTitleMap = new Map((docsQuery.data ?? []).map((d) => [d.id, d.title]));

  const chartData = (report?.strategies ?? []).map((s) => ({
    name: s.label,
    'Precision@K': Math.round(s.avgPrecisionAtK * 100),
    'Recall@K': Math.round(s.avgRecallAtK * 100),
    'Answer Relevancy': Math.round(s.avgAnswerRelevancy * 100),
    Faithfulness: Math.round(s.avgFaithfulness * 100),
  }));

  return (
    <AppShell>
      <div className="space-y-8">
        <SectionHeader
          meta="Retrieval & Generation Benchmarking"
          title="RAG Evaluation Lab"
          description="Benchmark Precision@K, Recall@K, Context Precision, Context Recall, Answer Relevancy, and Faithfulness across Vector, Hybrid, and Reranked retrieval pipelines."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => generateMutation.mutate()}
                disabled={generateMutation.isPending || (docsQuery.data ?? []).length === 0}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {generateMutation.isPending ? 'Generating...' : 'Generate Dataset from Corpus'}
                </span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => runEvalMutation.mutate()}
                disabled={runEvalMutation.isPending || testCases.length === 0}
              >
                <Play className="h-3.5 w-3.5" />
                <span>{runEvalMutation.isPending ? 'Evaluating...' : 'Run Benchmark'}</span>
              </Button>
            </div>
          }
        />

        {(generateMutation.isError || runEvalMutation.isError) && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
          >
            {extractApiErrorMessage(generateMutation.error ?? runEvalMutation.error)}
          </div>
        )}

        {/* Benchmark Configuration + Dataset Builder */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card padding="md" className="lg:col-span-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              Benchmark Configuration
            </h2>
            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Top-K Retrieval Depth
                </label>
                <select
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value={3}>Top 3</option>
                  <option value={5}>Top 5</option>
                  <option value={8}>Top 8</option>
                </select>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={compareStrategies}
                  onChange={(e) => setCompareStrategies(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <span>
                  Compare all 3 strategies: Semantic Vector Only vs. Hybrid (Pre-Rerank) vs. Hybrid
                  + Semantic Reranking
                </span>
              </label>

              {(kbsQuery.data ?? []).length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                    Scope Knowledge Bases (optional)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(kbsQuery.data ?? []).map((kb) => {
                      const active = selectedKbIds.includes(kb.id);
                      return (
                        <button
                          key={kb.id}
                          type="button"
                          onClick={() =>
                            setSelectedKbIds((prev) =>
                              prev.includes(kb.id)
                                ? prev.filter((id) => id !== kb.id)
                                : [...prev, kb.id],
                            )
                          }
                          className={`rounded-md border px-2.5 py-1 text-xs cursor-pointer ${
                            active
                              ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-200'
                              : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {kb.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <form
                onSubmit={handleAddCase}
                className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800"
              >
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Add Custom Test Case
                </p>
                <input
                  type="text"
                  value={newQuestion}
                  onChange={(e) => setNewQuestion(e.target.value)}
                  placeholder="Evaluation question..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <select
                  aria-label="Expected supporting document"
                  value={newDocId}
                  onChange={(e) => setNewDocId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="">Select expected supporting document...</option>
                  {(docsQuery.data ?? []).map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.title}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newKeywords}
                  onChange={(e) => setNewKeywords(e.target.value)}
                  placeholder="Expected keywords (comma-separated, optional)"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={!newQuestion.trim() || !newDocId}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Case</span>
                </Button>
              </form>
            </div>
          </Card>

          <Card padding="md" className="lg:col-span-7">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                Curated Q&A Dataset ({testCases.length})
              </h2>
              {testCases.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTestCases([])}
                  className="text-xs text-slate-500 hover:text-red-600 dark:text-slate-400 cursor-pointer"
                >
                  Clear all
                </button>
              )}
            </div>

            {testCases.length === 0 ? (
              <div className="flex h-56 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 px-6 text-center dark:border-slate-800">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  No evaluation test cases loaded
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  Click <strong className="font-medium">Generate Dataset from Corpus</strong> to
                  synthesize grounded Q&A pairs from your indexed documents, or add custom test
                  cases manually.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {testCases.map((tc, idx) => (
                  <li key={`${tc.question}-${idx}`} className="flex items-start justify-between gap-3 py-3 first:pt-0">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {idx + 1}. {tc.question}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Expected source:{' '}
                        {tc.expectedDocumentIds
                          .map((id) => docTitleMap.get(id) ?? id.slice(0, 8))
                          .join(', ')}
                      </p>
                      {tc.expectedKeywords && tc.expectedKeywords.length > 0 && (
                        <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                          Keywords: {tc.expectedKeywords.join(', ')}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label="Remove test case"
                      onClick={() => setTestCases((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* Evaluation Report */}
        {report && (
          <div className="space-y-6">
            <Card padding="md">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                    Strategy Comparison (%)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    Evaluated {report.testCaseCount} test cases at{' '}
                    {new Date(report.evaluatedAt).toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Precision@K" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Recall@K" fill="#6366f1" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Answer Relevancy" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Faithfulness" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card padding="md">
              <h3 className="mb-4 text-base font-semibold text-slate-900 dark:text-slate-50">
                Detailed Retrieval & Generation Metrics
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="py-2 pr-4">Strategy</th>
                      <th className="py-2 px-3 text-right">Precision@K</th>
                      <th className="py-2 px-3 text-right">Recall@K</th>
                      <th className="py-2 px-3 text-right">Ctx Prec</th>
                      <th className="py-2 px-3 text-right">Ctx Recall</th>
                      <th className="py-2 px-3 text-right">Relevancy</th>
                      <th className="py-2 px-3 text-right">Faithfulness</th>
                      <th className="py-2 pl-3 text-right">Avg Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {report.strategies.map((s, idx) => (
                      <tr
                        key={s.label}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedStrategyIdx(expandedStrategyIdx === idx ? null : idx)
                            }
                            className="inline-flex items-center gap-1.5 text-left hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                          >
                            {expandedStrategyIdx === idx ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                            <span>{s.label}</span>
                          </button>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {(s.avgPrecisionAtK * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {(s.avgRecallAtK * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {(s.avgContextPrecision * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {(s.avgContextRecall * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {(s.avgAnswerRelevancy * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                          {(s.avgFaithfulness * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-slate-500">
                          {s.avgResponseLatencyMs} ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {expandedStrategyIdx !== null && report.strategies[expandedStrategyIdx] && (
                <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <p className="mb-3 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Per-Case Output · {report.strategies[expandedStrategyIdx].label}
                  </p>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {report.strategies[expandedStrategyIdx].cases.map((c, cIdx) => (
                      <div key={cIdx} className="py-3 first:pt-0">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            Q{cIdx + 1}: {c.question}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            P@K {(c.precisionAtK * 100).toFixed(0)}% · R@K{' '}
                            {(c.recallAtK * 100).toFixed(0)}% · Faithfulness{' '}
                            {(c.faithfulness * 100).toFixed(0)}% · {c.responseLatencyMs} ms
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          {c.generatedAnswer}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>
        )}
      </div>
    </AppShell>
  );
}
