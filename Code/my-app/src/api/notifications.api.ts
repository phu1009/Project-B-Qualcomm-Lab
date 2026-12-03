import { ApiError, client } from './client';

export interface AppNotification {
  id: number;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  created_at: string;
  read_at: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export async function getNotificationsApi(): Promise<{ data: AppNotification[]; unread: number }> {
  const response = await client.get('/api/notifications?limit=50');
  if (!isRecord(response) || !Array.isArray(response.data) || typeof response.unread !== 'number') {
    throw new ApiError('The API returned an invalid notification list.');
  }
  return { data: response.data as AppNotification[], unread: response.unread };
}

export async function getUnreadCountApi(): Promise<number> {
  const response = await client.get('/api/notifications/unread-count');
  if (!isRecord(response) || typeof response.unread !== 'number') {
    throw new ApiError('The API returned an invalid unread count.');
  }
  return response.unread;
}

export const markNotificationReadApi = async (id: number) => {
  await client.patch(`/api/notifications/${id}/read`, {});
};

export const markAllNotificationsReadApi = async () => {
  await client.patch('/api/notifications/read-all', {});
};
