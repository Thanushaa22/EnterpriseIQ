import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Database, RefreshCw } from 'lucide-react';
import { extractApiErrorMessage } from '../api/client';
import {
  fetchAnalyticsOverviewApi,
  fetchKnowledgeBasesApi,
  fetchUsageTrendsApi,
  seedSampleKnowledgeBasesApi,
} from '../api/enterprise.api';
import { AppShell } from '../components/layout/AppShell';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { SectionHeader } from '../components/ui/SectionHeader';
import { useAuth } from '../context/AuthContext';

export function DashboardPage() {
  const { session, hasPermission } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [days, setDays] = useState<number>(30);
  const [knowledgeBaseId, setKnowledgeBaseId] = useState<string>('');
  const [seedFeedback, setSeedFeedback] = useState<string | null>(null);
  const [seedError, setSeedError] = useState<string | null>(null);

  const canSeedSamples =
    hasPermission('knowledge_bases', 'create') && hasPermission('documents', 'create');

  const seedMutation = useMutation({
    mutationFn: seedSampleKnowledgeBasesApi,
    onSuccess: async (res) => {
      setSeedError(null);
      setSeedFeedback(
        `Indexed ${res.documentsIndexed} sample policy document(s) across ${res.knowledgeBasesCreated} knowledge base(s) (${res.totalChunks} vector chunks).`,
      );
      await queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
    onError: (err) => {
      setSeedFeedback(null);
      setSeedError(extractApiErrorMessage(err));
    },
  });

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

  const kpis = overviewQuery.data?.kpis;
  const series = trendsQuery.data?.series ?? [];
  const isFetching = overviewQuery.isFetching || trendsQuery.isFetching;

  const handleRefresh = () => {
    void overviewQuery.refetch();
    void trendsQuery.refetch();
    void kbsQuery.refetch();
  };

  return (
    <AppShell
      headerAction={
        <Button variant="primary" size="sm" onClick={() => navigate('/chat')}>
          <span>Ask Assistant</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      }
    >
      <div className="space-y-8">
        <SectionHeader
          meta={`${session?.organization.name ?? 'Organization'} · ${session?.role.displayName ?? ''}`}
          title="Enterprise Knowledge Overview"
          description="Live organizational document corpus, query activity, retrieval latency, and knowledge base utilization."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
                {[7, 30, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDays(d)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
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
                aria-label="Filter by knowledge base"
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

        {overviewQuery.isError && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
          >
            {extractApiErrorMessage(overviewQuery.error)}
          </div>
        )}

        {/* 6 Real Backend KPIs */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Card padding="sm">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Documents Uploaded
            </p>
            <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {overviewQuery.isLoading ? '—' : (kpis?.totalDocuments ?? 0).toLocaleString()}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {kpis
                ? `${kpis.indexedDocuments} indexed · ${kpis.processingDocuments} processing · ${kpis.failedDocuments} failed`
                : 'Loading status...'}
            </p>
          </Card>

          <Card padding="sm">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Knowledge Bases
            </p>
            <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {overviewQuery.isLoading ? '—' : (kpis?.totalKnowledgeBases ?? 0).toLocaleString()}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {(kpis?.totalChunks ?? 0).toLocaleString()} indexed vector chunks
            </p>
          </Card>

          <Card padding="sm">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Questions Asked ({days}d)
            </p>
            <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {overviewQuery.isLoading ? '—' : (kpis?.totalQuestionsAsked ?? 0).toLocaleString()}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {(kpis?.activeEmployees ?? 0).toLocaleString()} active workspace members
            </p>
          </Card>

          <Card padding="sm">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Retrieval Success Rate
            </p>
            <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {overviewQuery.isLoading
                ? '—'
                : kpis?.retrievalSuccessRate !== null && kpis?.retrievalSuccessRate !== undefined
                  ? `${kpis.retrievalSuccessRate}%`
                  : 'No queries yet'}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {kpis
                ? `${kpis.successfulQueries} grounded · ${kpis.failedQueries} ungrounded`
                : '—'}
            </p>
          </Card>

          <Card padding="sm">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              AI Response Latency
            </p>
            <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {overviewQuery.isLoading
                ? '—'
                : kpis && kpis.totalQuestionsAsked > 0
                  ? `${kpis.avgResponseLatencyMs.toLocaleString()} ms`
                  : '—'}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              Retrieval avg: {kpis?.avgRetrievalLatencyMs ?? 0} ms
            </p>
          </Card>

          <Card padding="sm">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Token Usage & Feedback
            </p>
            <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {overviewQuery.isLoading ? '—' : (kpis?.totalTokens ?? 0).toLocaleString()}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              Feedback: {kpis?.positiveFeedback ?? 0} helpful · {kpis?.negativeFeedback ?? 0} flagged
            </p>
          </Card>
        </div>

        {seedFeedback && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
            <span>{seedFeedback}</span>
            <Button variant="secondary" size="sm" onClick={() => navigate('/chat')}>
              Ask AI Assistant
            </Button>
          </div>
        )}
        {seedError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
            {seedError}
          </div>
        )}

        {/* Empty onboarding banner when organization has zero documents */}
        {!overviewQuery.isLoading && (kpis?.totalDocuments ?? 0) === 0 && (
          <Card padding="md">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  Initialize your organizational knowledge base
                </h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Load our pre-built HR, Engineering Security, and Legal policy pack with real
                  vector embeddings, or upload company files from disk or Google Drive.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canSeedSamples && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setSeedFeedback(null);
                      setSeedError(null);
                      seedMutation.mutate();
                    }}
                    disabled={seedMutation.isPending}
                  >
                    <Database className="h-3.5 w-3.5" />
                    <span>
                      {seedMutation.isPending ? 'Indexing Samples...' : 'Load Sample Policies'}
                    </span>
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate('/documents?source=google-drive')}
                >
                  Import from Google Drive
                </Button>
                <Button variant="ghost" size="sm" onClick={() => navigate('/documents')}>
                  Upload Files
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* Usage trends chart */}
        <Card padding="md">
          <div className="mb-4 flex items-baseline justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Knowledge Usage Trends
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Daily natural-language queries and document ingestion events over the last {days}{' '}
                days.
              </p>
            </div>
          </div>

          {series.length === 0 ? (
            <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-200 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Usage trends will populate automatically as your team uploads documents and asks
              questions.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="queries"
                    name="Queries"
                    stroke="#2563eb"
                    fill="#2563eb"
                    fillOpacity={0.14}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="uploads"
                    name="Uploads"
                    stroke="#6366f1"
                    fill="#6366f1"
                    fillOpacity={0.1}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        {/* Bottom 2-column split: Most-Used KBs & Recent Queries */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card padding="md">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Most-Used Knowledge Bases
              </h3>
              <Button variant="ghost" size="sm" onClick={() => navigate('/knowledge-bases')}>
                Manage
              </Button>
            </div>

            {(overviewQuery.data?.mostUsedKnowledgeBases ?? []).length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No knowledge bases created yet.
              </p>
            ) : (
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-3">Knowledge Base</th>
                    <th className="py-2 px-3 text-right">Docs</th>
                    <th className="py-2 pl-3 text-right">Queries</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {(overviewQuery.data?.mostUsedKnowledgeBases ?? []).map((kb) => (
                    <tr key={kb.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{kb.name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {kb.department}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                        {kb.documentCount}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100">
                        {kb.queryCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card padding="md">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Recent Queries
              </h3>
              <Button variant="ghost" size="sm" onClick={() => navigate('/chat')}>
                Open Chat
              </Button>
            </div>

            {(overviewQuery.data?.recentQueries ?? []).length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No questions have been asked in this period yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {(overviewQuery.data?.recentQueries ?? []).map((item) => (
                  <li key={item.id} className="py-2.5 first:pt-0 last:pb-0">
                    <p className="line-clamp-2 text-sm text-slate-900 dark:text-slate-100">
                      {item.query}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {item.userName} · {new Date(item.createdAt).toLocaleString()}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
