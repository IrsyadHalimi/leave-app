import { useEffect, useMemo, useState } from 'react';
import { Check, Plane, Save } from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  Badge,
  Button,
  Heading,
  Icon,
  NumberInput,
  Surface,
  Text,
  TextInput,
} from '../components/atoms';
import {
  FormField,
  Pagination,
  SearchableSelect,
  SearchInput,
  SelectDropdown,
} from '../components/molecules';
import { DataTable } from '../components/organisms';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmContext';
import { useDebounce } from '../hooks/useDebounce';
import { usePaginatedQuery } from '../hooks/usePaginatedQuery';
import { usePersistedState } from '../hooks/usePersistedState';
import { formatCurrency, getStatusBadgeVariant } from '../utils/format';

export function TicketsReturnsPage({ initialSearch = '', searchNonce = 0 }) {
  const { hasPermission } = useAuth();
  const confirm = useConfirm();
  const [tab, setTab] = usePersistedState('tickets_subtab', 'tickets'); // 'tickets' | 'returns'
  const [search, setSearch] = usePersistedState('tickets_search', initialSearch);
  const [ticketStatus, setTicketStatus] = usePersistedState('tickets_status', '');
  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    if (searchNonce && initialSearch) {
      setTab('tickets');
      setSearch(initialSearch);
    }
  }, [initialSearch, searchNonce]);

  const [airlines, setAirlines] = useState([]);
  const [editingTicket, setEditingTicket] = useState(null);
  const [ticketForm, setTicketForm] = useState({
    airline_id: '',
    flight_number: '',
    booking_code: '',
    ticket_price: '0',
    ticket_status: 'BOOKED',
  });
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    apiRequest('/masters/airlines', { params: { page_size: 100 } })
      .then((res) =>
        setAirlines((res.items || []).map((a) => ({ value: a.id, label: a.name, description: a.code })))
      )
      .catch(() => {});
  }, []);

  const ticketParams = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      ticket_status: ticketStatus || undefined,
    }),
    [debouncedSearch, ticketStatus]
  );

  const ticketsQuery = usePaginatedQuery('/tickets', {
    params: ticketParams,
    pageSize: 8,
    enabled: tab === 'tickets',
  });

  const returnsQuery = usePaginatedQuery('/returns', {
    pageSize: 8,
    enabled: tab === 'returns',
  });

  const openEditTicket = (row) => {
    setEditingTicket(row);
    setTicketForm({
      airline_id: row.airline_id || '',
      flight_number: row.flight_number || '',
      booking_code: row.booking_code || '',
      ticket_price: String(Number(row.ticket_price || 0)),
      ticket_status: row.ticket_status || 'REQUESTED',
    });
  };

  const handleSaveTicket = async (e) => {
    e.preventDefault();
    if (!editingTicket) return;
    const ok = await confirm({
      title: 'Save Ticket Update?',
      message: `Save changes for ${editingTicket.request_number} (${editingTicket.leg_type}) with status ${ticketForm.ticket_status}?`,
      confirmLabel: 'Save Ticket',
      variant: 'primary',
    });
    if (!ok) return;
    setFeedback('');
    try {
      await apiRequest(`/tickets/${editingTicket.id}`, {
        method: 'PUT',
        body: {
          airline_id: ticketForm.airline_id || null,
          flight_number: ticketForm.flight_number || null,
          booking_code: ticketForm.booking_code || null,
          ticket_price: Number(ticketForm.ticket_price || 0),
          ticket_status: ticketForm.ticket_status,
        },
      });
      setFeedback(`Ticket ${editingTicket.request_number} (${editingTicket.leg_type}) updated.`);
      setEditingTicket(null);
      ticketsQuery.refetch();
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleConfirmReturn = async (leaveId, confirmationStatus) => {
    const ok = await confirm({
      title: 'Update Return Status?',
      message: `Confirm updating this employee's return status to ${confirmationStatus.replace(/_/g, ' ')}?`,
      confirmLabel: 'Yes, Update',
      variant: confirmationStatus === 'RESCHEDULE_FLIGHT' ? 'sky' : 'primary',
    });
    if (!ok) return;
    setFeedback('');
    try {
      await apiRequest(`/leaves/${leaveId}/return-confirm`, {
        method: 'POST',
        body: { confirmation_status: confirmationStatus },
      });
      setFeedback(`Return status updated to ${confirmationStatus}.`);
      returnsQuery.refetch();
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const ticketColumns = [
    { key: 'request_number', label: 'Request #' },
    { key: 'employee_name', label: 'Employee' },
    {
      key: 'leg_type',
      label: 'Leg',
      render: (val) => <Badge variant={val === 'OUTBOUND' ? 'sky' : 'blue'}>{val}</Badge>,
    },
    {
      key: 'origin_label',
      label: 'Route',
      render: (_, r) => `${r.origin_label || '-'} -> ${r.destination_label || '-'}`,
    },
    { key: 'requested_date', label: 'Flight Date' },
    { key: 'airline_name', label: 'Airline', render: (v) => v || '-' },
    { key: 'booking_code', label: 'PNR', render: (v) => v || '-' },
    {
      key: 'ticket_price',
      label: 'Price',
      render: (v, r) => <span className="font-bold">{formatCurrency(v, r.currency)}</span>,
    },
    {
      key: 'ticket_status',
      label: 'Status',
      render: (v) => <Badge variant={getStatusBadgeVariant(v)}>{v}</Badge>,
    },
    ...(hasPermission('ticket:manage')
      ? [
          {
            key: 'actions',
            label: 'Action',
            render: (_, row) => (
              <Button variant="soft" size="sm" onClick={() => openEditTicket(row)}>
                Edit
              </Button>
            ),
          },
        ]
      : []),
  ];

  const returnColumns = [
    { key: 'request_number', label: 'Request #' },
    { key: 'employee_name', label: 'Employee' },
    { key: 'site_name', label: 'Site' },
    { key: 'expected_return_date', label: 'Expected Return' },
    {
      key: 'confirmation_status',
      label: 'Confirmation',
      render: (v) => <Badge variant={getStatusBadgeVariant(v)}>{v}</Badge>,
    },
    {
      key: 'confirm_action',
      label: 'Actions',
      render: (_, row) => (
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Icon as={Check} size="sm" />}
            onClick={() => handleConfirmReturn(row.leave_request_id, 'CONFIRMED_ON_TIME')}
          >
            Confirm On-Time
          </Button>
          <Button
            variant="soft"
            size="sm"
            onClick={() => handleConfirmReturn(row.leave_request_id, 'RESCHEDULE_FLIGHT')}
          >
            Reschedule
          </Button>
          {hasPermission('ticket:manage') && (
            <Button
              variant="white"
              size="sm"
              onClick={() => handleConfirmReturn(row.leave_request_id, 'ARRIVED_AT_SITE')}
            >
              Arrived
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <Surface elevation="sm" className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 relative z-20">
        <div className="flex items-center gap-2">
          <Button
            variant={tab === 'tickets' ? 'primary' : 'white'}
            size="sm"
            leftIcon={<Icon as={Plane} size="sm" />}
            onClick={() => setTab('tickets')}
          >
            Flight Tickets
          </Button>
          <Button
            variant={tab === 'returns' ? 'primary' : 'white'}
            size="sm"
            onClick={() => setTab('returns')}
          >
            Return Confirmations
          </Button>
        </div>

        {tab === 'tickets' && (
          <div className="flex flex-wrap items-center gap-3">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search employee or PNR..."
              className="w-full sm:w-[220px] h-9"
            />
            <div className="w-[160px]">
              <SelectDropdown
                value={ticketStatus}
                onChange={setTicketStatus}
                clearable
                placeholder="All Status"
                options={[
                  { value: 'REQUESTED', label: 'Requested' },
                  { value: 'QUOTED', label: 'Quoted' },
                  { value: 'BOOKED', label: 'Booked' },
                  { value: 'ISSUED', label: 'Issued' },
                ]}
              />
            </div>
          </div>
        )}
      </Surface>

      {feedback && (
        <div className="bg-sky-soft text-brand px-4 py-3 text-[14px] font-bold">
          {feedback}
        </div>
      )}

      {/* Inline Ticket Edit Panel */}
      {editingTicket && (
        <Surface elevation="md" className="p-5 sm:p-6 relative z-20">
          <Heading as="h2" size="lg" className="mb-4">
            Update Ticket — {editingTicket.request_number} ({editingTicket.leg_type})
          </Heading>
          <form onSubmit={handleSaveTicket} className="grid grid-cols-1 md:grid-cols-5 gap-4 items-end">
            <FormField label="Airline">
              <SearchableSelect
                options={airlines}
                value={ticketForm.airline_id}
                onChange={(v) => setTicketForm((p) => ({ ...p, airline_id: v }))}
                placeholder="Select airline..."
              />
            </FormField>
            <FormField label="Flight Number">
              <TextInput
                value={ticketForm.flight_number}
                onChange={(e) => setTicketForm((p) => ({ ...p, flight_number: e.target.value }))}
                placeholder="GA-563"
              />
            </FormField>
            <FormField label="Booking Code (PNR)">
              <TextInput
                value={ticketForm.booking_code}
                onChange={(e) => setTicketForm((p) => ({ ...p, booking_code: e.target.value }))}
                placeholder="XK92LP"
              />
            </FormField>
            <FormField label="Ticket Price">
              <NumberInput
                prefix="Rp"
                value={ticketForm.ticket_price}
                onChange={(str) => setTicketForm((p) => ({ ...p, ticket_price: str }))}
                min={0}
              />
            </FormField>
            <FormField label="Status">
              <SelectDropdown
                value={ticketForm.ticket_status}
                onChange={(v) => setTicketForm((p) => ({ ...p, ticket_status: v }))}
                options={[
                  { value: 'REQUESTED', label: 'Requested' },
                  { value: 'QUOTED', label: 'Quoted' },
                  { value: 'BOOKED', label: 'Booked' },
                  { value: 'ISSUED', label: 'Issued' },
                  { value: 'RESCHEDULED', label: 'Rescheduled' },
                  { value: 'CANCELLED', label: 'Cancelled' },
                ]}
              />
            </FormField>

            <div className="md:col-span-5 flex justify-end gap-2">
              <Button variant="white" onClick={() => setEditingTicket(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" leftIcon={<Icon as={Save} size="sm" />}>
                Save Ticket
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {tab === 'tickets' ? (
        <DataTable
          title="Flight Ticket Queue"
          columns={ticketColumns}
          data={ticketsQuery.items}
          loading={ticketsQuery.loading}
          emptyText="No flight tickets found."
          footer={
            <Pagination
              currentPage={ticketsQuery.page}
              totalPages={ticketsQuery.totalPages}
              summaryText={`Showing ${ticketsQuery.items.length} of ${ticketsQuery.total} tickets`}
              onPageChange={ticketsQuery.setPage}
            />
          }
        />
      ) : (
        <DataTable
          title="Upcoming Return Confirmations"
          columns={returnColumns}
          data={returnsQuery.items}
          loading={returnsQuery.loading}
          emptyText="No upcoming returns."
          footer={
            <Pagination
              currentPage={returnsQuery.page}
              totalPages={returnsQuery.totalPages}
              summaryText={`Showing ${returnsQuery.items.length} of ${returnsQuery.total} returns`}
              onPageChange={returnsQuery.setPage}
            />
          }
        />
      )}
    </div>
  );
}
