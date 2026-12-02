import { z } from 'zod';

export const healthResponseSchema = z.object({
  status: z.enum(['healthy', 'degraded']),
  service: z.string(),
  phase: z.number().int(),
  environment: z.string(),
  uptimeSeconds: z.number(),
  timestamp: z.string(),
  capabilities: z.object({
    geminiConfigured: z.boolean(),
    chatModel: z.string(),
    embeddingModel: z.string(),
    databaseProvisioned: z.boolean(),
    vectorExtensionEnabled: z.boolean(),
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
