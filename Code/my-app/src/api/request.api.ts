import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import type { DocumentPickerAsset } from 'expo-document-picker';
import { ApiError, client, uploadBytes } from './client';

export type RequestKind = 'lab_usage' | 'borrow';
export type BorrowType = 'personal' | 'coursework' | 'extracurricular' | 'teacher';
export type RequestStatus = 'pending' | 'approved' | 'denied' | 'cancelled';

export interface ApprovalStep {
  role: 'teacher' | 'admin';
  approver_id: string | null;
  status: 'pending' | 'approved' | 'denied';
  reason: string | null;
  decided_by: string | null;
  decided_at: string | null;
}

export interface LabRequest {
  id: number;
  requester_id: string;
  requester_role: 'student' | 'teacher';
  kind: RequestKind;
  borrow_type: BorrowType | null;
  item_id: number | null;
  item_name: string | null;
  lab_id: number | null;
  lab_name: string | null;
  timetable_id: number | null;
  course_name: string | null;
  chosen_teacher_id: string | null;
  starts_at: string;
  ends_at: string;
  note: string | null;
  video_url: string | null;
  attachment_id: string | null;
  attachment_name: string | null;
  status: RequestStatus;
  created_at: string;
  approvals: ApprovalStep[];
}

export interface RequestOptions {
  labs: { id: number; name: string | null }[];
  items: { id: number; name: string; kit_type_id: number | null }[];
  classes: { id: number; course_name: string; day_of_week: number; start_time: string; end_time: string; teacher_id: string | null }[];
  teachers: { id: string }[];
  pdf_max_mb: number;
}

// Every teacher for the chosen window: free ones first.
export interface FreeTeacher {
  id: string;
  has_account: boolean; // false: never logged in, so cannot approve yet
  busy: boolean;        // has a class during the window
}

export interface NewRequest {
  kind: RequestKind;
  borrow_type?: Exclude<BorrowType, 'teacher'>;
  item_id?: number;
  lab_id?: number;
  timetable_id?: number;
  chosen_teacher_id?: string;
  starts_at: string;
  ends_at: string;
  note?: string;
  video_url?: string;
  attachment_id?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function data<T>(response: unknown, what: string): T {
  if (!isRecord(response) || !('data' in response)) {
    throw new ApiError(`The API returned an invalid ${what}.`);
  }
  return response.data as T;
}

function page<T>(response: unknown, what: string): { data: T[]; total: number } {
  if (!isRecord(response) || !Array.isArray(response.data) || typeof response.total !== 'number') {
    throw new ApiError(`The API returned an invalid ${what}.`);
  }
  return { data: response.data as T[], total: response.total };
}

export const getRequestOptionsApi = async () =>
  data<RequestOptions>(await client.get('/api/requests/options'), 'request form data');

export const getFreeTeachersApi = async (startsAt: string, endsAt: string) => {
  const query = new URLSearchParams({ starts_at: startsAt, ends_at: endsAt });
  return data<FreeTeacher[]>(await client.get(`/api/requests/free-teachers?${query}`), 'teacher list');
};

// Uploads the picked PDF and returns the attachment id to send with the request.
export async function uploadPdfApi(asset: DocumentPickerAsset): Promise<string> {
  const query = new URLSearchParams({ name: asset.name });
  const body = Platform.OS === 'web'
    ? (asset.file ?? (await (await fetch(asset.uri)).blob()))
    : await new File(asset.uri).bytes();
  const saved = data<{ id: string }>(
    await uploadBytes(`/api/requests/attachments?${query}`, body, 'application/pdf'),
    'upload result',
  );
  return saved.id;
}

export const createRequestApi = async (request: NewRequest) =>
  data<LabRequest>(await client.post('/api/requests', request), 'request');

export const getMyRequestsApi = async () =>
  page<LabRequest>(await client.get('/api/requests/me?limit=50'), 'request list');

export const getRequestsToApproveApi = async () =>
  page<LabRequest>(await client.get('/api/requests/to-approve?limit=50'), 'approval list');

export const decideRequestApi = async (id: number, decision: 'approve' | 'deny', reason?: string) =>
  data<LabRequest>(await client.patch(`/api/requests/${id}/decision`, { decision, reason }), 'request');

export const cancelRequestApi = async (id: number) =>
  data<LabRequest>(await client.patch(`/api/requests/${id}/cancel`, {}), 'request');
