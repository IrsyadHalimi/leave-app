import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  PlaneLanding,
  PlaneTakeoff,
  X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { Badge, Button, Heading, Icon, Skeleton, Surface, Text } from '../components/atoms';
import { FormField, SearchableSelect } from '../components/molecules';
import { useToast } from '../context/ToastContext';
import { usePersistedState } from '../hooks/usePersistedState';
import { getStatusBadgeVariant } from '../utils/format';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function buildCalendarCells(year, month) {
  const firstOfMonth = new Date(year, month - 1, 1);
  // Convert Sunday=0..Saturday=6 into Monday=0..Sunday=6
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();

  const cells = [];
  for (let i = 0; i < startOffset; i++) {
    cells.push({ key: `empty-start-${i}`, empty: true });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dateKey = `${year}-${pad2(month)}-${pad2(d)}`;
    cells.push({ key: dateKey, day: d, dateKey, empty: false });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ key: `empty-end-${cells.length}`, empty: true });
  }
  return cells;
}

export function LeaveCalendarPage() {
  const toast = useToast();
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;

  const [year, setYear] = usePersistedState('calendar_year', today.getFullYear(), 'year');
  const [month, setMonth] = usePersistedState('calendar_month', today.getMonth() + 1, 'month');
  const [siteId, setSiteId] = usePersistedState('calendar_site', '');
  const [departmentId, setDepartmentId] = usePersistedState('calendar_dept', '');

  const [sites, setSites] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [daysMap, setDaysMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [selectedDateKey, setSelectedDateKey] = useState('');

  useEffect(() => {
    Promise.all([
      apiRequest('/masters/sites', { params: { page_size: 100 } }),
      apiRequest('/masters/departments', { params: { page_size: 100 } }),
    ])
      .then(([s, d]) => {
        setSites((s.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })));
        setDepartments((d.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })));
      })
      .catch((err) => toast.error(err.message || 'Failed to load calendar filters.'));
  }, [toast]);

  const loadCalendar = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/analytics/calendar-events', {
        params: {
          year,
          month,
          site_id: siteId || undefined,
          department_id: departmentId || undefined,
        },
      });
      setDaysMap(res.days || {});
    } catch (err) {
      setDaysMap({});
      toast.error(err.message || 'Failed to load leave calendar events.');
    } finally {
      setLoading(false);
    }
  }, [year, month, siteId, departmentId, toast]);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar]);

  const cells = useMemo(() => buildCalendarCells(year, month), [year, month]);

  const goPrevMonth = () => {
    setSelectedDateKey('');
    if (month === 1) {
      setYear((y) => y - 1);
      setMonth(12);
    } else {
      setMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    setSelectedDateKey('');
    if (month === 12) {
      setYear((y) => y + 1);
      setMonth(1);
    } else {
      setMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    setYear(today.getFullYear());
    setMonth(today.getMonth() + 1);
    setSelectedDateKey(todayKey);
  };

  const selectedData = selectedDateKey ? daysMap[selectedDateKey] || { departures: [], returns: [] } : null;

  return (
    <div className="flex flex-col gap-6">
      {/* Calendar Controls & Legend */}
      <Surface elevation="sm" className="p-4 sm:p-5 flex flex-wrap items-end justify-between gap-4 relative z-20">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="white" size="icon" onClick={goPrevMonth} aria-label="Previous month">
            <Icon as={ChevronLeft} size="sm" />
          </Button>
          <div className="min-w-[170px] text-center">
            <Heading as="h2" size="lg">
              {MONTH_NAMES[month - 1]} {year}
            </Heading>
          </div>
          <Button variant="white" size="icon" onClick={goNextMonth} aria-label="Next month">
            <Icon as={ChevronRight} size="sm" />
          </Button>
          <Button variant="soft" size="sm" onClick={goToday} className="ml-1">
            Today
          </Button>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="w-[180px]">
            <FormField label="Site">
              <SearchableSelect
                options={sites}
                value={siteId}
                onChange={setSiteId}
                placeholder="All Sites"
              />
            </FormField>
          </div>
          <div className="w-[190px]">
            <FormField label="Department">
              <SearchableSelect
                options={departments}
                value={departmentId}
                onChange={setDepartmentId}
                placeholder="All Departments"
              />
            </FormField>
          </div>
        </div>

        {/* Simple Color Legend */}
        <div className="flex flex-wrap items-center gap-3 w-full pt-1">
          <div className="inline-flex items-center gap-2 bg-sky-soft px-3 py-1.5 text-[12px] font-bold text-brand">
            <Icon as={PlaneTakeoff} size={14} className="text-sky" />
            <span>Departing (Leave Start)</span>
          </div>
          <div className="inline-flex items-center gap-2 bg-brand px-3 py-1.5 text-[12px] font-bold text-surface">
            <Icon as={PlaneLanding} size={14} />
            <span>Returning to Site</span>
          </div>
        </div>
      </Surface>

      {/* Calendar Grid + Side Detail Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 relative z-10">
        <Surface elevation="sm" className="xl:col-span-2 p-4 sm:p-5 min-w-0">
          <div className="overflow-x-auto scrollbar-compact">
            <div className="min-w-[620px]">
              {/* Weekday Header */}
              <div className="grid grid-cols-7 gap-2 mb-2">
                {WEEKDAYS.map((dayName) => (
                  <div
                    key={dayName}
                    className="text-center text-[12px] font-bold uppercase tracking-[0.4px] text-ink-muted py-1.5 bg-canvas"
                  >
                    {dayName}
                  </div>
                ))}
              </div>

              {/* Day Cells (Anti-Overlap: Compact Count Nodes + View Details Button) */}
              {loading ? (
                <div className="grid grid-cols-7 gap-2">
                  {Array.from({ length: 35 }).map((_, i) => (
                    <Skeleton key={`cal-sk-${i}`} className="min-h-[108px] w-full" />
                  ))}
                </div>
              ) : (
              <div className="grid grid-cols-7 gap-2">
                {cells.map((cell) => {
                  if (cell.empty) {
                    return <div key={cell.key} className="min-h-[108px] bg-canvas/50" />;
                  }
                  const info = daysMap[cell.dateKey];
                  const depCount = info?.departures?.length || 0;
                  const retCount = info?.returns?.length || 0;
                  const hasEvents = depCount > 0 || retCount > 0;
                  const isToday = cell.dateKey === todayKey;
                  const isSelected = cell.dateKey === selectedDateKey;

                  return (
                    <div
                      key={cell.key}
                      onClick={() => hasEvents && setSelectedDateKey(cell.dateKey)}
                      className={`min-h-[108px] p-2 flex flex-col justify-between transition-shadow ${
                        isSelected
                          ? 'bg-sky-tint shadow-sky'
                          : isToday
                          ? 'bg-sky-tint/70 shadow-xs'
                          : 'bg-canvas shadow-xs'
                      } ${hasEvents ? 'cursor-pointer hover:bg-sky-tint' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`text-[12px] font-bold px-1.5 py-0.5 ${
                            isToday ? 'bg-brand text-surface' : 'text-ink'
                          }`}
                        >
                          {cell.day}
                        </span>
                        {hasEvents && (
                          <span className="text-[12px] font-bold text-ink-muted">
                            {depCount + retCount}
                          </span>
                        )}
                      </div>

                      {/* Max 2 Non-Overlapping Summary Nodes */}
                      <div className="flex flex-col gap-1 my-1">
                        {depCount > 0 && (
                          <div className="bg-sky-soft text-brand px-1.5 py-1 text-[12px] font-bold flex items-center justify-between gap-1">
                            <span className="flex items-center gap-1 truncate">
                              <Icon as={PlaneTakeoff} size={12} className="text-sky" />
                              <span className="truncate">Depart</span>
                            </span>
                            <span>{depCount}</span>
                          </div>
                        )}
                        {retCount > 0 && (
                          <div className="bg-brand text-surface px-1.5 py-1 text-[12px] font-bold flex items-center justify-between gap-1">
                            <span className="flex items-center gap-1 truncate">
                              <Icon as={PlaneLanding} size={12} />
                              <span className="truncate">Return</span>
                            </span>
                            <span>{retCount}</span>
                          </div>
                        )}
                      </div>

                      {hasEvents && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDateKey(cell.dateKey);
                          }}
                          className="w-full py-1 bg-surface text-brand text-[12px] font-bold flex items-center justify-center gap-1 shadow-xs hover:bg-sky-soft cursor-pointer"
                        >
                          <Icon as={Eye} size={12} />
                          <span>Details</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              )}
            </div>
          </div>
        </Surface>

        {/* Right Side Detail Panel */}
        <Surface elevation="sm" className="p-5 sm:p-6 flex flex-col gap-4 min-w-0 xl:sticky xl:top-[92px] h-fit">
          {!selectedDateKey ? (
            <div className="py-12 text-center flex flex-col items-center gap-2">
              <Heading as="h3" size="lg">
                Date Details
              </Heading>
              <Text size="md" tone="muted">
                Click any date or its Details button on the calendar to view all departing and returning employees.
              </Text>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <Text as="div" size="sm" weight="bold" tone="sky" className="uppercase">
                    Selected Date
                  </Text>
                  <Heading as="h3" size="lg">
                    {selectedDateKey}
                  </Heading>
                </div>
                <Button
                  variant="white"
                  size="icon"
                  onClick={() => setSelectedDateKey('')}
                  aria-label="Close side panel"
                >
                  <Icon as={X} size="sm" />
                </Button>
              </div>

              {/* Departing List */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <Text as="span" size="sm" weight="bold" tone="secondary" className="uppercase">
                    Departing ({selectedData?.departures?.length || 0})
                  </Text>
                  <Icon as={PlaneTakeoff} size="sm" className="text-sky" />
                </div>
                {(selectedData?.departures || []).length === 0 ? (
                  <Text size="sm" tone="muted" className="bg-canvas p-3">
                    No departures on this date.
                  </Text>
                ) : (
                  selectedData.departures.map((emp) => (
                    <div key={`dep-${emp.leave_id}`} className="bg-sky-tint p-3 flex flex-col gap-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Text as="div" size="md" weight="bold" tone="primary" className="truncate">
                            {emp.employee_name}
                          </Text>
                          <Text as="div" size="sm" tone="muted">
                            {emp.request_number} &bull; POH: {emp.poh_label}
                          </Text>
                        </div>
                        <Badge variant={getStatusBadgeVariant(emp.status)}>{emp.status}</Badge>
                      </div>
                      <Text size="sm" tone="secondary">
                        Site: {emp.site_name} &bull; Return: {emp.return_to_site_date}
                      </Text>
                    </div>
                  ))
                )}
              </div>

              {/* Returning List */}
              <div className="flex flex-col gap-2 pt-2">
                <div className="flex items-center justify-between">
                  <Text as="span" size="sm" weight="bold" tone="secondary" className="uppercase">
                    Returning to Site ({selectedData?.returns?.length || 0})
                  </Text>
                  <Icon as={PlaneLanding} size="sm" className="text-brand" />
                </div>
                {(selectedData?.returns || []).length === 0 ? (
                  <Text size="sm" tone="muted" className="bg-canvas p-3">
                    No employees returning on this date.
                  </Text>
                ) : (
                  selectedData.returns.map((emp) => (
                    <div key={`ret-${emp.leave_id}`} className="bg-canvas p-3 flex flex-col gap-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Text as="div" size="md" weight="bold" tone="primary" className="truncate">
                            {emp.employee_name}
                          </Text>
                          <Text as="div" size="sm" tone="muted">
                            {emp.request_number} &bull; POH: {emp.poh_label}
                          </Text>
                        </div>
                        <Badge variant={getStatusBadgeVariant(emp.confirmation_status)}>
                          {emp.confirmation_status}
                        </Badge>
                      </div>
                      <Text size="sm" tone="secondary">
                        Site: {emp.site_name} &bull; Dept: {emp.department_name}
                      </Text>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </Surface>
      </div>
    </div>
  );
}
