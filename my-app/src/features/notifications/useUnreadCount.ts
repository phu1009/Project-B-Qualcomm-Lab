import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { getUnreadCountApi } from '@/api/notifications.api';

const POLL_MS = 30_000;

// Unread notification count for the badge: refreshed when the screen gains focus,
// every 30 s while it stays focused and the app is in the foreground.
export function useUnreadCount(): number {
  const [count, setCount] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(() => {
    getUnreadCountApi().then(setCount).catch(() => { /* keep the last value */ });
  }, []);

  useFocusEffect(useCallback(() => {
    refresh();
    timer.current = setInterval(() => {
      if (AppState.currentState === 'active') refresh();
    }, POLL_MS);
    return () => {
      if (timer.current) clearInterval(timer.current);
      timer.current = null;
    };
  }, [refresh]));

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  return count;
}
