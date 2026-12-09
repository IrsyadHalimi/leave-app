import { Bell, Check } from 'lucide-react';
import { apiRequest } from '../api/client';
import { Badge, Button, Heading, Icon, ListCardsSkeleton, Surface, Text } from '../components/atoms';
import { Pagination } from '../components/molecules';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { usePaginatedQuery } from '../hooks/usePaginatedQuery';

export function NotificationsPage({ onUnreadChanged }) {
  const { hasPermission } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const notifQuery = usePaginatedQuery('/notifications', { pageSize: 10 });

  const markRead = async (id) => {
    try {
      await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
      notifQuery.refetch();
      onUnreadChanged?.();
      toast.success('Notification marked as read.');
    } catch (err) {
      toast.error(err.message || 'Failed to mark notification as read.');
    }
  };

  const triggerEngine = async () => {
    const ok = await confirm({
      title: 'Run Reminder Engine?',
      message: 'Generate reminder notifications for all active H-X rules now?',
      confirmLabel: 'Run Now',
      variant: 'sky',
    });
    if (!ok) return;
    try {
      const res = await apiRequest('/reminders/run', { method: 'POST' });
      notifQuery.refetch();
      onUnreadChanged?.();
      toast.success(res?.message || 'Reminder engine completed.');
    } catch (err) {
      toast.error(err.message || 'Failed to run reminder engine.');
    }
  };

  return (
    <Surface elevation="sm" className="p-5 sm:p-6 flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Heading as="h2" size="lg">
            Reminders &amp; Notifications
          </Heading>
          <Text size="sm" tone="muted">
            Dynamic H-X flight booking reminders, approval alerts, and return confirmations.
          </Text>
        </div>
        {hasPermission('ticket:manage') && (
          <Button variant="sky" size="sm" onClick={triggerEngine}>
            Run Reminder Engine
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-3">
        {notifQuery.loading ? (
          <ListCardsSkeleton count={4} />
        ) : notifQuery.items.length === 0 ? (
          <Text size="md" tone="muted" className="py-10 text-center">
            No notifications yet.
          </Text>
        ) : (
          notifQuery.items.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex flex-wrap items-start justify-between gap-4 ${
                n.is_read ? 'bg-canvas' : 'bg-sky-tint shadow-xs'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <div className="w-8 h-8 bg-surface shadow-xs text-sky flex items-center justify-center shrink-0">
                  <Icon as={Bell} size="sm" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Text as="span" size="md" weight="bold" tone="primary">
                      {n.title}
                    </Text>
                    <Badge variant={n.is_read ? 'muted' : 'sky'}>{n.category}</Badge>
                  </div>
                  <Text size="sm" tone="secondary" className="mt-1">
                    {n.body}
                  </Text>
                </div>
              </div>
              {!n.is_read && (
                <Button
                  variant="white"
                  size="sm"
                  leftIcon={<Icon as={Check} size="sm" />}
                  onClick={() => markRead(n.id)}
                >
                  Mark Read
                </Button>
              )}
            </div>
          ))
        )}
      </div>

      <Pagination
        currentPage={notifQuery.page}
        totalPages={notifQuery.totalPages}
        summaryText={`Showing ${notifQuery.items.length} of ${notifQuery.total} notifications`}
        onPageChange={notifQuery.setPage}
      />
    </Surface>
  );
}
