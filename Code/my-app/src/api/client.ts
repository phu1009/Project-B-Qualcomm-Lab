export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    // Stable reason from the server, e.g. 'request_required' (open the request form).
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function getResponseMessage(value: unknown, fallback: string): string {
  if (isRecord(value) && typeof value.message === 'string') {
    return value.message;
  }
  return fallback;
}

function getApiBaseUrl(): string {
  const configuredUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (!configuredUrl) {
    throw new ApiError(
      'EXPO_PUBLIC_API_URL is not set. Configure it in my-app/.env and restart Expo.',
    );
  }
  const base = configuredUrl.replace(/\/+$/, '');
  // Web build: call the API on the same host the page was opened from
  // (localhost on the laptop, the LAN address elsewhere), so the session cookie
  // stays same-site and the backend's CORS list matches.
  if (typeof window !== 'undefined' && window.location?.hostname) {
    try {
      const api = new URL(base);
      if (api.hostname !== window.location.hostname) {
        api.hostname = window.location.hostname;
        return api.toString().replace(/\/+$/, '');
      }
    } catch {
      /* keep the configured URL */
    }
  }
  return base;
}

async function request(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: object,
  signal?: AbortSignal,
): Promise<unknown> {
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    method,
    credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });

  const responseText = await response.text();
  let responseBody: unknown;

  if (responseText) {
    try {
      responseBody = JSON.parse(responseText);
    } catch {
      if (response.ok) {
        throw new ApiError('The API returned an invalid response.', response.status);
      }
    }
  }

  if (!response.ok) {
    throw new ApiError(
      getResponseMessage(responseBody, `Request failed (${response.status}).`),
      response.status,
      isRecord(responseBody) && typeof responseBody.code === 'string' ? responseBody.code : null,
    );
  }

  return responseBody;
}

export const client = {
  get: (path: string) => request('GET', path),
  post: (path: string, body: object) =>
    request('POST', path, body),
  postWithSignal: (path: string, body: object, signal: AbortSignal) =>
    request('POST', path, body, signal),
  patch: (path: string, body: object) =>
    request('PATCH', path, body),
  delete: (path: string) => request('DELETE', path),
};

// Sends raw bytes (e.g. a PDF) with the same session cookie as other requests.
export async function uploadBytes(
  path: string,
  body: Blob | Uint8Array,
  contentType: string,
): Promise<unknown> {
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': contentType },
    body: body as BodyInit,
  });
  const text = await response.text();
  let parsed: unknown;
  try { parsed = text ? JSON.parse(text) : undefined; } catch { parsed = undefined; }
  if (!response.ok) {
    throw new ApiError(
      getResponseMessage(parsed, `Upload failed (${response.status}).`),
      response.status,
      isRecord(parsed) && typeof parsed.code === 'string' ? parsed.code : null,
    );
  }
  return parsed;
}

export function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
