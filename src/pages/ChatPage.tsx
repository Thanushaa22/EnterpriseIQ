import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SafeMarkdown } from '../components/ui/SafeMarkdown';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  FileText,
  History,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { extractApiErrorMessage } from '../api/client';
import {
  deleteConversationApi,
  fetchConversationDetailApi,
  fetchConversationsApi,
  fetchKnowledgeBasesApi,
  renameConversationApi,
  seedSampleKnowledgeBasesApi,
  streamRagChatApi,
  submitFeedbackApi,
  type ChatMessageItem,
  type CitationItem,
  type SearchMode,
} from '../api/enterprise.api';
import { AppShell } from '../components/layout/AppShell';
import { DocumentPreviewModal } from '../components/rag/DocumentPreviewModal';
import { Button } from '../components/ui/Button';
import { useAuth } from '../context/AuthContext';

const STARTER_PROMPTS = [
  'What is our annual PTO accrual, carryover limit, and hybrid work schedule?',
  'What are the parental leave eligibility rules and sabbatical milestones?',
  'What are the corporate travel hotel caps and daily meal per diem limits?',
  'What are the SEV-1 incident acknowledgment SLA and GDPR breach reporting timelines?',
];

export function ChatPage() {
  const { hasPermission } = useAuth();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const initialKb = searchParams.get('kb');
  const canSeedSamples =
    hasPermission('knowledge_bases', 'create') && hasPermission('documents', 'create');

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);

  // Retrieval controls
  const [selectedKbIds, setSelectedKbIds] = useState<string[]>(initialKb ? [initialKb] : []);
  const [searchMode, setSearchMode] = useState<SearchMode>('hybrid');
  const [topK, setTopK] = useState<number>(6);
  const [enableReranking, setEnableReranking] = useState<boolean>(true);
  const [enableMultiQuery, setEnableMultiQuery] = useState<boolean>(true);
  const [showControls, setShowControls] = useState<boolean>(false);
  const [showHistoryMobile, setShowHistoryMobile] = useState<boolean>(false);

  // Conversation rename state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  // Message UI states
  const [expandedCitations, setExpandedCitations] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    documentId: string;
    chunkId?: string | null;
    pageNumber?: number | null;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const kbsQuery = useQuery({
    queryKey: ['knowledge-bases'],
    queryFn: fetchKnowledgeBasesApi,
  });

  const conversationsQuery = useQuery({
    queryKey: ['conversations'],
    queryFn: fetchConversationsApi,
  });

  const conversationDetailQuery = useQuery({
    queryKey: ['conversation', activeConversationId],
    queryFn: () => fetchConversationDetailApi(activeConversationId!),
    enabled: Boolean(activeConversationId) && !isStreaming,
  });

  useEffect(() => {
    if (conversationDetailQuery.data && !isStreaming) {
      setMessages(conversationDetailQuery.data.messages);
    }
  }, [conversationDetailQuery.data, isStreaming]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming]);

  const renameMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => renameConversationApi(id, title),
    onSuccess: async () => {
      setRenamingId(null);
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteConversationApi(id),
    onSuccess: async (_data, deletedId) => {
      if (activeConversationId === deletedId) {
        setActiveConversationId(null);
        setMessages([]);
      }
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });

  const feedbackMutation = useMutation({
    mutationFn: (payload: { messageId: string; rating: 'positive' | 'negative' }) =>
      submitFeedbackApi(payload),
    onSuccess: (_data, vars) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === vars.messageId ? { ...m, userFeedback: vars.rating } : m)),
      );
    },
  });

  const seedMutation = useMutation({
    mutationFn: seedSampleKnowledgeBasesApi,
    onSuccess: async () => {
      setErrorMessage(null);
      await queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
    onError: (err) => {
      setErrorMessage(extractApiErrorMessage(err));
    },
  });

  const totalIndexedDocs = useMemo(
    () => (kbsQuery.data ?? []).reduce((sum, kb) => sum + kb.indexedDocumentCount, 0),
    [kbsQuery.data],
  );

  const handleNewConversation = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setActiveConversationId(null);
    setMessages([]);
    setErrorMessage(null);
    setShowHistoryMobile(false);
  };

  const handleToggleKb = (id: string) => {
    setSelectedKbIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || isStreaming) return;

    setErrorMessage(null);
    setInput('');
    setIsStreaming(true);

    const tempUserId = `temp-user-${Date.now()}`;
    const tempAssistantId = `temp-assistant-${Date.now()}`;
    const nowIso = new Date().toISOString();

    setMessages((prev) => [
      ...prev,
      {
        id: tempUserId,
        role: 'user',
        content: trimmed,
        citations: [],
        createdAt: nowIso,
      },
      {
        id: tempAssistantId,
        role: 'assistant',
        content: '',
        citations: [],
        createdAt: nowIso,
      },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let resolvedConversationId = activeConversationId ?? undefined;

      await streamRagChatApi(
        {
          message: trimmed,
          conversationId: resolvedConversationId,
          knowledgeBaseIds: selectedKbIds.length > 0 ? selectedKbIds : undefined,
          topK,
          searchMode,
          enableMultiQuery,
          enableReranking,
        },
        {
          onMetadata: (meta) => {
            resolvedConversationId = meta.conversationId;
            setActiveConversationId(meta.conversationId);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? {
                      ...m,
                      rewrittenQuery: meta.rewrittenQuery,
                      citations: meta.citations,
                      retrievalLatencyMs: meta.retrievalLatencyMs,
                    }
                  : m,
              ),
            );
          },
          onDelta: (chunkText) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId ? { ...m, content: m.content + chunkText } : m,
              ),
            );
          },
          onDone: (result) => {
            setActiveConversationId(result.conversationId);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? {
                      ...m,
                      id: result.messageId,
                      content: result.content,
                      citations: result.citations,
                      followUpQuestions: result.followUpQuestions,
                      grounded: result.grounded,
                      retrievalLatencyMs: result.metrics.retrievalLatencyMs,
                      responseLatencyMs: result.metrics.responseLatencyMs,
                      totalTokens: result.metrics.totalTokens,
                    }
                  : m,
              ),
            );
            setExpandedCitations((prev) => ({
              ...prev,
              [result.messageId]: result.citations.length > 0,
            }));
          },
        },
        controller.signal,
      );

      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
      await queryClient.invalidateQueries({ queryKey: ['analytics'] });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        setErrorMessage('Response generation was stopped.');
      } else {
        setErrorMessage(extractApiErrorMessage(err));
        setMessages((prev) => prev.filter((m) => m.id !== tempAssistantId || m.content.length > 0));
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const handleRegenerate = () => {
    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user');
    if (lastUserMessage) {
      void sendQuestion(lastUserMessage.content);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const openCitationPreview = (citation: CitationItem) => {
    setPreviewTarget({
      documentId: citation.documentId,
      chunkId: citation.chunkId,
      pageNumber: citation.pageNumber,
    });
  };

  const activeScopeSummary = useMemo(() => {
    if (selectedKbIds.length === 0) return 'All authorized knowledge bases';
    const names = (kbsQuery.data ?? [])
      .filter((kb) => selectedKbIds.includes(kb.id))
      .map((kb) => kb.name);
    return names.length > 0 ? names.join(', ') : `${selectedKbIds.length} selected`;
  }, [kbsQuery.data, selectedKbIds]);

  const conversationsList = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          Conversations
        </span>
        <Button variant="ghost" size="sm" onClick={handleNewConversation}>
          <Plus className="h-3.5 w-3.5" />
          <span>New</span>
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {conversationsQuery.isLoading ? (
          <div className="space-y-2 p-2">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-9 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/70"
              />
            ))}
          </div>
        ) : (conversationsQuery.data ?? []).length === 0 ? (
          <p className="px-3 py-6 text-xs text-slate-500 dark:text-slate-400">
            No saved conversations yet. Ask a question to start a new grounded thread.
          </p>
        ) : (
          <ul className="space-y-1">
            {(conversationsQuery.data ?? []).map((conv) => {
              const isActive = conv.id === activeConversationId;
              const isRenaming = renamingId === conv.id;

              return (
                <li key={conv.id}>
                  {isRenaming ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (renameText.trim()) {
                          renameMutation.mutate({ id: conv.id, title: renameText.trim() });
                        }
                      }}
                      className="flex items-center gap-1 rounded-lg border border-blue-500 bg-white px-2 py-1 dark:bg-slate-950"
                    >
                      <input
                        type="text"
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        autoFocus
                        className="w-full min-w-0 bg-transparent text-xs text-slate-900 focus:outline-none dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        aria-label="Save title"
                        className="p-1 text-blue-600 hover:text-blue-700 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Cancel rename"
                        onClick={() => setRenamingId(null)}
                        className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  ) : (
                    <div
                      className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                        isActive
                          ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveConversationId(conv.id);
                          setErrorMessage(null);
                          setShowHistoryMobile(false);
                        }}
                        className="min-w-0 flex-1 truncate text-left font-medium cursor-pointer"
                      >
                        {conv.title}
                      </button>
                      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          type="button"
                          aria-label="Rename conversation"
                          onClick={() => {
                            setRenamingId(conv.id);
                            setRenameText(conv.title);
                          }}
                          className={`rounded p-1 cursor-pointer ${
                            isActive
                              ? 'text-slate-200 hover:bg-white/10'
                              : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                          }`}
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          aria-label="Delete conversation"
                          onClick={() => deleteMutation.mutate(conv.id)}
                          className={`rounded p-1 cursor-pointer ${
                            isActive
                              ? 'text-slate-200 hover:bg-white/10'
                              : 'text-slate-400 hover:text-red-600 dark:hover:text-red-400'
                          }`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );

  return (
    <AppShell
      headerAction={
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowHistoryMobile((v) => !v)}
            className="md:hidden"
          >
            <History className="h-3.5 w-3.5" />
            <span>History</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowControls((v) => !v)}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Retrieval Settings</span>
          </Button>
          <Button variant="primary" size="sm" onClick={handleNewConversation}>
            <Plus className="h-3.5 w-3.5" />
            <span>New Chat</span>
          </Button>
        </div>
      }
    >
      <div className="flex h-[calc(100vh-8.5rem)] min-h-[540px] overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {/* Desktop conversation history rail */}
        <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-slate-50/70 md:block dark:border-slate-800 dark:bg-slate-950/50">
          {conversationsList}
        </aside>

        {/* Mobile history drawer */}
        {showHistoryMobile && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              className="fixed inset-0 bg-slate-950/50"
              onClick={() => setShowHistoryMobile(false)}
              aria-hidden="true"
            />
            <div className="relative z-10 w-72 max-w-[85vw] border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              {conversationsList}
            </div>
          </div>
        )}

        {/* Main chat canvas */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Compact Scope & Strategy Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3 text-xs dark:border-slate-800">
            <div className="min-w-0 truncate text-slate-600 dark:text-slate-400">
              <span className="font-medium text-slate-900 dark:text-slate-100">Scope:</span>{' '}
              {activeScopeSummary}
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>Mode: {searchMode}</span>
              <span aria-hidden="true">·</span>
              <span>Top-K: {topK}</span>
              <span aria-hidden="true">·</span>
              <span>Rerank: {enableReranking ? 'on' : 'off'}</span>
            </div>
          </div>

          {/* Collapsible Retrieval Controls Drawer */}
          {showControls && (
            <div className="border-b border-slate-200 bg-slate-50/80 px-5 py-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Retrieval Mode
                  </label>
                  <select
                    value={searchMode}
                    onChange={(e) => setSearchMode(e.target.value as SearchMode)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="hybrid">Hybrid (Vector + BM25 RRF)</option>
                    <option value="vector">Semantic Vector (pgvector)</option>
                    <option value="bm25">Keyword Lexical (BM25)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Top-K Passages
                  </label>
                  <select
                    value={topK}
                    onChange={(e) => setTopK(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value={4}>Top 4 passages</option>
                    <option value={6}>Top 6 passages</option>
                    <option value={10}>Top 10 passages</option>
                  </select>
                </div>

                <div className="flex flex-col justify-end gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enableReranking}
                      onChange={(e) => setEnableReranking(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Semantic Reranking</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enableMultiQuery}
                      onChange={(e) => setEnableMultiQuery(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Multi-Query Expansion</span>
                  </label>
                </div>
              </div>

              {(kbsQuery.data ?? []).length > 0 && (
                <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Filter Knowledge Bases (leave all unchecked to search full authorized corpus)
                    </span>
                    {selectedKbIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedKbIds([])}
                        className="text-xs text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                      >
                        Clear filter
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(kbsQuery.data ?? []).map((kb) => {
                      const checked = selectedKbIds.includes(kb.id);
                      return (
                        <button
                          key={kb.id}
                          type="button"
                          onClick={() => handleToggleKb(kb.id)}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                            checked
                              ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-200'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          {kb.name} ({kb.indexedDocumentCount})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Message Feed */}
          <div className="flex-1 overflow-y-auto px-5 py-6">
            {messages.length === 0 ? (
              <div className="mx-auto flex max-w-2xl flex-col justify-center py-8">
                <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                  Ask your enterprise knowledge base
                </h1>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                  Answers are synthesized strictly from documents you are authorized to access,
                  with verifiable inline citations and page-level source inspection.
                </p>

                {!kbsQuery.isLoading && totalIndexedDocs === 0 && canSeedSamples && (
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-3 text-xs text-blue-950 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-100">
                    <span>
                      Your workspace has no indexed documents yet. Load sample HR, Engineering, and
                      Legal policies to test citations immediately.
                    </span>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => seedMutation.mutate()}
                      disabled={seedMutation.isPending}
                    >
                      <Database className="h-3.5 w-3.5" />
                      <span>
                        {seedMutation.isPending ? 'Indexing Samples...' : 'Load Sample Policies'}
                      </span>
                    </Button>
                  </div>
                )}

                <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendQuestion(prompt)}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-left text-xs font-medium leading-relaxed text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-slate-800/60 cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-6">
                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const citationsOpen = expandedCitations[msg.id] ?? false;

                  if (isUser) {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div className="max-w-[85%] rounded-xl bg-slate-900 px-4 py-3 text-sm leading-relaxed text-white dark:bg-blue-600">
                          {msg.content}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={msg.id}
                      className="space-y-3 border-b border-slate-100 pb-6 last:border-b-0 dark:border-slate-800/80"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          EnterpriseIQ Assistant
                        </span>
                        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                          {msg.grounded === false && (
                            <span className="text-amber-600 dark:text-amber-400">
                              Not found in accessible docs
                            </span>
                          )}
                          {msg.responseLatencyMs ? (
                            <span>{msg.responseLatencyMs} ms</span>
                          ) : null}
                          {msg.totalTokens ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{msg.totalTokens} tokens</span>
                            </>
                          ) : null}
                        </div>
                      </div>

                      {/* Grounded Markdown Output */}
                      <div className="prose prose-sm max-w-none text-slate-800 dark:prose-invert dark:text-slate-200 prose-pre:rounded-lg prose-pre:bg-slate-900 prose-pre:text-slate-100 prose-code:font-mono prose-code:text-xs">
                        {msg.content ? (
                          <SafeMarkdown>{msg.content}</SafeMarkdown>
                        ) : (
                          <span className="text-sm text-slate-400">
                            Retrieving authorized passages and generating grounded answer...
                          </span>
                        )}
                      </div>

                      {/* Action Row */}
                      {msg.content && !msg.id.startsWith('temp-') && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleCopy(msg.id, msg.content)}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                            >
                              {copiedId === msg.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={handleRegenerate}
                              disabled={isStreaming}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              <span>Regenerate</span>
                            </button>

                            <button
                              type="button"
                              aria-label="Mark answer helpful"
                              onClick={() =>
                                feedbackMutation.mutate({ messageId: msg.id, rating: 'positive' })
                              }
                              className={`rounded-md p-1.5 transition-colors cursor-pointer ${
                                msg.userFeedback === 'positive'
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                                  : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                              }`}
                            >
                              <ThumbsUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Flag answer as unhelpful"
                              onClick={() =>
                                feedbackMutation.mutate({ messageId: msg.id, rating: 'negative' })
                              }
                              className={`rounded-md p-1.5 transition-colors cursor-pointer ${
                                msg.userFeedback === 'negative'
                                  ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-400'
                                  : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                              }`}
                            >
                              <ThumbsDown className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          {msg.citations.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedCitations((prev) => ({
                                  ...prev,
                                  [msg.id]: !citationsOpen,
                                }))
                              }
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              <span>
                                {msg.citations.length}{' '}
                                {msg.citations.length === 1 ? 'source citation' : 'source citations'}
                              </span>
                              {citationsOpen ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      )}

                      {/* Expandable Source Citations */}
                      {citationsOpen && msg.citations.length > 0 && (
                        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-slate-50/70 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/60">
                          {msg.citations.map((c) => (
                            <button
                              key={`${msg.id}-c-${c.citationIndex}`}
                              type="button"
                              onClick={() => openCitationPreview(c)}
                              className="block w-full px-3.5 py-2.5 text-left transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-900 cursor-pointer"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-medium text-slate-900 dark:text-slate-100">
                                  [{c.citationIndex}] {c.documentTitle}
                                  {c.pageNumber ? ` · Page ${c.pageNumber}` : ''}
                                  {c.sectionHeading ? ` · ${c.sectionHeading}` : ''}
                                </span>
                                <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                                  Relevance {(c.relevanceScore * 100).toFixed(0)}%
                                </span>
                              </div>
                              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                                {c.excerpt}
                              </p>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Follow-up Suggestions */}
                      {msg.followUpQuestions && msg.followUpQuestions.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {msg.followUpQuestions.map((q) => (
                            <button
                              key={q}
                              type="button"
                              disabled={isStreaming}
                              onClick={() => void sendQuestion(q)}
                              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs text-slate-700 transition-colors hover:border-blue-400 hover:text-blue-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-blue-500 dark:hover:text-blue-300 cursor-pointer"
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          {/* Error Notice */}
          {errorMessage && (
            <div className="border-t border-red-200 bg-red-50 px-5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {errorMessage}
            </div>
          )}

          {/* Prompt Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(input);
            }}
            className="border-t border-slate-200 bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="mx-auto flex max-w-3xl items-end gap-2">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendQuestion(input);
                  }
                }}
                placeholder="Ask a question about company policies, technical docs, or internal reports... (Enter to send)"
                className="max-h-40 min-h-[44px] flex-1 resize-none rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
              {isStreaming ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => abortRef.current?.abort()}
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Stop</span>
                </Button>
              ) : (
                <Button type="submit" variant="primary" size="md" disabled={!input.trim()}>
                  <Send className="h-3.5 w-3.5" />
                  <span>Send</span>
                </Button>
              )}
            </div>
          </form>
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
