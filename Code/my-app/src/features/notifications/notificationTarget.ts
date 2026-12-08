import type { Href } from 'expo-router';
import type { AppNotification } from '@/api/notifications.api';

const id = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? String(value) : null;

// Where tapping a notification takes the person: the screen with the loan, request,
// item or class it is about (`focus` = that id, outlined and scrolled to). null when
// the app has no screen showing it (a teacher's notes about students' loans, an
// activity they only supervise, admin alerts).
export function notificationTarget(n: AppNotification): Href | null {
  const data = n.data ?? {};
  const to = (pathname: '/history' | '/requests' | '/catalog' | '/home', focus: string | null): Href =>
    (focus ? { pathname, params: { focus } } : pathname);

  switch (n.type) {
    case 'borrowed':
    case 'due_soon':
    case 'overdue':
    case 'returned':
    case 'return_resolved':
      return to('/history', id(data.reservation_id));
    case 'request_approved':
    case 'request_denied':
      return to('/requests', id(data.request_id));
    case 'new_request':
      return data.fyi ? null : to('/requests', id(data.request_id));
    case 'item_available':
      return to('/catalog', id(data.item_id));
    case 'class_soon':
    case 'class_enrolled':
    case 'attendance_recorded':
      return to('/home', id(data.timetable_id));
    default:
      return null;
  }
}
