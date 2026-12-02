import { ThinkingLevel, Type } from '@google/genai';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { documentChunks, documents, usageAnalytics } from '../../src/db/schema.ts';
import { env } from '../config/env.ts';
import { AppError, ValidationError } from '../middleware/errorHandler.ts';
import { recordAuditLog } from './audit.service.ts';
import type { AuthenticatedContext, RequestMeta } from './auth.service.ts';
import { getGeminiClient, isGeminiConfigured } from './gemini.service.ts';
import { getAccessibleKnowledgeBaseIds } from './knowledgeBase.service.ts';
import {
  retrieveEvidence,
  type RetrievedChunk,
  type SearchMode,
} from './retrieval.service.ts';

export interface EvaluationTestCase {
  question: string;
  expectedDocumentIds: string[];
  expectedKeywords?: string[];
  groundTruthAnswer?: string;
}

export interface EvaluationRunConfig {
  label: string;
  searchMode: SearchMode;
  enableReranking: boolean;
  topK: number;
}

export interface CaseEvaluationMetrics {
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
  cases: CaseEvaluationMetrics[];
}

function roundMetric(val: number): number {
  return Number(Math.max(0, Math.min(1, val)).toFixed(3));
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function judgeAnswerQuality(
  question: string,
  answer: string,
  chunks: RetrievedChunk[],
  groundTruth?: string,
): Promise<{ answerRelevancy: number; faithfulness: number }> {
  if (!isGeminiConfigured() || chunks.length === 0) {
    return { answerRelevancy: 0, faithfulness: 0 };
  }

  try {
    const ai = getGeminiClient();
    const contextText = chunks
      .map((c, idx) => `[${idx + 1}] (${c.documentTitle}): ${c.compressedContent.slice(0, 450)}`)
      .join('\n\n');

    const response = await withTimeout(
      ai.models.generateContent({
        model: env.GEMINI_CHAT_MODEL,
        contents:
          `Evaluate the RAG answer strictly on two 0.0–1.0 metrics:\n` +
          `1. answerRelevancy: How directly and completely does the answer address the question?\n` +
          `2. faithfulness: What fraction of factual claims in the answer are strictly supported by the retrieved context (1.0 = zero unsupported claims)?\n\n` +
          `Question: ${question}\n` +
          (groundTruth ? `Reference Answer: ${groundTruth}\n` : '') +
          `Retrieved Context:\n${contextText}\n\n` +
          `Generated Answer:\n${answer}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answerRelevancy: { type: Type.NUMBER },
              faithfulness: { type: Type.NUMBER },
            },
            required: ['answerRelevancy', 'faithfulness'],
          },
        },
      }),
      15_000,
      'Evaluation judge',
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      answerRelevancy?: number;
      faithfulness?: number;
    };

    return {
      answerRelevancy: roundMetric(Number(parsed.answerRelevancy ?? 0)),
      faithfulness: roundMetric(Number(parsed.faithfulness ?? 0)),
    };
  } catch {
    return { answerRelevancy: 0.5, faithfulness: 0.5 };
  }
}

async function generateGroundedEvalAnswer(
  question: string,
  chunks: RetrievedChunk[],
): Promise<string> {
  if (chunks.length === 0) {
    return 'I could not find this information in the accessible knowledge base.';
  }
  const ai = getGeminiClient();
  const context = chunks
    .map(
      (c, idx) =>
        `<source_document index="${idx + 1}" title="${c.documentTitle}" page="${c.pageNumber ?? 'N/A'}">\n${c.compressedContent}\n</source_document>`,
    )
    .join('\n\n');

  const candidateModels =
    env.GEMINI_CHAT_MODEL === 'gemini-3.1-flash-lite'
      ? [env.GEMINI_CHAT_MODEL]
      : [env.GEMINI_CHAT_MODEL, 'gemini-3.1-flash-lite'];

  let lastError: unknown = null;
  for (const activeModel of candidateModels) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model: activeModel,
            contents: `Sources:\n${context}\n\nQuestion: ${question}\nAnswer concisely using ONLY the sources with [1] citations.`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
          15_000,
          `Evaluation answer (${activeModel})`,
        );
        return response.text?.trim() ?? '';
      } catch (error) {
        lastError = error;
        const msg = error instanceof Error ? error.message : String(error);
        if (/429|RESOURCE_EXHAUSTED/i.test(msg)) {
          break; // Move to fallback model immediately on rate limit
        }
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 800));
        }
      }
    }
  }

  console.error('[Evaluation] generateGroundedEvalAnswer failed:', lastError);
  throw new AppError(
    'AI evaluation answer generation failed after retries.',
    502,
    'EVAL_GENERATION_FAILED',
  );
}

export async function generateEvaluationDatasetFromCorpus(
  auth: AuthenticatedContext,
  options: { knowledgeBaseIds?: string[]; maxCases?: number } = {},
): Promise<EvaluationTestCase[]> {
  if (!isGeminiConfigured()) {
    throw new AppError('GEMINI_API_KEY is not configured.', 503, 'GEMINI_NOT_CONFIGURED');
  }

  const accessibleKbIds = await getAccessibleKnowledgeBaseIds(auth, options.knowledgeBaseIds);
  if (accessibleKbIds.length === 0) {
    throw new ValidationError('No accessible knowledge bases found for dataset generation.');
  }

  const sampleChunks = await db
    .select({
      documentId: documentChunks.documentId,
      documentTitle: documents.title,
      content: documentChunks.content,
    })
    .from(documentChunks)
    .innerJoin(documents, eq(documentChunks.documentId, documents.id))
    .where(
      and(
        eq(documentChunks.organizationId, auth.organization.id),
        inArray(documentChunks.knowledgeBaseId, accessibleKbIds),
        eq(documents.processingStatus, 'indexed'),
      ),
    )
    .orderBy(desc(documentChunks.createdAt))
    .limit(12);

  if (sampleChunks.length === 0) {
    throw new ValidationError(
      'Upload and index at least one document before generating an evaluation dataset.',
    );
  }

  const maxCases = Math.max(1, Math.min(6, options.maxCases ?? 3));
  const ai = getGeminiClient();

  const passages = sampleChunks
    .map(
      (c, idx) =>
        `[DocIndex ${idx}] documentId="${c.documentId}" title="${c.documentTitle}"\n${c.content.slice(0, 500)}`,
    )
    .join('\n\n');

  const response = await ai.models.generateContent({
    model: env.GEMINI_CHAT_MODEL,
    contents:
      `Create ${maxCases} realistic enterprise Q&A benchmark test cases grounded strictly in the passages below. ` +
      `Each case must specify the exact documentId from the passage it came from, 3-5 expectedKeywords, and a concise groundTruthAnswer.\n\n` +
      passages,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          cases: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                documentId: { type: Type.STRING },
                expectedKeywords: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                groundTruthAnswer: { type: Type.STRING },
              },
              required: ['question', 'documentId', 'expectedKeywords', 'groundTruthAnswer'],
            },
          },
        },
        required: ['cases'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    cases?: Array<{
      question: string;
      documentId: string;
      expectedKeywords: string[];
      groundTruthAnswer: string;
    }>;
  };

  const validDocIds = new Set(sampleChunks.map((c) => c.documentId));

  return (parsed.cases ?? [])
    .filter((c) => c.question && validDocIds.has(c.documentId))
    .slice(0, maxCases)
    .map((c) => ({
      question: c.question.trim(),
      expectedDocumentIds: [c.documentId],
      expectedKeywords: c.expectedKeywords,
      groundTruthAnswer: c.groundTruthAnswer,
    }));
}

export async function runRagEvaluationSuite(
  auth: AuthenticatedContext,
  input: {
    testCases: EvaluationTestCase[];
    knowledgeBaseIds?: string[];
    topK?: number;
    compareStrategies?: boolean;
  },
  meta: RequestMeta = {},
): Promise<{
  evaluatedAt: string;
  testCaseCount: number;
  strategies: StrategyEvaluationSummary[];
}> {
  if (input.testCases.length === 0) {
    throw new ValidationError('Provide at least one evaluation test case.');
  }

  const topK = Math.max(1, Math.min(10, input.topK ?? 5));
  const configs: EvaluationRunConfig[] = input.compareStrategies
    ? [
        { label: 'Vector Only (No Rerank)', searchMode: 'vector', enableReranking: false, topK },
        { label: 'Hybrid RRF (Pre-Rerank)', searchMode: 'hybrid', enableReranking: false, topK },
        { label: 'Hybrid RRF + Reranking', searchMode: 'hybrid', enableReranking: true, topK },
      ]
    : [{ label: 'Hybrid RRF + Reranking', searchMode: 'hybrid', enableReranking: true, topK }];

  const summaries: StrategyEvaluationSummary[] = [];

  for (const cfg of configs) {
    const caseResults: CaseEvaluationMetrics[] = [];

    for (const tc of input.testCases) {
      const caseStart = performance.now();
      const retrieval = await retrieveEvidence(auth, {
        query: tc.question,
        knowledgeBaseIds: input.knowledgeBaseIds,
        topK: cfg.topK,
        searchMode: cfg.searchMode,
        enableQueryRewrite: false,
        enableMultiQuery: false,
        enableReranking: cfg.enableReranking,
        enableContextCompression: true,
      });

      const expectedSet = new Set(tc.expectedDocumentIds);
      const retrievedDocIds = retrieval.chunks.map((c) => c.documentId);
      const uniqueRetrievedDocs = Array.from(new Set(retrievedDocIds));

      // Retrieval Precision@K & Recall@K at chunk/document level
      const matchingChunks = retrieval.chunks.filter((c) => expectedSet.has(c.documentId));
      const precisionAtK =
        retrieval.chunks.length > 0 ? matchingChunks.length / retrieval.chunks.length : 0;

      const matchedExpectedDocs = tc.expectedDocumentIds.filter((id) =>
        uniqueRetrievedDocs.includes(id),
      );
      const recallAtK =
        tc.expectedDocumentIds.length > 0
          ? matchedExpectedDocs.length / tc.expectedDocumentIds.length
          : 0;

      // Context Precision (rank-weighted AP over matching chunks)
      let hitsSoFar = 0;
      let precisionSum = 0;
      retrieval.chunks.forEach((chunk, idx) => {
        if (expectedSet.has(chunk.documentId)) {
          hitsSoFar += 1;
          precisionSum += hitsSoFar / (idx + 1);
        }
      });
      const contextPrecision = hitsSoFar > 0 ? precisionSum / hitsSoFar : 0;

      // Context Recall (expected keywords + expected doc coverage)
      const keywords = (tc.expectedKeywords ?? []).map((k) => k.toLowerCase()).filter(Boolean);
      const combinedContext = retrieval.chunks.map((c) => c.content.toLowerCase()).join(' ');
      const keywordRecall =
        keywords.length > 0
          ? keywords.filter((kw) => combinedContext.includes(kw)).length / keywords.length
          : recallAtK;
      const contextRecall = keywords.length > 0 ? recallAtK * 0.5 + keywordRecall * 0.5 : recallAtK;

      const generatedAnswer = await generateGroundedEvalAnswer(tc.question, retrieval.chunks);
      const { answerRelevancy, faithfulness } = await judgeAnswerQuality(
        tc.question,
        generatedAnswer,
        retrieval.chunks,
        tc.groundTruthAnswer,
      );

      const responseLatencyMs = Math.round(performance.now() - caseStart);

      caseResults.push({
        question: tc.question,
        precisionAtK: roundMetric(precisionAtK),
        recallAtK: roundMetric(recallAtK),
        contextPrecision: roundMetric(contextPrecision),
        contextRecall: roundMetric(contextRecall),
        answerRelevancy,
        faithfulness,
        retrievalLatencyMs: retrieval.retrievalLatencyMs,
        responseLatencyMs,
        retrievedDocumentIds: uniqueRetrievedDocs,
        generatedAnswer,
      });
    }

    const avg = (getter: (c: CaseEvaluationMetrics) => number) =>
      roundMetric(caseResults.reduce((sum, item) => sum + getter(item), 0) / caseResults.length);

    const avgInt = (getter: (c: CaseEvaluationMetrics) => number) =>
      Math.round(caseResults.reduce((sum, item) => sum + getter(item), 0) / caseResults.length);

    const summary: StrategyEvaluationSummary = {
      label: cfg.label,
      searchMode: cfg.searchMode,
      enableReranking: cfg.enableReranking,
      topK: cfg.topK,
      avgPrecisionAtK: avg((c) => c.precisionAtK),
      avgRecallAtK: avg((c) => c.recallAtK),
      avgContextPrecision: avg((c) => c.contextPrecision),
      avgContextRecall: avg((c) => c.contextRecall),
      avgAnswerRelevancy: avg((c) => c.answerRelevancy),
      avgFaithfulness: avg((c) => c.faithfulness),
      avgRetrievalLatencyMs: avgInt((c) => c.retrievalLatencyMs),
      avgResponseLatencyMs: avgInt((c) => c.responseLatencyMs),
      cases: caseResults,
    };

    summaries.push(summary);

    await db.insert(usageAnalytics).values({
      organizationId: auth.organization.id,
      knowledgeBaseId: input.knowledgeBaseIds?.[0] ?? null,
      userId: auth.user.id,
      eventType: 'evaluation',
      status: 'success',
      retrievalLatencyMs: summary.avgRetrievalLatencyMs,
      responseLatencyMs: summary.avgResponseLatencyMs,
      precisionScore: summary.avgContextPrecision,
      faithfulnessScore: summary.avgFaithfulness,
    });
  }

  await recordAuditLog({
    organizationId: auth.organization.id,
    userId: auth.user.id,
    action: 'evaluation.suite_completed',
    resourceType: 'evaluation',
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: {
      testCaseCount: input.testCases.length,
      strategiesCompared: summaries.map((s) => s.label),
    },
  });

  return {
    evaluatedAt: new Date().toISOString(),
    testCaseCount: input.testCases.length,
    strategies: summaries,
  };
}
