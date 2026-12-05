export function formatCurrency(amount, currency = 'IDR') {
  const num = Number(amount || 0);
  if (currency === 'IDR') {
    return `Rp ${num.toLocaleString('id-ID')}`;
  }
  return `${currency} ${num.toLocaleString('en-US')}`;
}

export function getInitials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('') || 'US';
}

export function getStatusBadgeVariant(status) {
  switch (status) {
    case 'APPROVED':
    case 'ISSUED':
    case 'CONFIRMED_ON_TIME':
    case 'ARRIVED_AT_SITE':
    case 'ACCEPTED':
      return 'blue';
    case 'IN_APPROVAL':
    case 'PENDING':
    case 'BOOKED':
    case 'QUOTED':
    case 'REQUESTED':
      return 'sky';
    case 'REJECTED':
    case 'NO_SHOW':
    case 'CANCELLED':
      return 'danger';
    default:
      return 'muted';
  }
}
