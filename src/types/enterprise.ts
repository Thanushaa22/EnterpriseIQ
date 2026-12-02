export type CanonicalRoleName = 'super_admin' | 'org_admin' | 'manager' | 'employee';

export enum EnterpriseRole {
  SUPER_ADMIN = 'super_admin',
  ORG_ADMIN = 'org_admin',
  MANAGER = 'manager',
  EMPLOYEE = 'employee',
}

export enum DocumentProcessingStatus {
  UPLOADED = 'uploaded',
  PROCESSING = 'processing',
  INDEXED = 'indexed',
  FAILED = 'failed',
}

export enum ChunkingStrategy {
  FIXED_SIZE = 'fixed_size',
  RECURSIVE_CHARACTER = 'recursive_character',
  SEMANTIC = 'semantic',
  STRUCTURE_AWARE = 'structure_aware',
}

export interface SystemHealth {
  status: 'healthy' | 'degraded';
  service: string;
  phase: number;
  environment: string;
  uptimeSeconds: number;
  timestamp: string;
  capabilities: {
    geminiConfigured: boolean;
    chatModel: string;
    embeddingModel: string;
    databaseProvisioned: boolean;
    vectorExtensionEnabled: boolean;
  };
}

export interface PhaseMilestone {
  phase: number;
  title: string;
  status: 'completed' | 'next' | 'planned';
  summary: string;
}

export interface RagPipelineStage {
  step: number;
  stage: string;
  detail: string;
}

export interface RbacRoleDefinition {
  role: string;
  scope: string;
  capabilities: string;
}

export interface SchemaTablePlan {
  name: string;
  group: string;
  purpose: string;
}

export interface ApiEndpointPlan {
  method: string;
  path: string;
  module: string;
  phase: number;
}

export interface ArchitectureBlueprint {
  platform: string;
  currentPhase: number;
  totalPhases: number;
  stack: {
    frontend: string[];
    backend: string[];
    database: string[];
    aiRag: string[];
  };
  phases: PhaseMilestone[];
  ragPipeline: RagPipelineStage[];
  rbacMatrix: RbacRoleDefinition[];
  schemaTables: SchemaTablePlan[];
  apiSurface: ApiEndpointPlan[];
}
