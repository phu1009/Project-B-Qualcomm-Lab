import { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, Text, View } from 'react-native';
import { router } from 'expo-router';
import { getErrorMessage } from '@/api/client';
import {
  returnItemApi,
  type HistoryScope,
  type Reservation,
  type ScanConfirmation,
} from '@/api/reservation.api';
import { StudentShell } from '@/components/brand/StudentShell';
import { AppButton } from '@/components/ui/AppButton';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { Brand } from '@/constants/brand';
import { ReservationCard } from './ReservationCard';
import { ReturnItemModal } from './ReturnItemModal';
import { FeedbackModal } from './FeedbackModal';
import { historyStyles as s } from './history.styles';
import { useMyReservations } from './useMyReservations';
import { useFocusTarget } from '@/features/notifications/useFocusTarget';
import { pressedLook } from '@/components/ui/pressedLook';

const FILTERS: { value: HistoryScope; label: string }[] = [
  { value: 'active', label: 'Borrowing' },
  { value: 'returned', label: 'Returned' },
  { value: 'all', label: 'All' },
];

export default function HistoryScreen() {
  // Opened from a notification: the All tab (the loan may since have been returned),
  // that loan outlined and scrolled to.
  const { focusId, scrollRef, onFocusLayout } = useFocusTarget();
  const [scope, setScope] = useState<HistoryScope>(focusId === null ? 'active' : 'all');
  const { data, page, setPage, total, limit, loading, error, refetch } = useMyReservations(scope);
  const [pendingReturn, setPendingReturn] = useState<Reservation | null>(null);
  const [returnError, setReturnError] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);
  const [returnNotice, setReturnNotice] = useState<string | null>(null);
  const [showFeedback, setShowFeedback] = useState(false);
  const totalPages = Math.ceil(total / limit);

  const confirmReturn = async (confirmation: ScanConfirmation) => {
    if (!pendingReturn || returning) return;

    setReturning(true);
    setReturnError(null);
    try {
      await returnItemApi(pendingReturn.id, confirmation);
      setPendingReturn(null);
      setReturnNotice('Returned. The lab admin will check it shortly.');
      refetch();
      setShowFeedback(true);
    } catch (requestError) {
      setReturnError(getErrorMessage(requestError, 'Could not return this item.'));
    } finally {
      setReturning(false);
    }
  };

  const openReturn = (reservation: Reservation) => {
    setReturnError(null);
    setReturnNotice(null);
    setPendingReturn(reservation);
  };

  const changeScope = (value: HistoryScope) => {
    setScope(value);
    setPage(1);
  };

  return (
    <StudentShell
      tab="history"
      scrollRef={scrollRef}
      refreshControl={<RefreshControl refreshing={false} onRefresh={refetch} tintColor={Brand.red} />}
    >
      <View>
        <Text style={s.title}>Borrow History</Text>
        <Text style={s.description}>Items you are borrowing and what you returned.</Text>
      </View>

      <View style={s.filters} accessibilityRole="tablist">
        {FILTERS.map((f) => (
          <Pressable
            key={f.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: scope === f.value }}
            onPress={() => changeScope(f.value)}
            style={({ pressed }) => [s.filter, scope === f.value && s.filterOn, pressed && pressedLook]}
          >
            <Text style={[s.filterText, scope === f.value && s.filterTextOn]}>{f.label}</Text>
          </Pressable>
        ))}
      </View>

      {returnNotice ? <InlineNotice message={returnNotice} tone="success" /> : null}

      {loading ? (
        <View style={s.center}>
          <ActivityIndicator color={Brand.red} accessibilityLabel="Loading history" />
          <Text style={s.emptyText}>Loading history...</Text>
        </View>
      ) : error ? (
        <View style={s.center}>
          <InlineNotice message={error} tone="error" />
          <AppButton label="Retry" onPress={refetch} variant="secondary" />
        </View>
      ) : data.length === 0 ? (
        <View style={s.center}>
          <Text style={s.emptyText}>
            {scope === 'active' ? 'You are not borrowing anything right now.' : 'No records yet.'}
          </Text>
          {scope === 'active' ? (
            <AppButton label="Scan to borrow" icon="scan-outline" onPress={() => router.push('/items')} />
          ) : null}
        </View>
      ) : (
        data.map((reservation) => (
          <ReservationCard
            key={reservation.id}
            reservation={reservation}
            onReturn={openReturn}
            focused={reservation.id === focusId}
            onLayout={reservation.id === focusId ? onFocusLayout : undefined}
          />
        ))
      )}

      {!loading && !error && totalPages > 1 ? (
        <View style={s.pager}>
          <AppButton
            label="Previous"
            size="sm"
            variant="secondary"
            onPress={() => setPage((current) => Math.max(1, current - 1))}
            disabled={page <= 1}
          />
          <Text style={s.pagerText}>Page {page} of {totalPages}</Text>
          <AppButton
            label="Next"
            size="sm"
            variant="secondary"
            onPress={() => setPage((current) => Math.min(totalPages, current + 1))}
            disabled={page >= totalPages}
          />
        </View>
      ) : null}

      <ReturnItemModal
        key={pendingReturn?.id ?? 'closed'}
        reservation={pendingReturn}
        visible={pendingReturn !== null}
        submitting={returning}
        error={returnError}
        onCancel={() => {
          if (returning) return;
          setPendingReturn(null);
          setReturnError(null);
        }}
        onConfirm={(confirmation) => void confirmReturn(confirmation)}
      />
      <FeedbackModal visible={showFeedback} onClose={() => setShowFeedback(false)} />
    </StudentShell>
  );
}
