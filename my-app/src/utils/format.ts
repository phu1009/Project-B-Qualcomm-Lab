export function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function padId(value: number): string {
  return String(value).padStart(3, '0');
}

export function fmtUnitId(itemId: number | null, unitId: number): string {
  const formattedItemId = itemId === null ? 'ITM-—' : `ITM-${padId(itemId)}`;
  return `${formattedItemId}-UNT-${padId(unitId)}`;
}

export function fmtRsvId(reservationId: number): string {
  return `RSV-${padId(reservationId)}`;
}

// "5m ago", "3h ago", "2d ago" for the history cards.
export function timeAgo(value: string | null, now = Date.now()): string {
  if (!value) return '';
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return '';
  const minutes = Math.max(0, Math.round((now - then) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}
