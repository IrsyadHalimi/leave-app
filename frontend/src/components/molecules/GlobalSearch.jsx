import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Plane, Users } from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useDebounce } from '../../hooks/useDebounce';
import { getStatusBadgeVariant } from '../../utils/format';
import { Badge, Icon, Skeleton, Text } from '../atoms';
import { SearchInput } from './SearchInput';

/**
 * GlobalSearch Molecule (Optimal & Lightweight)
 * - Debounced 350ms, triggers only when query >= 2 chars, fetches max 4 items per group.
 * - Respects user permissions (only searches Employees when allowed).
 * - Clicking any result jumps straight to the relevant page with the query pre-filled.
 */
export function GlobalSearch({ onSelectResult, className }) {
  const { hasPermission } = useAuth();
  const [query, setQuery] = useState('');
  const debounced = useDebounce(query.trim(), 350);

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState({ leaves: [], tickets: [], users: [] });

  const containerRef = useRef(null);
  const reqIdRef = useRef(0);

  const canSearchEmployees = hasPermission('rbac:manage') || hasPermission('leave:view_all');

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  useEffect(() => {
    if (debounced.length < 2) {
      setResults({ leaves: [], tickets: [], users: [] });
      setLoading(false);
      return;
    }

    const reqId = ++reqIdRef.current;
    setLoading(true);

    const calls = [
      apiRequest('/leaves', { params: { search: debounced, page_size: 4 } }).catch(() => ({ items: [] })),
      apiRequest('/tickets', { params: { search: debounced, page_size: 4 } }).catch(() => ({ items: [] })),
      canSearchEmployees
        ? apiRequest('/users', { params: { search: debounced, page_size: 4 } }).catch(() => ({ items: [] }))
        : Promise.resolve({ items: [] }),
    ];

    Promise.all(calls).then(([lv, tk, usr]) => {
      if (reqId !== reqIdRef.current) return;
      setResults({
        leaves: lv.items || [],
        tickets: tk.items || [],
        users: usr.items || [],
      });
      setLoading(false);
    });
  }, [debounced, canSearchEmployees]);

  const totalHits = results.leaves.length + results.tickets.length + results.users.length;

  const handlePick = (targetTab, searchTerm) => {
    setOpen(false);
    setQuery('');
    onSelectResult?.(targetTab, searchTerm);
  };

  return (
    <div ref={containerRef} className={`relative w-full max-w-[380px] min-w-0 ${className || ''}`}>
      <SearchInput
        value={query}
        onChange={(val) => {
          setQuery(val);
          setOpen(val.trim().length > 0);
        }}
        onFocus={() => query.trim().length > 0 && setOpen(true)}
        placeholder="Quick search request #, PNR, or employee..."
        className="w-full h-[38px]"
      />

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 bg-surface shadow-lg max-h-[420px] overflow-y-auto scrollbar-compact">
          {query.trim().length < 2 ? (
            <div className="p-4 text-[12px] text-ink-muted">
              Type at least 2 characters to search leaves, flight tickets, or employees.
            </div>
          ) : loading ? (
            <div className="p-4 flex flex-col gap-2.5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : totalHits === 0 ? (
            <div className="p-4 text-[14px] text-ink-muted text-center">
              No results for &quot;{debounced}&quot;.
            </div>
          ) : (
            <div className="flex flex-col py-1">
              {results.leaves.length > 0 && (
                <div>
                  <div className="px-3.5 py-1.5 bg-canvas text-[12px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
                    <Icon as={CalendarDays} size={13} className="text-sky" />
                    <span>Leave Requests</span>
                  </div>
                  {results.leaves.map((lv) => (
                    <button
                      key={lv.id}
                      type="button"
                      onClick={() => handlePick('leaves', lv.request_number)}
                      className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-sky-tint cursor-pointer"
                    >
                      <div className="min-w-0">
                        <Text as="div" size="md" weight="bold" tone="primary" className="truncate">
                          {lv.request_number} — {lv.employee_name}
                        </Text>
                        <Text as="div" size="sm" tone="muted">
                          {lv.start_date} -&gt; {lv.end_date}
                        </Text>
                      </div>
                      <Badge variant={getStatusBadgeVariant(lv.status)}>{lv.status}</Badge>
                    </button>
                  ))}
                </div>
              )}

              {results.tickets.length > 0 && (
                <div>
                  <div className="px-3.5 py-1.5 bg-canvas text-[12px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
                    <Icon as={Plane} size={13} className="text-brand" />
                    <span>Flight Tickets</span>
                  </div>
                  {results.tickets.map((tk) => (
                    <button
                      key={tk.id}
                      type="button"
                      onClick={() => handlePick('tickets', tk.booking_code || tk.request_number || debounced)}
                      className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-sky-tint cursor-pointer"
                    >
                      <div className="min-w-0">
                        <Text as="div" size="md" weight="bold" tone="primary" className="truncate">
                          {tk.request_number} ({tk.leg_type}) {tk.booking_code ? `• ${tk.booking_code}` : ''}
                        </Text>
                        <Text as="div" size="sm" tone="muted">
                          {tk.employee_name} &bull; {tk.origin_label} -&gt; {tk.destination_label}
                        </Text>
                      </div>
                      <Badge variant={getStatusBadgeVariant(tk.ticket_status)}>{tk.ticket_status}</Badge>
                    </button>
                  ))}
                </div>
              )}

              {results.users.length > 0 && (
                <div>
                  <div className="px-3.5 py-1.5 bg-canvas text-[12px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
                    <Icon as={Users} size={13} className="text-sky" />
                    <span>Employees</span>
                  </div>
                  {results.users.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => handlePick('settings', u.employee_code)}
                      className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-sky-tint cursor-pointer"
                    >
                      <div className="min-w-0">
                        <Text as="div" size="md" weight="bold" tone="primary" className="truncate">
                          {u.full_name} ({u.employee_code})
                        </Text>
                        <Text as="div" size="sm" tone="muted">
                          {u.site_name || '-'} &bull; {u.homebase_location_label || 'No POH'}
                        </Text>
                      </div>
                      <Badge variant={u.is_active ? 'sky' : 'muted'}>
                        {u.is_active ? 'Active' : 'Inactive'}
                      </Badge>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
