import { useEffect, useMemo, useState } from 'react';
import { KeyRound, Pencil, Plus, Save, UserCheck, UserX, X } from 'lucide-react';
import { apiRequest } from '../../api/client';
import {
  Badge,
  Button,
  Heading,
  Icon,
  Surface,
  Switch,
  Text,
  TextInput,
} from '../atoms';
import {
  FormField,
  Pagination,
  SearchableSelect,
  SearchInput,
  SelectDropdown,
} from '../molecules';
import { DataTable } from './AdminOrganisms';
import { useConfirm } from '../../context/ConfirmContext';
import { useDebounce } from '../../hooks/useDebounce';
import { usePaginatedQuery } from '../../hooks/usePaginatedQuery';
import { usePersistedState } from '../../hooks/usePersistedState';

const EMPTY_FORM = {
  employee_code: '',
  full_name: '',
  email: '',
  phone: '',
  password: '',
  site_id: '',
  department_id: '',
  job_level_id: '',
  roster_pattern_id: '',
  homebase_location_id: '',
  role_ids: [],
  is_active: true,
};

/**
 * EmployeesManagerOrganism
 * Full Master Data Employee CRUD: create, edit profile, assign POH/site/dept/roster,
 * assign dynamic roles, activate/deactivate, with pagination & confirmation popups.
 */
