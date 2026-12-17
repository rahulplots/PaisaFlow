import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  ArrowLeftRight,
  Briefcase,
  CalendarDays,
  FileSpreadsheet,
  History,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  PiggyBank,
  Plus,
  Receipt,
  Scale,
  Settings,
  TrendingUp,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { QuickAddTransactionModal } from '@/components/transactions/QuickAddTransactionModal';
import { PaisaFlowLogo } from '@/components/ui/FintechIcons';
import { useAuth } from '@/contexts/AuthContext';
import { formatTodayDisplay } from '@/domain/finance';
import { useDashboardData } from '@/hooks/useFinanceData';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/accounts', label: 'Accounts', icon: Landmark },
  { to: '/earnings', label: 'Earnings', icon: Briefcase },
  { to: '/payouts', label: 'Payouts', icon: Wallet },
  { to: '/legacy-carry', label: 'Legacy Carry', icon: History },
  { to: '/liabilities', label: 'Liabilities', icon: Scale },
  { to: '/budgets', label: 'Budgets', icon: Receipt },
  { to: '/savings', label: 'Savings', icon: PiggyBank },
  { to: '/forecast', label: 'Forecast', icon: TrendingUp },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/reports', label: 'Reports', icon: FileSpreadsheet },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;

export function AppShell() {
  const { user, profile, signOut } = useAuth();
  const data = useDashboardData();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const todayFormatted = formatTodayDisplay(new Date(), profile?.timezone ?? 'Asia/Kolkata');

  // Keyboard shortcut: Shift+N opens Quick Add when not typing in an input
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isInput) return;
      if (event.shiftKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        setQuickAddOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="min-h-screen flex bg-background text-foreground overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-border bg-card/90 backdrop-blur-md">
        <div className="flex h-16 items-center gap-3 border-b border-border px-5">
          <PaisaFlowLogo className="h-9 w-9 shrink-0 shadow-sm" />
          <div>
            <p className="text-base font-bold tracking-tight">
              Paisa<span className="text-primary">Flow</span>
            </p>
            <p className="text-[11px] text-muted-foreground">Track · Plan · Grow</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="Main navigation">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${
                  isActive
                    ? 'border border-primary/25 bg-primary/15 text-primary shadow-sm'
                    : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-border p-3 space-y-2">
          <div className="px-2 py-1">
            <p className="truncate text-xs font-medium">{profile?.display_name ?? user?.email}</p>
            <p className="truncate text-[11px] text-muted-foreground">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 flex w-64 flex-col border-r border-border bg-card/95 backdrop-blur-md">
            <div className="flex h-14 items-center justify-between border-b border-border px-4">
              <div className="flex items-center gap-2.5">
                <PaisaFlowLogo className="h-8 w-8 shrink-0" />
                <span className="font-bold tracking-tight">
                  Paisa<span className="text-primary">Flow</span>
                </span>
              </div>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-md p-1.5 text-muted-foreground hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto p-3">
              {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${
                      isActive
                        ? 'border border-primary/25 bg-primary/15 text-primary'
                        : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>
            <div className="border-t border-border p-3">
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 flex-col min-w-0 pb-20 lg:pb-0">
        <header className="flex h-14 lg:h-16 items-center justify-between border-b border-border bg-card/75 backdrop-blur-md px-4 lg:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-2 text-muted-foreground hover:bg-muted lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 lg:hidden">
              <PaisaFlowLogo className="h-7 w-7 shrink-0" />
              <div>
                <p className="text-sm font-bold leading-none">
                  Paisa<span className="text-primary">Flow</span>
                </p>
                <p className="text-[10px] text-muted-foreground">Track · Plan · Grow</p>
              </div>
            </div>
            <div className="hidden lg:flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2AA198]/35 bg-[#085C5E]/25 px-3 py-1 text-[11px] font-medium text-[#88F5E3]">
                <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
                <span>Ledger Synced</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <CalendarDays className="h-3.5 w-3.5 text-primary" />
                <span>{todayFormatted}</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              INR (₹) • IST
            </span>
            <button
              type="button"
              onClick={() => setQuickAddOpen(true)}
              title="Quick Add Transaction (Shift+N)"
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm shadow-primary/20 hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Quick Add</span>
            </button>
            <Link
              to="/settings"
              aria-label="Account Settings"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-muted/70 text-foreground hover:border-primary/50"
            >
              <User className="h-4 w-4 text-primary" />
            </Link>
          </div>
        </header>

        <main className="flex-1 min-w-0 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>

      {/* Mobile Quick Bottom Bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed bottom-0 inset-x-0 z-40 flex items-center justify-around border-t border-border bg-card/95 backdrop-blur-md py-2 lg:hidden"
      >
        <NavLink
          to="/dashboard"
          className={({ isActive }) =>
            `flex flex-col items-center gap-0.5 text-[10px] ${
              isActive ? 'text-primary font-semibold' : 'text-muted-foreground'
            }`
          }
        >
          <LayoutDashboard className="h-4 w-4" />
          <span>Home</span>
        </NavLink>
        <NavLink
          to="/transactions"
          className={({ isActive }) =>
            `flex flex-col items-center gap-0.5 text-[10px] ${
              isActive ? 'text-primary font-semibold' : 'text-muted-foreground'
            }`
          }
        >
          <ArrowLeftRight className="h-4 w-4" />
          <span>Ledger</span>
        </NavLink>
        <button
          type="button"
          onClick={() => setQuickAddOpen(true)}
          aria-label="Quick Add Transaction"
          className="-mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 ring-4 ring-background transition hover:scale-105"
        >
          <Plus className="h-5 w-5 stroke-[2.5]" />
        </button>
        <NavLink
          to="/payouts"
          className={({ isActive }) =>
            `flex flex-col items-center gap-0.5 text-[10px] ${
              isActive ? 'text-primary font-semibold' : 'text-muted-foreground'
            }`
          }
        >
          <Wallet className="h-4 w-4" />
          <span>Payouts</span>
        </NavLink>
        <NavLink
          to="/settings"
          className={({ isActive }) =>
            `flex flex-col items-center gap-0.5 text-[10px] ${
              isActive ? 'text-primary font-semibold' : 'text-muted-foreground'
            }`
          }
        >
          <Settings className="h-4 w-4" />
          <span>Settings</span>
        </NavLink>
      </nav>

      <QuickAddTransactionModal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        accounts={data.accounts}
        categories={data.categories}
      />
    </div>
  );
}
