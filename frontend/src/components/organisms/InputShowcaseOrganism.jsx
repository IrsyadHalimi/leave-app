import { useState } from 'react';
import { Mail, RotateCcw, Save, User } from 'lucide-react';
import {
  Badge,
  Button,
  DateInput,
  Heading,
  Icon,
  NumberInput,
  Surface,
  Switch,
  Text,
  Textarea,
  TextInput,
} from '../atoms';
import {
  CheckboxGroup,
  ChoiceCards,
  FormField,
  RadioGroup,
  SearchableSelect,
  SelectDropdown,
} from '../molecules';

const DEPARTMENT_OPTIONS = [
  { value: 'engineering', label: 'Engineering', description: 'Platform & Infrastructure' },
  { value: 'operations', label: 'Operations', description: 'Daily Workflows & SLA' },
  { value: 'finance', label: 'Finance', description: 'Billing & Ledger' },
  { value: 'product', label: 'Product', description: 'Roadmap & Analytics' },
];

const REGION_OPTIONS = [
  { value: 'id-jkt', label: 'Indonesia — Jakarta', description: 'ap-southeast-3' },
  { value: 'id-sby', label: 'Indonesia — Surabaya', description: 'Edge Node' },
  { value: 'sg-sin', label: 'Singapore — Central', description: 'ap-southeast-1' },
  { value: 'jp-tyo', label: 'Japan — Tokyo', description: 'ap-northeast-1' },
  { value: 'au-syd', label: 'Australia — Sydney', description: 'ap-southeast-2' },
];

const MODULE_OPTIONS = [
  { value: 'users', label: 'User Directory' },
  { value: 'billing', label: 'Invoices & Billing' },
  { value: 'reports', label: 'Analytics Reports' },
  { value: 'webhooks', label: 'Webhook Logs' },
  { value: 'audit', label: 'Security Audit' },
];

const PLAN_CARDS = [
  { value: 'starter', label: 'Starter', description: 'Up to 10 seats, core dashboard.' },
  { value: 'standard', label: 'Standard', description: 'Up to 50 seats, role permissions.' },
  { value: 'enterprise', label: 'Enterprise', description: 'Unlimited seats, dedicated SLA.' },
];

const INITIAL_FORM = {
  fullName: 'Arif Darmawan',
  email: 'arif@claritybase.io',
  password: 'Password123',
  seatCount: '24',
  budgetAmount: '1500000',
  taxRate: '11.5',
  department: 'operations',
  region: 'id-jkt',
  modules: ['users', 'billing'],
  plan: 'standard',
  billingCycle: 'monthly',
  permissions: ['read', 'write'],
  startDate: '2026-12-04',
  autoRenew: true,
  notes: 'Workspace initialized using Clarity Grid atomic components.',
};

