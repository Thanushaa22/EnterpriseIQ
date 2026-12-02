import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';

// 1. Organizations (Multi-tenant isolation root)
export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    domain: text('domain'),
    settingsJson: jsonb('settings_json').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('organizations_slug_uidx').on(table.slug)],
);

// 2. Roles (4-tier enterprise RBAC)
export const roles = pgTable(
  'roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(), // super_admin | org_admin | manager | employee
    displayName: text('display_name').notNull(),
    description: text('description').notNull(),
    hierarchyLevel: integer('hierarchy_level').notNull(), // 100 | 75 | 50 | 25
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('roles_name_uidx').on(table.name)],
);

// 3. Permissions (Fine-grained RBAC grants mapped to roles)
export const permissions = pgTable(
  'permissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    resource: text('resource').notNull(),
    action: text('action').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('permissions_role_resource_action_uidx').on(
      table.roleId,
      table.resource,
      table.action,
    ),
    index('permissions_role_id_idx').on(table.roleId),
  ],
);

// 4. Users (Firebase Auth + Organization Email/Password identity)
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    uid: text('uid').notNull(), // Firebase Auth UID or local:<uuid>
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id),
    email: text('email').notNull(),
    fullName: text('full_name').notNull(),
    department: text('department').default('General').notNull(),
    jobTitle: text('job_title').default('Team Member').notNull(),
    avatarUrl: text('avatar_url'),
    passwordHash: text('password_hash'),
    authProvider: text('auth_provider').default('local').notNull(), // local | google | hybrid
    refreshTokenHash: text('refresh_token_hash'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    resetTokenHash: text('reset_token_hash'),
    resetTokenExpiresAt: timestamp('reset_token_expires_at', { withTimezone: true }),
    isActive: boolean('is_active').default(true).notNull(),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('users_uid_uidx').on(table.uid),
    uniqueIndex('users_email_uidx').on(table.email),
    index('users_org_id_idx').on(table.organizationId),
    index('users_role_id_idx').on(table.roleId),
  ],
);

// 5. Knowledge Bases
export const knowledgeBases = pgTable(
  'knowledge_bases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description').default('').notNull(),
    department: text('department').default('General').notNull(),
    visibility: text('visibility').default('organization').notNull(), // organization | restricted | private
    allowedRoles: jsonb('allowed_roles')
      .$type<string[]>()
      .default(['super_admin', 'org_admin', 'manager', 'employee'])
      .notNull(),
    tags: jsonb('tags').$type<string[]>().default([]).notNull(),
    chunkingStrategy: text('chunking_strategy').default('recursive_character').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('kb_org_slug_uidx').on(table.organizationId, table.slug),
    index('kb_org_id_idx').on(table.organizationId),
  ],
);

// 6. Documents
export const documents = pgTable(
  'documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    knowledgeBaseId: uuid('knowledge_base_id')
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: 'cascade' }),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    checksumSha256: text('checksum_sha256').notNull(),
    category: text('category').default('General').notNull(),
    tags: jsonb('tags').$type<string[]>().default([]).notNull(),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().default({}).notNull(),
    processingStatus: text('processing_status').default('uploaded').notNull(), // uploaded | processing | indexed | failed
    processingError: text('processing_error'),
    pageCount: integer('page_count').default(0).notNull(),
    chunkCount: integer('chunk_count').default(0).notNull(),
    currentVersion: integer('current_version').default(1).notNull(),
    allowedRoles: jsonb('allowed_roles').$type<string[]>(),
    rawContent: text('raw_content'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('documents_org_kb_idx').on(table.organizationId, table.knowledgeBaseId),
    index('documents_org_checksum_idx').on(table.organizationId, table.checksumSha256),
    index('documents_status_idx').on(table.processingStatus),
  ],
);

// 7. Document Versions
export const documentVersions = pgTable(
  'document_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    checksumSha256: text('checksum_sha256').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    chunkingStrategy: text('chunking_strategy').default('recursive_character').notNull(),
    chunkCount: integer('chunk_count').default(0).notNull(),
    changeNotes: text('change_notes'),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('doc_versions_doc_num_uidx').on(table.documentId, table.versionNumber),
  ],
);

// 8. Document Chunks (pgvector dense embeddings + page structure)
export const documentChunks = pgTable(
  'document_chunks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    knowledgeBaseId: uuid('knowledge_base_id')
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: 'cascade' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').default(1).notNull(),
    chunkIndex: integer('chunk_index').notNull(),
    parentChunkId: uuid('parent_chunk_id'),
    pageNumber: integer('page_number'),
    sectionHeading: text('section_heading'),
    content: text('content').notNull(),
    tokenCount: integer('token_count').default(0).notNull(),
    chunkingStrategy: text('chunking_strategy').default('recursive_character').notNull(),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().default({}).notNull(),
    embedding: vector('embedding', { dimensions: 768 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('chunks_org_kb_idx').on(table.organizationId, table.knowledgeBaseId),
    index('chunks_doc_idx').on(table.documentId, table.chunkIndex),
  ],
);

// 9. Conversations
export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    knowledgeBaseIds: jsonb('knowledge_base_ids').$type<string[]>().default([]).notNull(),
    mode: text('mode').default('chat').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('conversations_org_user_idx').on(table.organizationId, table.userId),
  ],
);

// 10. Messages
export const messages = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    role: text('role').notNull(), // user | assistant | system
    content: text('content').notNull(),
    rewrittenQuery: text('rewritten_query'),
    modelUsed: text('model_used'),
    promptTokens: integer('prompt_tokens').default(0).notNull(),
    completionTokens: integer('completion_tokens').default(0).notNull(),
    totalTokens: integer('total_tokens').default(0).notNull(),
    retrievalLatencyMs: integer('retrieval_latency_ms').default(0).notNull(),
    responseLatencyMs: integer('response_latency_ms').default(0).notNull(),
    grounded: boolean('grounded').default(true).notNull(),
    followUpQuestions: jsonb('follow_up_questions').$type<string[]>().default([]).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('messages_conversation_idx').on(table.conversationId, table.createdAt)],
);

