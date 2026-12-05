import { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Check, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  Badge,
  Button,
  DateInput,
  Heading,
  Icon,
  NumberInput,
  Surface,
  Text,
  Textarea,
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
import { useDebounce } from '../hooks/useDebounce';
import { usePaginatedQuery } from '../hooks/usePaginatedQuery';
import { getStatusBadgeVariant } from '../utils/format';

function calcInclusiveDays(startStr, endStr) {
  if (!startStr || !endStr) return null;
  const s = new Date(`${startStr}T00:00:00`);
  const e = new Date(`${endStr}T00:00:00`);
  const diff = Math.round((e - s) / 86400000);
  return diff >= 0 ? diff + 1 : null;
}

function addDays(dateStr, days) {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function LeavesPage() {
  const { user, hasPermission } = useAuth();
  const [scope, setScope] = useState('all');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  const [showCreate, setShowCreate] = useState(false);
  const [selectedLeave, setSelectedLeave] = useState(null);
  const [actionNote, setActionNote] = useState('');
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [submitting, setSubmitting] = useState(false);

  // Extend Leave state
  const [showExtend, setShowExtend] = useState(false);
  const [extendForm, setExtendForm] = useState({
    new_end_date: '',
    new_return_date: '',
    extra_days: '1',
    reason: '',
  });

  // Dynamic master options
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [locations, setLocations] = useState([]);
  const [users, setUsers] = useState([]);

  // Create form state
  const [form, setForm] = useState({
    leave_type_id: '',
    poh_location_id: user?.homebase_location_id || '',
    start_date: '',
    end_date: '',
    return_to_site_date: '',
    total_days: '0',
    reason: '',
    origin_location_id: '',
    destination_location_id: '',
    handover_items: [{ task_title: '', description: '', priority: 'NORMAL', handover_to_user_id: '' }],
  });

  useEffect(() => {
    Promise.all([
      apiRequest('/masters/leave-types', { params: { page_size: 100 } }),
      apiRequest('/masters/locations', { params: { page_size: 100 } }),
      apiRequest('/users', { params: { page_size: 100 } }),
    ])
      .then(([lt, loc, usr]) => {
        setLeaveTypes((lt.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })));
        setLocations((loc.items || []).map((i) => ({ value: i.id, label: `${i.code} — ${i.city}`, description: i.name })));
        setUsers((usr.items || []).map((u) => ({ value: u.id, label: u.full_name, description: u.employee_code })));
      })
      .catch(() => {});
  }, []);

  // Mutually exclude selected origin/destination airport so user can never select the same airport
  const originOptions = useMemo(
    () => locations.filter((l) => l.value !== form.destination_location_id),
    [locations, form.destination_location_id]
  );
  const destinationOptions = useMemo(
    () => locations.filter((l) => l.value !== form.origin_location_id),
    [locations, form.origin_location_id]
  );

  const handleDateRangeChange = (field, value) => {
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      const days = calcInclusiveDays(next.start_date, next.end_date);
      if (days !== null) {
        next.total_days = String(days);
      }
      if (field === 'end_date' && value) {
        if (!next.return_to_site_date || next.return_to_site_date < value) {
          next.return_to_site_date = addDays(value, 1);
        }
      }
      return next;
    });
  };

  const queryParams = useMemo(
    () => ({
      scope,
      status: statusFilter || undefined,
      search: debouncedSearch || undefined,
    }),
    [scope, statusFilter, debouncedSearch]
  );

  const leavesQuery = usePaginatedQuery('/leaves', { params: queryParams, pageSize: 8 });

  const handleCreateLeave = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFeedback({ type: '', text: '' });

    if (!form.leave_type_id) {
      setFeedback({ type: 'error', text: 'Please select a Leave Type.' });
      return;
    }
    if (!form.start_date || !form.end_date) {
      setFeedback({ type: 'error', text: 'Start date and end date are required.' });
      return;
    }
    if (form.end_date < form.start_date) {
      setFeedback({ type: 'error', text: 'End date cannot be earlier than start date.' });
      return;
    }
    if (form.return_to_site_date && form.return_to_site_date < form.end_date) {
      setFeedback({ type: 'error', text: 'Return to site date cannot be before end date.' });
      return;
    }
    if (form.origin_location_id && form.origin_location_id === form.destination_location_id) {
      setFeedback({ type: 'error', text: 'Bandara asal dan tujuan tidak boleh sama.' });
      return;
    }

    setSubmitting(true);
    try {
      const validHandovers = form.handover_items.filter(
        (h) => h.task_title.trim() && h.handover_to_user_id
      );
      const tickets = [];
      if (form.origin_location_id && form.destination_location_id && form.start_date) {
        tickets.push({
          leg_type: 'OUTBOUND',
          origin_location_id: form.origin_location_id,
          destination_location_id: form.destination_location_id,
          requested_date: form.start_date,
        });
        tickets.push({
          leg_type: 'RETURN',
          origin_location_id: form.destination_location_id,
          destination_location_id: form.origin_location_id,
          requested_date: form.return_to_site_date || form.end_date,
        });
      }
      await apiRequest('/leaves', {
        method: 'POST',
        body: {
          leave_type_id: form.leave_type_id,
          poh_location_id: form.poh_location_id || null,
          start_date: form.start_date,
          end_date: form.end_date,
          return_to_site_date: form.return_to_site_date || form.end_date,
          total_days: Math.max(1, Number(form.total_days || 1)),
          reason: form.reason,
          handover_items: validHandovers,
          flight_tickets: tickets,
        },
      });
      setShowCreate(false);
      setFeedback({ type: 'success', text: 'Leave request submitted and dynamic approval route snapshotted.' });
      leavesQuery.refetch();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (action) => {
    if (!selectedLeave || submitting) return;
    setFeedback({ type: '', text: '' });
    setSubmitting(true);
    try {
      const updated = await apiRequest(`/leaves/${selectedLeave.id}/${action}`, {
        method: 'POST',
        body: { note: actionNote || null },
      });
      setSelectedLeave(updated);
      setActionNote('');
      setFeedback({ type: 'success', text: `Leave ${updated.request_number} updated (${updated.status}).` });
      leavesQuery.refetch();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleExtendDateChange = (newEnd) => {
    const prevEnd = selectedLeave?.end_date;
    const diff = prevEnd && newEnd
      ? Math.round((new Date(`${newEnd}T00:00:00`) - new Date(`${prevEnd}T00:00:00`)) / 86400000)
      : 1;
    setExtendForm((p) => ({
      ...p,
      new_end_date: newEnd,
      new_return_date: newEnd ? addDays(newEnd, 1) : p.new_return_date,
      extra_days: String(Math.max(1, diff || 1)),
    }));
  };

  const handleSubmitExtension = async (e) => {
    e.preventDefault();
    if (!selectedLeave || submitting) return;
    setFeedback({ type: '', text: '' });
    setSubmitting(true);
    try {
      const updated = await apiRequest(`/leaves/${selectedLeave.id}/extensions`, {
        method: 'POST',
        body: {
          new_end_date: extendForm.new_end_date,
          new_return_date: extendForm.new_return_date || extendForm.new_end_date,
          extra_days: Math.max(1, Number(extendForm.extra_days || 1)),
          reason: extendForm.reason,
        },
      });
      setSelectedLeave(updated);
      setShowExtend(false);
      setExtendForm({ new_end_date: '', new_return_date: '', extra_days: '1', reason: '' });
      setFeedback({ type: 'success', text: 'Permohonan extend cuti berhasil diajukan.' });
      leavesQuery.refetch();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecideExtension = async (extId, decision) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const updated = await apiRequest(`/leaves/extensions/${extId}/decide`, {
        method: 'POST',
        body: { decision, review_note: actionNote || null },
      });
      setSelectedLeave(updated);
      setActionNote('');
      setFeedback({ type: 'success', text: `Extend cuti ${decision}.` });
      leavesQuery.refetch();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const columns = [
    {
      key: 'request_number',
      label: 'Request #',
      render: (val, row) => (
        <button
          type="button"
          onClick={() => {
            setSelectedLeave(row);
            setShowExtend(false);
          }}
          className="font-bold text-brand hover:underline cursor-pointer"
        >
          {val}
        </button>
      ),
    },
    { key: 'employee_name', label: 'Employee' },
    { key: 'poh_label', label: 'POH (Daerah Asal)', render: (v) => v || '-' },
    {
      key: 'start_date',
      label: 'Period',
      render: (_, row) => `${row.start_date} -> ${row.end_date} (${row.total_days}d)`,
    },
    { key: 'return_to_site_date', label: 'Return to Site' },
    {
      key: 'status',
      label: 'Status',
      render: (val) => <Badge variant={getStatusBadgeVariant(val)}>{val}</Badge>,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Toolbar */}
      <Surface elevation="sm" className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 relative z-20">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { key: 'all', label: 'All Leaves' },
            { key: 'mine', label: 'My Leaves' },
            { key: 'pending_approval', label: 'Pending My Approval' },
          ].map((t) => (
            <Button
              key={t.key}
              variant={scope === t.key ? 'primary' : 'white'}
              size="sm"
              onClick={() => setScope(t.key)}
            >
              {t.label}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search request # or employee..."
            className="w-full sm:w-[240px] h-9"
          />
          <div className="w-[170px]">
            <SelectDropdown
              value={statusFilter}
              onChange={setStatusFilter}
              clearable
              placeholder="All Status"
              options={[
                { value: 'IN_APPROVAL', label: 'In Approval' },
                { value: 'APPROVED', label: 'Approved' },
                { value: 'ON_LEAVE', label: 'On Leave' },
                { value: 'REVISION', label: 'Revision' },
                { value: 'REJECTED', label: 'Rejected' },
                { value: 'RETURNED', label: 'Returned' },
              ]}
            />
          </div>
          {hasPermission('leave:create') && (
            <Button
              variant="sky"
              size="sm"
              leftIcon={<Icon as={showCreate ? X : Plus} size="sm" />}
              onClick={() => setShowCreate((p) => !p)}
            >
              {showCreate ? 'Close Form' : 'New Leave Request'}
            </Button>
          )}
        </div>
      </Surface>

      {feedback.text && (
        <div
          className={`px-4 py-3 text-[14px] font-bold ${
            feedback.type === 'error' ? 'bg-danger-soft text-danger' : 'bg-sky-soft text-brand'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Create Leave Form */}
      {showCreate && (
        <Surface elevation="md" className="p-5 sm:p-6 relative z-20">
          <Heading as="h2" size="lg" className="mb-4">
            Submit Roster Leave Request
          </Heading>
          <form onSubmit={handleCreateLeave} className="flex flex-col gap-5">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <FormField label="Leave Type" required>
                <SelectDropdown
                  options={leaveTypes}
                  value={form.leave_type_id}
                  onChange={(v) => setForm((p) => ({ ...p, leave_type_id: v }))}
                  placeholder="Select type..."
                />
              </FormField>
              <FormField label="Start Date (Pergi)" required>
                <DateInput
                  value={form.start_date}
                  onChange={(e) => handleDateRangeChange('start_date', e.target.value)}
                  required
                />
              </FormField>
              <FormField label="End Date (Pulang)" required>
                <DateInput
                  value={form.end_date}
                  onChange={(e) => handleDateRangeChange('end_date', e.target.value)}
                  required
                />
              </FormField>
              <FormField label="Return to Site Date" required>
                <DateInput
                  value={form.return_to_site_date}
                  onChange={(e) => setForm((p) => ({ ...p, return_to_site_date: e.target.value }))}
                  required
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <FormField label="Total Days" helperText="Otomatis dihitung, tetap bisa diubah manual">
                <NumberInput
                  value={form.total_days}
                  onChange={(str) => setForm((p) => ({ ...p, total_days: str }))}
                  min={0}
                  suffix="days"
                />
              </FormField>
              <FormField label="POH (Daerah Asal)">
                <SearchableSelect
                  options={locations}
                  value={form.poh_location_id}
                  onChange={(v) => setForm((p) => ({ ...p, poh_location_id: v }))}
                  placeholder="Pilih daerah asal (POH)..."
                />
              </FormField>
              <FormField label="Bandara Asal (Site)">
                <SearchableSelect
                  options={originOptions}
                  value={form.origin_location_id}
                  onChange={(v) => setForm((p) => ({ ...p, origin_location_id: v }))}
                  placeholder="Cari bandara asal..."
                />
              </FormField>
              <FormField label="Bandara Tujuan (Homebase)">
                <SearchableSelect
                  options={destinationOptions}
                  value={form.destination_location_id}
                  onChange={(v) => setForm((p) => ({ ...p, destination_location_id: v }))}
                  placeholder="Cari bandara tujuan..."
                />
              </FormField>
            </div>

            {/* Dynamic Job Pending Rows (Unlimited TEXT) */}
            <div className="bg-canvas p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <Text as="span" size="sm" weight="bold" tone="primary" className="uppercase">
                  Job Pending &amp; Penerima (Tanpa Batas Karakter)
                </Text>
                <Button
                  variant="soft"
                  size="sm"
                  leftIcon={<Icon as={Plus} size="sm" />}
                  onClick={() =>
                    setForm((p) => ({
                      ...p,
                      handover_items: [
                        ...p.handover_items,
                        { task_title: '', description: '', priority: 'NORMAL', handover_to_user_id: '' },
                      ],
                    }))
                  }
                >
                  Add Job Pending
                </Button>
              </div>

              {form.handover_items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start bg-surface p-3 shadow-xs">
                  <div className="md:col-span-6">
                    <FormField label="Uraian Job Pending">
                      <Textarea
                        rows={2}
                        value={item.task_title}
                        onChange={(e) => {
                          const next = [...form.handover_items];
                          next[idx].task_title = e.target.value;
                          setForm((p) => ({ ...p, handover_items: next }));
                        }}
                        placeholder="Tuliskan detail pekerjaan pending tanpa batasan panjang..."
                      />
                    </FormField>
                  </div>
                  <div className="md:col-span-5">
                    <FormField label="Penerima Job Pending">
                      <SearchableSelect
                        options={users}
                        value={item.handover_to_user_id}
                        onChange={(v) => {
                          const next = [...form.handover_items];
                          next[idx].handover_to_user_id = v;
                          setForm((p) => ({ ...p, handover_items: next }));
                        }}
                        placeholder="Pilih rekan penerima..."
                      />
                    </FormField>
                  </div>
                  <div className="md:col-span-1 flex justify-end pt-6">
                    <Button
                      variant="white"
                      size="icon"
                      disabled={form.handover_items.length === 1}
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          handover_items: p.handover_items.filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label="Remove job row"
                    >
                      <Icon as={Trash2} size="sm" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <FormField label="Keterangan / Alasan Cuti (Tanpa Batas Karakter)">
              <Textarea
                rows={3}
                value={form.reason}
                onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))}
                placeholder="Tuliskan keterangan lengkap cuti roster..."
              />
            </FormField>

            <div className="flex justify-end gap-3">
              <Button variant="white" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={submitting}>
                {submitting ? 'Submitting...' : 'Submit Request'}
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {/* Main Split: Paginated Table + Selected Detail, Approval Timeline & Extend Cuti */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 relative z-10">
        <DataTable
          className="xl:col-span-2"
          title="Leave Requests"
          columns={columns}
          data={leavesQuery.items}
          emptyText={leavesQuery.loading ? 'Loading leave requests...' : 'No leave requests found.'}
          footer={
            <Pagination
              currentPage={leavesQuery.page}
              totalPages={leavesQuery.totalPages}
              summaryText={`Showing ${leavesQuery.items.length} of ${leavesQuery.total} requests`}
              onPageChange={leavesQuery.setPage}
            />
          }
        />

        {/* Detail, Dynamic Approval Chain & Extend Cuti */}
        <Surface elevation="sm" className="p-5 sm:p-6 flex flex-col gap-4 min-w-0">
          {!selectedLeave ? (
            <div className="py-12 text-center">
              <Text size="md" tone="muted">
                Click any Request # to inspect approval steps, pending jobs, POH, or request a leave extension.
              </Text>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <Heading as="h3" size="lg">
                    {selectedLeave.request_number}
                  </Heading>
                  <Text size="sm" tone="muted">
                    {selectedLeave.employee_name} &bull; POH: {selectedLeave.poh_label || '-'}
                  </Text>
                </div>
                <Badge variant={getStatusBadgeVariant(selectedLeave.status)}>
                  {selectedLeave.status}
                </Badge>
              </div>

              {/* Dynamic Approval Steps Timeline */}
              {(selectedLeave.approval_steps || []).length > 0 && (
                <div className="flex flex-col gap-2">
                  <Text as="div" size="sm" weight="bold" tone="secondary" className="uppercase">
                    Dynamic Approval Chain
                  </Text>
                  {selectedLeave.approval_steps.map((st) => (
                    <div key={st.id} className="bg-canvas p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <Text as="div" size="md" weight="bold" tone="primary">
                          Step {st.step_order}: {st.role_name || 'Approver'}
                        </Text>
                        <Text as="div" size="sm" tone="muted">
                          {st.assigned_approver_name || 'Role Pool'}
                          {st.note ? ` — "${st.note}"` : ''}
                        </Text>
                      </div>
                      <Badge variant={getStatusBadgeVariant(st.status)}>{st.status}</Badge>
                    </div>
                  ))}
                </div>
              )}

              {/* Job Pending */}
              {(selectedLeave.handover_items || []).length > 0 && (
                <div className="flex flex-col gap-2">
                  <Text as="div" size="sm" weight="bold" tone="secondary" className="uppercase">
                    Job Pending
                  </Text>
                  {selectedLeave.handover_items.map((h) => (
                    <div key={h.id} className="bg-sky-tint p-3 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Text as="div" size="md" weight="bold" tone="primary" className="whitespace-pre-wrap break-words">
                          {h.task_title}
                        </Text>
                        <Text as="div" size="sm" tone="muted">
                          Penerima: {h.handover_to_name}
                        </Text>
                      </div>
                      <Badge variant={getStatusBadgeVariant(h.handover_status)}>{h.handover_status}</Badge>
                    </div>
                  ))}
                </div>
              )}

              {/* Approval Controls */}
              {selectedLeave.status === 'IN_APPROVAL' && hasPermission('leave:approve') && (
                <div className="pt-2 flex flex-col gap-3">
                  <FormField label="Approval Note">
                    <TextInput
                      value={actionNote}
                      onChange={(e) => setActionNote(e.target.value)}
                      placeholder="Optional remarks..."
                    />
                  </FormField>
                  <div className="grid grid-cols-3 gap-2">
                    <Button variant="primary" size="sm" disabled={submitting} leftIcon={<Icon as={Check} size="sm" />} onClick={() => handleDecision('approve')}>
                      Approve
                    </Button>
                    <Button variant="soft" size="sm" disabled={submitting} leftIcon={<Icon as={RotateCcw} size="sm" />} onClick={() => handleDecision('revision')}>
                      Revise
                    </Button>
                    <Button variant="danger" size="sm" disabled={submitting} leftIcon={<Icon as={X} size="sm" />} onClick={() => handleDecision('reject')}>
                      Reject
                    </Button>
                  </div>
                </div>
              )}

              {/* Extend Cuti Section (for APPROVED / ON_LEAVE) */}
              {(selectedLeave.status === 'APPROVED' || selectedLeave.status === 'ON_LEAVE') && (
                <div className="pt-2 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <Text as="span" size="sm" weight="bold" tone="secondary" className="uppercase">
                      Extend Cuti
                    </Text>
                    <Button
                      variant="soft"
                      size="sm"
                      leftIcon={<Icon as={CalendarPlus} size="sm" />}
                      onClick={() => setShowExtend((p) => !p)}
                    >
                      {showExtend ? 'Batal' : 'Ajukan Extend'}
                    </Button>
                  </div>

                  {showExtend && (
                    <form onSubmit={handleSubmitExtension} className="bg-canvas p-3.5 flex flex-col gap-3">
                      <FormField label="Tanggal Selesai Baru" required>
                        <DateInput
                          value={extendForm.new_end_date}
                          onChange={(e) => handleExtendDateChange(e.target.value)}
                          required
                        />
                      </FormField>
                      <FormField label="Tanggal Kembali ke Site Baru" required>
                        <DateInput
                          value={extendForm.new_return_date}
                          onChange={(e) => setExtendForm((p) => ({ ...p, new_return_date: e.target.value }))}
                          required
                        />
                      </FormField>
                      <FormField label="Tambahan Hari">
                        <NumberInput
                          value={extendForm.extra_days}
                          onChange={(str) => setExtendForm((p) => ({ ...p, extra_days: str }))}
                          min={1}
                          suffix="days"
                        />
                      </FormField>
                      <FormField label="Keterangan Extend (Tanpa Batas)" required>
                        <Textarea
                          rows={2}
                          value={extendForm.reason}
                          onChange={(e) => setExtendForm((p) => ({ ...p, reason: e.target.value }))}
                          placeholder="Alasan perpanjangan cuti..."
                          required
                        />
                      </FormField>
                      <Button type="submit" variant="primary" size="sm" disabled={submitting}>
                        Kirim Permohonan Extend
                      </Button>
                    </form>
                  )}

                  {(selectedLeave.extensions || []).map((ext) => (
                    <div key={ext.id} className="bg-sky-tint p-3 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <Text as="span" size="sm" weight="bold" tone="primary">
                          +{ext.extra_days} Hari (Kembali: {ext.new_return_date})
                        </Text>
                        <Badge variant={getStatusBadgeVariant(ext.status)}>{ext.status}</Badge>
                      </div>
                      <Text size="sm" tone="secondary" className="whitespace-pre-wrap break-words">
                        {ext.reason}
                      </Text>
                      {ext.status === 'PENDING' && hasPermission('leave:approve') && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <Button variant="primary" size="sm" disabled={submitting} onClick={() => handleDecideExtension(ext.id, 'APPROVED')}>
                            Approve Extend
                          </Button>
                          <Button variant="danger" size="sm" disabled={submitting} onClick={() => handleDecideExtension(ext.id, 'REJECTED')}>
                            Reject
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </Surface>
      </div>
    </div>
  );
}
