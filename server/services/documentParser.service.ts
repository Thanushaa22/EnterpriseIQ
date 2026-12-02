import path from 'node:path';
import { parse as parseCsv } from 'csv-parse/sync';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import { env } from '../config/env.ts';
import { ValidationError } from '../middleware/errorHandler.ts';
import { getGeminiClient, isGeminiConfigured } from './gemini.service.ts';

export interface ExtractedPage {
  pageNumber: number;
  heading?: string;
  text: string;
}

export interface ParsedDocumentResult {
  pages: ExtractedPage[];
  fullText: string;
  pageCount: number;
  usedOcr: boolean;
  metadata: Record<string, unknown>;
}

export const SUPPORTED_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.pptx',
  '.csv',
  '.txt',
  '.md',
  '.markdown',
]);

export const SUPPORTED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/csv',
  'application/csv',
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'application/octet-stream', // Allowed only when extension is explicitly validated
]);

export function sanitizeFileName(rawName: string): string {
  const normalizedPath = rawName.replace(/\\/g, '/');
  const base = path
    .basename(normalizedPath)
    .replace(/[^\w.\-\s()]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '')
    .trim();
  return base.slice(0, 180) || 'untitled.txt';
}

export function normalizeText(raw: string): string {
  return raw
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function validateUploadFile(fileName: string, mimeType: string, sizeBytes: number): string {
  const ext = path.extname(fileName).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(ext)) {
    throw new ValidationError(
      `Unsupported file extension "${ext || 'none'}". Supported formats: PDF, DOCX, PPTX, CSV, TXT, Markdown.`,
    );
  }
  if (mimeType && !SUPPORTED_MIME_TYPES.has(mimeType.toLowerCase())) {
    throw new ValidationError(`Unsupported MIME type "${mimeType}".`);
  }
  const maxBytes = env.MAX_UPLOAD_FILE_SIZE_MB * 1024 * 1024;
  if (sizeBytes <= 0 || sizeBytes > maxBytes) {
    throw new ValidationError(
      `File size must be between 1 byte and ${env.MAX_UPLOAD_FILE_SIZE_MB} MB.`,
    );
  }
  return ext;
}

async function runPdfOcrWithGemini(buffer: Buffer): Promise<ExtractedPage[]> {
  if (!isGeminiConfigured()) {
    return [];
  }
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: env.GEMINI_CHAT_MODEL,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: 'application/pdf',
            data: buffer.toString('base64'),
          },
        },
        {
          text:
            'Perform accurate OCR transcription of this scanned PDF document. ' +
            'Preserve headings, tables, lists, and page boundaries using markers like "--- PAGE 1 ---", "--- PAGE 2 ---". ' +
            'Return ONLY the extracted text without commentary.',
        },
      ],
    },
  });

  const rawText = normalizeText(response.text ?? '');
  if (!rawText) return [];

  const pageSplits = rawText.split(/---\s*PAGE\s+(\d+)\s*---/i);
  if (pageSplits.length > 2) {
    const pages: ExtractedPage[] = [];
    for (let i = 1; i < pageSplits.length; i += 2) {
      const pageNum = Number.parseInt(pageSplits[i], 10) || pages.length + 1;
      const body = normalizeText(pageSplits[i + 1] ?? '');
      if (body) pages.push({ pageNumber: pageNum, text: body });
    }
    if (pages.length > 0) return pages;
  }

  return [{ pageNumber: 1, text: rawText }];
}