// 11. Citations
export const citations = pgTable(
  'citations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    chunkId: uuid('chunk_id').references(() => documentChunks.id, { onDelete: 'set null' }),
    citationIndex: integer('citation_index').notNull(),
    documentTitle: text('document_title').notNull(),
    pageNumber: integer('page_number'),
    excerpt: text('excerpt').notNull(),
    relevanceScore: real('relevance_score').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('citations_message_idx').on(table.messageId)],
);

// 12. Feedback
export const feedback = pgTable(
  'feedback',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rating: text('rating').notNull(), // positive | negative
    comment: text('comment'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('feedback_message_user_uidx').on(table.messageId, table.userId)],
);

// 13. Audit Logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id'),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    detailsJson: jsonb('details_json').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('audit_logs_org_created_idx').on(table.organizationId, table.createdAt)],
);

// 14. Usage Analytics
export const usageAnalytics = pgTable(
  'usage_analytics',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    knowledgeBaseId: uuid('knowledge_base_id').references(() => knowledgeBases.id, {
      onDelete: 'set null',
    }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    eventType: text('event_type').notNull(), // query | upload | reindex | evaluation | auth
    status: text('status').default('success').notNull(),
    retrievalLatencyMs: integer('retrieval_latency_ms').default(0).notNull(),
    responseLatencyMs: integer('response_latency_ms').default(0).notNull(),
    promptTokens: integer('prompt_tokens').default(0).notNull(),
    completionTokens: integer('completion_tokens').default(0).notNull(),
    retrievedChunkCount: integer('retrieved_chunk_count').default(0).notNull(),
    precisionScore: real('precision_score'),
    faithfulnessScore: real('faithfulness_score'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('usage_analytics_org_created_idx').on(table.organizationId, table.createdAt),
    index('usage_analytics_org_event_idx').on(table.organizationId, table.eventType),
  ],
);

// 15. Team Invitations (Organization-scoped member invites with hashed single-use tokens)
export const teamInvitations = pgTable(
  'team_invitations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    roleName: text('role_name').default('employee').notNull(), // super_admin | org_admin | manager | employee
    department: text('department').default('General').notNull(),
    jobTitle: text('job_title').default('Team Member').notNull(),
    tokenHash: text('token_hash').notNull(),
    status: text('status').default('pending').notNull(), // pending | accepted | revoked
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedByUserId: uuid('accepted_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('team_invitations_token_hash_uidx').on(table.tokenHash),
    index('team_invitations_org_status_idx').on(table.organizationId, table.status),
    index('team_invitations_org_email_idx').on(table.organizationId, table.email),
  ],
);

// Drizzle Relational Definitions
export const organizationsRelations = relations(organizations, ({ many }) => ({
  users: many(users),
  knowledgeBases: many(knowledgeBases),
  documents: many(documents),
  conversations: many(conversations),
  auditLogs: many(auditLogs),
  usageAnalytics: many(usageAnalytics),
  teamInvitations: many(teamInvitations),
}));

export const rolesRelations = relations(roles, ({ many }) => ({
  permissions: many(permissions),
  users: many(users),
}));

export const permissionsRelations = relations(permissions, ({ one }) => ({
  role: one(roles, {
    fields: [permissions.roleId],
    references: [roles.id],
  }),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [users.organizationId],
    references: [organizations.id],
  }),
  role: one(roles, {
    fields: [users.roleId],
    references: [roles.id],
  }),
  conversations: many(conversations),
  feedback: many(feedback),
}));

export const knowledgeBasesRelations = relations(knowledgeBases, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [knowledgeBases.organizationId],
    references: [organizations.id],
  }),
  creator: one(users, {
    fields: [knowledgeBases.createdBy],
    references: [users.id],
  }),
  documents: many(documents),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [documents.organizationId],
    references: [organizations.id],
  }),
  knowledgeBase: one(knowledgeBases, {
    fields: [documents.knowledgeBaseId],
    references: [knowledgeBases.id],
  }),
  versions: many(documentVersions),
  chunks: many(documentChunks),
}));

export const documentVersionsRelations = relations(documentVersions, ({ one }) => ({
  document: one(documents, {
    fields: [documentVersions.documentId],
    references: [documents.id],
  }),
}));

export const documentChunksRelations = relations(documentChunks, ({ one }) => ({
  document: one(documents, {
    fields: [documentChunks.documentId],
    references: [documents.id],
  }),
  knowledgeBase: one(knowledgeBases, {
    fields: [documentChunks.knowledgeBaseId],
    references: [knowledgeBases.id],
  }),
}));

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [conversations.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [conversations.userId],
    references: [users.id],
  }),
  messages: many(messages),
}));

export const messagesRelations = relations(messages, ({ one, many }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
  citations: many(citations),
  feedback: many(feedback),
}));

export const citationsRelations = relations(citations, ({ one }) => ({
  message: one(messages, {
    fields: [citations.messageId],
    references: [messages.id],
  }),
  document: one(documents, {
    fields: [citations.documentId],
    references: [documents.id],
  }),
  chunk: one(documentChunks, {
    fields: [citations.chunkId],
    references: [documentChunks.id],
  }),
}));

export const feedbackRelations = relations(feedback, ({ one }) => ({
  message: one(messages, {
    fields: [feedback.messageId],
    references: [messages.id],
  }),
  user: one(users, {
    fields: [feedback.userId],
    references: [users.id],
  }),
}));
