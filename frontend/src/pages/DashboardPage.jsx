import { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  DollarSign,
  Plane,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  Badge,
  Button,
  DateInput,
  Heading,
  Icon,
  Skeleton,
  StatCardSkeleton,
  Surface,
  Text,
} from '../components/atoms';
import { FormField, SearchableSelect, StatCard } from '../components/molecules';
import { ActiveLeavesMapOrganism } from '../components/organisms';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { usePersistedState } from '../hooks/usePersistedState';
import { formatCurrency } from '../utils/format';

export function DashboardPage({ onNavigate }) {
  const { hasPermission } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const [filters, setFilters] = usePersistedState('dashboard_filters', {
    site_id: '',
    department_id: '',
    start_date: '',
    end_date: '',
  });
  const [sites, setSites] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiRequest('/masters/sites', { params: { page_size: 100 } }),
      apiRequest('/masters/departments', { params: { page_size: 100 } }),
    ])
      .then(([s, d]) => {
        setSites((s.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })));
        setDepartments((d.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })));
      })
      .catch((err) => toast.error(err.message || 'Failed to load dashboard filters.'));
  }, [toast]);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest('/analytics/overview', { params: filters });
      setAnalytics(data);
    } catch (err) {
      setAnalytics(null);
      toast.error(err.message || 'Failed to load analytics data.');
    } finally {
      setLoading(false);
    }
  }, [filters, toast]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const handleRunReminders = async () => {
    const ok = await confirm({
      title: 'Run Reminder Check?',
      message: 'This will scan upcoming leaves and unbooked tickets and send new reminder notifications.',
      confirmLabel: 'Run Check',
      variant: 'sky',
    });
    if (!ok) return;
    try {
      const res = await apiRequest('/reminders/run', { method: 'POST' });
      toast.success(res.message || 'Reminder check completed.');
    } catch (err) {
      toast.error(err.message || 'Failed to run reminder check.');
    }
  };

  const kpis = analytics?.kpis || {};
  const monthly = analytics?.monthly_trend || [];
  const maxMonthly = Math.max(...monthly.map((m) => m.total_cost), 1);
  const byDept = analytics?.cost_by_department || [];
  const maxDept = Math.max(...byDept.map((d) => d.total_cost), 1);
  const byRoute = analytics?.cost_by_route || [];

  return (
    <div className="flex flex-col gap-6">
      {/* Dynamic Filter Bar */}
      <Surface elevation="sm" className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end relative z-20">
        <FormField label="Site">
          <SearchableSelect
            options={sites}
            value={filters.site_id}
            onChange={(val) => setFilters((p) => ({ ...p, site_id: val }))}
            placeholder="All Sites"
          />
        </FormField>

        <FormField label="Department">
          <SearchableSelect
            options={departments}
            value={filters.department_id}
            onChange={(val) => setFilters((p) => ({ ...p, department_id: val }))}
            placeholder="All Departments"
          />
        </FormField>

        <FormField label="From Date">
          <DateInput
            value={filters.start_date}
            onChange={(e) => setFilters((p) => ({ ...p, start_date: e.target.value }))}
          />
        </FormField>

        <FormField label="To Date">
          <DateInput
            value={filters.end_date}
            onChange={(e) => setFilters((p) => ({ ...p, end_date: e.target.value }))}
          />
        </FormField>

        <div className="flex items-center gap-2">
          <Button
            variant="white"
            fullWidth
            onClick={() => setFilters({ site_id: '', department_id: '', start_date: '', end_date: '' })}
          >
            Reset
          </Button>
          <Button variant="primary" size="icon" onClick={loadAnalytics} aria-label="Refresh analytics">
            <Icon as={RefreshCw} size="sm" />
          </Button>
        </div>
      </Surface>

      {/* 4 Symmetrical KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        {loading ? (
          <>
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
          </>
        ) : (
          <>
            <StatCard
              label="Total Ticket Cost"
              value={formatCurrency(kpis.total_ticket_cost)}
              delta={`${kpis.total_tickets || 0} ticket legs`}
              icon={DollarSign}
              iconTone="text-brand"
            />
            <StatCard
              label="Average Ticket Cost"
              value={formatCurrency(kpis.avg_ticket_cost)}
              delta={`${kpis.unbooked_tickets || 0} unbooked`}
              deltaVariant={kpis.unbooked_tickets > 0 ? 'sky' : 'muted'}
              icon={Plane}
              iconTone="text-sky"
            />
            <StatCard
              label="Pending Approvals"
              value={String(kpis.pending_approvals || 0)}
              delta={`${kpis.approved_leaves || 0} approved leaves`}
              icon={Clock}
              iconTone="text-sky"
            />
            <StatCard
              label="Return Compliance"
              value={`${kpis.return_compliance_rate ?? 100}%`}
              delta={`${kpis.upcoming_returns_7d || 0} returning in 7d`}
              deltaVariant="blue"
              icon={CheckCircle2}
              iconTone="text-brand"
            />
          </>
        )}
      </div>

      {/* Visual Map: Active On-Leave Employees by POH Coordinates */}
      <ActiveLeavesMapOrganism filters={filters} />

      {/* Sharp Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 relative z-10">
        {/* Monthly Ticket Cost Sharp Bar Chart */}
        <Surface elevation="sm" className="p-5 sm:p-6 flex flex-col gap-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <Heading as="h2" size="lg">
              Monthly Ticket Cost Trend
            </Heading>
            <Badge variant="sky">IDR</Badge>
          </div>
          {loading ? (
            <div className="grid grid-cols-6 gap-3 items-end h-[180px] pt-4">
              {[45, 70, 55, 85, 65, 95].map((h, i) => (
                <Skeleton key={i} className="w-full" style={{ height: `${h}%` }} />
              ))}
            </div>
          ) : monthly.length === 0 ? (
            <Text size="sm" tone="muted" className="py-10 text-center">
              No flight ticket cost data for selected filters.
            </Text>
          ) : (
            <div className="grid grid-flow-col auto-cols-fr gap-3 items-end h-[180px] pt-4">
              {monthly.map((m, idx) => {
                const heightPct = Math.max(8, Math.round((m.total_cost / maxMonthly) * 100));
                return (
                  <div key={m.month} className="flex flex-col items-center gap-2 h-full justify-end min-w-0">
                    <Text as="span" size="sm" tone="muted" className="truncate max-w-full">
                      {Math.round(m.total_cost / 1000)}k
                    </Text>
                    <div
                      className={idx === monthly.length - 1 ? 'w-full bg-brand' : 'w-full bg-sky'}
                      style={{ height: `${heightPct}%` }}
                      title={`${m.month}: ${formatCurrency(m.total_cost)}`}
                    />
                    <Text as="span" size="sm" weight="bold" tone="secondary">
                      {m.month}
                    </Text>
                  </div>
                );
              })}
            </div>
          )}
        </Surface>

        {/* Department Cost Breakdown */}
        <Surface elevation="sm" className="p-5 sm:p-6 flex flex-col gap-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <Heading as="h2" size="lg">
              Ticket Spend by Department
            </Heading>
            <Badge variant="muted">{byDept.length} Depts</Badge>
          </div>
          {loading ? (
            <div className="flex flex-col gap-4 py-2">
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-5/6" />
              <Skeleton className="h-6 w-3/4" />
            </div>
          ) : byDept.length === 0 ? (
            <Text size="sm" tone="muted" className="py-10 text-center">
              No department spend recorded yet.
            </Text>
          ) : (
            <div className="flex flex-col gap-4">
              {byDept.map((d) => {
                const pct = Math.max(4, Math.round((d.total_cost / maxDept) * 100));
                return (
                  <div key={d.department} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Text as="span" size="md" weight="bold" tone="primary">
                        {d.department}
                      </Text>
                      <Text as="span" size="sm" weight="bold" tone="brand">
                        {formatCurrency(d.total_cost)}
                      </Text>
                    </div>
                    <div className="w-full h-2.5 bg-sky-soft">
                      <div className="h-2.5 bg-sky" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Surface>
      </div>

      {/* Top Routes & Reminder Quick Actions */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Surface elevation="sm" className="xl:col-span-2 p-5 sm:p-6 min-w-0">
          <div className="flex items-center justify-between mb-4">
            <Heading as="h2" size="lg">
              Top Flight Routes by Cost
            </Heading>
            <Button variant="soft" size="sm" onClick={() => onNavigate('tickets')}>
              Manage Tickets
            </Button>
          </div>
          <div className="overflow-x-auto scrollbar-compact">
            <table className="w-full min-w-[440px] border-separate border-spacing-y-2 border-spacing-x-0">
              <thead>
                <tr>
                  <th className="text-left text-[12px] font-bold uppercase text-ink-muted px-3 py-1">Route</th>
                  <th className="text-left text-[12px] font-bold uppercase text-ink-muted px-3 py-1">Tickets</th>
                  <th className="text-left text-[12px] font-bold uppercase text-ink-muted px-3 py-1">Total Cost</th>
                </tr>
              </thead>
              <tbody>
                {byRoute.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="bg-canvas px-4 py-6 text-center text-ink-muted">
                      No routes recorded yet.
                    </td>
                  </tr>
                ) : (
                  byRoute.map((r, i) => (
                    <tr key={r.route}>
                      <td className={`px-3 py-2.5 font-bold ${i === 0 ? 'bg-sky-tint' : 'bg-canvas'}`}>{r.route}</td>
                      <td className={`px-3 py-2.5 ${i === 0 ? 'bg-sky-tint' : 'bg-canvas'}`}>{r.count}</td>
                      <td className={`px-3 py-2.5 font-bold text-brand ${i === 0 ? 'bg-sky-tint' : 'bg-canvas'}`}>
                        {formatCurrency(r.total_cost)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Surface>

        <Surface elevation="sm" className="p-5 sm:p-6 flex flex-col justify-between gap-4 min-w-0">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Icon as={BellRing} size="md" className="text-sky" />
              <Heading as="h2" size="lg">
                Reminder Engine
              </Heading>
            </div>
            <Text size="md" tone="secondary">
              Evaluates active H-X rules for unbooked flight tickets and upcoming return-to-site confirmations.
            </Text>
          </div>

          <div className="flex flex-col gap-2.5">
            {hasPermission('ticket:manage') && (
              <Button variant="sky" fullWidth onClick={handleRunReminders}>
                Run Reminder Check Now
              </Button>
            )}
            <Button variant="white" fullWidth onClick={() => onNavigate('notifications')}>
              View All Reminders
            </Button>
          </div>
        </Surface>
      </div>
    </div>
  );
}
