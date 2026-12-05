import { useCallback, useEffect, useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';
import { apiRequest } from '../../api/client';
import { Badge, Button, Heading, Icon, Surface, Text } from '../atoms';

const URGENCY_STYLES = {
  CRITICAL: {
    label: 'Segera Kembali (<= 2 Hari)',
    fill: '#DC2626',
    bgClass: 'bg-danger text-surface',
    softClass: 'bg-danger-soft text-danger',
  },
  SOON: {
    label: 'Persiapan Kembali (3-5 Hari)',
    fill: '#D97706',
    bgClass: 'bg-[#D97706] text-surface',
    softClass: 'bg-[#FEF3C7] text-[#B45309]',
  },
  SAFE: {
    label: 'Masih Lama Kembali (>= 6 Hari)',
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
    x: Math.max(24, Math.min(876, x)),
    y: Math.max(24, Math.min(336, y)),
  };
}

const URGENCY_PRIORITY = { CRITICAL: 3, SOON: 2, SAFE: 1 };

/**
 * ActiveLeavesMapOrganism
 * Visual map of employees currently on leave plotted by POH GPS coordinates
 * with color-coded return urgency levels (Red / Amber / Sky Blue).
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
    } catch {
      setData({ summary: { CRITICAL: 0, SOON: 0, SAFE: 0 }, total_active: 0, items: [] });
    } finally {
      setLoading(false);
    }
  }, [filters.site_id, filters.department_id]);

  useEffect(() => {
    loadMapData();
  }, [loadMapData]);

  // Group active leaves by POH marker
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
    return Array.from(groups.values());
  }, [data.items, urgencyFilter]);

  const visibleEmployees = useMemo(() => {
    return (data.items || []).filter((item) => {
      if (selectedPoh && item.poh_code !== selectedPoh) return false;
      if (urgencyFilter && item.urgency_level !== urgencyFilter) return false;
      return true;
    });
  }, [data.items, selectedPoh, urgencyFilter]);

  return (
    <Surface elevation="sm" className="p-5 sm:p-6 flex flex-col gap-5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 bg-sky-soft text-sky flex items-center justify-center shrink-0">
            <Icon as={MapPin} size="sm" />
          </div>
          <div>
            <Heading as="h2" size="lg">
              Peta Sebaran Karyawan Cuti per POH (Daerah Asal)
            </Heading>
            <Text size="sm" tone="muted">
              Total aktif cuti: {data.total_active} karyawan &bull; Klik titik POH untuk melihat detail
            </Text>
          </div>
        </div>

        {/* Interactive Urgency Legend / Filter */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={urgencyFilter === '' ? 'primary' : 'white'}
            size="sm"
            onClick={() => {
              setUrgencyFilter('');
              setSelectedPoh('');
            }}
          >
            Semua ({data.total_active})
          </Button>
          {(['CRITICAL', 'SOON', 'SAFE']).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setUrgencyFilter((prev) => (prev === lvl ? '' : lvl))}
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
        {/* Left 2/3: Sharp Indonesia POH Coordinate Map */}
        <div className="xl:col-span-2 bg-canvas p-3 sm:p-4 shadow-inset min-w-0">
          <svg
            viewBox="0 0 900 360"
            className="w-full h-auto block select-none"
            role="img"
            aria-label="Peta sebaran POH karyawan cuti di Indonesia"
          >
            {/* Subtle Coordinate Grid Lines */}
            {[80, 160, 240, 320].map((y) => (
              <line key={y} x1="0" y1={y} x2="900" y2={y} stroke="#E2E8F0" strokeWidth="1" />
            ))}
            {[150, 300, 450, 600, 750].map((x) => (
              <line key={x} x1={x} y1="0" x2={x} y2="360" stroke="#E2E8F0" strokeWidth="1" />
            ))}

            {/* Clean Geometric Indonesia Archipelago Silhouettes */}
            <g fill="#E0F2FE" stroke="#BAE6FD" strokeWidth="1.5">
              {/* Sumatra */}
              <polygon points="40,60 95,95 160,185 185,235 155,245 100,175 30,90" />
              {/* Java */}
              <polygon points="195,245 275,255 370,275 365,292 270,276 190,262" />
              {/* Bali & Nusa Tenggara */}
              <polygon points="382,278 445,282 545,292 540,304 440,294 380,290" />
              {/* Kalimantan */}
              <polygon points="300,115 395,95 455,135 445,215 365,220 295,180" />
              {/* Sulawesi */}
              <polygon points="485,135 555,130 560,150 515,165 535,205 510,235 485,225 495,180 475,160" />
              {/* Maluku */}
              <polygon points="595,155 645,145 660,195 615,210" />
              {/* Papua */}
              <polygon points="690,170 770,175 870,205 870,265 785,250 725,225 685,195" />
            </g>

            {/* Plotted POH GPS Coordinate Markers */}
            {markers.map((m) => {
              const { x, y } = projectCoord(m.latitude, m.longitude);
              const color = URGENCY_STYLES[m.urgency].fill;
              const isSelected = selectedPoh === m.poh_code;
              return (
                <g
                  key={m.poh_code}
                  transform={`translate(${x}, ${y})`}
                  onClick={() => setSelectedPoh((prev) => (prev === m.poh_code ? '' : m.poh_code))}
                  className="cursor-pointer"
                >
                  {isSelected && (
                    <rect x="-14" y="-14" width="28" height="28" fill={color} opacity="0.22" />
                  )}
                  <rect x="-9" y="-9" width="18" height="18" fill={color} />
                  <text
                    x="0"
                    y="4"
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize="11"
                    fontWeight="700"
                    fontFamily="Arial, Helvetica, sans-serif"
                  >
                    {m.employees.length}
                  </text>
                  <rect x="-26" y="13" width="52" height="16" fill="#FFFFFF" opacity="0.92" />
                  <text
                    x="0"
                    y="24"
                    textAnchor="middle"
                    fill="#0F172A"
                    fontSize="10"
                    fontWeight="700"
                    fontFamily="Arial, Helvetica, sans-serif"
                  >
                    {m.poh_code}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Right 1/3: Active On-Leave Employee List */}
        <div className="flex flex-col gap-3 min-w-0 max-h-[380px] overflow-y-auto">
          <div className="flex items-center justify-between gap-2">
            <Text as="span" size="sm" weight="bold" tone="secondary" className="uppercase">
              {selectedPoh ? `POH ${selectedPoh} (${visibleEmployees.length})` : `Daftar Sedang Cuti (${visibleEmployees.length})`}
            </Text>
            {selectedPoh && (
              <button
                type="button"
                onClick={() => setSelectedPoh('')}
                className="text-[12px] font-bold text-brand hover:underline cursor-pointer"
              >
                Reset POH
              </button>
            )}
          </div>

          {loading ? (
            <Text size="sm" tone="muted" className="py-8 text-center">
              Loading map data...
            </Text>
          ) : visibleEmployees.length === 0 ? (
            <Text size="sm" tone="muted" className="py-8 text-center">
              Tidak ada karyawan cuti pada filter ini.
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
                      H-{emp.days_until_return}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <Text as="span" size="sm" tone="secondary">
                      Kembali: <strong>{emp.return_to_site_date}</strong>
                    </Text>
                    <div className="flex items-center gap-1.5">
                      {emp.extended_count > 0 && (
                        <Badge variant="sky">Extend +{emp.extended_count}</Badge>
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
