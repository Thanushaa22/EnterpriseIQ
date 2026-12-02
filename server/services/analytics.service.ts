import { and, count, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  auditLogs,
  citations,
  documents,
  feedback,
  knowledgeBases,
  messages,
  organizations,
  usageAnalytics,
  users,
} from '../../src/db/schema.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { recordAuditLog } from './audit.service.ts';
import type { AuthenticatedContext, RequestMeta } from './auth.service.ts';

export interface AnalyticsFilter {
  days?: number;
  knowledgeBaseId?: string;
}

export interface OrganizationAiConfig {
  defaultTopK: number;
  defaultChunkingStrategy: 'fixed_size' | 'recursive_character' | 'semantic' | 'structure_aware';
  defaultSearchMode: 'hybrid' | 'vector' | 'bm25';
  enableReranking: boolean;
  enableMultiQuery: boolean;
  enableContextCompression: boolean;
}

export const DEFAULT_AI_CONFIG: OrganizationAiConfig = {
  defaultTopK: 6,
  defaultChunkingStrategy: 'recursive_character',
  defaultSearchMode: 'hybrid',
  enableReranking: true,
  enableMultiQuery: false,
  enableContextCompression: true,
};

export async function getAnalyticsOverview(
  auth: AuthenticatedContext,
  filter: AnalyticsFilter = {},
) {
  const days = Math.max(1, Math.min(365, filter.days ?? 30));
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const orgId = auth.organization.id;

  try {
    const [
      docStatsRows,
      kbCountRows,
      activeUsersRows,
      queryStatsRows,
      feedbackRows,
      topKbsRows,
      topDocsRows,
      recentQueriesRows,
    ] = await Promise.all([
      db
        .select({
          total: count(documents.id),
          indexed: sql<number>`count(*) filter (where ${documents.processingStatus} = 'indexed')`,
          processing: sql<number>`count(*) filter (where ${documents.processingStatus} = 'processing')`,
          uploaded: sql<number>`count(*) filter (where ${documents.processingStatus} = 'uploaded')`,
          failed: sql<number>`count(*) filter (where ${documents.processingStatus} = 'failed')`,
          totalChunks: sql<number>`coalesce(sum(${documents.chunkCount}), 0)`,
        })
        .from(documents)
        .where(
          filter.knowledgeBaseId
            ? and(
                eq(documents.organizationId, orgId),
                eq(documents.knowledgeBaseId, filter.knowledgeBaseId),
              )
            : eq(documents.organizationId, orgId),
        ),

      db
        .select({ total: count(knowledgeBases.id) })
        .from(knowledgeBases)
        .where(eq(knowledgeBases.organizationId, orgId)),

      db
        .select({ total: count(users.id) })
        .from(users)
        .where(and(eq(users.organizationId, orgId), eq(users.isActive, true))),

      db
        .select({
          totalQueries: count(usageAnalytics.id),
          successfulQueries: sql<number>`count(*) filter (where ${usageAnalytics.status} = 'success')`,
          failedQueries: sql<number>`count(*) filter (where ${usageAnalytics.status} != 'success')`,
          avgRetrievalMs: sql<number>`coalesce(round(avg(${usageAnalytics.retrievalLatencyMs})), 0)`,
          avgResponseMs: sql<number>`coalesce(round(avg(${usageAnalytics.responseLatencyMs})), 0)`,
          totalPromptTokens: sql<number>`coalesce(sum(${usageAnalytics.promptTokens}), 0)`,
          totalCompletionTokens: sql<number>`coalesce(sum(${usageAnalytics.completionTokens}), 0)`,
        })
        .from(usageAnalytics)
        .where(
          and(
            eq(usageAnalytics.organizationId, orgId),
            eq(usageAnalytics.eventType, 'query'),
            gte(usageAnalytics.createdAt, since),
            ...(filter.knowledgeBaseId
              ? [eq(usageAnalytics.knowledgeBaseId, filter.knowledgeBaseId)]
              : []),
          ),
        ),

      db
        .select({
          positive: sql<number>`count(*) filter (where ${feedback.rating} = 'positive')`,
          negative: sql<number>`count(*) filter (where ${feedback.rating} = 'negative')`,
        })
        .from(feedback)
        .where(and(eq(feedback.organizationId, orgId), gte(feedback.createdAt, since))),

      db
        .select({
          id: knowledgeBases.id,
          name: knowledgeBases.name,
          department: knowledgeBases.department,
          documentCount: sql<number>`count(distinct ${documents.id})`,
          queryCount: sql<number>`count(distinct ${usageAnalytics.id})`,
        })
        .from(knowledgeBases)
        .leftJoin(documents, eq(documents.knowledgeBaseId, knowledgeBases.id))
        .leftJoin(
          usageAnalytics,
          and(
            eq(usageAnalytics.knowledgeBaseId, knowledgeBases.id),
            eq(usageAnalytics.eventType, 'query'),
            gte(usageAnalytics.createdAt, since),
          ),
        )
        .where(eq(knowledgeBases.organizationId, orgId))
        .groupBy(knowledgeBases.id, knowledgeBases.name, knowledgeBases.department)
        .orderBy(desc(sql`count(distinct ${usageAnalytics.id})`), desc(sql`count(distinct ${documents.id})`))
        .limit(6),

      db
        .select({
          documentId: citations.documentId,
          documentTitle: citations.documentTitle,
          citationCount: count(citations.id),
          avgRelevance: sql<number>`coalesce(round(avg(${citations.relevanceScore})::numeric, 3), 0)`,
        })
        .from(citations)
        .innerJoin(messages, eq(citations.messageId, messages.id))
        .where(and(eq(messages.organizationId, orgId), gte(messages.createdAt, since)))
        .groupBy(citations.documentId, citations.documentTitle)
        .orderBy(desc(count(citations.id)))
        .limit(6),

      db
        .select({
          id: messages.id,
          content: messages.content,
          createdAt: messages.createdAt,
          userName: users.fullName,
        })
        .from(messages)
        .leftJoin(users, eq(messages.userId, users.id))
        .where(
          and(
            eq(messages.organizationId, orgId),
            eq(messages.role, 'user'),
            gte(messages.createdAt, since),
          ),
        )
        .orderBy(desc(messages.createdAt))
        .limit(8),
    ]);

    const docStats = docStatsRows[0];
    const queryStats = queryStatsRows[0];
    const fb = feedbackRows[0];

    const totalQueries = Number(queryStats?.totalQueries ?? 0);
    const successfulQueries = Number(queryStats?.successfulQueries ?? 0);
    const retrievalSuccessRate =
      totalQueries > 0 ? Number(((successfulQueries / totalQueries) * 100).toFixed(1)) : null;

    return {
      periodDays: days,
      kpis: {
        totalDocuments: Number(docStats?.total ?? 0),
        indexedDocuments: Number(docStats?.indexed ?? 0),
        processingDocuments: Number(docStats?.processing ?? 0),
        uploadedDocuments: Number(docStats?.uploaded ?? 0),
        failedDocuments: Number(docStats?.failed ?? 0),
        totalChunks: Number(docStats?.totalChunks ?? 0),
        totalKnowledgeBases: Number(kbCountRows[0]?.total ?? 0),
        activeEmployees: Number(activeUsersRows[0]?.total ?? 0),
        totalQuestionsAsked: totalQueries,
        successfulQueries,
        failedQueries: Number(queryStats?.failedQueries ?? 0),
        retrievalSuccessRate,
        avgRetrievalLatencyMs: Number(queryStats?.avgRetrievalMs ?? 0),
        avgResponseLatencyMs: Number(queryStats?.avgResponseMs ?? 0),
        totalTokens:
          Number(queryStats?.totalPromptTokens ?? 0) +
          Number(queryStats?.totalCompletionTokens ?? 0),
        promptTokens: Number(queryStats?.totalPromptTokens ?? 0),
        completionTokens: Number(queryStats?.totalCompletionTokens ?? 0),
        positiveFeedback: Number(fb?.positive ?? 0),
        negativeFeedback: Number(fb?.negative ?? 0),
      },
      mostUsedKnowledgeBases: topKbsRows.map((kb) => ({
        id: kb.id,
        name: kb.name,
        department: kb.department,
        documentCount: Number(kb.documentCount ?? 0),
        queryCount: Number(kb.queryCount ?? 0),
      })),
      topAccessedDocuments: topDocsRows.map((d) => ({
        documentId: d.documentId,
        documentTitle: d.documentTitle,
        citationCount: Number(d.citationCount ?? 0),
        avgRelevance: Number(d.avgRelevance ?? 0),
      })),
      recentQueries: recentQueriesRows.map((q) => ({
        id: q.id,
        query: q.content,
        userName: q.userName ?? 'Team Member',
        createdAt: q.createdAt.toISOString(),
      })),
    };
  } catch (error) {
    console.error('[Analytics] Overview failed:', error);
    throw new AppError('Unable to compute analytics overview', 500, 'ANALYTICS_ERROR');
  }
}

