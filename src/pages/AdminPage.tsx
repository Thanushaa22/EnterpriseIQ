import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Lock, Mail, RefreshCw, Save, Trash2, UserPlus } from 'lucide-react';
import {
  createInvitationApi,
  fetchInvitationsApi,
  fetchOrganizationMembersApi,
  fetchRolesApi,
  revokeInvitationApi,
  updateMemberRoleApi,
} from '../api/auth.api';
import { extractApiErrorMessage } from '../api/client';
import {
  fetchAiConfigApi,
  fetchAuditLogsApi,
  updateAiConfigApi,
  type ChunkingStrategyName,
  type OrganizationAiConfig,
  type SearchMode,
} from '../api/enterprise.api';
import { AppShell } from '../components/layout/AppShell';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { SectionHeader } from '../components/ui/SectionHeader';
import { useAuth } from '../context/AuthContext';
import type { CanonicalRoleName } from '../types/enterprise';

type AdminTab = 'ai-config' | 'members' | 'audit' | 'rbac';

export function AdminPage() {
  const { session, hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const isAdmin =
    session?.role.name === 'super_admin' ||
    session?.role.name === 'org_admin' ||
    hasPermission('organization', 'manage');

  const [activeTab, setActiveTab] = useState<AdminTab>('ai-config');
  const [auditFilter, setAuditFilter] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [aiForm, setAiForm] = useState<OrganizationAiConfig>({
    defaultTopK: 6,
    defaultChunkingStrategy: 'recursive_character',
    defaultSearchMode: 'hybrid',
    enableReranking: true,
    enableMultiQuery: true,
    enableContextCompression: true,
  });

  const aiConfigQuery = useQuery({
    queryKey: ['admin', 'ai-config'],
    queryFn: fetchAiConfigApi,
    enabled: isAdmin,
  });

  const membersQuery = useQuery({
    queryKey: ['organization', 'members'],
    queryFn: fetchOrganizationMembersApi,
    enabled: isAdmin,
  });

  const rolesQuery = useQuery({
    queryKey: ['auth', 'roles'],
    queryFn: fetchRolesApi,
    enabled: isAdmin,
  });

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<CanonicalRoleName>('employee');
  const [inviteDepartment, setInviteDepartment] = useState('');
  const [inviteJobTitle, setInviteJobTitle] = useState('');
  const [latestInvite, setLatestInvite] = useState<{
    email: string;
    inviteUrl: string;
    deliveryStatus: 'webhook_sent' | 'link_only';
  } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const invitationsQuery = useQuery({
    queryKey: ['organization', 'invitations'],
    queryFn: fetchInvitationsApi,
    enabled: isAdmin,
  });

  const auditLogsQuery = useQuery({
    queryKey: ['admin', 'audit-logs'],
    queryFn: () => fetchAuditLogsApi(100),
    enabled: isAdmin,
  });

  useEffect(() => {
    if (aiConfigQuery.data) {
      setAiForm(aiConfigQuery.data);
    }
  }, [aiConfigQuery.data]);

  const updateAiMutation = useMutation({
    mutationFn: () => updateAiConfigApi(aiForm),
    onSuccess: async (updated) => {
      setAiForm(updated);
      setSavedNotice('Organization AI retrieval defaults updated.');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'ai-config'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });

  const updateRoleMutation = useMutation({
    mutationFn: ({ userId, roleName }: { userId: string; roleName: CanonicalRoleName }) =>
      updateMemberRoleApi(userId, roleName),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['organization', 'members'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });

  const createInviteMutation = useMutation({
    mutationFn: () =>
      createInvitationApi({
        email: inviteEmail.trim(),
        roleName: inviteRole,
        department: inviteDepartment.trim() || undefined,
        jobTitle: inviteJobTitle.trim() || undefined,
      }),
    onSuccess: async (res) => {
      setLatestInvite({
        email: res.invitation.email,
        inviteUrl: res.inviteUrl,
        deliveryStatus: res.deliveryStatus,
      });
      setCopiedInvite(false);
      setInviteEmail('');
      setInviteDepartment('');
      setInviteJobTitle('');
      await queryClient.invalidateQueries({ queryKey: ['organization', 'invitations'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });

  const revokeInviteMutation = useMutation({
    mutationFn: revokeInvitationApi,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['organization', 'invitations'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });

  const handleInviteSubmit = (e: FormEvent) => {
    e.preventDefault();
    setLatestInvite(null);
    createInviteMutation.mutate();
  };

  const handleCopyInviteLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2500);
    } catch {
      // Fallback ignored if clipboard is blocked in preview iframe
    }
  };

  if (!isAdmin) {
    return (
      <AppShell>
        <div className="py-12">
          <EmptyState
            icon={<Lock className="h-5 w-5" />}
            title="Administrator access required"
            description="Organization configuration, member role governance, and audit logs are restricted to Organization Admins and Super Admins."
          />
        </div>
      </AppShell>
    );
  }

  const filteredAuditLogs = (auditLogsQuery.data ?? []).filter((log) => {
    if (!auditFilter.trim()) return true;
    const q = auditFilter.toLowerCase();
    return (
      log.action.toLowerCase().includes(q) ||
      log.resourceType.toLowerCase().includes(q) ||
      (log.actorEmail ?? '').toLowerCase().includes(q) ||
      (log.actorName ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <AppShell>
      <div className="space-y-8">
        <SectionHeader
          meta={`${session?.organization.name ?? 'Organization'} · Governance`}
          title="Administration & Compliance"
          description="Configure organizational retrieval defaults, manage workspace member roles, inspect RBAC permissions, and audit security-sensitive events."
        />

        {/* Tab Strip */}
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 dark:border-slate-800">
          {(
            [
              { id: 'ai-config', label: 'AI Retrieval Config' },
              { id: 'members', label: 'Users & Roles' },
              { id: 'audit', label: 'Audit Logs' },
              { id: 'rbac', label: 'RBAC Matrix' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                activeTab === tab.id
                  ? 'border-blue-600 text-slate-900 dark:border-blue-500 dark:text-slate-50'
                  : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* 1. AI Configuration Tab */}
        {activeTab === 'ai-config' && (
          <Card padding="md">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Organizational RAG Defaults
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Controls default chunking, retrieval strategy, Top-K depth, and reranking settings
              across {session?.organization.name}.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSavedNotice(null);
                updateAiMutation.mutate();
              }}
              className="mt-6 max-w-2xl space-y-5"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Default Search Mode
                  </label>
                  <select
                    value={aiForm.defaultSearchMode}
                    onChange={(e) =>
                      setAiForm((prev) => ({
                        ...prev,
                        defaultSearchMode: e.target.value as SearchMode,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="hybrid">Hybrid (Vector + BM25)</option>
                    <option value="vector">Semantic Vector</option>
                    <option value="bm25">Keyword BM25</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Default Chunking Strategy
                  </label>
                  <select
                    value={aiForm.defaultChunkingStrategy}
                    onChange={(e) =>
                      setAiForm((prev) => ({
                        ...prev,
                        defaultChunkingStrategy: e.target.value as ChunkingStrategyName,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="recursive_character">Recursive Character</option>
                    <option value="structure_aware">Structure-Aware</option>
                    <option value="semantic">Semantic</option>
                    <option value="fixed_size">Fixed Size</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Default Top-K Passages
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={aiForm.defaultTopK}
                    onChange={(e) =>
                      setAiForm((prev) => ({
                        ...prev,
                        defaultTopK: Math.max(1, Math.min(20, Number(e.target.value) || 6)),
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aiForm.enableReranking}
                    onChange={(e) =>
                      setAiForm((prev) => ({ ...prev, enableReranking: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Enable Semantic Reranking (improves top-result precision)</span>
                </label>

                <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aiForm.enableMultiQuery}
                    onChange={(e) =>
                      setAiForm((prev) => ({ ...prev, enableMultiQuery: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Enable Multi-Query Expansion for complex enterprise questions</span>
                </label>

                <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aiForm.enableContextCompression}
                    onChange={(e) =>
                      setAiForm((prev) => ({
                        ...prev,
                        enableContextCompression: e.target.checked,
                      }))
                    }
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Enable Contextual Compression before answer synthesis</span>
                </label>
              </div>

              {savedNotice && (
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  {savedNotice}
                </p>
              )}
              {updateAiMutation.isError && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {extractApiErrorMessage(updateAiMutation.error)}
                </p>
              )}

              <Button type="submit" variant="primary" size="sm" disabled={updateAiMutation.isPending}>
                <Save className="h-3.5 w-3.5" />
                <span>{updateAiMutation.isPending ? 'Saving...' : 'Save Configuration'}</span>
              </Button>
            </form>
          </Card>
        )}

        {/* 2. Users & Roles Tab */}
        {activeTab === 'members' && (
          <div className="space-y-6">
            {/* Invite Teammates Card */}
            <Card padding="md">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  Invite Team Members
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Generate single-use role-scoped invitations valid for 7 days. Invited members join{' '}
                  {session?.organization.name} directly via email/password or Google SSO.
                </p>
              </div>

              <form onSubmit={handleInviteSubmit} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label
                      htmlFor="invite-email"
                      className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Work Email
                    </label>
                    <input
                      id="invite-email"
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="colleague@company.com"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="invite-role"
                      className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Assigned Role
                    </label>
                    <select
                      id="invite-role"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as CanonicalRoleName)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="employee">Employee</option>
                      <option value="manager">Manager</option>
                      <option value="org_admin">Organization Admin</option>
                      {session?.role.name === 'super_admin' && (
                        <option value="super_admin">Super Admin</option>
                      )}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="invite-dept"
                      className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Department
                    </label>
                    <input
                      id="invite-dept"
                      type="text"
                      value={inviteDepartment}
                      onChange={(e) => setInviteDepartment(e.target.value)}
                      placeholder="Engineering, HR, Legal"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="invite-title"
                      className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Job Title
                    </label>
                    <input
                      id="invite-title"
                      type="text"
                      value={inviteJobTitle}
                      onChange={(e) => setInviteJobTitle(e.target.value)}
                      placeholder="Security Analyst"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={createInviteMutation.isPending}
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>
                      {createInviteMutation.isPending ? 'Creating Invite...' : 'Generate Invite'}
                    </span>
                  </Button>
                  {createInviteMutation.isError && (
                    <span className="text-xs text-red-600 dark:text-red-400">
                      {extractApiErrorMessage(createInviteMutation.error)}
                    </span>
                  )}
                </div>
              </form>

              {latestInvite && (
                <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50/70 p-3.5 dark:border-blue-900/60 dark:bg-blue-950/30">
                  <p className="text-xs font-medium text-blue-950 dark:text-blue-100">
                    Invitation ready for {latestInvite.email}
                    {latestInvite.deliveryStatus === 'webhook_sent'
                      ? ' · Email dispatched via configured webhook'
                      : ' · Share the secure onboarding link below'}
                  </p>
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      readOnly
                      value={latestInvite.inviteUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      className="flex-1 rounded-md border border-blue-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleCopyInviteLink(latestInvite.inviteUrl)}
                      >
                        {copiedInvite ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy Link</span>
                          </>
                        )}
                      </Button>
                      <a
                        href={`mailto:${encodeURIComponent(latestInvite.email)}?subject=${encodeURIComponent(
                          `Invitation to join ${session?.organization.name ?? 'EnterpriseIQ'}`,
                        )}&body=${encodeURIComponent(
                          `You have been invited to join ${session?.organization.name ?? 'EnterpriseIQ'}.\n\nAccept your invitation here:\n${latestInvite.inviteUrl}\n\nThis link expires in 7 days.`,
                        )}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        <span>Email Draft</span>
                      </a>
                    </div>
                  </div>
                </div>
              )}

              {(invitationsQuery.data ?? []).length > 0 && (
                <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <h3 className="mb-3 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Recent Invitations ({(invitationsQuery.data ?? []).length})
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="py-2 pr-4">Invited Email</th>
                          <th className="py-2 px-3">Role</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3">Expires</th>
                          <th className="py-2 pl-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {(invitationsQuery.data ?? []).map((inv) => (
                          <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 pr-4">
                              <span className="font-medium text-slate-900 dark:text-slate-100">
                                {inv.email}
                              </span>
                              <span className="ml-2 text-slate-500 dark:text-slate-400">
                                {inv.department}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">
                              {inv.roleName}
                            </td>
                            <td className="py-2.5 px-3 font-medium">
                              <span
                                className={
                                  inv.status === 'accepted'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : inv.status === 'pending'
                                      ? 'text-blue-700 dark:text-blue-400'
                                      : 'text-slate-500 dark:text-slate-400'
                                }
                              >
                                {inv.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                              {new Date(inv.expiresAt).toLocaleDateString()}
                            </td>
                            <td className="py-2.5 pl-3 text-right">
                              {inv.status === 'pending' ? (
                                <button
                                  type="button"
                                  onClick={() => revokeInviteMutation.mutate(inv.id)}
                                  disabled={revokeInviteMutation.isPending}
                                  aria-label={`Revoke invitation for ${inv.email}`}
                                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>Revoke</span>
                                </button>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Card>

            <Card padding="md">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                    Organization Members ({(membersQuery.data ?? []).length})
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Assign roles to control document upload permissions and restricted knowledge base
                    access.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void membersQuery.refetch()}
                  disabled={membersQuery.isFetching}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${membersQuery.isFetching ? 'animate-spin' : ''}`}
                  />
                  <span>Refresh</span>
                </Button>
              </div>

              {updateRoleMutation.isError && (
                <p className="mb-4 text-xs text-red-600 dark:text-red-400">
                  {extractApiErrorMessage(updateRoleMutation.error)}
                </p>
              )}

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="py-2 pr-4">Member</th>
                      <th className="py-2 px-4">Department</th>
                      <th className="py-2 px-4">Auth</th>
                      <th className="py-2 pl-4">Role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {(membersQuery.data ?? []).map((member) => {
                      const isSelf = member.id === session?.user.id;
                      return (
                        <tr key={member.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 pr-4">
                            <p className="font-medium text-slate-900 dark:text-slate-100">
                              {member.fullName}
                              {isSelf ? ' (You)' : ''}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {member.email}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                            {member.department || 'General'} · {member.jobTitle || 'Member'}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400">
                            {member.authProvider}
                          </td>
                          <td className="py-3 pl-4">
                            <select
                              aria-label={`Role for ${member.fullName}`}
                              value={member.role.name}
                              disabled={isSelf || updateRoleMutation.isPending}
                              onChange={(e) =>
                                updateRoleMutation.mutate({
                                  userId: member.id,
                                  roleName: e.target.value as CanonicalRoleName,
                                })
                              }
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            >
                              {session?.role.name === 'super_admin' && (
                                <option value="super_admin">Super Admin</option>
                              )}
                              <option value="org_admin">Organization Admin</option>
                              <option value="manager">Manager</option>
                              <option value="employee">Employee</option>
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )}

        {/* 3. Immutable Audit Logs Tab */}
        {activeTab === 'audit' && (
          <Card padding="md">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  Security & Governance Audit Trail
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Chronological record of authentication, document ingestion, deletions, role
                  changes, and configuration updates.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="search"
                  value={auditFilter}
                  onChange={(e) => setAuditFilter(e.target.value)}
                  placeholder="Filter action, resource, or actor..."
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void auditLogsQuery.refetch()}
                  disabled={auditLogsQuery.isFetching}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${auditLogsQuery.isFetching ? 'animate-spin' : ''}`}
                  />
                  <span>Refresh</span>
                </Button>
              </div>
            </div>

            {filteredAuditLogs.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No audit events match your filter.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="py-2 pr-4">Timestamp</th>
                      <th className="py-2 px-4">Action</th>
                      <th className="py-2 px-4">Resource</th>
                      <th className="py-2 pl-4">Actor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredAuditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 pr-4 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-medium text-slate-900 dark:text-slate-100">
                          {log.action}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">
                          {log.resourceType}
                          {log.resourceId ? ` · ${log.resourceId.slice(0, 8)}` : ''}
                        </td>
                        <td className="py-2.5 pl-4 text-slate-700 dark:text-slate-300">
                          {log.actorName || log.actorEmail || 'System'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        {/* 4. RBAC Matrix Tab */}
        {activeTab === 'rbac' && (
          <Card padding="md">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              4-Tier Role-Based Access Control Matrix
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Permissions are enforced server-side on every endpoint and applied prior to vector
              and keyword retrieval.
            </p>
            <div className="mt-5 divide-y divide-slate-200 dark:divide-slate-800">
              {(rolesQuery.data ?? []).map((role) => (
                <div key={role.id} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {role.displayName}
                    </h3>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      {role.name} · tier {role.hierarchyLevel}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    {role.description}
                  </p>
                  <p className="mt-2 font-mono text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    {role.permissions.join(' · ')}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
