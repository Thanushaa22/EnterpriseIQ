import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CloudDownload, ExternalLink, RefreshCw, Search } from 'lucide-react';
import { extractApiErrorMessage } from '../../api/client';
import {
  fetchGoogleDriveFilesApi,
  importGoogleDriveFilesApi,
  type ChunkingStrategyName,
  type GoogleDriveFileItem,
} from '../../api/enterprise.api';
import {
  clearGoogleDriveAccessToken,
  connectGoogleDrive,
  getGoogleDriveAccessToken,
} from '../../lib/firebase';
import type { CanonicalRoleName } from '../../types/enterprise';
import { Button } from '../ui/Button';

interface GoogleDriveImportPanelProps {
  knowledgeBaseId: string;
  category: string;
  tags: string[];
  chunkingStrategy: ChunkingStrategyName;
  restrictToManagers: boolean;
}

function formatBytes(bytes: number | null): string {
  if (!bytes) return 'Workspace Doc';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function GoogleDriveImportPanel({
  knowledgeBaseId,
  category,
  tags,
  chunkingStrategy,
  restrictToManagers,
}: GoogleDriveImportPanelProps) {
  const queryClient = useQueryClient();
  const [driveToken, setDriveToken] = useState<string | null>(() => getGoogleDriveAccessToken());
  const [connectedEmail, setConnectedEmail] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filesQuery = useQuery({
    queryKey: ['google-drive-files', driveToken, submittedSearch],
    queryFn: async () => {
      if (!driveToken) return [];
      try {
        return await fetchGoogleDriveFilesApi(driveToken, {
          q: submittedSearch || undefined,
          pageSize: 30,
        });
      } catch (err) {
        const msg = extractApiErrorMessage(err);
        if (msg.toLowerCase().includes('reconnect') || msg.toLowerCase().includes('expired')) {
          clearGoogleDriveAccessToken();
          setDriveToken(null);
        }
        throw err;
      }
    },
    enabled: Boolean(driveToken),
    retry: false,
  });

  const handleConnect = async () => {
    setErrorMsg(null);
    setFeedback(null);
    setConnecting(true);
    try {
      const result = await connectGoogleDrive();
      setDriveToken(result.accessToken);
      setConnectedEmail(result.email);
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err));
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = () => {
    clearGoogleDriveAccessToken();
    setDriveToken(null);
    setConnectedEmail(null);
    setSelectedIds([]);
    setFeedback(null);
    setErrorMsg(null);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 10) return prev;
      return [...prev, id];
    });
  };

  const importMutation = useMutation({
    mutationFn: async () => {
      if (!driveToken) {
        throw new Error('Connect your Google Drive account first.');
      }
      if (!knowledgeBaseId) {
        throw new Error('Select a target knowledge base before importing.');
      }
      if (selectedIds.length === 0) {
        throw new Error('Select at least one Google Drive file to import.');
      }
      const allowedRoles: CanonicalRoleName[] | undefined = restrictToManagers
        ? ['super_admin', 'org_admin', 'manager']
        : undefined;

      return importGoogleDriveFilesApi(driveToken, {
        fileIds: selectedIds,
        knowledgeBaseId,
        category: category.trim() || undefined,
        tags,
        allowedRoles,
        chunkingStrategy,
      });
    },
    onSuccess: async (res) => {
      setErrorMsg(null);
      const indexed = res.results.filter((r) => r.status === 'indexed').length;
      const updated = res.results.filter((r) => r.status === 'updated').length;
      const duplicates = res.results.filter((r) => r.status === 'duplicate').length;
      const failed = res.results.filter((r) => r.status === 'failed');
      const totalChunks = res.results.reduce((sum, r) => sum + (r.chunkCount ?? 0), 0);

      const parts: string[] = [];
      if (indexed > 0) parts.push(`${indexed} newly indexed`);
      if (updated > 0) parts.push(`${updated} re-synced to new version`);
      if (duplicates > 0) parts.push(`${duplicates} unchanged`);
      if (failed.length > 0) parts.push(`${failed.length} failed`);

      setFeedback(
        `Google Drive sync complete: ${parts.join(', ')}${totalChunks > 0 ? ` (${totalChunks} vector chunks)` : ''}.`,
      );
      if (failed.length > 0) {
        setErrorMsg(failed.map((f) => `${f.fileName}: ${f.message ?? 'Failed'}`).join(' · '));
      }
      setSelectedIds([]);
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      await queryClient.invalidateQueries({ queryKey: ['analytics'] });
      await queryClient.invalidateQueries({ queryKey: ['google-drive-files'] });
    },
    onError: (err) => {
      setFeedback(null);
      const msg = extractApiErrorMessage(err);
      if (msg.toLowerCase().includes('reconnect') || msg.toLowerCase().includes('expired')) {
        clearGoogleDriveAccessToken();
        setDriveToken(null);
      }
      setErrorMsg(msg);
    },
  });

  if (!driveToken) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/50 px-6 py-8 text-center dark:border-slate-700 dark:bg-slate-950/40">
        <CloudDownload className="h-5 w-5 text-slate-500 dark:text-slate-400" />
        <p className="mt-2 text-sm font-medium text-slate-900 dark:text-slate-100">
          Import and re-sync documents directly from Google Drive
        </p>
        <p className="mt-1 max-w-lg text-xs text-slate-500 dark:text-slate-400">
          Grant read-only access to browse Google Docs, Sheets, Slides, PDFs, DOCX, PPTX, CSV, and
          Markdown files. Re-importing an existing file creates a new version and refreshes its
          pgvector embeddings.
        </p>
        <div className="mt-4">
          <Button variant="secondary" size="sm" onClick={handleConnect} disabled={connecting}>
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.85z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.29v3.1A12 12 0 0 0 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l3.99-3.1z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l3.99 3.1c.95-2.84 3.6-4.96 6.72-4.96z"
              />
            </svg>
            <span>{connecting ? 'Connecting...' : 'Sign in with Google Drive'}</span>
          </Button>
        </div>
        {errorMsg && <p className="mt-3 text-xs text-red-600 dark:text-red-400">{errorMsg}</p>}
      </div>
    );
  }

  const files: GoogleDriveFileItem[] = filesQuery.data ?? [];

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/40 p-4 dark:border-slate-800 dark:bg-slate-950/40">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-600 dark:text-slate-300">
          Google Drive connected{connectedEmail ? ` (${connectedEmail})` : ''} · Read-only sync
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void filesQuery.refetch()}
            disabled={filesQuery.isFetching}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${filesQuery.isFetching ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={handleDisconnect}>
            Disconnect
          </Button>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSubmittedSearch(searchTerm.trim());
        }}
        className="flex items-center gap-2"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter Google Drive files by title..."
            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
        <Button type="submit" variant="secondary" size="sm">
          Search
        </Button>
      </form>

      {filesQuery.isLoading ? (
        <div className="space-y-2 py-2">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-9 animate-pulse rounded-lg bg-slate-200/70 dark:bg-slate-800/70"
            />
          ))}
        </div>
      ) : filesQuery.isError ? (
        <p className="text-xs text-red-600 dark:text-red-400">
          {extractApiErrorMessage(filesQuery.error)}
        </p>
      ) : files.length === 0 ? (
        <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
          No compatible Google Docs, Sheets, Slides, PDF, DOCX, PPTX, CSV, or Markdown files found.
        </p>
      ) : (
        <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950">
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="w-8 py-2 pl-3 pr-2">
                  <span className="sr-only">Select</span>
                </th>
                <th className="py-2 pr-3 font-medium">File</th>
                <th className="py-2 px-3 font-medium">Type</th>
                <th className="py-2 px-3 font-medium">Sync State</th>
                <th className="py-2 pl-2 pr-3 text-right font-medium">Modified</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {files.map((file) => {
                const checked = selectedIds.includes(file.id);
                return (
                  <tr
                    key={file.id}
                    onClick={() => toggleSelect(file.id)}
                    className={`cursor-pointer transition-colors ${
                      checked
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2 pl-3 pr-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(file.id)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Select ${file.name}`}
                      />
                    </td>
                    <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                      <div className="flex items-center gap-1.5">
                        <span className="max-w-xs truncate">{file.name}</span>
                        {file.webViewLink && file.webViewLink.startsWith('https://') && (
                          <a
                            href={file.webViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Open ${file.name} in Google Drive`}
                            className="text-slate-400 hover:text-blue-600 dark:hover:text-blue-400"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {file.fileTypeLabel} · {formatBytes(file.sizeBytes)}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {file.alreadyImported ? (
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">
                          Synced
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">Not imported</span>
                      )}
                    </td>
                    <td className="py-2 pl-2 pr-3 text-right font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {file.modifiedTime
                        ? new Date(file.modifiedTime).toLocaleDateString()
                        : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {selectedIds.length > 0
            ? `${selectedIds.length} file(s) selected (max 10 per sync)`
            : 'Select files above to import or re-sync into the chosen knowledge base.'}
        </p>
        <Button
          variant="primary"
          size="sm"
          onClick={() => importMutation.mutate()}
          disabled={selectedIds.length === 0 || importMutation.isPending}
        >
          {importMutation.isPending
            ? 'Importing & Embedding...'
            : `Import & Index (${selectedIds.length})`}
        </Button>
      </div>

      {errorMsg && <p className="text-xs text-red-600 dark:text-red-400">{errorMsg}</p>}
      {feedback && <p className="text-xs text-emerald-700 dark:text-emerald-400">{feedback}</p>}
    </div>
  );
}