export async function getUsageTrends(
  auth: AuthenticatedContext,
  filter: AnalyticsFilter = {},
) {
  const days = Math.max(1, Math.min(365, filter.days ?? 30));
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  try {
    const rows = await db
      .select({
        day: sql<string>`to_char(date_trunc('day', ${usageAnalytics.createdAt}), 'YYYY-MM-DD')`,
        queries: sql<number>`count(*) filter (where ${usageAnalytics.eventType} = 'query')`,
        uploads: sql<number>`count(*) filter (where ${usageAnalytics.eventType} = 'upload')`,
        failed: sql<number>`count(*) filter (where ${usageAnalytics.status} != 'success')`,
        avgLatencyMs: sql<number>`coalesce(round(avg(${usageAnalytics.responseLatencyMs}) filter (where ${usageAnalytics.eventType} = 'query')), 0)`,
        tokens: sql<number>`coalesce(sum(${usageAnalytics.promptTokens} + ${usageAnalytics.completionTokens}), 0)`,
      })
      .from(usageAnalytics)
      .where(
        and(
          eq(usageAnalytics.organizationId, auth.organization.id),
          gte(usageAnalytics.createdAt, since),
          ...(filter.knowledgeBaseId
            ? [eq(usageAnalytics.knowledgeBaseId, filter.knowledgeBaseId)]
            : []),
        ),
      )
      .groupBy(sql`date_trunc('day', ${usageAnalytics.createdAt})`)
      .orderBy(sql`date_trunc('day', ${usageAnalytics.createdAt})`);

    return {
      periodDays: days,
      series: rows.map((r) => ({
        date: r.day,
        queries: Number(r.queries ?? 0),
        uploads: Number(r.uploads ?? 0),
        failed: Number(r.failed ?? 0),
        avgLatencyMs: Number(r.avgLatencyMs ?? 0),
        tokens: Number(r.tokens ?? 0),
      })),
    };
  } catch (error) {
    console.error('[Analytics] Usage trends failed:', error);
    throw new AppError('Unable to load usage trends', 500, 'ANALYTICS_TRENDS_ERROR');
  }
}

