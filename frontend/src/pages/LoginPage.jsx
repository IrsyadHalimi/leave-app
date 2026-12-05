import { useState } from 'react';
import { Lock, Mail } from 'lucide-react';
import { Button, Heading, Icon, Surface, Text, TextInput } from '../components/atoms';
import { BrandLogo, FormField } from '../components/molecules';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('admin@mining.co.id');
  const [password, setPassword] = useState('password123');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email.trim(), password);
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-4">
      <Surface elevation="md" className="w-full max-w-[420px] p-6 sm:p-8 flex flex-col gap-6">
        <div className="w-full h-[3px] bg-sky -mt-6 sm:-mt-8 mb-1" />

        <div className="flex flex-col gap-2">
          <BrandLogo name="RosterLeave" />
          <Heading as="h1" size="lg" className="mt-2">
            Sign In to Workspace
          </Heading>
          <Text size="sm" tone="muted">
            Mining Roster Leave, Dynamic Approval &amp; Flight Ticket System
          </Text>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <FormField id="login-email" label="Work Email" required>
            <TextInput
              id="login-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@mining.co.id"
              leftIcon={<Icon as={Mail} size="sm" />}
              required
            />
          </FormField>

          <FormField id="login-password" label="Password" required>
            <TextInput
              id="login-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              leftIcon={<Icon as={Lock} size="sm" />}
              required
            />
          </FormField>

          {error && (
            <div className="bg-danger-soft text-danger px-3.5 py-2.5 text-[12px] font-bold">
              {error}
            </div>
          )}

          <Button type="submit" variant="primary" fullWidth disabled={submitting} className="mt-2">
            {submitting ? 'Signing In...' : 'Sign In'}
          </Button>
        </form>

        <div className="bg-sky-tint p-3.5 text-[12px] text-ink-secondary leading-[1.6]">
          <div className="font-bold text-brand mb-1">Demo Accounts (Password: password123)</div>
          <div>Admin / HRD: admin@mining.co.id</div>
          <div>Supervisor: atasan@mining.co.id &bull; PM: pm@mining.co.id</div>
          <div>GM: gm@mining.co.id &bull; Employee: karyawan@mining.co.id</div>
        </div>
      </Surface>
    </div>
  );
}