async function parsePdfBuffer(buffer: Buffer): Promise<ParsedDocumentResult> {
  const uint8 = new Uint8Array(buffer);
  const extracted = await extractText(uint8, { mergePages: false });
  const rawPages = Array.isArray(extracted.text) ? extracted.text : [String(extracted.text ?? '')];

  const pages: ExtractedPage[] = rawPages
    .map((pageText, index) => ({
      pageNumber: index + 1,
      text: normalizeText(pageText),
    }))
    .filter((p) => p.text.length > 0);

  const totalChars = pages.reduce((acc, p) => acc + p.text.length, 0);

  // If scanned PDF with negligible extractable text, invoke Gemini OCR
  if (totalChars < 30) {
    const ocrPages = await runPdfOcrWithGemini(buffer);
    if (ocrPages.length > 0) {
      const fullText = ocrPages.map((p) => `[Page ${p.pageNumber}]\n${p.text}`).join('\n\n');
      return {
        pages: ocrPages,
        fullText,
        pageCount: ocrPages.length,
        usedOcr: true,
        metadata: { extractor: 'gemini-ocr', detectedPages: extracted.totalPages || ocrPages.length },
      };
    }
  }

  if (pages.length === 0) {
    throw new ValidationError(
      'No extractable text was found in this PDF. Ensure the document contains readable text.',
    );
  }

  const fullText = pages.map((p) => `[Page ${p.pageNumber}]\n${p.text}`).join('\n\n');
  return {
    pages,
    fullText,
    pageCount: extracted.totalPages || pages.length,
    usedOcr: false,
    metadata: { extractor: 'unpdf', totalPages: extracted.totalPages || pages.length },
  };
}

async function parseDocxBuffer(buffer: Buffer): Promise<ParsedDocumentResult> {
  const result = await mammoth.extractRawText({ buffer });
  const text = normalizeText(result.value ?? '');
  if (!text) {
    throw new ValidationError('The DOCX file does not contain extractable text.');
  }

  // Approximate page breaks (~2800 chars per enterprise page) while preserving paragraph boundaries
  const paragraphs = text.split(/\n{2,}/);
  const pages: ExtractedPage[] = [];
  let currentText = '';
  let pageNumber = 1;

  for (const para of paragraphs) {
    if (currentText.length > 0 && currentText.length + para.length > 2800) {
      pages.push({ pageNumber, text: currentText.trim() });
      pageNumber += 1;
      currentText = para;
    } else {
      currentText = currentText ? `${currentText}\n\n${para}` : para;
    }
  }
  if (currentText.trim()) {
    pages.push({ pageNumber, text: currentText.trim() });
  }

  return {
    pages,
    fullText: text,
    pageCount: pages.length,
    usedOcr: false,
    metadata: { extractor: 'mammoth', warnings: result.messages.length },
  };
}

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

async function parsePptxBuffer(buffer: Buffer): Promise<ParsedDocumentResult> {
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = Number.parseInt(a.match(/slide(\d+)\.xml/i)?.[1] ?? '0', 10);
      const numB = Number.parseInt(b.match(/slide(\d+)\.xml/i)?.[1] ?? '0', 10);
      return numA - numB;
    });

  if (slideFiles.length === 0) {
    throw new ValidationError('No slides were found inside the PPTX presentation.');
  }

  const pages: ExtractedPage[] = [];
  for (let i = 0; i < slideFiles.length; i += 1) {
    const xml = await zip.files[slideFiles[i]].async('string');
    const matches = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)).map((m) =>
      decodeXmlEntities(m[1]).trim(),
    );
    const slideText = normalizeText(matches.filter(Boolean).join('\n'));
    if (slideText) {
      pages.push({
        pageNumber: i + 1,
        heading: matches[0]?.slice(0, 120) || `Slide ${i + 1}`,
        text: slideText,
      });
    }
  }

  if (pages.length === 0) {
    throw new ValidationError('The PPTX slides contain no extractable text.');
  }

  const fullText = pages
    .map((p) => `[Slide ${p.pageNumber}]\n${p.text}`)
    .join('\n\n');

  return {
    pages,
    fullText,
    pageCount: pages.length,
    usedOcr: false,
    metadata: { extractor: 'pptx-xml', slideCount: slideFiles.length },
  };
}

