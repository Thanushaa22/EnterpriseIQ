import { apiClient, getAccessToken } from './client';
import type { CanonicalRoleName } from '../types/enterprise';

export type ChunkingStrategyName =
  | 'fixed_size'
  | 'recursive_character'
  | 'semantic'
  | 'structure_aware';

export type SearchMode = 'hybrid' | 'vector' | 'bm25';

export type MultiDocOperation =
  | 'summarize'
  | 'cross_doc_qa'
  | 'compare_documents'
  | 'compare_policies'
  | 'extract_info'
  | 'meeting_summary'
  | 'technical_search'
  | 'structured_report';

export interface KnowledgeBaseItem {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description: string;
  department: string;
  visibility: 'organization' | 'restricted' | 'private';
  allowedRoles: string[];
  tags: string[];
  chunkingStrategy: ChunkingStrategyName;
  documentCount: number;
  indexedDocumentCount: number;
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentItem {
  id: string;
  organizationId: string;
  knowledgeBaseId: string;
  knowledgeBaseName?: string;
  knowledgeBaseDepartment?: string;
  title: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  checksumSha256: string;
  category: string;
  tags: string[];
  metadataJson: Record<string, unknown>;
  processingStatus: 'uploaded' | 'processing' | 'indexed' | 'failed';
  processingError: string | null;
  pageCount: number;
  chunkCount: number;
  currentVersion: number;
  allowedRoles: string[] | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentChunkItem {
  id: string;
  chunkIndex: number;
  pageNumber: number | null;
  sectionHeading: string | null;
  content: string;
  tokenCount: number;
  chunkingStrategy: string;
}

export interface DocumentVersionItem {
  id: string;
  versionNumber: number;
  checksumSha256: string;
  fileSizeBytes: number;
  chunkingStrategy: string;
  chunkCount: number;
  changeNotes: string | null;
  createdAt: string;
}

export interface DocumentDetail extends DocumentItem {
  rawContent: string | null;
  versions: DocumentVersionItem[];
  chunks: DocumentChunkItem[];
}

export interface CitationItem {
  id?: string;
  citationIndex: number;
  documentId: string;
  chunkId: string | null;
  documentTitle: string;
  fileName?: string;
  knowledgeBaseName?: string;
  pageNumber: number | null;
  sectionHeading?: string | null;
  excerpt: string;
  relevanceScore: number;
}

export interface ConversationSummary {
  id: string;
  title: string;
  knowledgeBaseIds: string[];
  mode: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  rewrittenQuery?: string | null;
  modelUsed?: string | null;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  retrievalLatencyMs?: number;
  responseLatencyMs?: number;
  grounded?: boolean;
  followUpQuestions?: string[];
  citations: CitationItem[];
  userFeedback?: 'positive' | 'negative' | null;
  createdAt: string;
}

export interface ConversationDetail extends ConversationSummary {
  messages: ChatMessageItem[];
}

export interface AnalyticsOverview {
  periodDays: number;
  kpis: {
    totalDocuments: number;
    indexedDocuments: number;
    processingDocuments: number;
    uploadedDocuments: number;
    failedDocuments: number;
    totalChunks: number;
    totalKnowledgeBases: number;
    activeEmployees: number;
    totalQuestionsAsked: number;
    successfulQueries: number;
    failedQueries: number;
    retrievalSuccessRate: number | null;
    avgRetrievalLatencyMs: number;
    avgResponseLatencyMs: number;
    totalTokens: number;
    promptTokens: number;
    completionTokens: number;
    positiveFeedback: number;
    negativeFeedback: number;
  };
  mostUsedKnowledgeBases: Array<{
    id: string;
    name: string;
    department: string;
    documentCount: number;
    queryCount: number;
  }>;
  topAccessedDocuments: Array<{
    documentId: string;
    documentTitle: string;
    citationCount: number;
    avgRelevance: number;
  }>;
  recentQueries: Array<{
    id: string;
    query: string;
    userName: string;
    createdAt: string;
  }>;
}

export interface UsageTrendPoint {
  date: string;
  queries: number;
  uploads: number;
  failed: number;
  avgLatencyMs: number;
  tokens: number;
}

export interface PerformanceAnalytics {
  periodDays: number;
  avgRetrievalLatencyMs: number;
  avgResponseLatencyMs: number;
  groundedAnswers: number;
  ungroundedAnswers: number;
  groundingRate: number | null;
  totalTokens: number;
  evaluationRuns: number;
  avgRetrievalPrecision: number | null;
  avgAnswerFaithfulness: number | null;
}

export interface AuditLogItem {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ipAddress: string | null;
  detailsJson: Record<string, unknown>;
  createdAt: string;
  actorName: string | null;
  actorEmail: string | null;
}

export interface OrganizationAiConfig {
  defaultTopK: number;
  defaultChunkingStrategy: ChunkingStrategyName;
  defaultSearchMode: SearchMode;
  enableReranking: boolean;
  enableMultiQuery: boolean;
  enableContextCompression: boolean;
}

export interface EvaluationTestCase {
  question: string;
  expectedDocumentIds: string[];
  expectedKeywords?: string[];
  groundTruthAnswer?: string;
}

export interface StrategyEvaluationSummary {
  label: string;
  searchMode: SearchMode;
  enableReranking: boolean;
  topK: number;
  avgPrecisionAtK: number;
  avgRecallAtK: number;
  avgContextPrecision: number;
  avgContextRecall: number;
  avgAnswerRelevancy: number;
  avgFaithfulness: number;
  avgRetrievalLatencyMs: number;
  avgResponseLatencyMs: number;
  cases: Array<{
    question: string;
    precisionAtK: number;
    recallAtK: number;
    contextPrecision: number;
    contextRecall: number;
    answerRelevancy: number;
    faithfulness: number;
    retrievalLatencyMs: number;
    responseLatencyMs: number;
    retrievedDocumentIds: string[];
    generatedAnswer: string;
  }>;
}

export interface EvaluationReport {
  evaluatedAt: string;
  testCaseCount: number;
  strategies: StrategyEvaluationSummary[];
}

// Knowledge Bases
export async function fetchKnowledgeBasesApi(): Promise<KnowledgeBaseItem[]> {
  const { data } = await apiClient.get<{ knowledgeBases: KnowledgeBaseItem[] }>('/knowledge-bases');
  return data.knowledgeBases;
}

export async function createKnowledgeBaseApi(payload: {
  name: string;
  description?: string;
  department?: string;
  visibility?: 'organization' | 'restricted' | 'private';
  allowedRoles?: CanonicalRoleName[];
  tags?: string[];
  chunkingStrategy?: ChunkingStrategyName;
}): Promise<KnowledgeBaseItem> {
  const { data } = await apiClient.post<{ knowledgeBase: KnowledgeBaseItem }>(
    '/knowledge-bases',
    payload,
  );
  return data.knowledgeBase;
}

export async function updateKnowledgeBaseApi(
  id: string,
  payload: Partial<{
    name: string;
    description: string;
    department: string;
    visibility: 'organization' | 'restricted' | 'private';
    allowedRoles: CanonicalRoleName[];
    tags: string[];
    chunkingStrategy: ChunkingStrategyName;
  }>,
): Promise<KnowledgeBaseItem> {
  const { data } = await apiClient.put<{ knowledgeBase: KnowledgeBaseItem }>(
    `/knowledge-bases/${id}`,
    payload,
  );
  return data.knowledgeBase;
}

export async function deleteKnowledgeBaseApi(id: string): Promise<void> {
  await apiClient.delete(`/knowledge-bases/${id}`);
}

// Documents
export async function fetchDocumentsApi(params?: {
  knowledgeBaseId?: string;
  category?: string;
  status?: string;
  search?: string;
}): Promise<DocumentItem[]> {
  const { data } = await apiClient.get<{ documents: DocumentItem[] }>('/documents', { params });
  return data.documents;
}

export async function fetchDocumentDetailApi(id: string): Promise<DocumentDetail> {
  const { data } = await apiClient.get<{ document: DocumentDetail }>(`/documents/${id}`);
  return data.document;
}

export async function uploadDocumentsApi(payload: {
  files: File[];
  knowledgeBaseId: string;
  category?: string;
  tags?: string[];
  allowedRoles?: CanonicalRoleName[];
  chunkingStrategy?: ChunkingStrategyName;
  changeNotes?: string;
}): Promise<{
  uploaded: number;
  results: Array<{
    document: DocumentItem;
    duplicate: boolean;
    message?: string;
    usedOcr?: boolean;
    chunkCount?: number;
  }>;
}> {
  const formData = new FormData();
  payload.files.forEach((f) => formData.append('files', f));
  formData.append('knowledgeBaseId', payload.knowledgeBaseId);
  if (payload.category) formData.append('category', payload.category);
  if (payload.tags && payload.tags.length > 0) formData.append('tags', JSON.stringify(payload.tags));
  if (payload.allowedRoles && payload.allowedRoles.length > 0) {
    formData.append('allowedRoles', JSON.stringify(payload.allowedRoles));
  }
  if (payload.chunkingStrategy) formData.append('chunkingStrategy', payload.chunkingStrategy);
  if (payload.changeNotes) formData.append('changeNotes', payload.changeNotes);

  const { data } = await apiClient.post('/documents/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120_000,
  });
  return data;
}

export async function reindexDocumentApi(
  id: string,
  payload?: { chunkingStrategy?: ChunkingStrategyName; changeNotes?: string },
): Promise<{ document: DocumentItem; chunkCount: number; durationMs: number }> {
  const { data } = await apiClient.post(`/documents/${id}/reindex`, payload ?? {}, {
    timeout: 120_000,
  });
  return data;
}

export async function deleteDocumentApi(id: string): Promise<void> {
  await apiClient.delete(`/documents/${id}`);
}

// Conversations & Streaming RAG Chat
export async function fetchConversationsApi(): Promise<ConversationSummary[]> {
  const { data } = await apiClient.get<{ conversations: ConversationSummary[] }>('/conversations');
  return data.conversations;
}

export async function fetchConversationDetailApi(id: string): Promise<ConversationDetail> {
  const { data } = await apiClient.get<{ conversation: ConversationDetail }>(
    `/conversations/${id}`,
  );
  return data.conversation;
}

export async function renameConversationApi(id: string, title: string): Promise<ConversationSummary> {
  const { data } = await apiClient.patch<{ conversation: ConversationSummary }>(
    `/conversations/${id}`,
    { title },
  );
  return data.conversation;
}

export async function deleteConversationApi(id: string): Promise<void> {
  await apiClient.delete(`/conversations/${id}`);
}

export async function submitFeedbackApi(payload: {
  messageId: string;
  rating: 'positive' | 'negative';
  comment?: string;
}): Promise<void> {
  await apiClient.post('/chat/feedback', payload);
}

export async function streamRagChatApi(
  payload: {
    message: string;
    conversationId?: string;
    knowledgeBaseIds?: string[];
    documentIds?: string[];
    topK?: number;
    searchMode?: SearchMode;
    enableMultiQuery?: boolean;
    enableReranking?: boolean;
  },
  handlers: {
    onMetadata: (meta: {
      conversationId: string;
      rewrittenQuery: string;
      citations: CitationItem[];
      retrievalLatencyMs: number;
      searchMode: SearchMode;
      reranked: boolean;
    }) => void;
    onDelta: (text: string) => void;
    onDone: (result: {
      conversationId: string;
      messageId: string;
      content: string;
      citations: CitationItem[];
      followUpQuestions: string[];
      grounded: boolean;
      metrics: {
        retrievalLatencyMs: number;
        responseLatencyMs: number;
        totalTokens: number;
      };
    }) => void;
  },
  signal?: AbortSignal,
): Promise<void> {
  const token = getAccessToken();
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'X-Requested-With': 'EnterpriseIQ',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ ...payload, stream: true }),
    signal,
  });

  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    try {
      const json = await res.json();
      if (json?.error?.message) errMsg = json.error.message;
    } catch {
      // Ignore parse failure
    }
    throw new Error(errMsg);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error('Streaming response body is unavailable');

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';

    for (const part of parts) {
      const lines = part.split('\n');
      let eventName = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      const parsed = JSON.parse(dataStr);
      if (eventName === 'metadata') {
        handlers.onMetadata(parsed);
      } else if (eventName === 'delta') {
        handlers.onDelta(parsed.text ?? '');
      } else if (eventName === 'done') {
        handlers.onDone(parsed);
      } else if (eventName === 'error') {
        throw new Error(parsed.message || 'Streaming error occurred');
      }
    }
  }
}

