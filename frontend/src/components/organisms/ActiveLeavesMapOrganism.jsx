import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, MapPin, X } from 'lucide-react';
import { apiRequest } from '../../api/client';
import { toast } from '../../context/ToastContext';
import { Badge, Button, Heading, Icon, ListCardsSkeleton, Surface, Text } from '../atoms';

const URGENCY_STYLES = {
  CRITICAL: {
    label: 'Returning Very Soon (<= 2 Days)',
    short: 'Urgent',
    fill: '#DC2626',
    bgClass: 'bg-danger text-surface',
    softClass: 'bg-danger-soft text-danger',
  },
  SOON: {
    label: 'Returning Soon (3-5 Days)',
    short: 'Soon',
    fill: '#D97706',
    bgClass: 'bg-[#D97706] text-surface',
    softClass: 'bg-[#FEF3C7] text-[#B45309]',
  },
  SAFE: {
    label: 'Long Stay (>= 6 Days)',
    short: 'Safe',
    fill: '#0EA5E9',
    bgClass: 'bg-sky text-surface',
    softClass: 'bg-sky-soft text-brand',
  },
};

// Equirectangular projection for Indonesia bounding box: lon [94..142], lat [7..-12]
function projectCoord(lat, lon) {
  const x = ((lon - 94) / (142 - 94)) * 860 + 20;
  const y = ((7 - lat) / (7 - -12)) * 320 + 20;
  return {
    x: Math.max(36, Math.min(864, x)),
    y: Math.max(32, Math.min(316, y)),
  };
}

/**
 * Deterministic marker decluttering pass so nearby POH nodes & labels NEVER overlap.
 * Preserves original (anchorX, anchorY) to draw a crisp leader line when nudged.
 */
function declutterMarkers(rawMarkers) {
  const nodes = rawMarkers.map((m) => {
    const pos = projectCoord(m.latitude, m.longitude);
    return {
      ...m,
      anchorX: pos.x,
      anchorY: pos.y,
      x: pos.x,
      y: pos.y,
    };
  });

  const minDistX = 64;
  const minDistY = 44;

  for (let iter = 0; iter < 12; iter++) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const dx = nodes[j].x - nodes[i].x;
        const dy = nodes[j].y - nodes[i].y;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);

        if (absX < minDistX && absY < minDistY) {
          const pushX = (minDistX - absX) / 2 + 2;
          const pushY = (minDistY - absY) / 2 + 2;
          const dirX = dx >= 0 ? 1 : -1;
          const dirY = dy >= 0 ? 1 : -1;

          if (absX > absY) {
            nodes[i].x -= dirX * pushX;
            nodes[j].x += dirX * pushX;
          } else {
            nodes[i].y -= dirY * pushY;
            nodes[j].y += dirY * pushY;
          }

          nodes[i].x = Math.max(36, Math.min(864, nodes[i].x));
          nodes[i].y = Math.max(32, Math.min(316, nodes[i].y));
          nodes[j].x = Math.max(36, Math.min(864, nodes[j].x));
          nodes[j].y = Math.max(32, Math.min(316, nodes[j].y));
        }
      }
    }
  }
  return nodes;
}

const URGENCY_PRIORITY = { CRITICAL: 3, SOON: 2, SAFE: 1 };

/**
 * ActiveLeavesMapOrganism
 * Interactive Indonesia POH Map with anti-overlap markers and Side Detail Panel.
 */
