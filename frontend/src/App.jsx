import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  CalendarDays,
  FileBarChart2,
  LayoutDashboard,
  LogOut,
  Plane,
  Settings,
} from 'lucide-react';
import { apiRequest } from './api/client';
import { Button, Heading, Icon, Skeleton, Text } from './components/atoms';
import { GlobalSearch } from './components/molecules';
import { AdminSidebar, AdminTopbar } from './components/organisms';
import { AdminTemplate } from './components/templates';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ConfirmProvider, useConfirm } from './context/ConfirmContext';
import { ToastProvider } from './context/ToastContext';
import { usePersistedState } from './hooks/usePersistedState';
import { AdminSettingsPage } from './pages/AdminSettingsPage';
import { DashboardPage } from './pages/DashboardPage';
import { LeaveCalendarPage } from './pages/LeaveCalendarPage';
import { LeavesPage } from './pages/LeavesPage';
import { LoginPage } from './pages/LoginPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { ReportsPage } from './pages/ReportsPage';
import { TicketsReturnsPage } from './pages/TicketsReturnsPage';
import { getInitials } from './utils/format';

const PAGE_TITLES = {
  dashboard: {
    title: 'Ticket Cost & Roster Analytics',
    subtitle: 'Real-time flight spend, POH leave map, and return readiness',
  },
  calendar: {
    title: 'Leave & Return Calendar',
    subtitle: 'Monthly schedule of departing and returning employees without overlap',
  },
  reports: {
    title: 'Leave Transaction Reports',
    subtitle: 'Concise leave summary, classifications by month or department, and transaction details',
  },
  leaves: {
    title: 'Roster Leave & Approvals',
    subtitle: 'Submit leave requests, pending tasks, extensions, and track approvals',
  },
  tickets: {
    title: 'Flight Tickets & Return Confirmations',
    subtitle: 'Manage flight bookings, ticket prices, and return-to-site confirmations',
  },
  notifications: {
    title: 'Reminders & Notifications',
    subtitle: 'Automated H-X ticket booking and return confirmation reminders',
  },
  settings: {
    title: 'Dynamic Configuration & Access',
    subtitle: 'Configure roles, permissions, per-user approval order, and master data',
  },
};

