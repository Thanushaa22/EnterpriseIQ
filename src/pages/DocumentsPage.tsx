import { useRef, useState, type DragEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, FileText, RefreshCw, Search, Trash2, Upload } from 'lucide-react';
import { extractApiErrorMessage } from '../api/client';
import {
  deleteDocumentApi,
  fetchDocumentsApi,
  fetchKnowledgeBasesApi,
  reindexDocumentApi,
  uploadDocumentsApi,
  type ChunkingStrategyName,
} from '../api/enterprise.api';
import { AppShell } from '../components/layout/AppShell';
import { DocumentPreviewModal } from '../components/rag/DocumentPreviewModal';
import { GoogleDriveImportPanel } from '../components/rag/GoogleDriveImportPanel';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { SectionHeader } from '../components/ui/SectionHeader';
import { useAuth } from '../context/AuthContext';
import type { CanonicalRoleName } from '../types/enterprise';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentsPage() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedKbFilter = searchParams.get('kb') ?? '';
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);

  // Upload state
  const [uploadKbId, setUploadKbId] = useState(selectedKbFilter);
  const [uploadCategory, setUploadCategory] = useState('');
  const [uploadTags, setUploadTags] = useState('');
  const [uploadStrategy, setUploadStrategy] =
    useState<ChunkingStrategyName>('recursive_character');
  const [restrictToManagers, setRestrictToManagers] = useState(false);
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [ingestSource, setIngestSource] = useState<'local' | 'google-drive'>(() =>
    searchParams.get('source') === 'google-drive' ? 'google-drive' : 'local',
  );

  const canUpload = hasPermission('documents', 'create');
  const canUpdate = hasPermission('documents', 'update');
  const canDelete = hasPermission('documents', 'delete');

  const kbsQuery = useQuery({
    queryKey: ['knowledge-bases'],
    queryFn: fetchKnowledgeBasesApi,
  });

  const activeUploadKbId = uploadKbId || selectedKbFilter || kbsQuery.data?.[0]?.id || '';

  const docsQuery = useQuery({
    queryKey: ['documents', selectedKbFilter, statusFilter, search],
    queryFn: () =>
      fetchDocumentsApi({
        knowledgeBaseId: selectedKbFilter || undefined,
        status: statusFilter || undefined,
        search: search || undefined,
      }),
  });

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!activeUploadKbId) {
        throw new Error('Create or select a target knowledge base before uploading.');
      }
      if (queuedFiles.length === 0) {
        throw new Error('Select one or more files to upload.');
      }
      const allowedRoles: CanonicalRoleName[] | undefined = restrictToManagers
        ? ['super_admin', 'org_admin', 'manager']
        : undefined;

      return uploadDocumentsApi({
        files: queuedFiles,
        knowledgeBaseId: activeUploadKbId,
        category: uploadCategory.trim() || undefined,
        tags: uploadTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        allowedRoles,
        chunkingStrategy: uploadStrategy,
      });
    },
    onSuccess: async (res) => {
      setUploadError(null);
      const duplicates = res.results.filter((r) => r.duplicate).length;
      const indexed = res.results.length - duplicates;
      const totalChunks = res.results.reduce((sum, r) => sum + (r.chunkCount ?? 0), 0);
      setUploadFeedback(
        `Processed ${res.uploaded} file(s): ${indexed} newly indexed (${totalChunks} vector chunks)${
          duplicates > 0 ? `, ${duplicates} duplicate(s) skipped` : ''
        }.`,
      );
      setQueuedFiles([]);
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      await queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
    onError: (err) => {
      setUploadFeedback(null);
      setUploadError(extractApiErrorMessage(err));
    },
  });

  const reindexMutation = useMutation({
    mutationFn: (id: string) => reindexDocumentApi(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteDocumentApi,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      await queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
  });

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList) return;
    setQueuedFiles((prev) => [...prev, ...Array.from(fileList)].slice(0, 10));
    setUploadError(null);
    setUploadFeedback(null);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    handleFilesSelected(e.dataTransfer.files);
  };

  const kbs = kbsQuery.data ?? [];
  const docs = docsQuery.data ?? [];

  return (
    <AppShell>
      <div className="space-y-6">
        <SectionHeader
          meta="Document Ingestion & Vector Indexing"
          title="Enterprise Documents"
          description="Upload PDF, DOCX, PPTX, CSV, TXT, or Markdown files. Files are parsed with page preservation, chunked, embedded with Gemini, and stored in pgvector."
        />

        {/* Drag-and-drop ingestion panel */}
        {canUpload && (
          <Card padding="md">
            {kbs.length === 0 ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Create a knowledge base first so uploaded documents have a governance scope.
                </p>
                <Button variant="primary" size="sm" onClick={() => navigate('/knowledge-bases')}>
                  Create Knowledge Base
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label
                      htmlFor="upload-kb"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Target knowledge base
                    </label>
                    <select
                      id="upload-kb"
                      value={activeUploadKbId}
                      onChange={(e) => setUploadKbId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      {kbs.map((kb) => (
                        <option key={kb.id} value={kb.id}>
                          {kb.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="upload-strategy"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Chunking strategy
                    </label>
                    <select
                      id="upload-strategy"
                      value={uploadStrategy}
                      onChange={(e) => setUploadStrategy(e.target.value as ChunkingStrategyName)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="recursive_character">Recursive Character</option>
                      <option value="structure_aware">Structure-Aware</option>
                      <option value="semantic">Semantic</option>
                      <option value="fixed_size">Fixed Size</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="upload-category"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Category
                    </label>
                    <input
                      id="upload-category"
                      type="text"
                      value={uploadCategory}
                      onChange={(e) => setUploadCategory(e.target.value)}
                      placeholder="Policy, Architecture, SOP"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="upload-tags"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Tags
                    </label>
                    <input
                      id="upload-tags"
                      type="text"
                      value={uploadTags}
                      onChange={(e) => setUploadTags(e.target.value)}
                      placeholder="leave, security, v2"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div
                  role="tablist"
                  aria-label="Document ingestion source"
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={ingestSource === 'local'}
                    onClick={() => setIngestSource('local')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      ingestSource === 'local'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    Upload Local Files
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={ingestSource === 'google-drive'}
                    onClick={() => setIngestSource('google-drive')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      ingestSource === 'google-drive'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    Import from Google Drive
                  </button>
                </div>

                {ingestSource === 'google-drive' ? (
                  <GoogleDriveImportPanel
                    knowledgeBaseId={activeUploadKbId}
                    category={uploadCategory}
                    tags={uploadTags
                      .split(',')
                      .map((t) => t.trim())
                      .filter(Boolean)}
                    chunkingStrategy={uploadStrategy}
                    restrictToManagers={restrictToManagers}
                  />
                ) : (
                  <>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-7 text-center transition-colors ${
                    isDragging
                      ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                      : 'border-slate-300 bg-slate-50/50 dark:border-slate-700 dark:bg-slate-950/40'
                  }`}
                >
                  <Upload className="h-5 w-5 text-slate-500 dark:text-slate-400" />
                  <p className="mt-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                    Drag and drop company documents here, or browse files
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    PDF (with automatic scanned-PDF OCR), DOCX, PPTX, CSV, TXT, Markdown · Up to
                    25 MB per file
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.docx,.pptx,.csv,.txt,.md,.markdown"
                    onChange={(e) => handleFilesSelected(e.target.files)}
                    className="hidden"
                  />
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Select Files
                    </Button>
                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={restrictToManagers}
                        onChange={(e) => setRestrictToManagers(e.target.checked)}
                      />
                      <span>Restrict to Managers & Admins only</span>
                    </label>
                  </div>
                </div>

                {queuedFiles.length > 0 && (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Ready to ingest ({queuedFiles.length}):{' '}
                      {queuedFiles.map((f) => `${f.name} (${formatBytes(f.size)})`).join(' · ')}
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setQueuedFiles([])}
                        disabled={uploadMutation.isPending}
                      >
                        Clear
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => uploadMutation.mutate()}
                        disabled={uploadMutation.isPending}
                      >
                        {uploadMutation.isPending
                          ? 'Parsing & Embedding...'
                          : `Upload & Index (${queuedFiles.length})`}
                      </Button>
                    </div>
                  </div>
                )}

                {uploadError && (
                  <p className="text-xs text-red-600 dark:text-red-400">{uploadError}</p>
                )}
                {uploadFeedback && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">{uploadFeedback}</p>
                )}
                  </>
                )}
              </div>
            )}
          </Card>
        )}

        {/* Filter bar */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search titles, filenames, or tags..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by knowledge base"
              value={selectedKbFilter}
              onChange={(e) => {
                if (e.target.value) {
                  setSearchParams({ kb: e.target.value });
                } else {
                  setSearchParams({});
                }
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="">All knowledge bases</option>
              {kbs.map((kb) => (
                <option key={kb.id} value={kb.id}>
                  {kb.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by processing status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="">All statuses</option>
              <option value="indexed">Indexed</option>
              <option value="processing">Processing</option>
              <option value="uploaded">Uploaded</option>
              <option value="failed">Failed</option>
            </select>
          </div>
        </div>

        {/* Documents table */}
        {docsQuery.isLoading ? (
          <Card padding="md">
            <div className="space-y-3">
              {[1, 2, 3].map((r) => (
                <div
                  key={r}
                  className="h-12 animate-pulse rounded bg-slate-100 dark:bg-slate-800/60"
                />
              ))}
            </div>
          </Card>
        ) : docs.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-5 w-5" />}
            title="No documents indexed yet"
            description="Upload company PDFs, Word specs, PowerPoint decks, CSVs, or Markdown runbooks above to generate vector embeddings and make them searchable."
          />
        ) : (
          <Card padding="none">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-3 pl-5 pr-4">Document</th>
                    <th className="py-3 px-4">Knowledge Base</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Chunks / Ver</th>
                    <th className="py-3 pl-4 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {docs.map((doc) => (
                    <tr
                      key={doc.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-3 pl-5 pr-4">
                        <button
                          type="button"
                          onClick={() => setPreviewDocId(doc.id)}
                          className="text-left font-medium text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400 cursor-pointer"
                        >
                          {doc.title}
                        </button>
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                          {doc.fileName} · {formatBytes(doc.fileSizeBytes)} · {doc.category}
                          {doc.metadataJson?.source === 'google_drive' ? ' · Google Drive' : ''}
                          {doc.allowedRoles ? ' · Restricted' : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        {doc.knowledgeBaseName ?? '—'}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                        <span
                          className={
                            doc.processingStatus === 'indexed'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : doc.processingStatus === 'failed'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-400'
                          }
                        >
                          {doc.processingStatus === 'indexed'
                            ? 'Indexed'
                            : doc.processingStatus === 'failed'
                              ? 'Failed'
                              : doc.processingStatus === 'processing'
                                ? 'Processing'
                                : 'Uploaded'}
                        </span>
                        {doc.processingError && (
                          <p className="mt-0.5 max-w-xs truncate text-[11px] font-normal text-red-500">
                            {doc.processingError}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap dark:text-slate-300">
                        {doc.chunkCount} chunks · v{doc.currentVersion}
                      </td>
                      <td className="py-3 pl-4 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewDocId(doc.id)}
                            aria-label={`Preview ${doc.title}`}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          {canUpdate && (
                            <button
                              type="button"
                              onClick={() => reindexMutation.mutate(doc.id)}
                              disabled={reindexMutation.isPending}
                              aria-label={`Re-index ${doc.title}`}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => deleteMutation.mutate(doc.id)}
                              disabled={deleteMutation.isPending}
                              aria-label={`Delete ${doc.title}`}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>

      <DocumentPreviewModal
        documentId={previewDocId}
        onClose={() => setPreviewDocId(null)}
      />
    </AppShell>
  );
}
