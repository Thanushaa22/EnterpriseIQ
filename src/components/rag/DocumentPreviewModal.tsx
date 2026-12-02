import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, X } from 'lucide-react';
import { extractApiErrorMessage } from '../../api/client';
import {
  fetchDocumentDetailApi,
  reindexDocumentApi,
  type ChunkingStrategyName,
} from '../../api/enterprise.api';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/Button';

interface DocumentPreviewModalProps {
  documentId: string | null;
  highlightChunkId?: string | null;
  highlightPage?: number | null;
  onClose: () => void;
}

export function DocumentPreviewModal({
  documentId,
  highlightChunkId,
  highlightPage,
  onClose,
}: DocumentPreviewModalProps) {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const highlightedRef = useRef<HTMLDivElement | null>(null);
  const [viewMode, setViewMode] = useState<'chunks' | 'raw' | 'versions'>('chunks');
  const [strategy, setStrategy] = useState<ChunkingStrategyName>('recursive_character');
  const [reindexNotice, setReindexNotice] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ['document', 'detail', documentId],
    queryFn: () => fetchDocumentDetailApi(documentId!),
    enabled: Boolean(documentId),
  });

  const reindexMutation = useMutation({
    mutationFn: () =>
      reindexDocumentApi(documentId!, {
        chunkingStrategy: strategy,
        changeNotes: `Manual re-index (${strategy})`,
      }),
    onSuccess: async (res) => {
      setReindexNotice(`Re-indexed into ${res.chunkCount} chunks in ${res.durationMs}ms.`);
      await queryClient.invalidateQueries({ queryKey: ['document', 'detail', documentId] });
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
  });

  useEffect(() => {
    if (detailQuery.data?.metadataJson?.chunkingStrategy) {
      setStrategy(detailQuery.data.metadataJson.chunkingStrategy as ChunkingStrategyName);
    }
  }, [detailQuery.data?.metadataJson?.chunkingStrategy]);

  useEffect(() => {
    if (highlightedRef.current && viewMode === 'chunks') {
      highlightedRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [detailQuery.data, highlightChunkId, highlightPage, viewMode]);

  if (!documentId) return null;

  const doc = detailQuery.data;
  const canReindex = hasPermission('documents', 'update');

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50"
      role="dialog"
      aria-modal="true"
      aria-label="Document preview"
    >
      <div className="flex h-full w-full max-w-3xl flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900 dark:text-slate-50">
              {doc?.title ?? 'Loading document...'}
            </h2>
            {doc && (
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {doc.fileName} · v{doc.currentVersion} · {doc.pageCount} pages · {doc.chunkCount}{' '}
                chunks · {doc.processingStatus}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document preview"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-6 py-3 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-900">
            {(
              [
                { id: 'chunks', label: 'Indexed Passages' },
                { id: 'raw', label: 'Full Text' },
                { id: 'versions', label: 'Versions' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  viewMode === tab.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {canReindex && doc && (
            <div className="flex items-center gap-2">
              <select
                aria-label="Chunking strategy for re-index"
                value={strategy}
                onChange={(e) => setStrategy(e.target.value as ChunkingStrategyName)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="recursive_character">Recursive Character</option>
                <option value="structure_aware">Structure-Aware</option>
                <option value="semantic">Semantic</option>
                <option value="fixed_size">Fixed Size</option>
              </select>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setReindexNotice(null);
                  reindexMutation.mutate();
                }}
                disabled={reindexMutation.isPending}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${reindexMutation.isPending ? 'animate-spin' : ''}`} />
                <span>Re-index</span>
              </Button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {reindexNotice && (
            <p className="mb-4 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              {reindexNotice}
            </p>
          )}
          {reindexMutation.isError && (
            <p className="mb-4 text-xs text-red-600 dark:text-red-400">
              {extractApiErrorMessage(reindexMutation.error)}
            </p>
          )}

          {detailQuery.isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-24 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/60"
                />
              ))}
            </div>
          ) : detailQuery.isError ? (
            <p className="text-sm text-red-600 dark:text-red-400">
              {extractApiErrorMessage(detailQuery.error)}
            </p>
          ) : !doc ? null : (
            <>
              {viewMode === 'chunks' && (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {doc.chunks.map((chunk) => {
                    const isHighlighted =
                      (highlightChunkId && chunk.id === highlightChunkId) ||
                      (!highlightChunkId &&
                        highlightPage !== null &&
                        highlightPage !== undefined &&
                        chunk.pageNumber === highlightPage);

                    return (
                      <div
                        key={chunk.id}
                        ref={isHighlighted ? highlightedRef : undefined}
                        className={`py-4 first:pt-0 ${
                          isHighlighted
                            ? '-mx-3 rounded-lg bg-blue-50/90 px-3 ring-1 ring-blue-300 dark:bg-blue-950/50 dark:ring-blue-700'
                            : ''
                        }`}
                      >
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                          <span>
                            Chunk #{chunk.chunkIndex + 1} · Page {chunk.pageNumber ?? 'N/A'}
                            {chunk.sectionHeading ? ` · ${chunk.sectionHeading}` : ''}
                            {isHighlighted ? ' · Cited Passage' : ''}
                          </span>
                          <span className="font-mono">
                            {chunk.tokenCount} tokens · {chunk.chunkingStrategy}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                          {chunk.content}
                        </p>
                      </div>
                    );
                  })}
                  {doc.chunks.length === 0 && (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      No indexed passages exist for this document yet.
                    </p>
                  )}
                </div>
              )}

              {viewMode === 'raw' && (
                <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                  {doc.rawContent || 'No extracted text available.'}
                </pre>
              )}

              {viewMode === 'versions' && (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <th className="py-2 pr-4">Version</th>
                        <th className="py-2 px-4">Strategy</th>
                        <th className="py-2 px-4 text-right">Chunks</th>
                        <th className="py-2 pl-4">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {doc.versions.map((v) => (
                        <tr key={v.id}>
                          <td className="py-2.5 pr-4 font-mono text-xs font-medium text-slate-900 tabular-nums dark:text-slate-100">
                            v{v.versionNumber}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                            {v.chunkingStrategy}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                            {v.chunkCount}
                          </td>
                          <td className="py-2.5 pl-4 text-xs text-slate-600 dark:text-slate-300">
                            {v.changeNotes || '—'} ·{' '}
                            {new Date(v.createdAt).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
