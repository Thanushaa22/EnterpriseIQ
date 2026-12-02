import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy } from 'lucide-react';
import {
  changePasswordApi,
  fetchOrganizationMembersApi,
  fetchRolesApi,
  updateMemberRoleApi,
  updateProfileApi,
} from '../api/auth.api';
import { extractApiErrorMessage } from '../api/client';
import { AppShell } from '../components/layout/AppShell';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { SectionHeader } from '../components/ui/SectionHeader';
import { useAuth } from '../context/AuthContext';
import type { CanonicalRoleName } from '../types/enterprise';

export function ProfilePage() {
  const { session, refreshProfile } = useAuth();
  const queryClient = useQueryClient();

  const [fullName, setFullName] = useState(session?.user.fullName ?? '');
  const [department, setDepartment] = useState(session?.user.department ?? '');
  const [jobTitle, setJobTitle] = useState(session?.user.jobTitle ?? '');
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [copiedSlug, setCopiedSlug] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);

  const canViewMembers =
    session?.role.name === 'super_admin' ||
    session?.role.name === 'org_admin' ||
    session?.role.name === 'manager';

  const canManageRoles =
    session?.role.name === 'super_admin' || session?.role.name === 'org_admin';

  const rolesQuery = useQuery({
    queryKey: ['auth', 'roles'],
    queryFn: fetchRolesApi,
  });

  const membersQuery = useQuery({
    queryKey: ['auth', 'organization', 'members'],
    queryFn: fetchOrganizationMembersApi,
    enabled: canViewMembers,
  });

  const profileMutation = useMutation({
    mutationFn: updateProfileApi,
    onSuccess: async () => {
      setProfileError(null);
      setProfileNotice('Profile saved.');
      await refreshProfile();
      await queryClient.invalidateQueries({ queryKey: ['auth', 'organization', 'members'] });
    },
    onError: (err) => {
      setProfileNotice(null);
      setProfileError(extractApiErrorMessage(err));
    },
  });

  const passwordMutation = useMutation({
    mutationFn: changePasswordApi,
    onSuccess: async (res) => {
      setPasswordError(null);
      setPasswordNotice(res.message);
      setCurrentPassword('');
      setNewPassword('');
      await refreshProfile();
    },
    onError: (err) => {
      setPasswordNotice(null);
      setPasswordError(extractApiErrorMessage(err));
    },
  });

  const roleMutation = useMutation({
    mutationFn: ({ userId, roleName }: { userId: string; roleName: CanonicalRoleName }) =>
      updateMemberRoleApi(userId, roleName),
    onSuccess: async () => {
      setMemberError(null);
      await queryClient.invalidateQueries({ queryKey: ['auth', 'organization', 'members'] });
    },
    onError: (err) => {
      setMemberError(extractApiErrorMessage(err));
    },
  });

  const handleProfileSubmit = (e: FormEvent) => {
    e.preventDefault();
    setProfileNotice(null);
    setProfileError(null);
    profileMutation.mutate({ fullName, department, jobTitle });
  };

  const handlePasswordSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPasswordNotice(null);
    setPasswordError(null);
    passwordMutation.mutate({
      currentPassword: session?.user.hasPassword ? currentPassword : undefined,
      newPassword,
    });
  };

  const handleCopySlug = async () => {
    if (!session?.organization.slug) return;
    try {
      await navigator.clipboard.writeText(session.organization.slug);
      setCopiedSlug(true);
      window.setTimeout(() => setCopiedSlug(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted frames
    }
  };

  const inputClass =
    'mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

  if (!session) return null;

  return (
    <AppShell>
      <div className="space-y-8">
        <SectionHeader
          meta={`${session.organization.name} · ${session.role.displayName}`}
          title="Account Profile & Access Governance"
          description="Manage your personal profile, security credentials, organization workspace code, and role-based access permissions."
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Profile form */}
          <Card padding="md" className="lg:col-span-7">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Profile Details
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Signed in as {session.user.email} · Provider: {session.user.authProvider}
            </p>

            <form onSubmit={handleProfileSubmit} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="profile-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Full name
                </label>
                <input
                  id="profile-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="profile-dept"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Department
                  </label>
                  <input
                    id="profile-dept"
                    type="text"
                    required
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label
                    htmlFor="profile-title"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Job title
                  </label>
                  <input
                    id="profile-title"
                    type="text"
                    required
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              {profileError && (
                <p className="text-xs text-red-600 dark:text-red-400">{profileError}</p>
              )}
              {profileNotice && (
                <p className="text-xs text-emerald-700 dark:text-emerald-400">{profileNotice}</p>
              )}

              <div className="pt-1">
                <Button type="submit" variant="primary" size="md" disabled={profileMutation.isPending}>
                  {profileMutation.isPending ? 'Saving...' : 'Save changes'}
                </Button>
              </div>
            </form>
          </Card>

          {/* Organization & Password card */}
          <div className="space-y-6 lg:col-span-5">
            <Card padding="md">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Organization Workspace
              </h3>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Organization</dt>
                  <dd className="font-medium text-slate-900 dark:text-slate-100">
                    {session.organization.name}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Workspace code</dt>
                  <dd className="flex items-center gap-2">
                    <span className="font-mono text-xs text-slate-900 dark:text-slate-100">
                      {session.organization.slug}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopySlug}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                      aria-label="Copy workspace code"
                    >
                      {copiedSlug ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Assigned role</dt>
                  <dd className="font-medium text-slate-900 dark:text-slate-100">
                    {session.role.displayName}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Granted permissions</dt>
                  <dd className="font-mono text-xs text-slate-700 tabular-nums dark:text-slate-300">
                    {session.permissions.length} rules
                  </dd>
                </div>
              </dl>
            </Card>

            <Card padding="md">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                {session.user.hasPassword ? 'Change Password' : 'Set Local Password'}
              </h3>
              <form onSubmit={handlePasswordSubmit} className="mt-4 space-y-3">
                {session.user.hasPassword && (
                  <div>
                    <label
                      htmlFor="current-pw"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Current password
                    </label>
                    <input
                      id="current-pw"
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                )}
                <div>
                  <label
                    htmlFor="new-pw"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    New password
                  </label>
                  <input
                    id="new-pw"
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className={inputClass}
                  />
                </div>

                {passwordError && (
                  <p className="text-xs text-red-600 dark:text-red-400">{passwordError}</p>
                )}
                {passwordNotice && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">
                    {passwordNotice}
                  </p>
                )}

                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={passwordMutation.isPending}
                >
                  {passwordMutation.isPending ? 'Updating...' : 'Update password'}
                </Button>
              </form>
            </Card>
          </div>
        </div>

        {/* Organization member roster (Admin / Manager) */}
        {canViewMembers && (
          <Card padding="md">
            <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  Organization Members
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Isolated to {session.organization.name}. Share workspace code{' '}
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    {session.organization.slug}
                  </span>{' '}
                  so teammates can join.
                </p>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {membersQuery.data?.length ?? 0} members
              </span>
            </div>

            {memberError && (
              <p className="mb-3 text-xs text-red-600 dark:text-red-400">{memberError}</p>
            )}

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2.5 pr-4">Member</th>
                    <th className="py-2.5 px-4">Department</th>
                    <th className="py-2.5 px-4">Auth</th>
                    <th className="py-2.5 pl-4 text-right">Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {membersQuery.isLoading ? (
                    <tr>
                      <td colSpan={4} className="py-4 text-xs text-slate-500">
                        Loading organization members...
                      </td>
                    </tr>
                  ) : (
                    (membersQuery.data ?? []).map((member) => {
                      const isSelf = member.id === session.user.id;
                      const editable =
                        canManageRoles &&
                        !isSelf &&
                        (session.role.name === 'super_admin' ||
                          member.role.name !== 'super_admin');

                      return (
                        <tr
                          key={member.id}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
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
                            {member.department} · {member.jobTitle}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400">
                            {member.authProvider}
                          </td>
                          <td className="py-3 pl-4 text-right">
                            {editable ? (
                              <select
                                aria-label={`Role for ${member.fullName}`}
                                value={member.role.name}
                                disabled={roleMutation.isPending}
                                onChange={(e) =>
                                  roleMutation.mutate({
                                    userId: member.id,
                                    roleName: e.target.value as CanonicalRoleName,
                                  })
                                }
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                              >
                                {session.role.name === 'super_admin' && (
                                  <option value="super_admin">Super Admin</option>
                                )}
                                <option value="org_admin">Organization Admin</option>
                                <option value="manager">Manager</option>
                                <option value="employee">Employee</option>
                              </select>
                            ) : (
                              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                {member.role.displayName}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {/* Live Role & Permission Matrix */}
        <Card padding="md">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
            Role & Permission Matrix
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Active permission policies enforced across API routes and pre-retrieval RAG filters.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2.5 pr-4">Role</th>
                  <th className="py-2.5 px-4">Level</th>
                  <th className="py-2.5 pl-4">Granted Capabilities</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {(rolesQuery.data ?? []).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 pr-4 font-medium text-slate-900 whitespace-nowrap dark:text-slate-100">
                      {r.displayName}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap dark:text-slate-400">
                      {r.hierarchyLevel}
                    </td>
                    <td className="py-3 pl-4 font-mono text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {r.permissions.join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
