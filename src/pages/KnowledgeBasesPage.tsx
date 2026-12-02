import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Database, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { extractApiErrorMessage } from '../api/client';
import {
  createKnowledgeBaseApi,
  deleteKnowledgeBaseApi,
  fetchKnowledgeBasesApi,
  seedSampleKnowledgeBasesApi,
  updateKnowledgeBaseApi,
  type ChunkingStrategyName,
  type KnowledgeBaseItem,
} from '../api/enterprise.api';
import { AppShell } from '../components/layout/AppShell';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { SectionHeader } from '../components/ui/SectionHeader';
import { useAuth } from '../context/AuthContext';
import type { CanonicalRoleName } from '../types/enterprise';

const DEPARTMENT_PRESETS = [
  'HR Policies',
  'Engineering Documentation',
  'Finance & Accounting',
  'Legal & Compliance',
  'Sales & Marketing',
  'Customer Support',
  'Security & IT',
];

const ALL_ROLES: Array<{ id: CanonicalRoleName; label: string }> = [
  { id: 'super_admin', label: 'Super Admin' },
  { id: 'org_admin', label: 'Organization Admin' },
  { id: 'manager', label: 'Manager' },
  { id: 'employee', label: 'Employee' },
];

export function KnowledgeBasesPage() {
  const { session, hasPermission } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingKb, setEditingKb] = useState<KnowledgeBaseItem | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [department, setDepartment] = useState('HR Policies');
  const [visibility, setVisibility] = useState<'organization' | 'restricted' | 'private'>(
    'organization',
  );
  const [allowedRoles, setAllowedRoles] = useState<CanonicalRoleName[]>([
    'super_admin',
    'org_admin',
    'manager',
    'employee',
  ]);
  const [tagsInput, setTagsInput] = useState('');
  const [chunkingStrategy, setChunkingStrategy] =
    useState<ChunkingStrategyName>('recursive_character');
  const [formError, setFormError] = useState<string | null>(null);
  const [seedNotice, setSeedNotice] = useState<string | null>(null);
  const [seedError, setSeedError] = useState<string | null>(null);

  const canCreate = hasPermission('knowledge_bases', 'create');
  const canUpdate = hasPermission('knowledge_bases', 'update');
  const canDelete =
    session?.role.name === 'super_admin' || session?.role.name === 'org_admin';

  const kbsQuery = useQuery({
    queryKey: ['knowledge-bases'],
    queryFn: fetchKnowledgeBasesApi,
  });

  const resetForm = () => {
    setEditingKb(null);
    setName('');
    setDescription('');
    setDepartment('HR Policies');
    setVisibility('organization');
    setAllowedRoles(['super_admin', 'org_admin', 'manager', 'employee']);
    setTagsInput('');
    setChunkingStrategy('recursive_character');
    setFormError(null);
  };

  const openEdit = (kb: KnowledgeBaseItem) => {
    setEditingKb(kb);
    setName(kb.name);
    setDescription(kb.description);
    setDepartment(kb.department);
    setVisibility(kb.visibility);
    setAllowedRoles(kb.allowedRoles as CanonicalRoleName[]);
    setTagsInput(kb.tags.join(', '));
    setChunkingStrategy(kb.chunkingStrategy);
    setFormError(null);
    setShowForm(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const payload = {
        name: name.trim(),
        description: description.trim(),
        department: department.trim(),
        visibility,
        allowedRoles,
        tags,
        chunkingStrategy,
      };
      if (editingKb) {
        return updateKnowledgeBaseApi(editingKb.id, payload);
      }
      return createKnowledgeBaseApi(payload);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      await queryClient.invalidateQueries({ queryKey: ['analytics'] });
      setShowForm(false);
      resetForm();
    },
    onError: (err) => {
      setFormError(extractApiErrorMessage(err));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteKnowledgeBaseApi,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
  });

  const seedMutation = useMutation({
    mutationFn: seedSampleKnowledgeBasesApi,
    onSuccess: async (res) => {
      setSeedError(null);
      if (res.documentsIndexed === 0 && res.knowledgeBasesCreated === 0) {
        setSeedNotice(
          'Sample HR, Engineering, and Legal policies are already indexed in your workspace.',
        );
      } else {
        setSeedNotice(
          `Loaded ${res.knowledgeBasesCreated} new knowledge base(s) and indexed ${res.documentsIndexed} enterprise policy document(s) (${res.totalChunks} vector chunks). Ready to query in AI Assistant.`,
        );
      }
      await queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
    onError: (err) => {
      setSeedNotice(null);
      setSeedError(extractApiErrorMessage(err));
    },
  });

  const filtered = useMemo(() => {
    const items = kbsQuery.data ?? [];
    const q = search.trim().toLowerCase();
    return items.filter((kb) => {
      if (departmentFilter && kb.department !== departmentFilter) return false;
      if (!q) return true;
      return `${kb.name} ${kb.description} ${kb.department} ${kb.tags.join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [kbsQuery.data, search, departmentFilter]);

  const toggleRole = (role: CanonicalRoleName) => {
    if (role === 'super_admin' || role === 'org_admin') return; // Admins retain governance access
    setAllowedRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role],
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    saveMutation.mutate();
  };

  const inputClass =
    'mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

  return (
    <AppShell
      headerAction={
        canCreate ? (
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSeedNotice(null);
                setSeedError(null);
                seedMutation.mutate();
              }}
              disabled={seedMutation.isPending}
            >
              <Database className="h-4 w-4" />
              <span>{seedMutation.isPending ? 'Indexing Samples...' : 'Load Sample Policies'}</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                resetForm();
                setShowForm((prev) => !prev);
              }}
            >
              <Plus className="h-4 w-4" />
              <span>New Knowledge Base</span>
            </Button>
          </div>
        ) : undefined
      }
    >
      <div className="space-y-6">
        <SectionHeader
          meta="Knowledge Governance · Role-Scoped Collections"
          title="Knowledge Bases"
          description="Organize enterprise documentation by department, configure chunking defaults, and enforce pre-retrieval role permissions."
        />

        {seedNotice && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
            <span>{seedNotice}</span>
            <Button variant="secondary" size="sm" onClick={() => navigate('/chat')}>
              Ask AI Assistant
            </Button>
          </div>
        )}
        {seedError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
            {seedError}
          </div>
        )}

        {showForm && (
          <Card padding="md">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              {editingKb ? `Edit ${editingKb.name}` : 'Create Knowledge Base'}
            </h3>
            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="kb-name"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Name
                  </label>
                  <input
                    id="kb-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., HR Policies & Benefits"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label
                    htmlFor="kb-dept"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Department
                  </label>
                  <select
                    id="kb-dept"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className={inputClass}
                  >
                    {DEPARTMENT_PRESETS.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="kb-desc"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Description
                </label>
                <textarea
                  id="kb-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe what documents belong in this collection and who should query it."
                  className={inputClass}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="kb-vis"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Access visibility
                  </label>
                  <select
                    id="kb-vis"
                    value={visibility}
                    onChange={(e) => {
                      const val = e.target.value as 'organization' | 'restricted' | 'private';
                      setVisibility(val);
                      if (val === 'restricted') {
                        setAllowedRoles(['super_admin', 'org_admin', 'manager']);
                      } else if (val === 'organization') {
                        setAllowedRoles(['super_admin', 'org_admin', 'manager', 'employee']);
                      }
                    }}
                    className={inputClass}
                  >
                    <option value="organization">Organization-wide</option>
                    <option value="restricted">Restricted by role</option>
                    <option value="private">Private (Creator & Admins)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="kb-chunking"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Default chunking strategy
                  </label>
                  <select
                    id="kb-chunking"
                    value={chunkingStrategy}
                    onChange={(e) => setChunkingStrategy(e.target.value as ChunkingStrategyName)}
                    className={inputClass}
                  >
                    <option value="recursive_character">Recursive Character</option>
                    <option value="structure_aware">Structure-Aware</option>
                    <option value="semantic">Semantic</option>
                    <option value="fixed_size">Fixed Size</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="kb-tags"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Tags (comma-separated)
                  </label>
                  <input
                    id="kb-tags"
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="policy, handbook, 2026"
                    className={inputClass}
                  />
                </div>
              </div>

              {visibility === 'restricted' && (
                <div>
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Permitted roles (enforced before RAG retrieval)
                  </p>
                  <div className="mt-2 flex flex-wrap gap-4">
                    {ALL_ROLES.map((role) => (
                      <label
                        key={role.id}
                        className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={allowedRoles.includes(role.id)}
                          disabled={role.id === 'super_admin' || role.id === 'org_admin'}
                          onChange={() => toggleRole(role.id)}
                        />
                        <span>{role.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {formError && (
                <p className="text-xs text-red-600 dark:text-red-400">{formError}</p>
              )}

              <div className="flex items-center gap-2 pt-1">
                <Button type="submit" variant="primary" size="md" disabled={saveMutation.isPending}>
                  {saveMutation.isPending
                    ? 'Saving...'
                    : editingKb
                      ? 'Save Changes'
                      : 'Create Knowledge Base'}
                </Button>
                <Button
                  variant="ghost"
                  size="md"
                  onClick={() => {
                    setShowForm(false);
                    resetForm();
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        )}

        {/* Filter bar */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search knowledge bases..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <select
            aria-label="Filter by department"
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="">All departments</option>
            {DEPARTMENT_PRESETS.map((dept) => (
              <option key={dept} value={dept}>
                {dept}
              </option>
            ))}
          </select>
        </div>

        {/* List */}
        {kbsQuery.isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-44 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="h-5 w-5" />}
            title="No knowledge bases found"
            description="Create your first departmental knowledge base (such as HR Policies, Engineering Documentation, or Legal & Compliance) to start organizing and indexing company files."
            actionLabel={canCreate ? 'Create First Knowledge Base' : undefined}
            onAction={
              canCreate
                ? () => {
                    resetForm();
                    setShowForm(true);
                  }
                : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filtered.map((kb) => (
              <Card key={kb.id} padding="md" className="flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {kb.department} · {kb.visibility} · {kb.chunkingStrategy}
                      </p>
                      <h3 className="mt-1 truncate text-base font-semibold text-slate-900 dark:text-slate-50">
                        {kb.name}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {canUpdate && (
                        <button
                          type="button"
                          onClick={() => openEdit(kb)}
                          aria-label={`Edit ${kb.name}`}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => deleteMutation.mutate(kb.id)}
                          aria-label={`Delete ${kb.name}`}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {kb.description && (
                    <p className="mt-2 line-clamp-2 text-sm text-slate-600 dark:text-slate-400">
                      {kb.description}
                    </p>
                  )}

                  {kb.tags.length > 0 && (
                    <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
                      {kb.tags.join(' · ')}
                    </p>
                  )}
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-4 dark:border-slate-800">
                  <div className="font-mono text-xs text-slate-600 tabular-nums dark:text-slate-400">
                    {kb.indexedDocumentCount}/{kb.documentCount} indexed · {kb.chunkCount} chunks
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => navigate(`/documents?kb=${kb.id}`)}
                    >
                      Documents
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => navigate(`/chat?kb=${kb.id}`)}
                    >
                      Query
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
