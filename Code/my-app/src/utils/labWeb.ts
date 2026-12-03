// Address of the lab web pages (admin dashboard, attendance kiosk, face
// registration), on the same machine as the API this app talks to.
export function labWebUrl(path: string): string | null {
  const api = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (!api) return null;
  try {
    return `https://${new URL(api).hostname}:5173${path}`;
  } catch {
    return null;
  }
}
