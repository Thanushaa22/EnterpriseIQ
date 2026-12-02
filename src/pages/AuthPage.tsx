import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Moon, Sun } from 'lucide-react';
import {
  completePasswordResetApi,
  previewInvitationApi,
  requestPasswordResetApi,
  type InvitationPreview,
} from '../api/auth.api';
import { extractApiErrorMessage } from '../api/client';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

type AuthMode = 'signin' | 'register' | 'reset';
type OrgJoinMode = 'create' | 'join';

export function AuthPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isAuthenticated, isLoading, signInWithGoogle, signInWithEmail, registerWithEmail } =
    useAuth();
  const { theme, toggleTheme } = useTheme();

  const inviteToken = searchParams.get('invite')?.trim() || '';

  const initialMode: AuthMode = inviteToken
    ? 'register'
    : searchParams.get('mode') === 'register'
      ? 'register'
      : searchParams.get('mode') === 'reset'
        ? 'reset'
        : 'signin';

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [orgJoinMode, setOrgJoinMode] = useState<OrgJoinMode>('create');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [invitePreview, setInvitePreview] = useState<InvitationPreview | null>(null);

  // Form fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [organizationSlug, setOrganizationSlug] = useState('');
  const [department, setDepartment] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [hasResetToken, setHasResetToken] = useState(false);

  useEffect(() => {
    if (!inviteToken) return;
    let active = true;
    previewInvitationApi(inviteToken)
      .then((inv) => {
        if (!active) return;
        setInvitePreview(inv);
        setMode('register');
        setEmail(inv.email);
        setDepartment(inv.department || '');
        setJobTitle(inv.jobTitle || '');
      })
      .catch((err) => {
        if (!active) return;
        setErrorMessage(extractApiErrorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [inviteToken]);

  if (!isLoading && isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  const clearFeedback = () => {
    setErrorMessage(null);
    setInfoMessage(null);
  };

  const handleGoogleSignIn = async () => {
    clearFeedback();
    setSubmitting(true);
    try {
      await signInWithGoogle(
        inviteToken
          ? { inviteToken }
          : mode === 'register'
            ? {
                organizationName:
                  orgJoinMode === 'create' && organizationName.trim()
                    ? organizationName.trim()
                    : undefined,
                organizationSlug:
                  orgJoinMode === 'join' && organizationSlug.trim()
                    ? organizationSlug.trim().toLowerCase()
                    : undefined,
              }
            : undefined,
      );
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setErrorMessage(extractApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setSubmitting(true);

    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
        navigate('/dashboard', { replace: true });
      } else if (mode === 'register') {
        await registerWithEmail({
          email,
          password,
          fullName,
          organizationName: !inviteToken && orgJoinMode === 'create' ? organizationName : undefined,
          organizationSlug: !inviteToken && orgJoinMode === 'join' ? organizationSlug : undefined,
          department: department.trim() || undefined,
          jobTitle: jobTitle.trim() || undefined,
          inviteToken: inviteToken || undefined,
        });
        navigate('/dashboard', { replace: true });
      } else if (hasResetToken) {
        const res = await completePasswordResetApi({
          token: resetToken.trim(),
          newPassword,
        });
        setInfoMessage(res.message);
        setMode('signin');
        setPassword('');
        setResetToken('');
        setNewPassword('');
        setHasResetToken(false);
      } else {
        const res = await requestPasswordResetApi(email);
        setInfoMessage(res.message);
      }
    } catch (err) {
      setErrorMessage(extractApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500';

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-6">
          <Link
            to="/"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap"
          >
            EnterpriseIQ
          </Link>
          <Link
            to="/"
            className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to overview</span>
          </Link>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? (
            <>
              <Sun className="h-4 w-4" />
              <span>Light</span>
            </>
          ) : (
            <>
              <Moon className="h-4 w-4" />
              <span>Dark</span>
            </>
          )}
        </Button>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 items-center px-4 py-12 sm:px-6">
        <div className="grid w-full grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
          {/* Left architectural context */}
          <div className="flex flex-col justify-center space-y-6 lg:col-span-5">
            <div>
              <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                Enterprise Knowledge Platform
              </p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                Centralize organizational knowledge with role-governed AI retrieval
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Sign in with Google Workspace SSO or your organization credentials to access
                department knowledge bases, citation-backed RAG answers, and governance controls.
              </p>
            </div>

            <div className="space-y-3 border-t border-slate-200 pt-5 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  Tenant Isolation
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Organization-scoped data
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  4-Tier RBAC
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Super Admin · Org Admin · Manager · Employee
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  Session Security
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  In-memory tokens · rotating refresh · audit log
                </span>
              </div>
            </div>
          </div>

          {/* Right auth card */}
          <div className="lg:col-span-7">
            <Card padding="lg">
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="mb-6 flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950"
              >
                {(
                  [
                    { id: 'signin', label: 'Sign in' },
                    { id: 'register', label: 'Create account' },
                    { id: 'reset', label: 'Reset password' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={mode === tab.id}
                    onClick={() => {
                      setMode(tab.id);
                      clearFeedback();
                    }}
                    className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer ${
                      mode === tab.id
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {mode !== 'reset' && (
                <>
                  <Button
                    variant="secondary"
                    size="md"
                    className="w-full"
                    onClick={handleGoogleSignIn}
                    disabled={submitting}
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.85z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.29v3.1A12 12 0 0 0 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l3.99-3.1z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l3.99 3.1c.95-2.84 3.6-4.96 6.72-4.96z"
                      />
                    </svg>
                    <span>Continue with Google</span>
                  </Button>

                  <div className="my-5 flex items-center gap-3 text-xs text-slate-400 dark:text-slate-500">
                    <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                    <span>or continue with work email</span>
                    <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                  </div>
                </>
              )}

              {invitePreview && (
                <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-3 text-xs text-blue-950 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-100">
                  <p className="font-semibold">
                    Invitation to join {invitePreview.organizationName}
                  </p>
                  <p className="mt-1 text-blue-800 dark:text-blue-200">
                    Role: {invitePreview.roleDisplayName} · Email: {invitePreview.email}
                  </p>
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
                >
                  {errorMessage}
                </div>
              )}

              {infoMessage && (
                <div
                  role="status"
                  className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200"
                >
                  {infoMessage}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'register' && (
                  <>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="auth-full-name"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Full name
                        </label>
                        <input
                          id="auth-full-name"
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Jordan Patel"
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="auth-department"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Department
                        </label>
                        <input
                          id="auth-department"
                          type="text"
                          value={department}
                          onChange={(e) => setDepartment(e.target.value)}
                          placeholder="Engineering, HR, Legal"
                          className={inputClass}
                        />
                      </div>
                    </div>

                    {!invitePreview && (
                      <>
                        <div className="flex items-center gap-4 text-xs">
                          <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="radio"
                              name="orgMode"
                              checked={orgJoinMode === 'create'}
                              onChange={() => setOrgJoinMode('create')}
                            />
                            <span>Create new organization</span>
                          </label>
                          <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="radio"
                              name="orgMode"
                              checked={orgJoinMode === 'join'}
                              onChange={() => setOrgJoinMode('join')}
                            />
                            <span>Join by workspace code</span>
                          </label>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          {orgJoinMode === 'create' ? (
                            <div>
                              <label
                                htmlFor="auth-org-name"
                                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                              >
                                Organization name
                              </label>
                              <input
                                id="auth-org-name"
                                type="text"
                                required
                                value={organizationName}
                                onChange={(e) => setOrganizationName(e.target.value)}
                                placeholder="Acme Corp"
                                className={inputClass}
                              />
                            </div>
                          ) : (
                            <div>
                              <label
                                htmlFor="auth-org-slug"
                                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                              >
                                Workspace code
                              </label>
                              <input
                                id="auth-org-slug"
                                type="text"
                                required
                                value={organizationSlug}
                                onChange={(e) => setOrganizationSlug(e.target.value)}
                                placeholder="acme-corp"
                                className={`${inputClass} font-mono`}
                              />
                            </div>
                          )}

                          <div>
                            <label
                              htmlFor="auth-job-title"
                              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                            >
                              Job title
                            </label>
                            <input
                              id="auth-job-title"
                              type="text"
                              value={jobTitle}
                              onChange={(e) => setJobTitle(e.target.value)}
                              placeholder="Staff Engineer"
                              className={inputClass}
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}

                {(!hasResetToken || mode !== 'reset') && (
                  <div>
                    <label
                      htmlFor="auth-email"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Work email
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      required
                      readOnly={Boolean(invitePreview)}
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@company.com"
                      className={`${inputClass} ${invitePreview ? 'bg-slate-100 dark:bg-slate-900' : ''}`}
                    />
                  </div>
                )}

                {mode !== 'reset' && (
                  <div>
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Password
                    </label>
                    <input
                      id="auth-password"
                      type="password"
                      required
                      minLength={mode === 'register' ? 8 : 1}
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'
                      }
                      className={inputClass}
                    />
                  </div>
                )}

                {mode === 'reset' && hasResetToken && (
                  <>
                    <div>
                      <label
                        htmlFor="auth-reset-token"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Reset token
                      </label>
                      <input
                        id="auth-reset-token"
                        type="text"
                        required
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        placeholder="Paste your one-time reset token"
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="auth-new-password"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        New password
                      </label>
                      <input
                        id="auth-new-password"
                        type="password"
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Minimum 8 characters"
                        className={inputClass}
                      />
                    </div>
                  </>
                )}

                <div className="pt-1">
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    className="w-full"
                    disabled={submitting}
                  >
                    {submitting
                      ? 'Please wait...'
                      : mode === 'signin'
                        ? 'Sign in to workspace'
                        : mode === 'register'
                          ? 'Create EnterpriseIQ account'
                          : hasResetToken
                            ? 'Update password'
                            : 'Request password reset'}
                  </Button>
                </div>

                {mode === 'reset' && (
                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setHasResetToken((prev) => !prev);
                        clearFeedback();
                      }}
                      className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                    >
                      {hasResetToken
                        ? 'Need to request a new reset token?'
                        : 'Already have a reset token?'}
                    </button>
                  </div>
                )}
              </form>
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
}