export async function getPerformanceAnalytics(
  auth: AuthenticatedContext,
  filter: AnalyticsFilter = {},
) {
  const days = Math.max(1, Math.min(365, filter.days ?? 30));
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  try {
    const [evalRows, latencyRows] = await Promise.all([
      db
        .select({
          runs: count(usageAnalytics.id),
          avgPrecision: sql<number | null>`round(avg(${usageAnalytics.precisionScore})::numeric, 3)`,
          avgFaithfulness: sql<number | null>`round(avg(${usageAnalytics.faithfulnessScore})::numeric, 3)`,
        })
        .from(usageAnalytics)
        .where(
          and(
            eq(usageAnalytics.organizationId, auth.organization.id),
            eq(usageAnalytics.eventType, 'evaluation'),
            gte(usageAnalytics.createdAt, since),
          ),
        ),

      db
        .select({
          avgRetrievalMs: sql<number>`coalesce(round(avg(${messages.retrievalLatencyMs})), 0)`,
          avgResponseMs: sql<number>`coalesce(round(avg(${messages.responseLatencyMs})), 0)`,
          groundedCount: sql<number>`count(*) filter (where ${messages.grounded} = true)`,
          ungroundedCount: sql<number>`count(*) filter (where ${messages.grounded} = false)`,
          totalTokens: sql<number>`coalesce(sum(${messages.totalTokens}), 0)`,
        })
        .from(messages)
        .where(
          and(
            eq(messages.organizationId, auth.organization.id),
            eq(messages.role, 'assistant'),
            gte(messages.createdAt, since),
          ),
        ),
    ]);

    const ev = evalRows[0];
    const lat = latencyRows[0];
    const groundedCount = Number(lat?.groundedCount ?? 0);
    const ungroundedCount = Number(lat?.ungroundedCount ?? 0);
    const totalAnswers = groundedCount + ungroundedCount;

    return {
      periodDays: days,
      avgRetrievalLatencyMs: Number(lat?.avgRetrievalMs ?? 0),
      avgResponseLatencyMs: Number(lat?.avgResponseMs ?? 0),
      groundedAnswers: groundedCount,
      ungroundedAnswers: ungroundedCount,
      groundingRate:
        totalAnswers > 0 ? Number(((groundedCount / totalAnswers) * 100).toFixed(1)) : null,
      totalTokens: Number(lat?.totalTokens ?? 0),
      evaluationRuns: Number(ev?.runs ?? 0),
      avgRetrievalPrecision: ev?.avgPrecision !== null && ev?.avgPrecision !== undefined ? Number(ev.avgPrecision) : null,
      avgAnswerFaithfulness: ev?.avgFaithfulness !== null && ev?.avgFaithfulness !== undefined ? Number(ev.avgFaithfulness) : null,
    };
  } catch (error) {
    console.error('[Analytics] Performance metrics failed:', error);
    throw new AppError('Unable to load performance analytics', 500, 'ANALYTICS_PERF_ERROR');
  }
}

