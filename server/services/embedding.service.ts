import { env } from '../config/env.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { getGeminiClient, isGeminiConfigured } from './gemini.service.ts';

export const EMBEDDING_DIMENSIONS = 768;
const CONCURRENCY_LIMIT = 6;

function l2Normalize(values: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < values.length; i += 1) {
    normSq += values[i] * values[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return values;
  return values.map((v) => v / norm);
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function embedSingleWithRetry(text: string, attempt = 1): Promise<number[]> {
  const ai = getGeminiClient();
  try {
    const result = await ai.models.embedContent({
      model: env.GEMINI_EMBEDDING_MODEL,
      contents: text,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
      },
    });

    const entry = result.embeddings?.[0];
    const vals = entry?.values ?? [];
    if (vals.length !== EMBEDDING_DIMENSIONS) {
      throw new AppError(
        `Unexpected embedding dimensionality: received ${vals.length}, expected ${EMBEDDING_DIMENSIONS}`,
        502,
        'EMBEDDING_DIMENSION_MISMATCH',
      );
    }

    return l2Normalize(vals);
  } catch (error) {
    if (error instanceof AppError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    const isTransient = /429|RESOURCE_EXHAUSTED|503|500|UNAVAILABLE|ECONNRESET/i.test(message);

    if (isTransient && attempt < 3) {
      await sleep(500 * Math.pow(2, attempt - 1));
      return embedSingleWithRetry(text, attempt + 1);
    }

    console.error('[Embedding] Gemini embedContent failed:', error);
    throw new AppError(
      'Unable to generate vector embeddings via Gemini API. Please check your API key and quota in Settings > Secrets.',
      502,
      'EMBEDDING_API_ERROR',
    );
  }
}

export async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  if (!isGeminiConfigured()) {
    throw new AppError(
      'GEMINI_API_KEY is not configured on the server. Configure it in Settings > Secrets.',
      503,
      'GEMINI_NOT_CONFIGURED',
    );
  }

  const sanitized = texts.map((t) => t.slice(0, 6000));
  const allVectors: number[][] = new Array(sanitized.length);

  for (let i = 0; i < sanitized.length; i += CONCURRENCY_LIMIT) {
    const batch = sanitized.slice(i, i + CONCURRENCY_LIMIT);
    const batchVectors = await Promise.all(batch.map((text) => embedSingleWithRetry(text)));
    for (let j = 0; j < batchVectors.length; j += 1) {
      allVectors[i + j] = batchVectors[j];
    }
  }

  return allVectors;
}

export async function generateQueryEmbedding(query: string): Promise<number[]> {
  const [vector] = await generateEmbeddings([query.trim()]);
  if (!vector) {
    throw new AppError('Failed to embed search query', 502, 'EMBEDDING_API_ERROR');
  }
  return vector;
}
