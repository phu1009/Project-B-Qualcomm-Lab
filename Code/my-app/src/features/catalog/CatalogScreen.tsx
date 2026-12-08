import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { getErrorMessage } from '@/api/client';
import { getCatalogApi, unwatchItemApi, watchItemApi, type CatalogItem } from '@/api/items.api';
import { AppButton } from '@/components/ui/AppButton';
import { PageTop } from '@/components/brand/PageTop';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { screenStyles as s } from '@/features/shared/screen.styles';
import { useFocusTarget } from '@/features/notifications/useFocusTarget';
import { displayItemName } from '@/constants/brand';

// Every item and how many units can be borrowed now. Out-of-stock items offer
// "Notify me": one notification when a unit is back after the admin's check.
export default function CatalogScreen() {
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  // Opened from an "is available" notification: that item is outlined and scrolled to.
  const { focusId, scrollRef, onFocusLayout } = useFocusTarget();

  const load = useCallback(async () => {
    setError(null);
    try { setItems(await getCatalogApi()); }
    catch (e) { setError(getErrorMessage(e, 'Could not load the catalog.')); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const toggle = async (item: CatalogItem) => {
    setBusyId(item.id);
    try {
      if (item.watching) await unwatchItemApi(item.id);
      else await watchItemApi(item.id);
      await load();
    } catch (e) {
      setError(getErrorMessage(e, 'Could not update the notification.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={s.screen}>
      <PageTop />
      <ScrollView ref={scrollRef} contentContainerStyle={s.content}>
        <Text style={s.title}>Equipment</Text>
        {error ? <InlineNotice message={error} tone="error" /> : null}
        {items === null && !error ? <ActivityIndicator accessibilityLabel="Loading items" /> : null}
        {items?.map((item) => {
          const inStock = item.available_units > 0;
          return (
            <View
              key={item.id}
              style={[s.card, item.id === focusId && s.cardFocused]}
              onLayout={item.id === focusId ? onFocusLayout : undefined}
            >
              <Text style={s.cardTitle}>{displayItemName(item.name)}{item.kit_type_id ? ' (kit)' : ''}</Text>
              <Text style={[s.detail, !inStock && s.denied]}>
                {inStock
                  ? `${item.available_units} of ${item.total_units} available`
                  : item.total_units === 0 ? 'None in the lab' : 'All units are out'}
              </Text>
              {inStock ? (
                <AppButton label="Borrow" onPress={() => router.push('./items')} variant="secondary" />
              ) : item.total_units > 0 ? (
                <AppButton
                  label={item.watching ? 'Stop notifying me' : 'Notify me'}
                  onPress={() => void toggle(item)}
                  busy={busyId === item.id}
                  variant={item.watching ? 'secondary' : 'primary'}
                />
              ) : null}
              {item.watching ? (
                <Text style={s.description}>We will tell you when one is back. It is not held for you.</Text>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}
