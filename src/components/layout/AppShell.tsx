import { useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  FileText,
  FlaskConical,
  GitCompare,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  ShieldCheck,
  Sun,
  UserCog,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { Button } from '../ui/Button';

export interface NavItem {
  label: string;
  path: string;
  icon: ReactNode;
  section: 'workspace' | 'governance';
}

export const NAV_ITEMS: NavItem[] = [
  {
    label: 'Dashboard',
    path: '/dashboard',
    icon: <LayoutDashboard className="h-4 w-4" />,
    section: 'workspace',
  },
  {
    label: 'Knowledge Chat',
    path: '/chat',
    icon: <MessageSquare className="h-4 w-4" />,
    section: 'workspace',
  },
  {
    label: 'Knowledge Bases',
    path: '/knowledge-bases',
    icon: <BookOpen className="h-4 w-4" />,
    section: 'workspace',
  },
  {
    label: 'Documents',
    path: '/documents',
    icon: <FileText className="h-4 w-4" />,
    section: 'workspace',
  },
  {
    label: 'Multi-Doc Analysis',
    path: '/analysis',
    icon: <GitCompare className="h-4 w-4" />,
    section: 'workspace',
  },
  {
    label: 'Profile & Access',
    path: '/profile',
    icon: <UserCog className="h-4 w-4" />,
    section: 'governance',
  },
  {
    label: 'Analytics',
    path: '/analytics',
    icon: <BarChart3 className="h-4 w-4" />,
    section: 'governance',
  },
  {
    label: 'RAG Evaluation',
    path: '/evaluation',
    icon: <FlaskConical className="h-4 w-4" />,
    section: 'governance',
  },
  {
    label: 'Admin Panel',
    path: '/admin',
    icon: <ShieldCheck className="h-4 w-4" />,
    section: 'governance',
  },
];

interface AppShellProps {
  children: ReactNode;
  headerAction?: ReactNode;
}

export function AppShell({ children, headerAction }: AppShellProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const { session, signOut } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeNav = NAV_ITEMS.find((item) => item.path === pathname) ?? NAV_ITEMS[0];
  const workspaceLinks = NAV_ITEMS.filter((item) => item.section === 'workspace');
  const governanceLinks = NAV_ITEMS.filter((item) => item.section === 'governance');

  const handleSignOut = async () => {
    await signOut();
    navigate('/auth', { replace: true });
  };

  const renderNavLinks = (items: NavItem[]) =>
    items.map((item) => {
      const isActive = pathname === item.path;
      return (
        <Link
          key={item.path}
          to={item.path}
          onClick={() => setMobileMenuOpen(false)}
          className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 whitespace-nowrap ${
            isActive
              ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-slate-50'
          }`}
        >
          {item.icon}
          <span className="truncate">{item.label}</span>
        </Link>
      );
    });

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white dark:bg-slate-900">
      <div>
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
          <Link
            to="/dashboard"
            onClick={() => setMobileMenuOpen(false)}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
          >
            EnterpriseIQ
          </Link>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="space-y-6 px-3 py-5" aria-label="Primary navigation">
          <div>
            <p className="mb-2 px-3 text-xs font-medium text-slate-400 dark:text-slate-500">
              Workspace
            </p>
            <div className="space-y-1">{renderNavLinks(workspaceLinks)}</div>
          </div>

          <div>
            <p className="mb-2 px-3 text-xs font-medium text-slate-400 dark:text-slate-500">
              Governance
            </p>
            <div className="space-y-1">{renderNavLinks(governanceLinks)}</div>
          </div>
        </nav>
      </div>

      <div className="border-t border-slate-200 p-4 dark:border-slate-800">
        {session ? (
          <div className="space-y-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                {session.user.fullName}
              </p>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {session.role.displayName} · {session.organization.name}
              </p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        ) : (
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Enterprise Knowledge Platform
          </div>
        )}
        <div className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-400 dark:border-slate-800/80 dark:text-slate-500">
          <p className="truncate">Developer: Thanusha</p>
          <a
            href="mailto:thanusham2233@gmail.com"
            className="block truncate hover:text-slate-700 hover:underline dark:hover:text-slate-300"
          >
            thanusham2233@gmail.com
          </a>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 lg:block dark:border-slate-800">
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] border-r border-slate-200 dark:border-slate-800">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main viewport */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
              <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {session?.organization.name ?? 'EnterpriseIQ'}
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                /
              </span>
              <span className="truncate font-medium text-slate-900 dark:text-slate-50">
                {activeNav.label}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-4 w-4" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </Button>
            {headerAction}
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
