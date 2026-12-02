import type { ExtractedPage } from './documentParser.service.ts';

export type ChunkingStrategyName =
  | 'fixed_size'
  | 'recursive_character'
  | 'semantic'
  | 'structure_aware';

export interface ChunkingOptions {
  strategy: ChunkingStrategyName;
  chunkSize?: number; // Target characters per chunk
  chunkOverlap?: number; // Overlap characters between adjacent chunks
}

export interface GeneratedChunk {
  chunkIndex: number;
  pageNumber: number;
  sectionHeading: string | null;
  content: string;
  tokenCount: number;
  chunkingStrategy: ChunkingStrategyName;
  metadata: Record<string, unknown>;
}

export function estimateTokenCount(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words * 1.3));
}

function splitFixedSize(text: string, size: number, overlap: number): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= size) return [clean];

  const chunks: string[] = [];
  const step = Math.max(100, size - overlap);
  let cursor = 0;

  while (cursor < clean.length) {
    const slice = clean.slice(cursor, cursor + size).trim();
    if (slice) chunks.push(slice);
    if (cursor + size >= clean.length) break;
    cursor += step;
  }

  return chunks;
}

function splitRecursive(
  text: string,
  maxChars: number,
  overlap: number,
  separators: string[] = ['\n\n', '\n', '. ', '; ', ' '],
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const [sep, ...remainingSeps] = separators;
  if (!sep) {
    return splitFixedSize(clean, maxChars, overlap);
  }

  const parts = clean.split(sep).map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 1) {
    return splitRecursive(clean, maxChars, overlap, remainingSeps);
  }

  const results: string[] = [];
  let buffer = '';

  for (const part of parts) {
    const piece = sep === '. ' || sep === '; ' ? `${part}${sep.trim()}` : part;
    if (piece.length > maxChars) {
      if (buffer.trim()) {
        results.push(buffer.trim());
        buffer = '';
      }
      results.push(...splitRecursive(piece, maxChars, overlap, remainingSeps));
      continue;
    }

    const candidate = buffer ? `${buffer}${sep === '\n\n' ? '\n\n' : ' '}${piece}` : piece;
    if (candidate.length <= maxChars) {
      buffer = candidate;
    } else {
      if (buffer.trim()) results.push(buffer.trim());
      const tail = overlap > 0 && buffer.length > overlap ? buffer.slice(-overlap).trim() : '';
      buffer = tail ? `${tail} ${piece}` : piece;
    }
  }

  if (buffer.trim()) {
    results.push(buffer.trim());
  }

  return results;
}

function tokenizeForSimilarity(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2),
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  return intersection / (a.size + b.size - intersection);
}

/**
 * Semantic chunking groups adjacent sentences by topical coherence,
 * inserting boundaries where lexical-semantic overlap dips below threshold
 * once a minimum chunk size is reached.
 */
function splitSemantic(text: string, targetChars: number): string[] {
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 1) return sentences;

  const minChars = Math.floor(targetChars * 0.45);
  const maxChars = Math.floor(targetChars * 1.25);

  const chunks: string[] = [];
  let currentSentences: string[] = [sentences[0]];
  let currentLength = sentences[0].length;
  let prevTokens = tokenizeForSimilarity(sentences[0]);

  for (let i = 1; i < sentences.length; i += 1) {
    const sentence = sentences[i];
    const nextTokens = tokenizeForSimilarity(sentence);
    const similarity = jaccardSimilarity(prevTokens, nextTokens);

    const shouldBreak =
      currentLength + sentence.length > maxChars ||
      (currentLength >= minChars && similarity < 0.08);

    if (shouldBreak) {
      chunks.push(currentSentences.join(' ').trim());
      currentSentences = [sentence];
      currentLength = sentence.length;
    } else {
      currentSentences.push(sentence);
      currentLength += sentence.length + 1;
    }

    prevTokens = nextTokens;
  }

  if (currentSentences.length > 0) {
    chunks.push(currentSentences.join(' ').trim());
  }

  return chunks;
}

const HEADING_REGEX =
  /^(?:#{1,4}\s+.+|(?:\d+\.)+\s+[A-Z].+|[A-Z][A-Z0-9\s,&/-]{4,64})$/;

function splitStructureAware(
  text: string,
  maxChars: number,
  overlap: number,
): Array<{ heading: string | null; content: string }> {
  const lines = text.split('\n');
  const sections: Array<{ heading: string | null; lines: string[] }> = [];
  let current: { heading: string | null; lines: string[] } = { heading: null, lines: [] };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      current.lines.push('');
      continue;
    }

    if (HEADING_REGEX.test(trimmed)) {
      if (current.lines.join('\n').trim()) {
        sections.push(current);
      }
      current = {
        heading: trimmed.replace(/^#+\s*/, '').slice(0, 140),
        lines: [trimmed],
      };
    } else {
      current.lines.push(rawLine);
    }
  }

  if (current.lines.join('\n').trim()) {
    sections.push(current);
  }

  const output: Array<{ heading: string | null; content: string }> = [];
  for (const sec of sections) {
    const body = sec.lines.join('\n').trim();
    if (!body) continue;
    const subChunks = splitRecursive(body, maxChars, overlap);
    for (const sub of subChunks) {
      output.push({ heading: sec.heading, content: sub });
    }
  }

  return output;
}

export function chunkDocumentPages(
  pages: ExtractedPage[],
  options: ChunkingOptions,
): GeneratedChunk[] {
  const chunkSize = options.chunkSize ?? 900;
  const chunkOverlap = options.chunkOverlap ?? 140;
  const chunks: GeneratedChunk[] = [];
  let chunkIndex = 0;

  for (const page of pages) {
    const pageText = page.text.trim();
    if (!pageText) continue;

    if (options.strategy === 'structure_aware') {
      const structured = splitStructureAware(pageText, chunkSize, chunkOverlap);
      for (const item of structured) {
        chunks.push({
          chunkIndex,
          pageNumber: page.pageNumber,
          sectionHeading: item.heading ?? page.heading ?? null,
          content: item.content,
          tokenCount: estimateTokenCount(item.content),
          chunkingStrategy: options.strategy,
          metadata: {
            charLength: item.content.length,
            hasHeading: Boolean(item.heading ?? page.heading),
          },
        });
        chunkIndex += 1;
      }
      continue;
    }

    let rawSplits: string[];
    if (options.strategy === 'fixed_size') {
      rawSplits = splitFixedSize(pageText, chunkSize, chunkOverlap);
    } else if (options.strategy === 'semantic') {
      rawSplits = splitSemantic(pageText, chunkSize);
    } else {
      rawSplits = splitRecursive(pageText, chunkSize, chunkOverlap);
    }

    for (const piece of rawSplits) {
      if (!piece.trim()) continue;
      chunks.push({
        chunkIndex,
        pageNumber: page.pageNumber,
        sectionHeading: page.heading ?? null,
        content: piece.trim(),
        tokenCount: estimateTokenCount(piece),
        chunkingStrategy: options.strategy,
        metadata: {
          charLength: piece.trim().length,
        },
      });
      chunkIndex += 1;
    }
  }

  return chunks;
}
