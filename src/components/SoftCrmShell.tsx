import React, { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FolderKanban,
  FileText,
  Receipt,
  DollarSign,
  UserRound,
  Eye,
  CreditCard,
  Sparkles,
  PlusCircle,
  LogOut,
  PanelLeft,
  ChevronRight,
  Home as HomeIcon,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useDesignerProfile } from '../hooks/useDesignerProfile';
import { usePlanAccess } from '../hooks/usePlanAccess';

interface NavItem {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  path: string;
  match: (pathname: string) => boolean;
  professionalOnly?: boolean;
}

interface SoftCrmShellProps {
  children: React.ReactNode;
  /**
   * When true, non-verified designers (or customers) see children only —
   * used for shared routes like /project-detail/:id and /customer-projects.
   */
  optional?: boolean;
}

const WORKSPACE_NAV: NavItem[] = [
  {
    label: 'Dashboard',
    icon: LayoutDashboard,
    path: '/designer-dashboard',
    match: (pathname) => pathname === '/designer-dashboard',
  },
  {
    label: 'Customer Projects',
    icon: FolderKanban,
    path: '/customer-projects',
    match: (pathname) =>
      pathname === '/customer-projects' || pathname.startsWith('/project-detail/'),
  },
  {
    label: 'Customer Quotes',
    icon: FileText,
    path: '/designer-quotes',
    match: (pathname) =>
      pathname === '/designer-quotes' ||
      pathname === '/create-offline-quote' ||
      pathname.startsWith('/generate-quote/') ||
      pathname.startsWith('/ai-quotation/'),
  },
  {
    label: 'Bills Dashboard',
    icon: Receipt,
    path: '/bills',
    match: (pathname) =>
      pathname === '/bills' ||
      pathname === '/create-offline-bill' ||
      pathname.startsWith('/project-bill/') ||
      pathname.startsWith('/offline-bill/'),
  },
  {
    label: 'Material Pricing',
    icon: DollarSign,
    path: '/designer-material-pricing',
    match: (pathname) => pathname === '/designer-material-pricing',
  },
];

const ACCOUNT_NAV: NavItem[] = [
  {
    label: 'Edit Profile',
    icon: UserRound,
    path: '/edit-designer-profile',
    match: (pathname) => pathname === '/edit-designer-profile',
  },
  {
    label: 'Subscription Management',
    icon: CreditCard,
    path: '/designer-subscription',
    match: (pathname) => pathname === '/designer-subscription',
  },
  {
    label: 'AI Quotation Plans',
    icon: Sparkles,
    path: '/designer-ai-subscription',
    match: (pathname) => pathname === '/designer-ai-subscription',
    professionalOnly: true,
  },
];

const CREATE_NAV: NavItem[] = [
  {
    label: 'Offline Quotation',
    icon: PlusCircle,
    path: '/create-offline-quote',
    match: (pathname) => pathname === '/create-offline-quote',
  },
  {
    label: 'New Offline Bill',
    icon: PlusCircle,
    path: '/create-offline-bill',
    match: (pathname) => pathname === '/create-offline-bill',
  },
];

export const isSoftCrmPath = (pathname: string): boolean => {
  return (
    pathname === '/designer-dashboard' ||
    pathname === '/customer-projects' ||
    pathname === '/designer-quotes' ||
    pathname === '/designer-material-pricing' ||
    pathname === '/edit-designer-profile' ||
    pathname === '/designer-subscription' ||
    pathname === '/designer-ai-subscription' ||
    pathname === '/create-offline-quote' ||
    pathname === '/create-offline-bill' ||
    pathname === '/bills' ||
    pathname.startsWith('/generate-quote/') ||
    pathname.startsWith('/ai-quotation/') ||
    pathname.startsWith('/project-bill/') ||
    pathname.startsWith('/offline-bill/') ||
    pathname.startsWith('/project-detail/')
  );
};

