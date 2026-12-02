import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RefreshCw } from 'lucide-react';
import { extractApiErrorMessage } from '../api/client';
import {
  fetchAnalyticsOverviewApi,
  fetchKnowledgeBasesApi,
  fetchPerformanceAnalyticsApi,
  fetchUsageTrendsApi,
} from '../api/enterprise.api';
import { AppShell } from '../components/layout/AppShell';
import { DocumentPreviewModal } from '../components/rag/DocumentPreviewModal';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { SectionHeader } from '../components/ui/SectionHeader';

export function AnalyticsPage() {
  const [days, setDays] = useState<number>(30);
  const [knowledgeBaseId, setKnowledgeBaseId] = useState<string>('');
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);

  const kbsQuery = useQuery({
    queryKey: ['knowledge-bases'],
    queryFn: fetchKnowledgeBasesApi,
  });

  const overviewQuery = useQuery({
    queryKey: ['analytics', 'overview', days, knowledgeBaseId],
    queryFn: () =>
      fetchAnalyticsOverviewApi({
        days,
        knowledgeBaseId: knowledgeBaseId || undefined,
      }),
  });

  const trendsQuery = useQuery({
    queryKey: ['analytics', 'trends', days, knowledgeBaseId],
    queryFn: () =>
      fetchUsageTrendsApi({
        days,
        knowledgeBaseId: knowledgeBaseId || undefined,
      }),
  });

  const perfQuery = useQuery({
    queryKey: ['analytics', 'performance', days, knowledgeBaseId],
    queryFn: () =>
      fetchPerformanceAnalyticsApi({
        days,
        knowledgeBaseId: knowledgeBaseId || undefined,
      }),
  });

  const isFetching = overviewQuery.isFetching || trendsQuery.isFetching || perfQuery.isFetching;
  const kpis = overviewQuery.data?.kpis;
  const perf = perfQuery.data;
  const series = trendsQuery.data?.series ?? [];

  const totalFeedback = (kpis?.positiveFeedback ?? 0) + (kpis?.negativeFeedback ?? 0);
  const positiveRatio =
    totalFeedback > 0 ? Math.round(((kpis?.positiveFeedback ?? 0) / totalFeedback) * 100) : null;

  const handleRefresh = () => {
    void overviewQuery.refetch();
    void trendsQuery.refetch();
    void perfQuery.refetch();
  };

  return (
    <AppShell>
      <div className="space-y-8">
        <SectionHeader
          meta="Usage & Retrieval Telemetry"
          title="Enterprise Knowledge Analytics"
          description="Measure query throughput, response latency, token consumption, citation frequency, user feedback ratios, and grounding performance from live database records."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
                {[7, 30, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDays(d)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      days === d
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {d}d
                  </button>
                ))}
              </div>

              <select
                aria-label="Filter analytics by knowledge base"
                value={knowledgeBaseId}
                onChange={(e) => setKnowledgeBaseId(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="">All knowledge bases</option>
                {(kbsQuery.data ?? []).map((kb) => (
                  <option key={kb.id} value={kb.id}>
                    {kb.name}
                  </option>
                ))}
              </select>

              <Button variant="secondary" size="sm" onClick={handleRefresh} disabled={isFetching}>
                <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </Button>
            </div>
          }
        />

        {(overviewQuery.isError || perfQuery.isError) && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
          >
            {extractApiErrorMessage(overviewQuery.error ?? perfQuery.error)}
          </div>
        )}

        {/* Top 4 Performance Metrics */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card padding="sm">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Grounding Rate</p>
            <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {perf?.groundingRate !== null && perf?.groundingRate !== undefined
                ? `${perf.groundingRate}%`
                : '—'}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {perf ? `${perf.groundedAnswers} grounded · ${perf.ungroundedAnswers} fallback` : '—'}
            </p>
          </Card>

          <Card padding="sm">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Avg End-to-End Latency
            </p>
            <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {perf && (perf.groundedAnswers + perf.ungroundedAnswers > 0)
                ? `${perf.avgResponseLatencyMs.toLocaleString()} ms`
                : '—'}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              Retrieval stage: {perf?.avgRetrievalLatencyMs ?? 0} ms
            </p>
          </Card>

          <Card padding="sm">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              User Feedback Approval
            </p>
            <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {positiveRatio !== null ? `${positiveRatio}%` : '—'}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {kpis?.positiveFeedback ?? 0} positive · {kpis?.negativeFeedback ?? 0} negative
            </p>
          </Card>

          <Card padding="sm">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Evaluation Benchmarks
            </p>
            <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {perf?.avgAnswerFaithfulness !== null && perf?.avgAnswerFaithfulness !== undefined
                ? `${Math.round(perf.avgAnswerFaithfulness * 100)}%`
                : '—'}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {perf?.evaluationRuns ?? 0} runs · Precision{' '}
              {perf?.avgRetrievalPrecision !== null && perf?.avgRetrievalPrecision !== undefined
                ? `${Math.round(perf.avgRetrievalPrecision * 100)}%`
                : '—'}
            </p>
          </Card>
        </div>

        {/* Charts 2-Column Grid */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card padding="md">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Query Volume & Fallback Rate
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Daily total questions vs. queries with no accessible supporting evidence.
            </p>
            {series.length === 0 ? (
              <div className="mt-4 flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-200 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
                No query events recorded in the last {days} days.
              </div>
            ) : (
              <div className="mt-4 h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={series} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="queries" name="Total Queries" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="failed" name="Ungrounded / Failed" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <Card padding="md">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Response Latency Trend (ms)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Average daily retrieval and generation latency across organizational queries.
            </p>
            {series.length === 0 ? (
              <div className="mt-4 flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-200 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Latency metrics will populate once queries are executed.
              </div>
            ) : (
              <div className="mt-4 h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={series} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Line
                      type="monotone"
                      dataKey="avgLatencyMs"
                      name="Avg Latency (ms)"
                      stroke="#6366f1"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        </div>

        {/* Token Consumption & Top Cited Documents */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card padding="md" className="lg:col-span-5">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Token Consumption Breakdown
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Measured prompt and completion token accounting over the selected period.
            </p>
            <dl className="mt-5 divide-y divide-slate-100 text-sm dark:divide-slate-800">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600 dark:text-slate-400">Prompt tokens</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                  {(kpis?.promptTokens ?? 0).toLocaleString()}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600 dark:text-slate-400">Completion tokens</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                  {(kpis?.completionTokens ?? 0).toLocaleString()}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="font-medium text-slate-900 dark:text-slate-100">Total tokens</dt>
                <dd className="font-mono font-semibold text-blue-600 tabular-nums dark:text-blue-400">
                  {(kpis?.totalTokens ?? 0).toLocaleString()}
                </dd>
              </div>
            </dl>
          </Card>

          <Card padding="md" className="lg:col-span-7">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Most Cited Documents
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Highest-impact knowledge artifacts ranked by verifiable answer citations.
            </p>
            {(overviewQuery.data?.topAccessedDocuments ?? []).length === 0 ? (
              <p className="mt-6 text-sm text-slate-500 dark:text-slate-400">
                No documents have been cited in answers yet.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="py-2 pr-4">Document</th>
                      <th className="py-2 px-4 text-right">Citations</th>
                      <th className="py-2 pl-4 text-right">Avg Relevance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {(overviewQuery.data?.topAccessedDocuments ?? []).map((doc) => (
                      <tr
                        key={doc.documentId}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-2.5 pr-4">
                          <button
                            type="button"
                            onClick={() => setPreviewDocId(doc.documentId)}
                            className="text-left font-medium text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400 cursor-pointer"
                          >
                            {doc.documentTitle}
                          </button>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                          {doc.citationCount}
                        </td>
                        <td className="py-2.5 pl-4 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                          {Math.round(doc.avgRelevance * 100)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>

      <DocumentPreviewModal documentId={previewDocId} onClose={() => setPreviewDocId(null)} />
    </AppShell>
  );
}
