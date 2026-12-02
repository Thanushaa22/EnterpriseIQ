import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const ALLOWED_CHAT_MODELS = [
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
  'gemini-3.1-flash-lite',
] as const;

const ALLOWED_EMBEDDING_MODELS = ['gemini-embedding-2'] as const;

const emptyToUndefined = (val: unknown) => {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  }
  return val;
};

const envSchema = z.object({
  NODE_ENV: z
    .preprocess(emptyToUndefined, z.enum(['development', 'production', 'test']).default('development'))
    .catch('development'),
  PORT: z
    .preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(65535).default(3000))
    .catch(3000),
  APP_URL: z
    .preprocess(emptyToUndefined, z.string().default('http://localhost:3000'))
    .catch('http://localhost:3000'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_CHAT_MODEL: z
    .preprocess(emptyToUndefined, z.enum(ALLOWED_CHAT_MODELS).default('gemini-4-hydrogen'))
    .catch('gemini-4-hydrogen'),
  GEMINI_EMBEDDING_MODEL: z
    .preprocess(emptyToUndefined, z.enum(ALLOWED_EMBEDDING_MODELS).default('gemini-embedding-2'))
    .catch('gemini-embedding-2'),
  RATE_LIMIT_WINDOW_MS: z
    .preprocess(emptyToUndefined, z.coerce.number().int().min(1000).default(60_000))
    .catch(60_000),
  RATE_LIMIT_MAX_REQUESTS: z
    .preprocess(emptyToUndefined, z.coerce.number().int().min(10).default(120))
    .catch(120),
  MAX_UPLOAD_FILE_SIZE_MB: z
    .preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100).default(25))
    .catch(25),
});

export type ServerEnv = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): ServerEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server environment configuration: ${issues}`);
  }
  return parsed.data;
}

export const env: ServerEnv = loadEnv();