export async function listAuditLogs(auth: AuthenticatedContext, limit = 50) {
  const safeLimit = Math.max(1, Math.min(200, limit));
  try {
    const rows = await db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        resourceType: auditLogs.resourceType,
        resourceId: auditLogs.resourceId,
        ipAddress: auditLogs.ipAddress,
        detailsJson: auditLogs.detailsJson,
        createdAt: auditLogs.createdAt,
        actorName: users.fullName,
        actorEmail: users.email,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.userId, users.id))
      .where(eq(auditLogs.organizationId, auth.organization.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(safeLimit);

    return rows.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('[Admin] Failed to load audit logs:', error);
    throw new AppError('Unable to load audit logs', 500, 'AUDIT_LOAD_FAILED');
  }
}

export async function getOrganizationAiConfig(
  auth: AuthenticatedContext,
): Promise<OrganizationAiConfig> {
  const [org] = await db
    .select({ settingsJson: organizations.settingsJson })
    .from(organizations)
    .where(eq(organizations.id, auth.organization.id))
    .limit(1);

  const saved = (org?.settingsJson?.aiConfig ?? {}) as Partial<OrganizationAiConfig>;
  return {
    ...DEFAULT_AI_CONFIG,
    ...saved,
  };
}

export async function updateOrganizationAiConfig(
  auth: AuthenticatedContext,
  nextConfig: Partial<OrganizationAiConfig>,
  meta: RequestMeta = {},
): Promise<OrganizationAiConfig> {
  const [org] = await db
    .select({ settingsJson: organizations.settingsJson })
    .from(organizations)
    .where(eq(organizations.id, auth.organization.id))
    .limit(1);

  const current = (org?.settingsJson?.aiConfig ?? {}) as Partial<OrganizationAiConfig>;
  const merged: OrganizationAiConfig = {
    ...DEFAULT_AI_CONFIG,
    ...current,
    ...nextConfig,
  };

  await db
    .update(organizations)
    .set({
      settingsJson: {
        ...(org?.settingsJson ?? {}),
        aiConfig: merged,
      },
      updatedAt: new Date(),
    })
    .where(eq(organizations.id, auth.organization.id));

  await recordAuditLog({
    organizationId: auth.organization.id,
    userId: auth.user.id,
    action: 'admin.ai_config_updated',
    resourceType: 'organization',
    resourceId: auth.organization.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: { aiConfig: merged },
  });

  return merged;
}
