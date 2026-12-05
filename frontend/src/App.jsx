import { useMemo, useState } from 'react';
import {
  Bell,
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
import { AdminSettingsPage } from './pages/AdminSettingsPage';
import { DashboardPage } from './pages/DashboardPage';
import { LeavesPage } from './pages/LeavesPage';
import { LoginPage } from './pages/LoginPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { TicketsReturnsPage } from './pages/TicketsReturnsPage';
import { getInitials } from './utils/format';

const PAGE_TITLES = {
  dashboard: {
    title: 'Ticket Cost & Roster Analytics',
    subtitle: 'Real-time flight spend, approval workload, and site return readiness',
  },
  leaves: {
    title: 'Roster Leave & Dynamic Approvals',
    subtitle: 'Submit leave requests, pending job handovers, and track multi-step approvals',
  },
  tickets: {
    title: 'Flight Tickets & Return Confirmations',
    subtitle: 'Manage outbound/return bookings, ticket prices, and return-to-site confirmations',
  },
  notifications: {
    title: 'Reminders & Notifications',
    subtitle: 'Automated H-X ticket booking and return confirmation reminders',
  },
  settings: {
    title: 'Dynamic Configuration & RBAC',
    subtitle: 'Configure roles, permission matrix, per-user approval order, and master data',
  },
};

function AuthenticatedShell() {
  const { user, logout, hasPermission } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');

  const sidebarGroups = useMemo(() => {
    const overviewItems = [
      { key: 'dashboard', label: 'Analytics Dashboard', icon: LayoutDashboard },
      { key: 'leaves', label: 'Roster Leaves', icon: CalendarDays },
      { key: 'tickets', label: 'Tickets & Returns', icon: Plane },
      { key: 'notifications', label: 'Reminders', icon: Bell },
    ];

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
  }, [hasPermission]);

  const handleNavSelect = (key) => {
    if (key === 'logout') {
      logout();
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
          <Button
            variant="white"
            size="sm"
            leftIcon={<Icon as={LogOut} size="sm" />}
            onClick={logout}
          >
            Sign Out
          </Button>
        </div>
      }
    >
      {activeTab === 'dashboard' && <DashboardPage onNavigate={setActiveTab} />}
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
      <AppGate />
    </AuthProvider>
  );
}
