import { ApiError, client } from './client';

// What scanning the attendance kiosk's code did: 'claimed' = now do the face
// check at that kiosk; 'already' = already checked in to this class.
export interface ScanResult {
  status: 'claimed' | 'already';
  course_name: string;
  start_time: string;
  message: string;
}

// The class whose check-in is open now, whether this person is checked in, and
// whether a check-in is in progress at a kiosk (after scanning its code).
export interface CurrentCheckIn {
  open: boolean;
  course_name?: string;
  start_time?: string;
  checked_in: boolean;
  checked_in_at?: string | null;
  at_kiosk: boolean;
}

const dataOf = <T,>(response: unknown, what: string): T => {
  if (typeof response !== 'object' || response === null || !('data' in response)) {
    throw new ApiError(`The API returned an invalid ${what} response.`);
  }
  return (response as { data: T }).data;
};

export const isKioskCode = (text: string) => /^KIOSK:[A-Za-z0-9_-]{32}$/.test(text.trim());

// Fails with code 'bad_code', 'expired' (the code changed), 'busy' (someone else
// is at the kiosk), 'no_class' or 'no_face'.
export async function scanKioskCode(code: string): Promise<ScanResult> {
  return dataOf<ScanResult>(await client.post('/api/attendance/scan', { code: code.trim() }), 'check-in');
}

export async function getCurrentCheckIn(): Promise<CurrentCheckIn> {
  return dataOf<CurrentCheckIn>(await client.get('/api/attendance/current'), 'check-in status');
}