// Multi-Document Intelligence
export async function runMultiDocApi(payload: {
  operation: MultiDocOperation;
  prompt: string;
  knowledgeBaseIds?: string[];
  documentIds?: string[];
  topK?: number;
}): Promise<{
  operation: MultiDocOperation;
  output: string;
  citations: CitationItem[];
  grounded: boolean;
  metrics: {
    retrievalLatencyMs: number;
    responseLatencyMs: number;
    totalTokens: number;
  };
}> {
  const { data } = await apiClient.post('/chat/multi-doc', payload, { timeout: 120_000 });
  return data;
}

// Analytics & Admin
export async function fetchAnalyticsOverviewApi(params?: {
  days?: number;
  knowledgeBaseId?: string;
}): Promise<AnalyticsOverview> {
  const { data } = await apiClient.get<AnalyticsOverview>('/analytics/overview', { params });
  return data;
}

export async function fetchUsageTrendsApi(params?: {
  days?: number;
  knowledgeBaseId?: string;
}): Promise<{ periodDays: number; series: UsageTrendPoint[] }> {
  const { data } = await apiClient.get('/analytics/usage', { params });
  return data;
}

export async function fetchPerformanceAnalyticsApi(params?: {
  days?: number;
  knowledgeBaseId?: string;
}): Promise<PerformanceAnalytics> {
  const { data } = await apiClient.get<PerformanceAnalytics>('/analytics/performance', { params });
  return data;
}