export function ActiveLeavesMapOrganism({ filters = {} }) {
  const [data, setData] = useState({ summary: { CRITICAL: 0, SOON: 0, SAFE: 0 }, total_active: 0, items: [] });
  const [selectedPoh, setSelectedPoh] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const loadMapData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/analytics/active-leaves-map', {
        params: {
          site_id: filters.site_id || undefined,
          department_id: filters.department_id || undefined,
        },
      });
      setData(res);
    } catch (err) {
      setData({ summary: { CRITICAL: 0, SOON: 0, SAFE: 0 }, total_active: 0, items: [] });
      toast.error(err.message || 'Failed to load active leaves map.');
    } finally {
      setLoading(false);
    }
  }, [filters.site_id, filters.department_id]);

  useEffect(() => {
    loadMapData();
  }, [loadMapData]);

  // Group employees by POH and run collision-avoidance so nodes never stack or overlap
  const markers = useMemo(() => {
    const groups = new Map();
    for (const item of data.items || []) {
      if (urgencyFilter && item.urgency_level !== urgencyFilter) continue;
      if (item.latitude == null || item.longitude == null) continue;
      const key = item.poh_code;
      if (!groups.has(key)) {
        groups.set(key, {
          poh_code: item.poh_code,
          poh_city: item.poh_city,
          latitude: item.latitude,
          longitude: item.longitude,
          urgency: item.urgency_level,
          employees: [],
        });
      }
      const g = groups.get(key);
      g.employees.push(item);
      if (URGENCY_PRIORITY[item.urgency_level] > URGENCY_PRIORITY[g.urgency]) {
        g.urgency = item.urgency_level;
      }
    }
    return declutterMarkers(Array.from(groups.values()));
  }, [data.items, urgencyFilter]);

  const selectedMarker = useMemo(
    () => markers.find((m) => m.poh_code === selectedPoh) || null,
    [markers, selectedPoh]
  );

  const visibleEmployees = useMemo(() => {
    if (selectedMarker) return selectedMarker.employees;
    return (data.items || []).filter((item) => {
      if (urgencyFilter && item.urgency_level !== urgencyFilter) return false;
      return true;
    });
  }, [data.items, selectedMarker, urgencyFilter]);

  return (
    <Surface elevation="sm" className="p-5 sm:p-6 flex flex-col gap-5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 bg-sky-soft text-sky flex items-center justify-center shrink-0">
            <Icon as={MapPin} size="sm" />
          </div>
          <div>
            <Heading as="h2" size="lg">
              Active Employees on Leave by POH (Homebase Map)
            </Heading>
            <Text size="sm" tone="muted">
              {data.total_active} employee(s) currently on leave &bull; Click any POH node to view details in the side panel
            </Text>
          </div>
        </div>

        {/* Urgency Legend / Filter */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={urgencyFilter === '' ? 'primary' : 'white'}
            size="sm"
            onClick={() => {
              setUrgencyFilter('');
              setSelectedPoh('');
            }}
          >
            All ({data.total_active})
          </Button>
          {(['CRITICAL', 'SOON', 'SAFE']).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => {
                setUrgencyFilter((prev) => (prev === lvl ? '' : lvl));
                setSelectedPoh('');
              }}
              className={`h-9 px-3 text-[12px] font-bold flex items-center gap-2 cursor-pointer transition-opacity ${
                urgencyFilter === lvl ? URGENCY_STYLES[lvl].bgClass : URGENCY_STYLES[lvl].softClass
              }`}
            >
              <span
                className="w-2.5 h-2.5 inline-block shrink-0"
                style={{ backgroundColor: urgencyFilter === lvl ? '#FFFFFF' : URGENCY_STYLES[lvl].fill }}
              />
              <span>
                {URGENCY_STYLES[lvl].label}: {data.summary?.[lvl] || 0}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Left 2/3: Anti-Overlap Indonesia POH Map */}
        <div className="xl:col-span-2 bg-canvas p-3 sm:p-4 shadow-inset min-w-0 flex flex-col gap-3">
          <svg
            viewBox="0 0 900 360"
            className="w-full h-auto block select-none"
            role="img"
            aria-label="Indonesia map of employees currently on leave by POH"
          >
            {[80, 160, 240, 320].map((y) => (
              <line key={y} x1="0" y1={y} x2="900" y2={y} stroke="#E2E8F0" strokeWidth="1" />
            ))}
            {[150, 300, 450, 600, 750].map((x) => (
              <line key={x} x1={x} y1="0" x2={x} y2="360" stroke="#E2E8F0" strokeWidth="1" />
            ))}

            {/* Clean Geometric Indonesia Archipelago Silhouettes */}
            <g fill="#E0F2FE" stroke="#BAE6FD" strokeWidth="1.5">
              <polygon points="40,60 95,95 160,185 185,235 155,245 100,175 30,90" />
              <polygon points="195,245 275,255 370,275 365,292 270,276 190,262" />
              <polygon points="382,278 445,282 545,292 540,304 440,294 380,290" />
              <polygon points="300,115 395,95 455,135 445,215 365,220 295,180" />
              <polygon points="485,135 555,130 560,150 515,165 535,205 510,235 485,225 495,180 475,160" />
              <polygon points="595,155 645,145 660,195 615,210" />
              <polygon points="690,170 770,175 870,205 870,265 785,250 725,225 685,195" />
            </g>

            {/* Leader lines for decluttered markers */}
            {markers.map((m) => {
              const moved = Math.hypot(m.x - m.anchorX, m.y - m.anchorY) > 4;
              if (!moved) return null;
              return (
                <g key={`leader-${m.poh_code}`}>
                  <line
                    x1={m.anchorX}
                    y1={m.anchorY}
                    x2={m.x}
                    y2={m.y}
                    stroke="#64748B"
                    strokeWidth="1"
                    strokeDasharray="3 2"
                  />
                  <rect x={m.anchorX - 2.5} y={m.anchorY - 2.5} width="5" height="5" fill="#0F172A" />
                </g>
              );
            })}

            {/* Non-Overlapping Grouped POH Markers */}
            {markers.map((m) => {
              const color = URGENCY_STYLES[m.urgency].fill;
              const isSelected = selectedPoh === m.poh_code;
              return (
                <g
                  key={m.poh_code}
                  transform={`translate(${m.x}, ${m.y})`}
                  onClick={() => setSelectedPoh((prev) => (prev === m.poh_code ? '' : m.poh_code))}
                  className="cursor-pointer"
                >
                  {isSelected && (
                    <rect x="-15" y="-15" width="30" height="30" fill={color} opacity="0.22" />
                  )}
                  <rect x="-10" y="-10" width="20" height="20" fill={color} />
                  <text
                    x="0"
                    y="4"
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize="11"
                    fontWeight="700"
                    fontFamily="'DM Sans Variable', 'DM Sans', sans-serif"
                  >
                    {m.employees.length}
                  </text>
                  <rect x="-26" y="13" width="52" height="16" fill="#FFFFFF" opacity="0.95" />
                  <text
                    x="0"
                    y="24"
                    textAnchor="middle"
                    fill="#0F172A"
                    fontSize="10"
                    fontWeight="700"
                    fontFamily="'DM Sans Variable', 'DM Sans', sans-serif"
                  >
                    {m.poh_code}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Compact POH Quick Selector Strip (guarantees easy access even with many POHs) */}
          {markers.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {markers.map((m) => (
                <button
                  key={`chip-${m.poh_code}`}
                  type="button"
                  onClick={() => setSelectedPoh((prev) => (prev === m.poh_code ? '' : m.poh_code))}
                  className={`px-2.5 py-1.5 text-[12px] font-bold flex items-center gap-1.5 cursor-pointer shadow-xs ${
                    selectedPoh === m.poh_code
                      ? 'bg-brand text-surface'
                      : 'bg-surface text-ink hover:bg-sky-soft'
                  }`}
                >
                  <Icon as={Eye} size={12} />
                  <span>
                    {m.poh_code} ({m.employees.length})
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right 1/3: Side Detail Panel */}
        <div className="flex flex-col gap-3 min-w-0 max-h-[420px] overflow-y-auto scrollbar-compact">
          <div className="flex items-center justify-between gap-2">
            <div>
              <Text as="div" size="sm" weight="bold" tone="secondary" className="uppercase">
                {selectedMarker
                  ? `POH Details: ${selectedMarker.poh_code} — ${selectedMarker.poh_city}`
                  : `Employees on Leave (${visibleEmployees.length})`}
              </Text>
              {selectedMarker && (
                <Text as="div" size="sm" tone="muted">
                  Coordinates: {selectedMarker.latitude}, {selectedMarker.longitude}
                </Text>
              )}
            </div>
            {selectedPoh && (
              <Button
                variant="white"
                size="icon"
                onClick={() => setSelectedPoh('')}
                aria-label="Clear selected POH"
              >
                <Icon as={X} size="sm" />
              </Button>
            )}
          </div>

          {loading ? (
            <ListCardsSkeleton count={3} />
          ) : visibleEmployees.length === 0 ? (
            <Text size="sm" tone="muted" className="py-8 text-center">
              No employees currently on leave for this filter.
            </Text>
          ) : (
            visibleEmployees.map((emp) => {
              const style = URGENCY_STYLES[emp.urgency_level];
              return (
                <div key={emp.leave_id} className="bg-canvas p-3.5 flex flex-col gap-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Text as="div" size="md" weight="bold" tone="primary" className="truncate">
                        {emp.employee_name}
                      </Text>
                      <Text as="div" size="sm" tone="muted">
                        POH: {emp.poh_code} — {emp.poh_city}
                      </Text>
                    </div>
                    <span className={`px-2 py-1 text-[12px] font-bold shrink-0 ${style.bgClass}`}>
                      {emp.days_until_return}d left
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <Text as="span" size="sm" tone="secondary">
                      Return: <strong>{emp.return_to_site_date}</strong>
                    </Text>
                    <div className="flex items-center gap-1.5">
                      {emp.extended_count > 0 && (
                        <Badge variant="sky">Extended +{emp.extended_count}</Badge>
                      )}
                      <Badge variant="muted">{emp.confirmation_status}</Badge>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Surface>
  );
}