function AuthenticatedShell() {
  const { user, logout, hasPermission } = useAuth();
  const confirm = useConfirm();

  const canSeeAnalytics = hasPermission('analytics:view') || hasPermission('leave:view_all') || hasPermission('leave:approve');
  const canSeeSettings = hasPermission('rbac:manage') || hasPermission('workflow:manage') || hasPermission('master:manage');
  const defaultTab = canSeeAnalytics ? 'dashboard' : 'leaves';

  const [activeTab, setActiveTab] = usePersistedState('active_tab', defaultTab, 'tab');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [jumpSearch, setJumpSearch] = useState({ tab: '', term: '', nonce: 0 });
  const [hasUnread, setHasUnread] = useState(false);

  const refreshUnread = useCallback(() => {
    apiRequest('/notifications', { params: { unread_only: true, page_size: 1 } })
      .then((res) => setHasUnread((res.total || 0) > 0))
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshUnread();
    const timer = setInterval(refreshUnread, 60000);
    return () => clearInterval(timer);
  }, [refreshUnread]);

  // Safety guard: ensure persisted tab is permitted for the signed-in user
  useEffect(() => {
    const allowed = new Set(['leaves', 'tickets', 'notifications', 'reports']);
    if (canSeeAnalytics) {
      allowed.add('dashboard');
      allowed.add('calendar');
    }
    if (canSeeSettings) {
      allowed.add('settings');
    }
    if (!allowed.has(activeTab)) {
      setActiveTab(defaultTab);
    }
  }, [activeTab, canSeeAnalytics, canSeeSettings, defaultTab, setActiveTab]);

  const handleGlobalSearchSelect = (targetTab, searchTerm) => {
    setActiveTab(targetTab);
    setJumpSearch({ tab: targetTab, term: searchTerm, nonce: Date.now() });
  };

  const handleLogout = async () => {
    const ok = await confirm({
      title: 'Sign Out?',
      message: 'Are you sure you want to sign out of your workspace?',
      confirmLabel: 'Yes, Sign Out',
      variant: 'danger',
    });
    if (ok) logout();
  };

  const sidebarGroups = useMemo(() => {
    const overviewItems = [];
    if (canSeeAnalytics) {
      overviewItems.push({ key: 'dashboard', label: 'Analytics Dashboard', icon: LayoutDashboard });
      overviewItems.push({ key: 'calendar', label: 'Leave Calendar', icon: Calendar });
    }
    overviewItems.push({
      key: 'leaves',
      label: canSeeAnalytics ? 'Roster Leaves' : 'My Leave Requests',
      icon: CalendarDays,
    });
    overviewItems.push({
      key: 'tickets',
      label: hasPermission('ticket:manage') ? 'Tickets & Returns' : 'My Tickets & Return',
      icon: Plane,
    });
    overviewItems.push({
      key: 'reports',
      label: canSeeAnalytics ? 'Reports' : 'My Leave Report',
      icon: FileBarChart2,
    });
    overviewItems.push({ key: 'notifications', label: 'Reminders', icon: Bell, showDot: hasUnread });

    const systemItems = [];
    if (
      hasPermission('rbac:manage') ||
      hasPermission('workflow:manage') ||
      hasPermission('master:manage')
    ) {
      systemItems.push({ key: 'settings', label: 'Dynamic Config', icon: Settings });
    }
    systemItems.push({ key: 'logout', label: 'Sign Out', icon: LogOut });

    return [
      { title: 'Operations', items: overviewItems },
      { title: 'System', items: systemItems },
    ];
  }, [canSeeAnalytics, hasPermission, hasUnread]);

  const handleNavSelect = (key) => {
    if (key === 'logout') {
      handleLogout();
      return;
    }
    setActiveTab(key);
  };

  const meta = PAGE_TITLES[activeTab] || PAGE_TITLES.dashboard;

  return (
    <AdminTemplate
      sidebar={
        <AdminSidebar
          brandName="RosterLeave"
          groups={sidebarGroups}
          activeKey={activeTab}
          onSelect={handleNavSelect}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          user={{
            initials: getInitials(user.full_name),
            name: user.full_name,
            role: (user.roles || []).map((r) => r.name).join(', ') || 'Employee',
          }}
        />
      }
      topbar={
        <AdminTopbar
          searchSlot={<GlobalSearch onSelectResult={handleGlobalSearchSelect} />}
          primaryActionLabel="New Leave"
          onPrimaryAction={() => setActiveTab('leaves')}
          onNotificationClick={() => setActiveTab('notifications')}
          hasUnreadNotifications={hasUnread}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />
      }
      pageHeader={
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Heading as="h1" size="lg">
              {meta.title}
            </Heading>
            <Text size="sm" tone="muted" className="mt-0.5">
              {meta.subtitle}
            </Text>
          </div>
        </div>
      }
    >
      <div key={activeTab} className="page-enter">
        {activeTab === 'dashboard' && <DashboardPage onNavigate={setActiveTab} />}
        {activeTab === 'calendar' && <LeaveCalendarPage />}
        {activeTab === 'reports' && <ReportsPage />}
        {activeTab === 'leaves' && (
          <LeavesPage
            initialSearch={jumpSearch.tab === 'leaves' ? jumpSearch.term : ''}
            searchNonce={jumpSearch.tab === 'leaves' ? jumpSearch.nonce : 0}
          />
        )}
        {activeTab === 'tickets' && (
          <TicketsReturnsPage
            initialSearch={jumpSearch.tab === 'tickets' ? jumpSearch.term : ''}
            searchNonce={jumpSearch.tab === 'tickets' ? jumpSearch.nonce : 0}
          />
        )}
        {activeTab === 'notifications' && <NotificationsPage onUnreadChanged={refreshUnread} />}
        {activeTab === 'settings' && <AdminSettingsPage />}
      </div>
    </AdminTemplate>
  );
}

function AppGate() {
  const { isAuthenticated, initializing } = useAuth();
  if (initializing) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
        <div className="w-full max-w-[360px] bg-surface shadow-sm p-6 flex flex-col gap-3">
          <Skeleton className="h-6 w-36" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    );
  }
  return isAuthenticated ? <AuthenticatedShell /> : <LoginPage />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <ConfirmProvider>
            <AppGate />
          </ConfirmProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
