import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  Badge,
  Button,
  Checkbox,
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
  SelectDropdown,
} from '../components/molecules';
import { EmployeesManagerOrganism } from '../components/organisms';
import { usePaginatedQuery } from '../hooks/usePaginatedQuery';
import { usePersistedState } from '../hooks/usePersistedState';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';

const MASTER_RESOURCES = [
  { value: 'sites', label: 'Mining Sites' },
  { value: 'departments', label: 'Departments' },
  { value: 'job-levels', label: 'Job Levels' },
  { value: 'roster-patterns', label: 'Roster Patterns' },
  { value: 'leave-types', label: 'Leave Types' },
  { value: 'locations', label: 'Airports / Locations' },
  { value: 'airlines', label: 'Airlines' },
];

export function AdminSettingsPage() {
  const confirm = useConfirm();
  const toast = useToast();
  const [tab, setTab] = usePersistedState('settings_subtab', 'employees'); // 'employees' | 'rbac' | 'routes' | 'masters'

  // RBAC State
  const [permissions, setPermissions] = useState([]);
  const rolesQuery = usePaginatedQuery('/roles', { pageSize: 20, enabled: tab === 'rbac' || tab === 'routes' });
  const [selectedRole, setSelectedRole] = useState(null);
  const [newRole, setNewRole] = useState({ code: '', name: '', description: '' });

  // User Dynamic Route Builder State
  const [users, setUsers] = useState([]);
  const [routeUserId, setRouteUserId] = useState('');
  const [routeSteps, setRouteSteps] = useState([]);

  // Master Data State
  const [masterResource, setMasterResource] = usePersistedState('settings_master_resource', 'sites');
  const masterQuery = usePaginatedQuery(`/masters/${masterResource}`, {
    pageSize: 10,
    enabled: tab === 'masters',
  });
  const [masterForm, setMasterForm] = useState({ code: '', name: '', extra: '', lat: '0', lon: '0' });

  const refreshUsersList = () => {
    apiRequest('/users', { params: { page_size: 100 } })
      .then((res) =>
        setUsers((res.items || []).map((u) => ({ value: u.id, label: u.full_name, description: u.employee_code })))
      )
      .catch((err) => toast.error(err.message || 'Failed to load users list.'));
  };

  useEffect(() => {
    apiRequest('/permissions')
      .then(setPermissions)
      .catch((err) => toast.error(err.message || 'Failed to load permissions.'));
    refreshUsersList();
  }, []);

  useEffect(() => {
    if (!routeUserId) {
      setRouteSteps([]);
      return;
    }
    apiRequest(`/workflows/users/${routeUserId}/route`)
      .then((steps) =>
        setRouteSteps(
          steps.map((s, idx) => ({
            step_order: idx + 1,
            approver_role_id: s.approver_role_id || '',
            approver_user_id: s.approver_user_id || '',
          }))
        )
      )
      .catch((err) => {
        setRouteSteps([]);
        toast.error(err.message || 'Failed to load user approval route.');
      });
  }, [routeUserId, toast]);

  const roleOptions = rolesQuery.items.map((r) => ({ value: r.id, label: r.name, description: r.code }));

  const handleCreateRole = async (e) => {
    e.preventDefault();
    const ok = await confirm({
      title: 'Create New Role?',
      message: `Add dynamic role "${newRole.name}" (${newRole.code})?`,
      confirmLabel: 'Create Role',
      variant: 'primary',
    });
    if (!ok) return;
    try {
      await apiRequest('/roles', { method: 'POST', body: newRole });
      setNewRole({ code: '', name: '', description: '' });
      toast.success('Dynamic role created.');
      rolesQuery.refetch();
    } catch (err) {
      toast.error(err.message || 'Failed to create role.');
    }
  };

  const toggleRolePermission = async (role, permId) => {
    const exists = role.permission_ids.includes(permId);
    const ok = await confirm({
      title: exists ? 'Revoke Permission?' : 'Grant Permission?',
      message: `${exists ? 'Remove' : 'Assign'} this permission for role "${role.name}"?`,
      confirmLabel: exists ? 'Revoke' : 'Grant',
      variant: exists ? 'danger' : 'primary',
    });
    if (!ok) return;
    const nextIds = exists
      ? role.permission_ids.filter((id) => id !== permId)
      : [...role.permission_ids, permId];
    try {
      const updated = await apiRequest(`/roles/${role.id}/permissions`, {
        method: 'PUT',
        body: { permission_ids: nextIds },
      });
      setSelectedRole(updated);
      rolesQuery.refetch();
      toast.success(`Permissions updated for role "${role.name}".`);
    } catch (err) {
      toast.error(err.message || 'Failed to update role permissions.');
    }
  };

  const handleSaveUserRoute = async () => {
    if (!routeUserId) return;
    const ok = await confirm({
      title: 'Save Approval Order?',
      message: `Save ${routeSteps.length} custom approval step(s) for the selected employee?`,
      confirmLabel: 'Save Order',
      variant: 'primary',
    });
    if (!ok) return;
    try {
      await apiRequest(`/workflows/users/${routeUserId}/route`, {
        method: 'PUT',
        body: {
          leave_type_id: null,
          steps: routeSteps.map((s, i) => ({
            step_order: i + 1,
            approver_role_id: s.approver_role_id || null,
            approver_user_id: s.approver_user_id || null,
          })),
        },
      });
      toast.success('Custom per-user approval order saved.');
    } catch (err) {
      toast.error(err.message || 'Failed to save approval order.');
    }
  };

  const handleCreateMaster = async (e) => {
    e.preventDefault();
    const ok = await confirm({
      title: 'Add Master Record?',
      message: `Add "${masterForm.name}" (${masterForm.code}) to ${masterResource}?`,
      confirmLabel: 'Add Record',
      variant: 'primary',
    });
    if (!ok) return;
    try {
      const body = { code: masterForm.code, name: masterForm.name };
      if (masterResource === 'sites') body.region = masterForm.extra || 'Indonesia';
      if (masterResource === 'locations') {
        body.city = masterForm.extra || masterForm.name;
        body.latitude = Number(masterForm.lat || 0);
        body.longitude = Number(masterForm.lon || 0);
      }
      if (masterResource === 'roster-patterns') {
        body.work_days = Number(masterForm.extra || 42);
        body.off_days = 14;
      }
      await apiRequest(`/masters/${masterResource}`, { method: 'POST', body });
      setMasterForm({ code: '', name: '', extra: '', lat: '0', lon: '0' });
      toast.success(`Added item to ${masterResource}.`);
      masterQuery.refetch();
    } catch (err) {
      toast.error(err.message || 'Failed to add master record.');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Surface elevation="sm" className="p-4 sm:p-5 flex flex-wrap items-center gap-2">
        <Button variant={tab === 'employees' ? 'primary' : 'white'} size="sm" onClick={() => setTab('employees')}>
          Employees
        </Button>
        <Button variant={tab === 'rbac' ? 'primary' : 'white'} size="sm" onClick={() => setTab('rbac')}>
          Roles &amp; Permissions
        </Button>
        <Button variant={tab === 'routes' ? 'primary' : 'white'} size="sm" onClick={() => setTab('routes')}>
          Per-User Approval Route
        </Button>
        <Button variant={tab === 'masters' ? 'primary' : 'white'} size="sm" onClick={() => setTab('masters')}>
          Dynamic Master Data
        </Button>
      </Surface>

      {/* TAB 0: EMPLOYEE MASTER DATA */}
      {tab === 'employees' && <EmployeesManagerOrganism onUsersChanged={refreshUsersList} />}

      {/* TAB 1: DYNAMIC RBAC MATRIX */}
      {tab === 'rbac' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <Surface elevation="sm" className="p-5 sm:p-6 flex flex-col gap-4">
            <Heading as="h2" size="lg">
              Dynamic Roles
            </Heading>
            <div className="flex flex-col gap-2">
              {rolesQuery.items.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRole(r)}
                  className={`p-3 text-left flex items-center justify-between cursor-pointer ${
                    selectedRole?.id === r.id ? 'bg-sky-soft text-brand font-bold shadow-active-bar' : 'bg-canvas hover:bg-sky-tint'
                  }`}
                >
                  <span>{r.name}</span>
                  <Badge variant="muted">{r.permission_codes.length}</Badge>
                </button>
              ))}
            </div>

            <form onSubmit={handleCreateRole} className="pt-4 flex flex-col gap-3">
              <Text as="div" size="sm" weight="bold" tone="secondary" className="uppercase">
                Create New Role
              </Text>
              <TextInput
                placeholder="Role code (e.g. hse)"
                value={newRole.code}
                onChange={(e) => setNewRole((p) => ({ ...p, code: e.target.value }))}
                required
              />
              <TextInput
                placeholder="Role name (e.g. HSE Manager)"
                value={newRole.name}
                onChange={(e) => setNewRole((p) => ({ ...p, name: e.target.value }))}
                required
              />
              <Button type="submit" variant="primary" size="sm" leftIcon={<Icon as={Plus} size="sm" />}>
                Add Role
              </Button>
            </form>
          </Surface>

          <Surface elevation="sm" className="xl:col-span-2 p-5 sm:p-6 flex flex-col gap-4">
            <Heading as="h2" size="lg">
              {selectedRole ? `Permissions for ${selectedRole.name}` : 'Select a Role to Edit Permissions'}
            </Heading>
            {selectedRole && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {permissions.map((perm) => (
                  <div key={perm.id} className="bg-canvas p-3.5">
                    <Checkbox
                      id={`perm-${perm.id}`}
                      checked={selectedRole.permission_ids.includes(perm.id)}
                      onChange={() => toggleRolePermission(selectedRole, perm.id)}
                      label={perm.code}
                      description={perm.description}
                    />
                  </div>
                ))}
              </div>
            )}
          </Surface>
        </div>
      )}

      {/* TAB 2: DYNAMIC PER-USER APPROVAL ROUTE BUILDER */}
      {tab === 'routes' && (
        <Surface elevation="sm" className="p-5 sm:p-6 flex flex-col gap-5 relative z-20">
          <div>
            <Heading as="h2" size="lg">
              Dynamic Approval Order per Employee
            </Heading>
            <Text size="sm" tone="muted" className="mt-1">
              Customize the approval role sequence (e.g. Supervisor -&gt; PM -&gt; GM -&gt; HRD) per employee without hardcoding.
            </Text>
          </div>

          <div className="max-w-[420px]">
            <FormField label="Select Employee">
              <SearchableSelect
                options={users}
                value={routeUserId}
                onChange={setRouteUserId}
                placeholder="Search employee..."
              />
            </FormField>
          </div>

          {routeUserId && (
            <div className="flex flex-col gap-3">
              {routeSteps.map((step, idx) => (
                <div key={idx} className="bg-canvas p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-2">
                    <Badge variant="blue">Step {idx + 1}</Badge>
                  </div>
                  <div className="md:col-span-4">
                    <FormField label="Approver Role (Dynamic)">
                      <SelectDropdown
                        options={roleOptions}
                        value={step.approver_role_id}
                        onChange={(v) => {
                          const next = [...routeSteps];
                          next[idx].approver_role_id = v;
                          setRouteSteps(next);
                        }}
                        placeholder="Select role..."
                      />
                    </FormField>
                  </div>
                  <div className="md:col-span-5">
                    <FormField label="Or Specific User (Optional)">
                      <SearchableSelect
                        options={users}
                        value={step.approver_user_id}
                        onChange={(v) => {
                          const next = [...routeSteps];
                          next[idx].approver_user_id = v;
                          setRouteSteps(next);
                        }}
                        placeholder="Auto-resolve from role..."
                      />
                    </FormField>
                  </div>
                  <div className="md:col-span-1 flex justify-end">
                    <Button
                      variant="white"
                      size="icon"
                      onClick={() => setRouteSteps((p) => p.filter((_, i) => i !== idx))}
                      aria-label="Remove step"
                    >
                      <Icon as={Trash2} size="sm" />
                    </Button>
                  </div>
                </div>
              ))}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <Button
                  variant="soft"
                  size="sm"
                  leftIcon={<Icon as={Plus} size="sm" />}
                  onClick={() =>
                    setRouteSteps((p) => [
                      ...p,
                      { step_order: p.length + 1, approver_role_id: '', approver_user_id: '' },
                    ])
                  }
                >
                  Add Approval Step
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Icon as={Save} size="sm" />}
                  onClick={handleSaveUserRoute}
                >
                  Save User Approval Order
                </Button>
              </div>
            </div>
          )}
        </Surface>
      )}

      {/* TAB 3: DYNAMIC MASTER DATA */}
      {tab === 'masters' && (
        <Surface elevation="sm" className="p-5 sm:p-6 flex flex-col gap-5 relative z-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="w-[260px]">
              <FormField label="Master Table">
                <SelectDropdown
                  options={MASTER_RESOURCES}
                  value={masterResource}
                  onChange={setMasterResource}
                />
              </FormField>
            </div>

            <form onSubmit={handleCreateMaster} className="flex flex-wrap items-end gap-3">
              <FormField label="Code">
                <TextInput
                  value={masterForm.code}
                  onChange={(e) => setMasterForm((p) => ({ ...p, code: e.target.value }))}
                  placeholder="Code"
                  className="w-[120px]"
                  required
                />
              </FormField>
              <FormField label="Name">
                <TextInput
                  value={masterForm.name}
                  onChange={(e) => setMasterForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Display name"
                  className="w-[180px]"
                  required
                />
              </FormField>
              {(masterResource === 'sites' || masterResource === 'locations') && (
                <FormField label={masterResource === 'sites' ? 'Region' : 'City'}>
                  <TextInput
                    value={masterForm.extra}
                    onChange={(e) => setMasterForm((p) => ({ ...p, extra: e.target.value }))}
                    placeholder="City / Region"
                    className="w-[150px]"
                  />
                </FormField>
              )}
              {masterResource === 'locations' && (
                <>
                  <FormField label="Latitude">
                    <NumberInput
                      allowDecimal
                      allowNegative
                      value={masterForm.lat}
                      onChange={(str) => setMasterForm((p) => ({ ...p, lat: str }))}
                      className="w-[110px]"
                    />
                  </FormField>
                  <FormField label="Longitude">
                    <NumberInput
                      allowDecimal
                      allowNegative
                      value={masterForm.lon}
                      onChange={(str) => setMasterForm((p) => ({ ...p, lon: str }))}
                      className="w-[110px]"
                    />
                  </FormField>
                </>
              )}
              {masterResource === 'roster-patterns' && (
                <FormField label="Work Days">
                  <NumberInput
                    value={masterForm.extra || '42'}
                    onChange={(str) => setMasterForm((p) => ({ ...p, extra: str }))}
                    className="w-[110px]"
                  />
                </FormField>
              )}
              <Button type="submit" variant="primary" size="sm" leftIcon={<Icon as={Plus} size="sm" />}>
                Add
              </Button>
            </form>
          </div>

          <div className="flex flex-col gap-2">
            {masterQuery.items.map((item) => (
              <div key={item.id} className="bg-canvas px-4 py-3 flex items-center justify-between gap-4">
                <div>
                  <Text as="span" size="md" weight="bold" tone="primary">
                    {item.name}
                  </Text>
                  <Text as="span" size="sm" tone="muted" className="ml-2">
                    ({item.code})
                  </Text>
                </div>
                <Badge variant={item.is_active ? 'sky' : 'muted'}>
                  {item.is_active ? 'Active' : 'Inactive'}
                </Badge>
              </div>
            ))}
          </div>

          <Pagination
            currentPage={masterQuery.page}
            totalPages={masterQuery.totalPages}
            summaryText={`Showing ${masterQuery.items.length} of ${masterQuery.total} records`}
            onPageChange={masterQuery.setPage}
          />
        </Surface>
      )}
    </div>
  );
}