export function EmployeesManagerOrganism({ onUsersChanged }) {
  const confirm = useConfirm();
  const [search, setSearch] = usePersistedState('emp_search', '');
  const [siteFilter, setSiteFilter] = usePersistedState('emp_site', '');
  const [deptFilter, setDeptFilter] = usePersistedState('emp_dept', '');
  const debouncedSearch = useDebounce(search, 300);

  const [showForm, setShowForm] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Quick Change Password Panel
  const [passwordTarget, setPasswordTarget] = useState(null);
  const [passwordForm, setPasswordForm] = useState({ password: '', confirm_password: '' });
  const [savingPassword, setSavingPassword] = useState(false);

  // Dynamic master options
  const [masters, setMasters] = useState({
    sites: [],
    departments: [],
    jobLevels: [],
    rosters: [],
    locations: [],
    roles: [],
  });

  useEffect(() => {
    Promise.all([
      apiRequest('/masters/sites', { params: { page_size: 100 } }),
      apiRequest('/masters/departments', { params: { page_size: 100 } }),
      apiRequest('/masters/job-levels', { params: { page_size: 100 } }),
      apiRequest('/masters/roster-patterns', { params: { page_size: 100 } }),
      apiRequest('/masters/locations', { params: { page_size: 100 } }),
      apiRequest('/roles', { params: { page_size: 100 } }),
    ])
      .then(([s, d, jl, rp, loc, rl]) => {
        setMasters({
          sites: (s.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })),
          departments: (d.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })),
          jobLevels: (jl.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })),
          rosters: (rp.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })),
          locations: (loc.items || []).map((i) => ({ value: i.id, label: `${i.code} — ${i.city}`, description: i.name })),
          roles: (rl.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })),
        });
      })
      .catch(() => {});
  }, []);

  const queryParams = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      site_id: siteFilter || undefined,
      department_id: deptFilter || undefined,
    }),
    [debouncedSearch, siteFilter, deptFilter]
  );

  const usersQuery = usePaginatedQuery('/users', { params: queryParams, pageSize: 8 });

  const openCreate = () => {
    setPasswordTarget(null);
    setEditingUser(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
    setFeedback({ type: '', text: '' });
  };

  const openEdit = (row) => {
    setPasswordTarget(null);
    setEditingUser(row);
    setForm({
      employee_code: row.employee_code || '',
      full_name: row.full_name || '',
      email: row.email || '',
      phone: row.phone || '',
      password: '',
      site_id: row.site_id || '',
      department_id: row.department_id || '',
      job_level_id: row.job_level_id || '',
      roster_pattern_id: row.roster_pattern_id || '',
      homebase_location_id: row.homebase_location_id || '',
      role_ids: (row.roles || []).map((r) => r.id),
      is_active: row.is_active,
    });
    setShowForm(true);
    setFeedback({ type: '', text: '' });
  };

  const openChangePassword = (row) => {
    setShowForm(false);
    setEditingUser(null);
    setPasswordTarget(row);
    setPasswordForm({ password: '', confirm_password: '' });
    setFeedback({ type: '', text: '' });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFeedback({ type: '', text: '' });

    const isEdit = Boolean(editingUser);
    const trimmedPassword = form.password.trim();
    if (!isEdit && trimmedPassword.length < 6) {
      setFeedback({ type: 'error', text: 'Password must be at least 6 characters.' });
      return;
    }
    if (isEdit && trimmedPassword && trimmedPassword.length < 6) {
      setFeedback({ type: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }

    const ok = await confirm({
      title: isEdit ? 'Save Employee Changes?' : 'Create New Employee?',
      message: isEdit
        ? `Update employee profile${trimmedPassword ? ', password,' : ''} and roles for ${form.full_name} (${form.employee_code})?`
        : `Add new employee ${form.full_name} (${form.employee_code})?`,
      confirmLabel: isEdit ? 'Save Changes' : 'Create Employee',
      variant: 'primary',
    });
    if (!ok) return;

    setSubmitting(true);
    try {
      if (isEdit) {
        const updateBody = {
          employee_code: form.employee_code.trim(),
          full_name: form.full_name.trim(),
          email: form.email.trim(),
          phone: form.phone.trim() || null,
          site_id: form.site_id || null,
          department_id: form.department_id || null,
          job_level_id: form.job_level_id || null,
          roster_pattern_id: form.roster_pattern_id || null,
          homebase_location_id: form.homebase_location_id || null,
          is_active: form.is_active,
        };
        if (trimmedPassword) {
          updateBody.password = trimmedPassword;
        }
        await apiRequest(`/users/${editingUser.id}`, {
          method: 'PUT',
          body: updateBody,
        });
        await apiRequest(`/users/${editingUser.id}/roles`, {
          method: 'PUT',
          body: {
            roles: form.role_ids.map((rid) => ({
              role_id: rid,
              scope_site_id: form.site_id || null,
              scope_department_id: form.department_id || null,
            })),
          },
        });
        setFeedback({
          type: 'success',
          text: `Employee ${form.full_name} updated${trimmedPassword ? ' (password changed)' : ''}.`,
        });
      } else {
        await apiRequest('/users', {
          method: 'POST',
          body: {
            employee_code: form.employee_code.trim(),
            full_name: form.full_name.trim(),
            email: form.email.trim(),
            phone: form.phone.trim() || null,
            password: trimmedPassword,
            site_id: form.site_id || null,
            department_id: form.department_id || null,
            job_level_id: form.job_level_id || null,
            roster_pattern_id: form.roster_pattern_id || null,
            homebase_location_id: form.homebase_location_id || null,
            role_ids: form.role_ids,
          },
        });
        setFeedback({ type: 'success', text: `Employee ${form.full_name} created.` });
      }
      setShowForm(false);
      setEditingUser(null);
      usersQuery.refetch();
      onUsersChanged?.();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleChangePasswordSubmit = async (e) => {
    e.preventDefault();
    if (!passwordTarget || savingPassword) return;
    setFeedback({ type: '', text: '' });

    const pwd = passwordForm.password.trim();
    const confirmPwd = passwordForm.confirm_password.trim();
    if (pwd.length < 6) {
      setFeedback({ type: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (pwd !== confirmPwd) {
      setFeedback({ type: 'error', text: 'Password confirmation does not match.' });
      return;
    }

    const ok = await confirm({
      title: `Change Password for ${passwordTarget.full_name}?`,
      message: `Set a new password for ${passwordTarget.email}? Existing sessions for this employee will be signed out.`,
      confirmLabel: 'Change Password',
      variant: 'primary',
    });
    if (!ok) return;

    setSavingPassword(true);
    try {
      await apiRequest(`/users/${passwordTarget.id}`, {
        method: 'PUT',
        body: { password: pwd },
      });
      setFeedback({ type: 'success', text: `Password updated for ${passwordTarget.full_name}.` });
      setPasswordTarget(null);
      setPasswordForm({ password: '', confirm_password: '' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to update password' });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleToggleActive = async (row) => {
    const nextActive = !row.is_active;
    const ok = await confirm({
      title: nextActive ? 'Activate Employee?' : 'Deactivate Employee?',
      message: `${nextActive ? 'Enable' : 'Disable'} account access for ${row.full_name} (${row.employee_code})?`,
      confirmLabel: nextActive ? 'Activate' : 'Deactivate',
      variant: nextActive ? 'primary' : 'danger',
    });
    if (!ok) return;
    try {
      await apiRequest(`/users/${row.id}`, {
        method: 'PUT',
        body: { is_active: nextActive },
      });
      setFeedback({
        type: 'success',
        text: `Employee ${row.full_name} is now ${nextActive ? 'Active' : 'Inactive'}.`,
      });
      usersQuery.refetch();
      onUsersChanged?.();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const columns = [
    {
      key: 'employee_code',
      label: 'Code',
      render: (val) => <span className="font-bold text-ink">{val}</span>,
    },
    {
      key: 'full_name',
      label: 'Employee',
      render: (val, row) => (
        <div className="flex flex-col">
          <span className="font-bold text-ink">{val}</span>
          <span className="text-[12px] text-ink-muted">{row.email}</span>
        </div>
      ),
    },
    {
      key: 'site_name',
      label: 'Site / Dept',
      render: (_, row) => (
        <div className="flex flex-col">
          <span>{row.site_name || '-'}</span>
          <span className="text-[12px] text-ink-muted">{row.department_name || '-'}</span>
        </div>
      ),
    },
    {
      key: 'roster_pattern_name',
      label: 'Level / Roster',
      render: (_, row) => (
        <div className="flex flex-col">
          <span>{row.job_level_name || '-'}</span>
          <span className="text-[12px] text-ink-muted">{row.roster_pattern_name || '-'}</span>
        </div>
      ),
    },
    {
      key: 'homebase_location_label',
      label: 'POH (Homebase)',
      render: (v) => v || '-',
    },
    {
      key: 'roles',
      label: 'Roles',
      render: (roles = []) => (
        <div className="flex flex-wrap gap-1">
          {roles.length === 0 ? (
            <Badge variant="muted">None</Badge>
          ) : (
            roles.map((r) => (
              <Badge key={r.id} variant="sky">
                {r.name}
              </Badge>
            ))
          )}
        </div>
      ),
    },
    {
      key: 'is_active',
      label: 'Status',
      render: (val) => (
        <Badge variant={val ? 'blue' : 'muted'}>{val ? 'Active' : 'Inactive'}</Badge>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (_, row) => (
        <div className="flex items-center gap-1.5">
          <Button
            variant="soft"
            size="sm"
            leftIcon={<Icon as={Pencil} size={14} />}
            onClick={() => openEdit(row)}
          >
            Edit
          </Button>
          <Button
            variant="white"
            size="sm"
            leftIcon={<Icon as={KeyRound} size={14} />}
            onClick={() => openChangePassword(row)}
          >
            Password
          </Button>
          <Button
            variant={row.is_active ? 'white' : 'primary'}
            size="icon"
            onClick={() => handleToggleActive(row)}
            aria-label={row.is_active ? 'Deactivate employee' : 'Activate employee'}
            title={row.is_active ? 'Deactivate' : 'Activate'}
          >
            <Icon as={row.is_active ? UserX : UserCheck} size="sm" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      {/* Filter & Add Toolbar */}
      <Surface elevation="sm" className="p-4 sm:p-5 flex flex-wrap items-end justify-between gap-4 relative z-20">
        <div className="flex flex-wrap items-end gap-3 flex-1 min-w-0">
          <div className="w-full sm:w-[240px]">
            <FormField label="Search Employee">
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Name, code, or email..."
                className="h-10"
              />
            </FormField>
          </div>
          <div className="w-[180px]">
            <FormField label="Site">
              <SearchableSelect
                options={masters.sites}
                value={siteFilter}
                onChange={setSiteFilter}
                placeholder="All Sites"
              />
            </FormField>
          </div>
          <div className="w-[190px]">
            <FormField label="Department">
              <SearchableSelect
                options={masters.departments}
                value={deptFilter}
                onChange={setDeptFilter}
                placeholder="All Departments"
              />
            </FormField>
          </div>
        </div>

        <Button
          variant="primary"
          size="sm"
          leftIcon={<Icon as={showForm ? X : Plus} size="sm" />}
          onClick={() => (showForm ? setShowForm(false) : openCreate())}
        >
          {showForm ? 'Close Form' : 'Add Employee'}
        </Button>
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

      {/* Create / Edit Employee Form */}
      {showForm && (
        <Surface elevation="md" className="p-5 sm:p-6 relative z-20">
          <Heading as="h2" size="lg" className="mb-4">
            {editingUser ? `Edit Employee — ${editingUser.employee_code}` : 'Add New Employee'}
          </Heading>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <FormField label="Employee Code" required>
                <TextInput
                  value={form.employee_code}
                  onChange={(e) => setForm((p) => ({ ...p, employee_code: e.target.value }))}
                  placeholder="EMP-0007"
                  required
                />
              </FormField>
              <FormField label="Full Name" required>
                <TextInput
                  value={form.full_name}
                  onChange={(e) => setForm((p) => ({ ...p, full_name: e.target.value }))}
                  placeholder="Employee full name"
                  required
                />
              </FormField>
              <FormField label="Work Email" required>
                <TextInput
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="name@mining.co.id"
                  required
                />
              </FormField>
              <FormField label="Phone">
                <TextInput
                  value={form.phone}
                  onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="+62..."
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <FormField
                label={editingUser ? 'New Password (Optional)' : 'Initial Password'}
                helper={editingUser ? 'Leave blank to keep current password.' : 'Minimum 6 characters.'}
                required={!editingUser}
              >
                <TextInput
                  type="password"
                  value={form.password}
                  onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                  placeholder={editingUser ? 'Leave blank to keep current' : 'Min. 6 characters'}
                  required={!editingUser}
                />
              </FormField>
              <FormField label="Site">
                <SearchableSelect
                  options={masters.sites}
                  value={form.site_id}
                  onChange={(v) => setForm((p) => ({ ...p, site_id: v }))}
                  placeholder="Select site..."
                />
              </FormField>
              <FormField label="Department">
                <SearchableSelect
                  options={masters.departments}
                  value={form.department_id}
                  onChange={(v) => setForm((p) => ({ ...p, department_id: v }))}
                  placeholder="Select department..."
                />
              </FormField>
              <FormField label="POH (Homebase)">
                <SearchableSelect
                  options={masters.locations}
                  value={form.homebase_location_id}
                  onChange={(v) => setForm((p) => ({ ...p, homebase_location_id: v }))}
                  placeholder="Select homebase..."
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <FormField label="Job Level">
                <SelectDropdown
                  options={masters.jobLevels}
                  value={form.job_level_id}
                  onChange={(v) => setForm((p) => ({ ...p, job_level_id: v }))}
                  placeholder="Select job level..."
                  clearable
                />
              </FormField>
              <FormField label="Roster Pattern">
                <SelectDropdown
                  options={masters.rosters}
                  value={form.roster_pattern_id}
                  onChange={(v) => setForm((p) => ({ ...p, roster_pattern_id: v }))}
                  placeholder="Select roster pattern..."
                  clearable
                />
              </FormField>
              <FormField label="Assigned Roles (Dynamic)">
                <SearchableSelect
                  multiple
                  options={masters.roles}
                  value={form.role_ids}
                  onChange={(vals) => setForm((p) => ({ ...p, role_ids: vals }))}
                  placeholder="Select one or more roles..."
                />
              </FormField>
            </div>

            {editingUser && (
              <div className="bg-canvas p-3.5">
                <Switch
                  id="emp-active-switch"
                  checked={form.is_active}
                  onChange={(val) => setForm((p) => ({ ...p, is_active: val }))}
                  label="Active Account"
                  description="Inactive employees cannot sign in or submit new leave requests."
                  className="w-full"
                />
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <Button variant="white" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={submitting}
                leftIcon={<Icon as={Save} size="sm" />}
              >
                {submitting ? 'Saving...' : editingUser ? 'Save Changes' : 'Create Employee'}
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {/* Quick Change Password Panel */}
      {passwordTarget && (
        <Surface elevation="md" className="p-5 sm:p-6 relative z-20 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Icon as={KeyRound} size="md" className="text-brand" />
              <div>
                <Heading as="h2" size="lg">
                  Change Password — {passwordTarget.full_name}
                </Heading>
                <Text size="sm" tone="muted">
                  {passwordTarget.employee_code} &bull; {passwordTarget.email}
                </Text>
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setPasswordTarget(null)}
              aria-label="Close password panel"
            >
              <Icon as={X} size="sm" />
            </Button>
          </div>
          <form onSubmit={handleChangePasswordSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <FormField label="New Password" helper="Minimum 6 characters." required>
              <TextInput
                type="password"
                value={passwordForm.password}
                onChange={(e) => setPasswordForm((p) => ({ ...p, password: e.target.value }))}
                placeholder="Enter new password"
                required
              />
            </FormField>
            <FormField label="Confirm New Password" helper="Re-enter the new password." required>
              <TextInput
                type="password"
                value={passwordForm.confirm_password}
                onChange={(e) => setPasswordForm((p) => ({ ...p, confirm_password: e.target.value }))}
                placeholder="Confirm new password"
                required
              />
            </FormField>
            <div className="flex justify-end gap-2 pb-5">
              <Button variant="white" onClick={() => setPasswordTarget(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={savingPassword}
                leftIcon={<Icon as={KeyRound} size="sm" />}
              >
                {savingPassword ? 'Updating...' : 'Update Password'}
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {/* Paginated Employee Directory Table */}
      <DataTable
        title="Employee Directory"
        columns={columns}
        data={usersQuery.items}
        loading={usersQuery.loading}
        emptyText="No employees found."
        footer={
          <Pagination
            currentPage={usersQuery.page}
            totalPages={usersQuery.totalPages}
            summaryText={`Showing ${usersQuery.items.length} of ${usersQuery.total} employees`}
            onPageChange={usersQuery.setPage}
          />
        }
      />
    </div>
  );
}