export function InputShowcaseOrganism() {
  const [form, setForm] = useState(INITIAL_FORM);
  const [savedNotice, setSavedNotice] = useState(false);

  const update = (key, val) => {
    setSavedNotice(false);
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setSavedNotice(true);
  };

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-1 xl:grid-cols-3 gap-5 sm:gap-6">
      {/* Left 2 Columns: All Input Types */}
      <div className="xl:col-span-2 min-w-0 flex flex-col gap-5 sm:gap-6">
        {/* Section 1: Text & Strict Number-as-Text Inputs */}
        <Surface elevation="sm" className="p-4 sm:p-6 flex flex-col gap-5 min-w-0">
          <div>
            <Heading as="h2" size="lg">
              Text &amp; Numeric Inputs (Zero Spinner Arrows)
            </Heading>
            <Text size="sm" tone="muted" className="mt-1">
              NumberInput uses type=&quot;text&quot; — hapus semua angka untuk melihat nilai otomatis kembali ke 0.
            </Text>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <FormField id="fullName" label="Full Name" required>
              <TextInput
                id="fullName"
                value={form.fullName}
                onChange={(e) => update('fullName', e.target.value)}
                placeholder="Enter full name"
                leftIcon={<Icon as={User} size="sm" />}
              />
            </FormField>

            <FormField id="email" label="Work Email" required>
              <TextInput
                id="email"
                type="email"
                value={form.email}
                onChange={(e) => update('email', e.target.value)}
                placeholder="name@company.com"
                leftIcon={<Icon as={Mail} size="sm" />}
              />
            </FormField>

            <FormField id="password" label="Password">
              <TextInput
                id="password"
                type="password"
                value={form.password}
                onChange={(e) => update('password', e.target.value)}
                placeholder="Enter password"
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <FormField
              id="seatCount"
              label="Total Seats (Integer)"
              helperText="Kosongkan untuk auto-reset ke 0"
            >
              <NumberInput
                id="seatCount"
                value={form.seatCount}
                onChange={(str) => update('seatCount', str)}
                min={0}
                max={9999}
                suffix="seats"
              />
            </FormField>

            <FormField
              id="budgetAmount"
              label="Monthly Budget"
              helperText="Hanya menerima angka tanpa panah"
            >
              <NumberInput
                id="budgetAmount"
                value={form.budgetAmount}
                onChange={(str) => update('budgetAmount', str)}
                prefix="Rp"
                min={0}
              />
            </FormField>

            <FormField
              id="taxRate"
              label="Tax Rate (Decimal)"
              helperText="Mendukung desimal (0 - 100)"
            >
              <NumberInput
                id="taxRate"
                value={form.taxRate}
                onChange={(str) => update('taxRate', str)}
                allowDecimal
                min={0}
                max={100}
                suffix="%"
              />
            </FormField>
          </div>
        </Surface>

        {/* Section 2: Select Option & Searchable Dropdowns */}
        <Surface elevation="sm" className="p-4 sm:p-6 flex flex-col gap-5 min-w-0 relative z-20">
          <div>
            <Heading as="h2" size="lg">
              Select Option &amp; Search Dropdowns
            </Heading>
            <Text size="sm" tone="muted" className="mt-1">
              Dropdown tajam tanpa border dengan elevasi shadow, mendukung pencarian langsung dan multi-pilih.
            </Text>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField id="department" label="Select Option (Department)">
              <SelectDropdown
                id="department"
                options={DEPARTMENT_OPTIONS}
                value={form.department}
                onChange={(val) => update('department', val)}
                clearable
              />
            </FormField>

            <FormField id="region" label="Search Dropdown (Single Region)">
              <SearchableSelect
                id="region"
                options={REGION_OPTIONS}
                value={form.region}
                onChange={(val) => update('region', val)}
                placeholder="Search deployment region..."
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField id="modules" label="Search Dropdown (Multi-Select Modules)">
              <SearchableSelect
                id="modules"
                multiple
                options={MODULE_OPTIONS}
                value={form.modules}
                onChange={(vals) => update('modules', vals)}
                placeholder="Search and pick modules..."
              />
            </FormField>

            <FormField id="startDate" label="Effective Date">
              <DateInput
                id="startDate"
                value={form.startDate}
                onChange={(e) => update('startDate', e.target.value)}
              />
            </FormField>
          </div>
        </Surface>

        {/* Section 3: Choice Cards, Radio, Checkbox, Switch, Textarea */}
        <Surface elevation="sm" className="p-4 sm:p-6 flex flex-col gap-5 min-w-0 relative z-10">
          <div>
            <Heading as="h2" size="lg">
              Choices, Toggles &amp; Notes
            </Heading>
          </div>

          <FormField label="Workspace Tier (Choice Cards)">
            <ChoiceCards
              options={PLAN_CARDS}
              value={form.plan}
              onChange={(val) => update('plan', val)}
              columns={3}
            />
          </FormField>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
            <FormField label="Billing Cycle (Radio Choice)">
              <RadioGroup
                name="billingCycle"
                direction="horizontal"
                value={form.billingCycle}
                onChange={(val) => update('billingCycle', val)}
                options={[
                  { value: 'monthly', label: 'Monthly' },
                  { value: 'quarterly', label: 'Quarterly' },
                  { value: 'annual', label: 'Annual' },
                ]}
              />
            </FormField>

            <FormField label="Access Scope (Checkbox Choice)">
              <CheckboxGroup
                name="permissions"
                direction="horizontal"
                values={form.permissions}
                onChange={(vals) => update('permissions', vals)}
                options={[
                  { value: 'read', label: 'Read' },
                  { value: 'write', label: 'Write' },
                  { value: 'export', label: 'Export' },
                ]}
              />
            </FormField>
          </div>

          <div className="bg-canvas p-4">
            <Switch
              id="autoRenew"
              checked={form.autoRenew}
              onChange={(val) => update('autoRenew', val)}
              label="Enable Automatic Subscription Renewal"
              description="System will renew workspace seats at the end of the billing cycle."
              className="w-full"
            />
          </div>

          <FormField id="notes" label="Workspace Notes">
            <Textarea
              id="notes"
              rows={3}
              value={form.notes}
              onChange={(e) => update('notes', e.target.value)}
              placeholder="Write operational notes..."
            />
          </FormField>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <Button
              variant="white"
              leftIcon={<Icon as={RotateCcw} size="sm" />}
              onClick={() => {
                setForm(INITIAL_FORM);
                setSavedNotice(false);
              }}
            >
              Reset Form
            </Button>
            <div className="flex items-center gap-3">
              {savedNotice && <Badge variant="sky">State Saved</Badge>}
              <Button
                type="submit"
                variant="primary"
                leftIcon={<Icon as={Save} size="sm" />}
              >
                Save Configuration
              </Button>
            </div>
          </div>
        </Surface>
      </div>

      {/* Right Column: Live Reusable State Preview */}
      <div className="min-w-0 flex flex-col gap-6">
        <Surface elevation="sm" className="p-4 sm:p-6 flex flex-col gap-4 xl:sticky xl:top-[92px] min-w-0">
          <div className="flex items-center justify-between gap-2">
            <Heading as="h2" size="lg">
              Live Form State
            </Heading>
            <Badge variant="blue">Reactive</Badge>
          </div>
          <Text size="sm" tone="secondary">
            Pantau perubahan nilai secara langsung, termasuk input angka bertipe text yang otomatis bernilai &quot;0&quot; saat dihapus.
          </Text>
          <pre className="bg-canvas p-4 text-[12px] text-ink max-w-full overflow-x-auto scrollbar-compact whitespace-pre-wrap break-words leading-[1.6] shadow-inset">
            {JSON.stringify(form, null, 2)}
          </pre>
        </Surface>
      </div>
    </form>
  );
}