const SoftCrmShell: React.FC<SoftCrmShellProps> = ({ children, optional = false }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { signOut } = useAuth();
  const { designer, loading: designerLoading } = useDesignerProfile();
  const { isProfessional } = usePlanAccess();

  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const verifiedDesigner = designer?.verification_status === 'verified';

  const siteNavigation = useMemo(
    () =>
      [
        { name: 'Home', href: '/' },
        { name: 'Designers', href: '/designers' },
        { name: 'Projects', href: '/projects' },
        { name: 'Offers & Deals', href: '/deals' },
        { name: 'Materials', href: '/materials' },
        { name: '3D Wallpaper', href: '/3d-wallpaper' },
      ].filter((item) => item.href !== '/deals' || isProfessional),
    [isProfessional]
  );

  const accountNav = useMemo(() => {
    return ACCOUNT_NAV.filter((item) => !item.professionalOnly || isProfessional);
  }, [isProfessional]);

  if (optional) {
    if (designerLoading) {
      return <>{children}</>;
    }
    if (!verifiedDesigner) {
      return <>{children}</>;
    }
  }

  const toggleSidebar = () => {
    if (window.matchMedia('(min-width: 1024px)').matches) {
      setDesktopSidebarOpen((open) => !open);
    } else {
      setMobileSidebarOpen((open) => !open);
    }
  };

  const closeMobileSidebar = () => setMobileSidebarOpen(false);

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  const handleViewProfile = () => {
    if (designer?.id) {
      navigate(`/designers/${designer.id}`);
      closeMobileSidebar();
    }
  };

  const renderNavButton = (item: NavItem) => {
    const active = item.match(location.pathname);
    const Icon = item.icon;

    return (
      <button
        key={`${item.label}-${item.path}`}
        type="button"
        onClick={() => {
          navigate(item.path);
          closeMobileSidebar();
        }}
        className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
          active
            ? 'bg-primary-50 text-primary-700'
            : 'text-secondary-700 hover:bg-slate-50 hover:text-secondary-900'
        }`}
      >
        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-primary-600' : 'text-slate-500'}`} />
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {active && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-primary-500" />}
      </button>
    );
  };

  const sidebarContent = (
    <div className="flex h-full min-h-0 flex-col overflow-hidden border-r border-slate-200 bg-white text-secondary-800">
      <div className="flex h-16 shrink-0 items-center gap-2 border-b border-slate-200 px-3">
        <img
          src="/logo-mark.png"
          alt="The Home Designers"
          className="h-9 w-9 shrink-0 rounded-lg bg-white object-contain"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-secondary-900">The Home Designers</p>
          <p className="truncate text-xs text-slate-500">
            {designer?.name || 'Designer workspace'}
          </p>
        </div>
        <button
          type="button"
          onClick={toggleSidebar}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-50 hover:text-secondary-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
          aria-label="Toggle sidebar"
          title="Toggle sidebar"
        >
          <PanelLeft className="h-5 w-5" />
        </button>
      </div>

      <nav
        aria-label="Designer navigation"
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-4"
      >
        <div className="space-y-5">
          <div>
            <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Workspace
            </p>
            <div className="space-y-0.5">{WORKSPACE_NAV.map(renderNavButton)}</div>
          </div>

          <div>
            <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Create
            </p>
            <div className="space-y-0.5">{CREATE_NAV.map(renderNavButton)}</div>
          </div>

          <div>
            <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Account
            </p>
            <div className="space-y-0.5">
              {accountNav.map(renderNavButton)}
              <button
                type="button"
                onClick={handleViewProfile}
                disabled={!designer?.id}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-secondary-700 transition-colors hover:bg-slate-50 hover:text-secondary-900 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Eye className="h-4 w-4 shrink-0 text-slate-500" />
                <span className="min-w-0 flex-1 truncate">View Profile</span>
              </button>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </nav>
    </div>
  );

  return (
    <div className="flex min-h-dvh w-full overflow-x-clip bg-slate-50">
      {desktopSidebarOpen && (
        <aside className="fixed inset-y-0 left-0 z-40 hidden h-dvh w-60 overflow-hidden lg:block">
          {sidebarContent}
        </aside>
      )}

      {mobileSidebarOpen && (
        <>
          <button
            type="button"
            aria-label="Close sidebar overlay"
            className="fixed inset-0 z-40 bg-black/40 lg:hidden"
            onClick={closeMobileSidebar}
          />
          <aside className="fixed inset-y-0 left-0 z-50 h-dvh w-60 max-w-[85vw] overflow-hidden lg:hidden">
            {sidebarContent}
          </aside>
        </>
      )}

      <div
        className={`flex min-h-dvh min-w-0 flex-1 flex-col transition-[margin] duration-300 ease-in-out ${
          desktopSidebarOpen ? 'lg:ml-60' : 'lg:ml-0'
        }`}
      >
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 lg:px-6">
          <button
            type="button"
            onClick={toggleSidebar}
            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-50 hover:text-secondary-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
              desktopSidebarOpen ? 'lg:hidden' : ''
            }`}
            aria-label="Toggle sidebar"
            title="Toggle sidebar"
          >
            <PanelLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0 shrink-0">
            <p className="truncate text-sm font-semibold text-secondary-900">Designer workspace</p>
            <p className="truncate text-xs text-slate-500">
              {designer?.name || 'The Home Designers'}
            </p>
          </div>

          <nav
            aria-label="Site navigation"
            className="ml-2 hidden min-w-0 flex-1 items-center justify-center gap-1 xl:gap-2 lg:flex"
          >
            {siteNavigation.map((item) => {
              const active = location.pathname === item.href;
              return (
                <Link
                  key={item.href}
                  to={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors xl:px-3 ${
                    active
                      ? 'bg-primary-50 text-primary-700'
                      : 'text-secondary-700 hover:bg-slate-50 hover:text-secondary-900'
                  }`}
                >
                  {item.href === '/' && <HomeIcon className="h-4 w-4 shrink-0" />}
                  <span>{item.name}</span>
                </Link>
              );
            })}
          </nav>

          {/* Compact site menu on smaller screens */}
          <div className="ml-auto flex min-w-0 items-center gap-1 overflow-x-auto lg:hidden">
            {siteNavigation.map((item) => {
              const active = location.pathname === item.href;
              return (
                <Link
                  key={`mobile-${item.href}`}
                  to={item.href}
                  className={`shrink-0 rounded-lg px-2 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-primary-50 text-primary-700'
                      : 'text-secondary-700 hover:bg-slate-50'
                  }`}
                >
                  {item.name}
                </Link>
              );
            })}
          </div>
        </header>

        <div className="min-h-0 min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
};

export default SoftCrmShell;
