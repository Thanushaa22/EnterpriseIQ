import { Router } from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { UnauthorizedError } from '../middleware/errorHandler.ts';
import {
  deleteConversation,
  executeRagChat,
  getConversationDetail,
  listConversations,
  renameConversation,
  runMultiDocIntelligence,
  submitMessageFeedback,
} from '../services/rag.service.ts';

export const chatRouter = Router();
export const conversationsRouter = Router();

const chatSchema = z.object({
  message: z.string().trim().min(1, 'Question cannot be empty').max(4000),
  conversationId: z.string().uuid().optional(),
  knowledgeBaseIds: z.array(z.string().uuid()).optional(),
  documentIds: z.array(z.string().uuid()).optional(),
  topK: z.coerce.number().int().min(1).max(20).optional(),
  searchMode: z.enum(['hybrid', 'vector', 'bm25']).optional(),
  enableMultiQuery: z.boolean().optional(),
  enableReranking: z.boolean().optional(),
  stream: z.boolean().optional(),
});

const multiDocSchema = z.object({
  operation: z.enum([
    'summarize',
    'cross_doc_qa',
    'compare_documents',
    'compare_policies',
    'extract_info',
    'meeting_summary',
    'technical_search',
    'structured_report',
  ]),
  prompt: z.string().trim().min(3, 'Provide instructions or a question').max(4000),
  knowledgeBaseIds: z.array(z.string().uuid()).optional(),
  documentIds: z.array(z.string().uuid()).optional(),
  topK: z.coerce.number().int().min(2).max(20).optional(),
});

const feedbackSchema = z.object({
  messageId: z.string().uuid(),
  rating: z.enum(['positive', 'negative']),
  comment: z.string().trim().max(500).optional(),
});

const renameSchema = z.object({
  title: z.string().trim().min(1).max(140),
});

chatRouter.post(
  '/',
  requireAuth,
  requirePermission('chat', 'create'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const parsed = chatSchema.parse(req.body);
      const wantsStream =
        parsed.stream === true ||
        String(req.headers.accept ?? '').includes('text/event-stream');

      if (!wantsStream) {
        const result = await executeRagChat(req.auth, parsed);
        res.status(200).json(result);
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const writeEvent = (event: string, data: unknown) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      try {
        const result = await executeRagChat(req.auth, parsed, {
          onMetadata: (meta) => writeEvent('metadata', meta),
          onDelta: (text) => writeEvent('delta', { text }),
        });
        writeEvent('done', result);
      } catch (streamError) {
        const message =
          streamError instanceof Error
            ? streamError.message
            : 'Unable to complete response generation';
        writeEvent('error', { message });
      } finally {
        res.end();
      }
    } catch (error) {
      next(error);
    }
  },
);

chatRouter.post(
  '/multi-doc',
  requireAuth,
  requirePermission('chat', 'create'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const parsed = multiDocSchema.parse(req.body);
      const result = await runMultiDocIntelligence(req.auth, parsed);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

chatRouter.post('/feedback', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const parsed = feedbackSchema.parse(req.body);
    const saved = await submitMessageFeedback(req.auth, parsed);
    res.status(200).json({ feedback: saved });
  } catch (error) {
    next(error);
  }
});

conversationsRouter.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const items = await listConversations(req.auth);
    res.status(200).json({ conversations: items });
  } catch (error) {
    next(error);
  }
});

conversationsRouter.get('/:id', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const detail = await getConversationDetail(req.auth, String(req.params.id));
    res.status(200).json({ conversation: detail });
  } catch (error) {
    next(error);
  }
});

conversationsRouter.patch('/:id', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const parsed = renameSchema.parse(req.body);
    const updated = await renameConversation(req.auth, String(req.params.id), parsed.title);
    res.status(200).json({ conversation: updated });
  } catch (error) {
    next(error);
  }
});

conversationsRouter.delete('/:id', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const result = await deleteConversation(req.auth, String(req.params.id));
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});