export async function fetchAuditLogsApi(limit = 60): Promise<AuditLogItem[]> {
  const { data } = await apiClient.get<{ auditLogs: AuditLogItem[] }>('/admin/audit-logs', {
    params: { limit },
  });
  return data.auditLogs;
}

export async function fetchAiConfigApi(): Promise<OrganizationAiConfig> {
  const { data } = await apiClient.get<{ aiConfig: OrganizationAiConfig }>('/admin/ai-config');
  return data.aiConfig;
}

export async function updateAiConfigApi(
  payload: Partial<OrganizationAiConfig>,
): Promise<OrganizationAiConfig> {
  const { data } = await apiClient.put<{ aiConfig: OrganizationAiConfig }>(
    '/admin/ai-config',
    payload,
  );
  return data.aiConfig;
}

// RAG Evaluation
export async function generateEvalDatasetApi(payload?: {
  knowledgeBaseIds?: string[];
  maxCases?: number;
}): Promise<EvaluationTestCase[]> {
  const { data } = await apiClient.post<{ testCases: EvaluationTestCase[] }>(
    '/evaluation/generate-dataset',
    payload ?? {},
    { timeout: 120_000 },
  );
  return data.testCases;
}

export async function runRagEvaluationApi(payload: {
  testCases: EvaluationTestCase[];
  knowledgeBaseIds?: string[];
  topK?: number;
  compareStrategies?: boolean;
}): Promise<EvaluationReport> {
  const { data } = await apiClient.post<EvaluationReport>('/evaluation/run', payload, {
    timeout: 180_000,
  });
  return data;
}

