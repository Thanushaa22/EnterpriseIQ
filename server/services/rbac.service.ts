import { eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { permissions, roles } from '../../src/db/schema.ts';

export type CanonicalRoleName = 'super_admin' | 'org_admin' | 'manager' | 'employee';

export interface RoleSeedDefinition {
  name: CanonicalRoleName;
  displayName: string;
  description: string;
  hierarchyLevel: number;
  grants: Array<{ resource: string; action: string }>;
}

export const CANONICAL_ROLES: RoleSeedDefinition[] = [
  {
    name: 'super_admin',
    displayName: 'Super Admin',
    description:
      'Platform-wide governance across all organizations, roles, AI configuration, system health, and audit logs.',
    hierarchyLevel: 100,
    grants: [
      { resource: 'organizations', action: 'manage' },
      { resource: 'users', action: 'manage' },
      { resource: 'roles', action: 'manage' },
      { resource: 'knowledge_bases', action: 'manage' },
      { resource: 'documents', action: 'manage' },
      { resource: 'chat', action: 'manage' },
      { resource: 'analytics', action: 'read' },
      { resource: 'evaluation', action: 'manage' },
      { resource: 'audit_logs', action: 'read' },
      { resource: 'ai_config', action: 'manage' },
    ],
  },
  {
    name: 'org_admin',
    displayName: 'Organization Admin',
    description:
      'Full administrative control within a single organization including users, knowledge bases, ingestion, and analytics.',
    hierarchyLevel: 75,
    grants: [
      { resource: 'users', action: 'manage' },
      { resource: 'roles', action: 'read' },
      { resource: 'knowledge_bases', action: 'manage' },
      { resource: 'documents', action: 'manage' },
      { resource: 'chat', action: 'manage' },
      { resource: 'analytics', action: 'read' },
      { resource: 'evaluation', action: 'manage' },
      { resource: 'audit_logs', action: 'read' },
      { resource: 'ai_config', action: 'manage' },
    ],
  },
  {
    name: 'manager',
    displayName: 'Manager',
    description:
      'Create and curate departmental knowledge bases, upload and version documents, and view team usage insights.',
    hierarchyLevel: 50,
    grants: [
      { resource: 'roles', action: 'read' },
      { resource: 'knowledge_bases', action: 'create' },
      { resource: 'knowledge_bases', action: 'read' },
      { resource: 'knowledge_bases', action: 'update' },
      { resource: 'documents', action: 'create' },
      { resource: 'documents', action: 'read' },
      { resource: 'documents', action: 'update' },
      { resource: 'documents', action: 'delete' },
      { resource: 'chat', action: 'create' },
      { resource: 'chat', action: 'read' },
      { resource: 'analytics', action: 'read' },
      { resource: 'evaluation', action: 'read' },
    ],
  },
  {
    name: 'employee',
    displayName: 'Employee',
    description:
      'Query authorized knowledge bases, view cited documents, export summaries, and submit answer quality feedback.',
    hierarchyLevel: 25,
    grants: [
      { resource: 'knowledge_bases', action: 'read' },
      { resource: 'documents', action: 'read' },
      { resource: 'chat', action: 'create' },
      { resource: 'chat', action: 'read' },
    ],
  },
];

let rolesSeedPromise: Promise<void> | null = null;

export async function ensureDefaultRolesSeeded(): Promise<void> {
  if (!rolesSeedPromise) {
    rolesSeedPromise = (async () => {
      try {
        for (const roleDef of CANONICAL_ROLES) {
          await db
            .insert(roles)
            .values({
              name: roleDef.name,
              displayName: roleDef.displayName,
              description: roleDef.description,
              hierarchyLevel: roleDef.hierarchyLevel,
            })
            .onConflictDoNothing({ target: roles.name });

          const [roleRow] = await db
            .select()
            .from(roles)
            .where(eq(roles.name, roleDef.name))
            .limit(1);

          if (!roleRow) continue;

          for (const grant of roleDef.grants) {
            await db
              .insert(permissions)
              .values({
                roleId: roleRow.id,
                resource: grant.resource,
                action: grant.action,
              })
              .onConflictDoNothing({
                target: [permissions.roleId, permissions.resource, permissions.action],
              });
          }
        }
      } catch (error) {
        rolesSeedPromise = null;
        console.error('[RBAC] Failed to seed default roles:', error);
        throw new Error('Failed to initialize role definitions.', { cause: error });
      }
    })();
  }
  return rolesSeedPromise;
}

export async function getRoleByName(name: CanonicalRoleName) {
  await ensureDefaultRolesSeeded();
  try {
    const [roleRow] = await db.select().from(roles).where(eq(roles.name, name)).limit(1);
    return roleRow ?? null;
  } catch (error) {
    console.error('[RBAC] Failed to load role:', error);
    throw new Error('Failed to retrieve role definition.', { cause: error });
  }
}

export async function listRolesWithPermissions() {
  await ensureDefaultRolesSeeded();
  try {
    const allRoles = await db.select().from(roles);
    const allPerms = await db.select().from(permissions);

    return allRoles
      .sort((a, b) => b.hierarchyLevel - a.hierarchyLevel)
      .map((role) => ({
        id: role.id,
        name: role.name as CanonicalRoleName,
        displayName: role.displayName,
        description: role.description,
        hierarchyLevel: role.hierarchyLevel,
        permissions: allPerms
          .filter((p) => p.roleId === role.id)
          .map((p) => `${p.resource}:${p.action}`),
      }));
  } catch (error) {
    console.error('[RBAC] Failed to list roles:', error);
    throw new Error('Failed to load role definitions.', { cause: error });
  }
}

export function hasPermission(
  grantedPermissions: string[],
  resource: string,
  action: string,
): boolean {
  return (
    grantedPermissions.includes(`${resource}:${action}`) ||
    grantedPermissions.includes(`${resource}:manage`)
  );
}
