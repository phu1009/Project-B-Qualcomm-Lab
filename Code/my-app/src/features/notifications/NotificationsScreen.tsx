import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { getErrorMessage } from '@/api/client';
import {
  getNotificationsApi, markAllNotificationsReadApi, markNotificationReadApi,
  type AppNotification,
} from '@/api/notifications.api';
import { AppButton } from '@/components/ui/AppButton';
import { PageTop } from '@/components/brand/PageTop';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { Brand } from '@/constants/brand';
import { screenStyles as s } from '@/features/shared/screen.styles';
import { notificationTarget } from './notificationTarget';
import { pressedLook } from '@/components/ui/pressedLook';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

// In-app notifications; tapping one marks it read and opens what it is about
// (the loan, request, item or class), when the app has a screen for it.
export default function NotificationsScreen() {
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await getNotificationsApi();
      setItems(result.data);
      setUnread(result.unread);
    } catch (e) {
      setError(getErrorMessage(e, 'Could not load notifications.'));
    }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const open = async (n: AppNotification) => {
    const target = notificationTarget(n);
    if (target) {
      // Back here, the list reloads on focus and shows it read.
      if (!n.read_at) markNotificationReadApi(n.id).catch(() => {});
      router.push(target);
      return;
    }
    if (n.read_at) return;
    try { await markNotificationReadApi(n.id); await load(); }
    catch (e) { setError(getErrorMessage(e, 'Could not mark it read.')); }
  };
  const readAll = async () => {
    try { await markAllNotificationsReadApi(); await load(); }
    catch (e) { setError(getErrorMessage(e, 'Could not mark them read.')); }
  };

  return (
    <View style={s.screen}>
      <PageTop />
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.title}>Notifications</Text>
        {unread > 0 ? <AppButton label={`Mark all ${unread} as read`} onPress={() => void readAll()} variant="secondary" /> : null}
        {error ? <InlineNotice message={error} tone="error" /> : null}
        {items === null && !error ? <ActivityIndicator accessibilityLabel="Loading notifications" /> : null}
        {items?.length === 0 ? <Text style={s.description}>No notifications yet.</Text> : null}
        {items?.map((n) => {
          const opens = notificationTarget(n) !== null;
          return (
            <Pressable
              key={n.id}
              accessibilityRole="button"
              accessibilityLabel={`${n.read_at ? '' : 'Unread. '}${n.title}`}
              accessibilityHint={opens ? 'Opens what it is about' : undefined}
              onPress={() => void open(n)}
              style={({ pressed }) => [s.card, !n.read_at && s.cardUnread, pressed && pressedLook]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={[s.cardTitle, { flex: 1 }]}>{n.title}</Text>
                {opens ? <Ionicons name="chevron-forward" size={18} color={Brand.red} /> : null}
              </View>
              {n.body ? <Text style={s.detail}>{n.body}</Text> : null}
              <Text style={s.description}>{when(n.created_at)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