function parseCsvBuffer(buffer: Buffer): ParsedDocumentResult {
  const raw = buffer.toString('utf8');
  const records = parseCsv(raw, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
    trim: true,
  }) as Array<Record<string, string>>;

  if (records.length === 0) {
    throw new ValidationError('The CSV file contains no data rows.');
  }

  const headers = Object.keys(records[0] ?? {});
  const rowsPerPage = 25;
  const pages: ExtractedPage[] = [];

  for (let i = 0; i < records.length; i += rowsPerPage) {
    const slice = records.slice(i, i + rowsPerPage);
    const lines = slice.map((row, idx) => {
      const pairs = headers
        .map((h) => `${h}: ${row[h] ?? ''}`)
        .filter((pair) => !pair.endsWith(': '));
      return `Row ${i + idx + 1} | ${pairs.join(' | ')}`;
    });

    pages.push({
      pageNumber: Math.floor(i / rowsPerPage) + 1,
      heading: `Rows ${i + 1}–${i + slice.length}`,
      text: lines.join('\n'),
    });
  }

  return {
    pages,
    fullText: pages.map((p) => p.text).join('\n\n'),
    pageCount: pages.length,
    usedOcr: false,
    metadata: { extractor: 'csv-parse', rowCount: records.length, columns: headers },
  };
}

function parsePlainOrMarkdownBuffer(buffer: Buffer, isMarkdown: boolean): ParsedDocumentResult {
  const text = normalizeText(buffer.toString('utf8'));
  if (!text) {
    throw new ValidationError('The uploaded text file is empty.');
  }

  // Split explicit page breaks (\f) if present, else group into logical ~3000 char pages
  const explicitPages = text.split('\f').map(normalizeText).filter(Boolean);
  const pages: ExtractedPage[] = [];

  if (explicitPages.length > 1) {
    explicitPages.forEach((pText, idx) => {
      pages.push({ pageNumber: idx + 1, text: pText });
    });
  } else {
    const sections = isMarkdown ? text.split(/(?=^#{1,3}\s+)/m) : text.split(/\n{2,}/);
    let current = '';
    let pageNumber = 1;
    for (const block of sections) {
      if (current.length > 0 && current.length + block.length > 3000) {
        pages.push({ pageNumber, text: current.trim() });
        pageNumber += 1;
        current = block;
      } else {
        current = current ? `${current}\n\n${block}` : block;
      }
    }
    if (current.trim()) {
      pages.push({ pageNumber, text: current.trim() });
    }
  }

  return {
    pages,
    fullText: text,
    pageCount: pages.length,
    usedOcr: false,
    metadata: { extractor: isMarkdown ? 'markdown' : 'plain-text' },
  };
}

export async function parseDocumentBuffer(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
): Promise<ParsedDocumentResult> {
  const ext = validateUploadFile(fileName, mimeType, buffer.length);

  switch (ext) {
    case '.pdf':
      return parsePdfBuffer(buffer);
    case '.docx':
      return parseDocxBuffer(buffer);
    case '.pptx':
      return parsePptxBuffer(buffer);
    case '.csv':
      return parseCsvBuffer(buffer);
    case '.md':
    case '.markdown':
      return parsePlainOrMarkdownBuffer(buffer, true);
    case '.txt':
    default:
      return parsePlainOrMarkdownBuffer(buffer, false);
  }
}

export function reconstructPagesFromStoredText(rawContent: string): ExtractedPage[] {
  const text = normalizeText(rawContent);
  if (!text) return [];

  const pageMarkerRegex = /\[(?:Page|Slide)\s+(\d+)\]\n/gi;
  const matches = Array.from(text.matchAll(pageMarkerRegex));

  if (matches.length === 0) {
    return parsePlainOrMarkdownBuffer(Buffer.from(text, 'utf8'), true).pages;
  }

  const pages: ExtractedPage[] = [];
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i];
    const start = (match.index ?? 0) + match[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
    const body = normalizeText(text.slice(start, end));
    if (body) {
      pages.push({
        pageNumber: Number.parseInt(match[1], 10) || i + 1,
        text: body,
      });
    }
  }
  return pages;
}