// Pre-loaded Sample Knowledge Base Pack
export interface SampleSeedResult {
  knowledgeBasesCreated: number;
  knowledgeBasesExisting: number;
  documentsIndexed: number;
  documentsSkipped: number;
  totalChunks: number;
  summary: Array<{
    knowledgeBaseId: string;
    knowledgeBaseName: string;
    documentsProcessed: number;
    newlyIndexed: number;
  }>;
}

export async function seedSampleKnowledgeBasesApi(): Promise<SampleSeedResult> {
  const { data } = await apiClient.post<SampleSeedResult>(
    '/knowledge-bases/seed-samples',
    {},
    { timeout: 180_000 },
  );
  return data;
}

// Google Drive Workspace Integration
export interface GoogleDriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  fileTypeLabel: string;
  sizeBytes: number | null;
  modifiedTime: string | null;
  webViewLink: string | null;
  alreadyImported: boolean;
  existingDocumentId: string | null;
  existingKnowledgeBaseId: string | null;
  lastSyncedAt: string | null;
}

export async function fetchGoogleDriveFilesApi(
  driveAccessToken: string,
  params?: { q?: string; pageSize?: number },
): Promise<GoogleDriveFileItem[]> {
  const { data } = await apiClient.get<{ files: GoogleDriveFileItem[] }>(
    '/integrations/google-drive/files',
    {
      params,
      headers: {
        'X-Google-Access-Token': driveAccessToken,
      },
    },
  );
  return data.files;
}

export async function importGoogleDriveFilesApi(
  driveAccessToken: string,
  payload: {
    fileIds: string[];
    knowledgeBaseId: string;
    category?: string;
    tags?: string[];
    allowedRoles?: CanonicalRoleName[];
    chunkingStrategy?: ChunkingStrategyName;
  },
): Promise<{
  imported: number;
  results: Array<{
    driveFileId: string;
    fileName: string;
    status: 'indexed' | 'updated' | 'duplicate' | 'failed';
    documentId?: string;
    chunkCount?: number;
    message?: string;
  }>;
}> {
  const { data } = await apiClient.post('/integrations/google-drive/import', payload, {
    headers: {
      'X-Google-Access-Token': driveAccessToken,
    },
    timeout: 180_000,
  });
  return data;
}
