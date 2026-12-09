import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  DollarSign,
  Download,
  FileText,
  RefreshCw,
  X,
} from 'lucide-react';
import { apiDownload, apiRequest } from '../api/client';
import {
  Badge,
  Button,
  Heading,
  Icon,
  Skeleton,
  StatCardSkeleton,
  Surface,
  Text,
} from '../components/atoms';
import {
  FormField,
  Pagination,
  SearchableSelect,
  SearchInput,
  SelectDropdown,
  StatCard,
} from '../components/molecules';
import { DataTable } from '../components/organisms';
import { useToast } from '../context/ToastContext';
import { useDebounce } from '../hooks/useDebounce';
import { usePaginatedQuery } from '../hooks/usePaginatedQuery';
import { usePersistedState } from '../hooks/usePersistedState';
import { formatCurrency, getStatusBadgeVariant } from '../utils/format';

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function formatMonthLabel(ym) {
  if (!ym || !ym.includes('-')) return ym || '-';
  const [y, m] = ym.split('-');
  const idx = Number(m) - 1;
  return MONTH_SHORT[idx] ? `${MONTH_SHORT[idx]} ${y}` : ym;
}

const CLASSIFICATION_TABS = [
  { key: 'by_month', label: 'By Month', filterField: 'month' },
  { key: 'by_department', label: 'By Department', filterField: 'department_id' },
  { key: 'by_site', label: 'By Site', filterField: 'site_id' },
  { key: 'by_leave_type', label: 'By Leave Type', filterField: 'leave_type_id' },
  { key: 'by_status', label: 'By Status', filterField: 'status' },
];

const STATUS_OPTIONS = [
  { value: 'IN_APPROVAL', label: 'In Approval' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'ON_LEAVE', label: 'On Leave' },
  { value: 'RETURNED', label: 'Returned' },
  { value: 'REVISION', label: 'Revision' },
  { value: 'REJECTED', label: 'Rejected' },
];

const EMPTY_FILTERS = {
  search: '',
  month: '',
  department_id: '',
  site_id: '',
  leave_type_id: '',
  status: '',
};

