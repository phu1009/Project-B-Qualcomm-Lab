import { ApiError, client } from './client';

export interface CheckInResult {
  course_name: string;
  checked_in_at: string;
}

// Redeems the kiosk's QR (ATT:<token>) for the logged-in user.
export async function checkInApi(qrText: string): Promise<CheckInResult> {
  const response = await client.post('/api/attendance/check-in', { qr_text: qrText });
  if (typeof response !== 'object' || response === null || !('data' in response)) {
    throw new ApiError('The API returned an invalid check-in response.');
  }
  return (response as { data: CheckInResult }).data;
}

export const isAttendanceCode = (text: string) => /^ATT:[A-Za-z0-9_-]{43}$/.test(text.trim());
