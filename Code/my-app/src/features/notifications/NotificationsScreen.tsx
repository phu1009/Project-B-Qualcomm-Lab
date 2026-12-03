import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { getErrorMessage } from '@/api/client';
import {
  getNotificationsApi, markAllNotificationsReadApi, markNotificationReadApi,
  type AppNotification,
} from '@/api/notifications.api';
import { AppButton } from '@/components/ui/AppButton';
import { PageTop } from '@/components/brand/PageTop';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { screenStyles as s } from '@/features/shared/screen.styles';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

// In-app notifications; tapping one marks it read.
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
        {items?.map((n) => (
          <Pressable
            key={n.id}
            accessibilityRole="button"
            accessibilityLabel={`${n.read_at ? '' : 'Unread. '}${n.title}`}
            onPress={() => void open(n)}
            style={[s.card, !n.read_at && s.cardUnread]}
          >
            <Text style={s.cardTitle}>{n.title}</Text>
            {n.body ? <Text style={s.detail}>{n.body}</Text> : null}
            <Text style={s.description}>{when(n.created_at)}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