export function ReportsPage() {
  const toast = useToast();
  const [filters, setFilters] = usePersistedState('reports_filters', EMPTY_FILTERS);
  const [groupTab, setGroupTab] = usePersistedState('reports_group_tab', 'by_month');
  const debouncedSearch = useDebounce(filters.search, 300);

  const [sites, setSites] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [leaveTypes, setLeaveTypes] = useState([]);

  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [selectedTx, setSelectedTx] = useState(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    Promise.all([
      apiRequest('/masters/sites', { params: { page_size: 100 } }),
      apiRequest('/masters/departments', { params: { page_size: 100 } }),
      apiRequest('/masters/leave-types', { params: { page_size: 100 } }),
    ])
      .then(([s, d, lt]) => {
        setSites((s.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })));
        setDepartments((d.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })));
        setLeaveTypes((lt.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })));
      })
      .catch((err) => toast.error(err.message || 'Failed to load report filters.'));
  }, [toast]);

  const queryParams = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      month: filters.month || undefined,
      department_id: filters.department_id || undefined,
      site_id: filters.site_id || undefined,
      leave_type_id: filters.leave_type_id || undefined,
      status: filters.status || undefined,
    }),
    [
      debouncedSearch,
      filters.month,
      filters.department_id,
      filters.site_id,
      filters.leave_type_id,
      filters.status,
    ]
  );

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    try {
      const data = await apiRequest('/reports/summary', { params: queryParams });
      setSummary(data);
    } catch (err) {
      setSummary(null);
      toast.error(err.message || 'Failed to load report summary.');
    } finally {
      setSummaryLoading(false);
    }
  }, [queryParams, toast]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const txQuery = usePaginatedQuery('/reports/transactions', {
    params: queryParams,
    pageSize: 8,
  });

  const handleRefreshAll = () => {
    loadSummary();
    txQuery.refetch();
  };

  const handleResetFilters = () => {
    setFilters(EMPTY_FILTERS);
    setSelectedTx(null);
  };

  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const suffix = filters.month || 'all';
      await apiDownload('/reports/export', {
        params: queryParams,
        filename: `leave-report-${suffix}.csv`,
      });
      toast.success('Leave report CSV downloaded.');
    } catch (err) {
      toast.error(err.message || 'Failed to export report.');
    } finally {
      setExporting(false);
    }
  };

  const monthOptions = useMemo(
    () =>
      (summary?.available_months || []).map((m) => ({
        value: m,
        label: formatMonthLabel(m),
        description: m,
      })),
    [summary?.available_months]
  );

  const activeGroupMeta =
    CLASSIFICATION_TABS.find((t) => t.key === groupTab) || CLASSIFICATION_TABS[0];
  const groupRows = summary?.classifications?.[groupTab] || [];
  const totals = summary?.totals || {};

  const handleToggleGroupFilter = (item) => {
    if (item.key === 'unassigned') return;
    const field = activeGroupMeta.filterField;
    setFilters((prev) => ({
      ...prev,
      [field]: prev[field] === item.key ? '' : item.key,
    }));
  };

  const hasActiveFilters = Object.values(filters).some(Boolean);

  const columns = [
    {
      key: 'request_number',
      label: 'Request #',
      render: (val, row) => (
        <button
          type="button"
          onClick={() => setSelectedTx(row)}
          className="font-bold text-brand hover:underline cursor-pointer"
        >
          {val}
        </button>
      ),
    },
    {
      key: 'employee_name',
      label: 'Employee',
      render: (val, row) => (
        <div className="flex flex-col">
          <span className="font-bold text-ink">{val}</span>
          <span className="text-[12px] text-ink-muted">{row.department_name}</span>
        </div>
      ),
    },
    {
      key: 'leave_type_name',
      label: 'Type & Site',
      render: (val, row) => (
        <div className="flex flex-col">
          <span>{val}</span>
          <span className="text-[12px] text-ink-muted">{row.site_name}</span>
        </div>
      ),
    },
    {
      key: 'start_date',
      label: 'Period',
      render: (_, row) => (
        <div className="flex flex-col">
          <span>
            {row.start_date} &rarr; {row.end_date}
          </span>
          <span className="text-[12px] text-ink-muted">{row.total_days} days</span>
        </div>
      ),
    },
    {
      key: 'ticket_cost',
      label: 'Ticket Cost',
      render: (val) => (
        <span className="font-bold text-ink">
          {Number(val) > 0 ? formatCurrency(val) : '-'}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (val) => <Badge variant={getStatusBadgeVariant(val)}>{val}</Badge>,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Compact Filter & Action Bar */}
      <Surface elevation="sm" className="p-4 sm:p-5 flex flex-col gap-4 relative z-20">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <FormField label="Search">
            <SearchInput
              value={filters.search}
              onChange={(val) => setFilters((p) => ({ ...p, search: val }))}
              placeholder="Request # or name..."
              className="h-10"
            />
          </FormField>

          <FormField label="Month">
            <SelectDropdown
              options={monthOptions}
              value={filters.month}
              onChange={(val) => setFilters((p) => ({ ...p, month: val }))}
              placeholder="All Months"
              clearable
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

          <FormField label="Site">
            <SearchableSelect
              options={sites}
              value={filters.site_id}
              onChange={(val) => setFilters((p) => ({ ...p, site_id: val }))}
              placeholder="All Sites"
            />
          </FormField>

          <FormField label="Leave Type">
            <SelectDropdown
              options={leaveTypes}
              value={filters.leave_type_id}
              onChange={(val) => setFilters((p) => ({ ...p, leave_type_id: val }))}
              placeholder="All Types"
              clearable
            />
          </FormField>

          <FormField label="Status">
            <SelectDropdown
              options={STATUS_OPTIONS}
              value={filters.status}
              onChange={(val) => setFilters((p) => ({ ...p, status: val }))}
              placeholder="All Status"
              clearable
            />
          </FormField>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <Text size="sm" tone="muted">
            {hasActiveFilters
              ? 'Showing filtered leave summary and transactions.'
              : 'Showing all leave transactions across periods and departments.'}
          </Text>
          <div className="flex flex-wrap items-center gap-2">
            {hasActiveFilters && (
              <Button variant="white" size="sm" onClick={handleResetFilters}>
                Reset Filters
              </Button>
            )}
            <Button
              variant="white"
              size="icon"
              onClick={handleRefreshAll}
              aria-label="Refresh report"
            >
              <Icon as={RefreshCw} size="sm" />
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={exporting}
              leftIcon={<Icon as={Download} size="sm" />}
              onClick={handleExportCsv}
            >
              {exporting ? 'Exporting...' : 'Export CSV'}
            </Button>
          </div>
        </div>
      </Surface>

      {/* 4 Clean & Concise Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        {summaryLoading ? (
          <>
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
          </>
        ) : (
          <>
            <StatCard
              label="Total Requests"
              value={String(totals.total_requests || 0)}
              delta={`${totals.total_employees || 0} employee(s)`}
              icon={FileText}
              iconTone="text-brand"
            />
            <StatCard
              label="Total Leave Days"
              value={`${totals.total_days || 0} days`}
              delta={`Avg ${totals.avg_days || 0}d / req`}
              deltaVariant="sky"
              icon={CalendarDays}
              iconTone="text-sky"
            />
            <StatCard
              label="Approved & Active"
              value={String(totals.approved_or_active || 0)}
              delta={`${totals.pending_approval || 0} pending approval`}
              deltaVariant={totals.pending_approval > 0 ? 'sky' : 'blue'}
              icon={CheckCircle2}
              iconTone="text-brand"
            />
            <StatCard
              label="Total Ticket Cost"
              value={formatCurrency(totals.total_ticket_cost)}
              delta="Active tickets"
              deltaVariant="muted"
              icon={DollarSign}
              iconTone="text-sky"
            />
          </>
        )}
      </div>

      {/* Focused Summary Classification (1 View at a Time, Click to Filter) */}
      <Surface elevation="sm" className="p-5 sm:p-6 flex flex-col gap-4 relative z-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Heading as="h2" size="lg">
              Summary by Classification
            </Heading>
            <Text size="sm" tone="muted" className="mt-0.5">
              Switch grouping below, or click any row to filter the transaction list.
            </Text>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {CLASSIFICATION_TABS.map((t) => (
              <Button
                key={t.key}
                variant={groupTab === t.key ? 'primary' : 'white'}
                size="sm"
                onClick={() => setGroupTab(t.key)}
              >
                {t.label}
              </Button>
            ))}
          </div>
        </div>

        {summaryLoading ? (
          <div className="flex flex-col gap-2.5 py-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-5/6" />
          </div>
        ) : groupRows.length === 0 ? (
          <div className="bg-canvas py-8 text-center">
            <Text size="sm" tone="muted">
              No leave transactions match the current filter.
            </Text>
          </div>
        ) : (
          <div className="overflow-x-auto scrollbar-compact -mx-1 px-1">
            <table className="w-full min-w-[540px] border-separate border-spacing-y-2 border-spacing-x-0">
              <thead>
                <tr>
                  <th className="text-left text-[12px] font-bold uppercase tracking-[0.4px] text-ink-muted px-3.5 py-1">
                    {activeGroupMeta.label.replace('By ', '')}
                  </th>
                  <th className="text-left text-[12px] font-bold uppercase tracking-[0.4px] text-ink-muted px-3.5 py-1 w-[160px]">
                    Share
                  </th>
                  <th className="text-right text-[12px] font-bold uppercase tracking-[0.4px] text-ink-muted px-3.5 py-1">
                    Requests
                  </th>
                  <th className="text-right text-[12px] font-bold uppercase tracking-[0.4px] text-ink-muted px-3.5 py-1">
                    Total Days
                  </th>
                  <th className="text-right text-[12px] font-bold uppercase tracking-[0.4px] text-ink-muted px-3.5 py-1">
                    Ticket Cost
                  </th>
                </tr>
              </thead>
              <tbody>
                {groupRows.map((item) => {
                  const isActive = filters[activeGroupMeta.filterField] === item.key;
                  const displayLabel =
                    groupTab === 'by_month' ? formatMonthLabel(item.label) : item.label;
                  const rowBg = isActive
                    ? 'bg-sky-soft'
                    : 'bg-canvas group-hover:bg-sky-tint';
                  const clickable = item.key !== 'unassigned';

                  return (
                    <tr
                      key={item.key}
                      onClick={() => clickable && handleToggleGroupFilter(item)}
                      className={clickable ? 'group cursor-pointer' : ''}
                    >
                      <td className={`px-3.5 py-2.5 text-[14px] font-bold text-ink ${rowBg}`}>
                        {groupTab === 'by_status' ? (
                          <Badge variant={getStatusBadgeVariant(item.label)}>
                            {item.label}
                          </Badge>
                        ) : (
                          <span>{displayLabel}</span>
                        )}
                      </td>
                      <td className={`px-3.5 py-2.5 ${rowBg}`}>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-surface">
                            <div
                              className={isActive ? 'h-2 bg-brand' : 'h-2 bg-sky'}
                              style={{ width: `${Math.max(6, Math.round(item.share_pct))}%` }}
                            />
                          </div>
                          <span className="text-[12px] font-bold text-ink-muted w-[40px] text-right">
                            {item.share_pct}%
                          </span>
                        </div>
                      </td>
                      <td className={`px-3.5 py-2.5 text-[14px] text-right whitespace-nowrap ${rowBg}`}>
                        <span className="font-bold text-ink">{item.requests}</span>
                        <span className="text-[12px] text-ink-muted ml-1.5">
                          ({item.employees} emp)
                        </span>
                      </td>
                      <td className={`px-3.5 py-2.5 text-[14px] font-bold text-right whitespace-nowrap text-ink ${rowBg}`}>
                        {item.total_days}d
                      </td>
                      <td className={`px-3.5 py-2.5 text-[14px] font-bold text-right whitespace-nowrap text-brand ${rowBg}`}>
                        {item.ticket_cost > 0 ? formatCurrency(item.ticket_cost) : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      {/* Detail Table + Compact Transaction Detail Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 relative z-10">
        <DataTable
          className="xl:col-span-2"
          title="Leave Transaction Details"
          columns={columns}
          data={txQuery.items}
          loading={txQuery.loading}
          highlightFirst={false}
          emptyText="No leave transactions found for selected filters."
          footer={
            <Pagination
              currentPage={txQuery.page}
              totalPages={txQuery.totalPages}
              summaryText={`Showing ${txQuery.items.length} of ${txQuery.total} transactions`}
              onPageChange={txQuery.setPage}
            />
          }
        />

        <Surface elevation="sm" className="p-5 sm:p-6 flex flex-col gap-4 min-w-0 h-fit">
          {!selectedTx ? (
            <div className="py-10 text-center flex flex-col gap-1.5">
              <Heading as="h3" size="lg">
                Transaction Detail
              </Heading>
              <Text size="sm" tone="muted">
                Click any Request # in the table to inspect its complete summary.
              </Text>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <Text as="div" size="sm" weight="bold" tone="sky" className="uppercase">
                    {formatMonthLabel(selectedTx.month)}
                  </Text>
                  <Heading as="h3" size="lg">
                    {selectedTx.request_number}
                  </Heading>
                  <Text size="sm" tone="muted">
                    {selectedTx.employee_name} ({selectedTx.employee_code})
                  </Text>
                </div>
                <Button
                  variant="white"
                  size="icon"
                  onClick={() => setSelectedTx(null)}
                  aria-label="Close detail"
                >
                  <Icon as={X} size="sm" />
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={getStatusBadgeVariant(selectedTx.status)}>
                  {selectedTx.status}
                </Badge>
                <Badge variant={getStatusBadgeVariant(selectedTx.return_status)}>
                  Return: {selectedTx.return_status}
                </Badge>
              </div>

              <div className="bg-canvas p-3.5 grid grid-cols-2 gap-3">
                <div>
                  <Text as="div" size="sm" tone="muted">Department</Text>
                  <Text as="div" size="md" weight="bold" tone="primary">
                    {selectedTx.department_name}
                  </Text>
                </div>
                <div>
                  <Text as="div" size="sm" tone="muted">Site</Text>
                  <Text as="div" size="md" weight="bold" tone="primary">
                    {selectedTx.site_name}
                  </Text>
                </div>
                <div>
                  <Text as="div" size="sm" tone="muted">Leave Type</Text>
                  <Text as="div" size="md" weight="bold" tone="primary">
                    {selectedTx.leave_type_name}
                  </Text>
                </div>
                <div>
                  <Text as="div" size="sm" tone="muted">POH (Homebase)</Text>
                  <Text as="div" size="md" weight="bold" tone="primary">
                    {selectedTx.poh_label}
                  </Text>
                </div>
              </div>

              <div className="bg-sky-tint p-3.5 grid grid-cols-2 gap-3">
                <div>
                  <Text as="div" size="sm" tone="muted">Leave Period</Text>
                  <Text as="div" size="sm" weight="bold" tone="primary">
                    {selectedTx.start_date} &rarr; {selectedTx.end_date}
                  </Text>
                </div>
                <div>
                  <Text as="div" size="sm" tone="muted">Return to Site</Text>
                  <Text as="div" size="sm" weight="bold" tone="primary">
                    {selectedTx.return_to_site_date} ({selectedTx.total_days}d)
                  </Text>
                </div>
                <div>
                  <Text as="div" size="sm" tone="muted">Flight Tickets</Text>
                  <Text as="div" size="sm" weight="bold" tone="brand">
                    {selectedTx.ticket_count} leg(s) &bull;{' '}
                    {selectedTx.ticket_cost > 0 ? formatCurrency(selectedTx.ticket_cost) : 'Rp 0'}
                  </Text>
                </div>
                <div>
                  <Text as="div" size="sm" tone="muted">Handover / Ext</Text>
                  <Text as="div" size="sm" weight="bold" tone="primary">
                    {selectedTx.handover_count} task(s) &bull; {selectedTx.extension_count} ext
                  </Text>
                </div>
              </div>

              {selectedTx.reason && (
                <div className="bg-canvas p-3.5">
                  <Text as="div" size="sm" weight="bold" tone="secondary" className="uppercase mb-1">
                    Notes / Reason
                  </Text>
                  <Text size="sm" tone="primary" className="whitespace-pre-wrap break-words">
                    {selectedTx.reason}
                  </Text>
                </div>
              )}
            </>
          )}
        </Surface>
      </div>
    </div>
  );
}
