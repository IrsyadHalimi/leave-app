import { useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  CalendarDays,
  LayoutDashboard,
  LogOut,
  Plane,
  Settings,
} from 'lucide-react';
import { Button, Heading, Icon, Text } from './components/atoms';
import { AdminSidebar, AdminTopbar } from './components/organisms';
import { AdminTemplate } from './components/templates';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ConfirmProvider, useConfirm } from './context/ConfirmContext';
import { AdminSettingsPage } from './pages/AdminSettingsPage';
import { DashboardPage } from './pages/DashboardPage';
import { LeaveCalendarPage } from './pages/LeaveCalendarPage';
import { LeavesPage } from './pages/LeavesPage';
import { LoginPage } from './pages/LoginPage';
import { NotificationsPage } from './pages/NotificationsPage';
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
  const [activeTab, setActiveTab] = useState(() => (canSeeAnalytics ? 'dashboard' : 'leaves'));
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');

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
    overviewItems.push({ key: 'notifications', label: 'Reminders', icon: Bell });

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
  }, [canSeeAnalytics, hasPermission]);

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
          searchValue={quickSearch}
          onSearchChange={setQuickSearch}
          searchPlaceholder="Quick jump to leaves or tickets..."
          primaryActionLabel="New Leave"
          onPrimaryAction={() => setActiveTab('leaves')}
          onNotificationClick={() => setActiveTab('notifications')}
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
      {activeTab === 'dashboard' && <DashboardPage onNavigate={setActiveTab} />}
      {activeTab === 'calendar' && <LeaveCalendarPage />}
      {activeTab === 'leaves' && <LeavesPage />}
      {activeTab === 'tickets' && <TicketsReturnsPage />}
      {activeTab === 'notifications' && <NotificationsPage />}
      {activeTab === 'settings' && <AdminSettingsPage />}
    </AdminTemplate>
  );
}

function AppGate() {
  const { isAuthenticated, initializing } = useAuth();
  if (initializing) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <Text size="md" tone="muted">
          Loading workspace...
        </Text>
      </div>
    );
  }
  return isAuthenticated ? <AuthenticatedShell /> : <LoginPage />;
}

export default function App() {
  return (
    <AuthProvider>
      <ConfirmProvider>
        <AppGate />
      </ConfirmProvider>
    </AuthProvider>
  );
}
